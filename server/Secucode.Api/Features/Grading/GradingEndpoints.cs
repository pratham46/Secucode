using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Attempts;
using Secucode.Api.Features.Runner;
using Secucode.Contracts;

namespace Secucode.Api.Features.Grading;

public static class GradingEndpoints
{
    private const int MaxComment = 2000;

    public static void MapGrading(this IEndpointRouteBuilder api)
    {
        api.MapPost("/attempts/{id:int}/run-samples", RunSamplesAsync).RequireRateLimiting(RunnerEndpoints.RateLimitPolicy);
        api.MapPut("/attempts/{id:int}/grade", GradeAsync);
        api.MapPost("/attempts/{id:int}/regrade", RegradeAttemptAsync);
        api.MapPost("/exams/{id:int}/regrade", RegradeExamAsync);
        api.MapResults();
    }

    // Only the sample tests ever reach this student: the results say nothing about the hidden ones, not even that they exist.
    private static async Task<List<TestResultDto>> RunSamplesAsync(int id, RunSamplesRequest req, AppDbContext db, Caller caller, TimeProvider time,
        TestRunner tests, IOptions<RunnerOptions> options, CancellationToken ct)
    {
        var o = options.Value;
        new Validator()
            .Rule(req.Language is not null && o.Languages.ContainsKey(req.Language), "language", $"Supported languages: {string.Join(", ", o.Languages.Keys)}.")
            .Rule(req.Code is not null && Encoding.UTF8.GetByteCount(req.Code) <= o.MaxCodeBytes, "code", $"Code is required and must be under {o.MaxCodeBytes / 1024} KB.")
            .ThrowIfInvalid();
        var a = await AttemptEndpoints.WritableAsync(db, caller, id, time);
        var question = await db.Questions.AsNoTracking().SingleAsync(q => q.Id == a.QuestionId, ct);
        return await tests.RunAsync(req.Language!, req.Code!, question.TestCases.Where(t => t.IsSample).ToList(), ct);
    }

    private static async Task<GradeDto> GradeAsync(int id, GradeRequest req, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        var a = await LoadAsync(db, caller, id, "You can't mark attempts on this exam.");
        await using var tx = await db.Database.BeginTransactionAsync();
        var now = await Grades.LockAttemptAsync(db, id);
        var g = await Grades.GetOrAddAsync(db, id);
        if (g.MaxMarks == 0)
            g.MaxMarks = a.Question.Marks; // the grader hasn't run yet
        var comment = string.IsNullOrWhiteSpace(req.Comment) ? null : req.Comment.Trim();
        new Validator()
            .Rule(req.Marks is null || (req.Marks >= 0 && req.Marks <= g.MaxMarks), "marks", $"Marks must be between 0 and {g.MaxMarks}.")
            .Rule(req.Marks is null || decimal.Round(req.Marks.Value, 2) == req.Marks, "marks", "Marks can have up to 2 decimals.")
            .Rule((comment?.Length ?? 0) <= MaxComment, "comment", $"The comment can be up to {MaxComment} characters.")
            .ThrowIfInvalid();
        RequireClosed(now);

        var before = new { g.ManualMarks, g.Comment, g.Marks };
        g.ManualMarks = req.Marks;
        g.Comment = comment;
        var byPerson = g.ManualMarks is not null || g.Comment is not null;
        g.GradedBy = byPerson ? caller.UserId : null;
        g.GradedAt = byPerson ? time.UtcNow() : null;
        audit.Record(caller.UserId, "attempt.grade", "Attempt", id, before, new { g.ManualMarks, g.Comment, g.Marks }, examId: a.ExamId, branchId: a.Exam.BranchId);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return g.ToDto(await db.Users.Where(u => u.Id == g.GradedBy).Select(u => u.FullName).FirstOrDefaultAsync(), forStudent: false);
    }

    private static async Task<RegradeResult> RegradeAttemptAsync(int id, AppDbContext db, Caller caller, AuditWriter audit)
    {
        var a = await LoadAsync(db, caller, id, "You can't mark attempts on this exam.");
        RequireClosed(a);
        await QueueAsync(db, [id], () => audit.Record(caller.UserId, "attempt.regrade", "Attempt", id, examId: a.ExamId, branchId: a.Exam.BranchId));
        return new RegradeResult(1);
    }

    private static async Task<RegradeResult> RegradeExamAsync(int id, AppDbContext db, Caller caller, AuditWriter audit)
    {
        var exam = await db.Exams.AsNoTracking().SingleOrDefaultAsync(e => e.Id == id) ?? throw ApiException.NotFound("Exam");
        await caller.RequireVisibleAsync(Capability.GradeAttempts, exam, "You can't mark attempts on this exam.");
        var ids = await db.Attempts.Where(a => a.ExamId == id && (a.Status == AttemptStatus.Submitted || a.Status == AttemptStatus.AutoSubmitted))
            .Select(a => a.Id).ToListAsync();
        if (ids.Count == 0)
            throw ApiException.Conflict("Nobody has submitted this exam yet.");
        await QueueAsync(db, ids, () => audit.Record(caller.UserId, "exam.regrade", "Exam", id, after: new { Attempts = ids.Count }, examId: id, branchId: exam.BranchId));
        return new RegradeResult(ids.Count);
    }

    private static async Task QueueAsync(AppDbContext db, List<int> attemptIds, Action audit)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        foreach (var id in attemptIds) // a grading that is just being written goes first and is then cleared, so it can't undo this
            await Grades.LockAttemptAsync(db, id);
        await Grades.ClearAutoAsync(db, attemptIds);
        audit();
        await db.SaveChangesAsync();
        await tx.CommitAsync();
    }

    private static async Task<Attempt> LoadAsync(AppDbContext db, Caller caller, int id, string forbidden)
    {
        var a = await db.Attempts.Include(x => x.Exam).Include(x => x.Question).AsNoTracking().SingleOrDefaultAsync(x => x.Id == id) ?? throw ApiException.NotFound("Attempt");
        if (await caller.CanOnExamAsync(Capability.GradeAttempts, a.Exam))
            return a;
        throw a.StudentId == caller.UserId || await caller.CanOnExamAsync(Capability.ViewResults, a.Exam) ? ApiException.Forbidden(forbidden) : ApiException.NotFound("Attempt");
    }

    // An exam the caller can see but not do this to is 403; one they can't see at all is 404.
    internal static async Task RequireVisibleAsync(this Caller caller, Capability cap, Exam exam, string forbidden)
    {
        if (await caller.CanOnExamAsync(cap, exam))
            return;
        var visible = await caller.CanOnExamAsync(Capability.ViewResults, exam) || await caller.CanOnExamAsync(Capability.ManageExams, exam)
            || (await caller.StudentScopeAsync() is { } own && exam.Target.Contains(own));
        throw visible ? ApiException.Forbidden(forbidden) : ApiException.NotFound("Exam");
    }

    private static void RequireClosed(Attempt a)
    {
        if (a.Status == AttemptStatus.Voided)
            throw ApiException.Conflict("This attempt was voided, so it doesn't count.");
        if (!a.IsClosed())
            throw ApiException.Conflict("The student is still working on this attempt.");
    }
}
