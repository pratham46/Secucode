using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Exams;
using Secucode.Api.Features.Runner;
using Secucode.Contracts;

namespace Secucode.Api.Features.QuestionBank;

// Exams copy bank questions, so nothing here ever changes an exam.
public static class QuestionBankEndpoints
{
    private const int PageSize = 25;

    public static void MapQuestionBank(this IEndpointRouteBuilder api)
    {
        var g = api.MapGroup("/question-bank");
        g.MapGet("", ListAsync);
        g.MapGet("/{id:int}", GetAsync);
        g.MapPost("", CreateAsync);
        g.MapPut("/{id:int}", UpdateAsync);
        g.MapDelete("/{id:int}", DeleteAsync);
        g.MapPost("/try", TryAsync).RequireRateLimiting(RunnerEndpoints.RateLimitPolicy);
    }

    private static async Task<PageDto<BankQuestionDto>> ListAsync(AppDbContext db, Caller caller, string? search, int? subjectId,
        Difficulty? difficulty, int? branchId, int? page)
    {
        var departments = await DepartmentsAsync(caller);
        var q = db.BankQuestions.AsNoTracking();
        if (departments is not null) q = q.Where(x => departments.Contains(x.BranchId));
        if (search?.Trim() is { Length: > 0 } text) q = q.Where(x => x.Title.Contains(text) || x.Text.Contains(text));
        if (subjectId is not null) q = q.Where(x => x.SubjectId == subjectId);
        if (difficulty is not null) q = q.Where(x => x.Difficulty == difficulty);
        if (branchId is not null) q = q.Where(x => x.BranchId == branchId);

        var p = Math.Clamp(page ?? 1, 1, 100_000);
        var total = await q.CountAsync();
        var items = await ToDtosAsync(db, caller, q.OrderByDescending(x => x.UpdatedAt).ThenByDescending(x => x.Id).Skip((p - 1) * PageSize).Take(PageSize));
        return new PageDto<BankQuestionDto>(items, total, p, PageSize);
    }

    private static async Task<BankQuestionDto> GetAsync(int id, AppDbContext db, Caller caller) =>
        await ToDtoAsync(db, caller, (await FindAsync(db, caller, id)).Id);

    private static async Task<IResult> CreateAsync(BankQuestionRequest req, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        await RequireDepartmentAsync(caller, req.BranchId);
        await ValidateAsync(db, req);
        var now = time.UtcNow();
        var q = new BankQuestion { OwnerId = caller.UserId, CreatedAt = now };
        Apply(q, req, now);

        await using var tx = await db.Database.BeginTransactionAsync();
        db.BankQuestions.Add(q);
        await db.SaveChangesAsync();
        audit.Record(caller.UserId, "bank_question.create", "BankQuestion", q.Id, after: Snapshot(q), branchId: q.BranchId);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Created($"/api/question-bank/{q.Id}", await ToDtoAsync(db, caller, q.Id));
    }

    private static async Task<BankQuestionDto> UpdateAsync(int id, BankQuestionRequest req, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        var q = await FindEditableAsync(db, caller, id);
        if (req.BranchId != q.BranchId)
            await RequireDepartmentAsync(caller, req.BranchId);
        await ValidateAsync(db, req);

        var before = Snapshot(q);
        Apply(q, req, time.UtcNow());
        audit.Record(caller.UserId, "bank_question.update", "BankQuestion", id, before, Snapshot(q), branchId: q.BranchId);
        await db.SaveChangesAsync();
        return await ToDtoAsync(db, caller, id);
    }

    private static async Task<IResult> DeleteAsync(int id, AppDbContext db, Caller caller, AuditWriter audit)
    {
        var q = await FindEditableAsync(db, caller, id);
        db.BankQuestions.Remove(q); // the copies in exams stay; the database clears their link
        audit.Record(caller.UserId, "bank_question.delete", "BankQuestion", id, Snapshot(q), branchId: q.BranchId);
        await db.SaveChangesAsync();
        return Results.NoContent();
    }

    private static async Task<List<TestResultDto>> TryAsync(TryCodeRequest req, Caller caller, TestRunner runner, IOptions<RunnerOptions> options, CancellationToken ct)
    {
        await DepartmentsAsync(caller);
        var o = options.Value;
        new Validator()
            .Rule(req.Language is not null && o.Languages.ContainsKey(req.Language), "language", $"Supported languages: {string.Join(", ", o.Languages.Keys)}.")
            .Rule(!string.IsNullOrWhiteSpace(req.Code) && Encoding.UTF8.GetByteCount(req.Code) <= o.MaxCodeBytes, "code", $"Code is required and must be under {o.MaxCodeBytes / 1024} KB.")
            .Rule(req.TestCases is { Count: > 0 }, "testCases", "Add at least one test case.")
            .TestCaseRules(req.TestCases, "testCases")
            .ThrowIfInvalid();
        return await runner.RunAsync(req.Language!, req.Code!, TestCases.Clean(req.TestCases!), ct);
    }

    // The departments whose questions the caller may see and use; null = all. Working in one batch of a department is enough, at any reach.
    internal static async Task<List<int>?> UsableDepartmentsAsync(Caller caller)
    {
        var departments = (await caller.ActiveAssignmentsAsync())
            .Where(a => a.Role.Capabilities.Any(c => c.Capability == Capability.ManageQuestionBank)).Select(a => a.BranchId).ToList();
        return departments.Contains(null) ? null : departments.Select(d => d!.Value).ToList();
    }

    private static async Task<List<int>?> DepartmentsAsync(Caller caller)
    {
        var departments = await UsableDepartmentsAsync(caller);
        return departments is { Count: 0 } ? throw ApiException.Forbidden("You can't use the question bank.") : departments;
    }

    private static async Task RequireDepartmentAsync(Caller caller, int branchId)
    {
        if (await DepartmentsAsync(caller) is { } departments && !departments.Contains(branchId))
            throw ApiException.Forbidden("You can't add questions to that department.");
    }

    private static async Task<BankQuestion> FindAsync(AppDbContext db, Caller caller, int id)
    {
        var departments = await DepartmentsAsync(caller);
        return await db.BankQuestions.SingleOrDefaultAsync(q => q.Id == id) is { } q && (departments is null || departments.Contains(q.BranchId))
            ? q
            : throw ApiException.NotFound("Question");
    }

    private static async Task<BankQuestion> FindEditableAsync(AppDbContext db, Caller caller, int id)
    {
        var q = await FindAsync(db, caller, id);
        return await CanEditAsync(caller, q.OwnerId, q.BranchId)
            ? q
            : throw ApiException.Forbidden("Only the question's owner or someone in charge of the whole department can change it.");
    }

    private static async Task<bool> CanEditAsync(Caller caller, int ownerId, int branchId) =>
        ownerId == caller.UserId || await caller.CanAsync(Capability.ManageQuestionBank, new Scope(branchId, null, null));

    private static async Task ValidateAsync(AppDbContext db, BankQuestionRequest req) => new Validator()
        .Rule(!string.IsNullOrWhiteSpace(req.Title) && req.Title.Trim().Length <= 200, "title", "Title is required (up to 200 characters).")
        .Rule(!string.IsNullOrWhiteSpace(req.Text) && req.Text.Trim().Length <= 10_000, "text", "Write the question (up to 10,000 characters).")
        .Rule(await db.Branches.AnyAsync(b => b.Id == req.BranchId), "branchId", "That department doesn't exist.")
        .Rule(req.SubjectId is null || await db.Subjects.AnyAsync(s => s.Id == req.SubjectId), "subjectId", "That subject doesn't exist.")
        .Rule(Enum.IsDefined(req.Difficulty), "difficulty", "Unknown difficulty.")
        .Rule(req.Marks is >= 1 and <= TestCases.MaxMarks, "marks", $"Marks must be between 1 and {TestCases.MaxMarks}.")
        .TestCaseRules(req.TestCases, "testCases")
        .ThrowIfInvalid();

    private static void Apply(BankQuestion q, BankQuestionRequest req, DateTime now)
    {
        q.Title = req.Title.Trim();
        q.Text = req.Text.Trim();
        q.BranchId = req.BranchId;
        q.SubjectId = req.SubjectId;
        q.Difficulty = req.Difficulty;
        q.Marks = req.Marks;
        q.TestCases = TestCases.Clean(req.TestCases ?? []);
        q.UpdatedAt = now;
    }

    // The tests in full: a changed expected output is exactly what an audit has to show.
    private static object Snapshot(BankQuestion q) => new { q.Title, q.Text, q.BranchId, q.SubjectId, q.Difficulty, q.Marks, q.TestCases };

    private static async Task<BankQuestionDto> ToDtoAsync(AppDbContext db, Caller caller, int id) =>
        (await ToDtosAsync(db, caller, db.BankQuestions.AsNoTracking().Where(q => q.Id == id))).Single();

    private static async Task<List<BankQuestionDto>> ToDtosAsync(AppDbContext db, Caller caller, IQueryable<BankQuestion> questions)
    {
        var rows = await questions.Select(q => new
        {
            Q = q,
            Owner = db.Users.Where(u => u.Id == q.OwnerId).Select(u => u.FullName).First(),
            // Copies removed after students got them count too: those students have seen the question.
            Exams = db.Questions.Where(x => x.BankQuestionId == q.Id).Select(x => x.ExamId).Distinct().Count(),
        }).ToListAsync();

        var items = new List<BankQuestionDto>();
        foreach (var r in rows)
            items.Add(new BankQuestionDto(r.Q.Id, r.Q.Title, r.Q.Text, r.Q.BranchId, r.Q.SubjectId, r.Q.Difficulty, r.Q.Marks, r.Q.TestCases,
                r.Q.OwnerId, r.Owner, r.Exams, await CanEditAsync(caller, r.Q.OwnerId, r.Q.BranchId)));
        return items;
    }
}
