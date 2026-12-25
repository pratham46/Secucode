using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Notifications;
using Secucode.Contracts;

namespace Secucode.Api.Features.Grading;

public static class ResultsEndpoints
{
    public static void MapResults(this IEndpointRouteBuilder api)
    {
        var g = api.MapGroup("/exams/{id:int}");
        g.MapGet("/results", GetAsync);
        g.MapPost("/results/publish", PublishAsync);
        g.MapPost("/results/unpublish", UnpublishAsync);
        g.MapGet("/similarity", SimilarityAsync);
    }

    private static async Task<ExamResultsDto> GetAsync(int id, AppDbContext db, Caller caller, Notifier notifier)
    {
        var exam = await db.Exams.AsNoTracking().SingleOrDefaultAsync(e => e.Id == id) ?? throw ApiException.NotFound("Exam");
        await caller.RequireVisibleAsync(Capability.ViewResults, exam, "You can't view results for this exam.");
        return await ResultsAsync(db, notifier, exam);
    }

    private static async Task<IResult> PublishAsync(int id, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time, Notifier notifier)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var exam = await LockExamAsync(db, id);
        await caller.RequireVisibleAsync(Capability.PublishResults, exam, "You can't publish results for this exam.");
        if (exam.ResultsPublishedAt is not null)
            throw ApiException.Conflict("These results are already published.");
        var r = await ResultsAsync(db, notifier, exam);
        if (r.InProgress + r.Pending > 0)
            throw ApiException.Conflict(string.Join(" and ", new[]
            {
                r.InProgress == 0 ? null : r.InProgress == 1 ? "1 attempt is still in progress" : $"{r.InProgress} attempts are still in progress",
                r.Pending == 0 ? null : r.Pending == 1 ? "1 attempt has no marks yet" : $"{r.Pending} attempts have no marks yet",
            }.OfType<string>()) + ".");
        // Published marks show as soon as an attempt is graded, so nobody may still be about to write.
        if (exam.IsActive && time.UtcNow() < exam.EndsAt && r.Students > r.Appeared)
            throw ApiException.Conflict($"{(r.Students - r.Appeared == 1 ? "1 student" : $"{r.Students - r.Appeared} students")} can still start this exam. Publish the results after it ends, or deactivate the exam first.");

        exam.ResultsPublishedAt = time.UtcNow();
        exam.ResultsPublishedBy = caller.UserId;
        audit.Record(caller.UserId, "exam.publish_results", "Exam", id, after: new { exam.ResultsPublishedAt, r.Appeared, r.Passed, r.Average }, examId: id, branchId: exam.BranchId);
        foreach (var row in r.Rows.Where(row => row.AttemptId is not null)) // each student gets a link to their own result; absentees have none
            notifier.Add([row.StudentId], NotificationKind.ResultsPublished, $"Results are out: {exam.Title}", "See your marks and how your code did in each test.", $"/results/{row.AttemptId}");
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        await notifier.PushAsync();
        return Results.NoContent();
    }

    private static async Task<IResult> UnpublishAsync(int id, AppDbContext db, Caller caller, AuditWriter audit)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var exam = await LockExamAsync(db, id);
        await caller.RequireVisibleAsync(Capability.PublishResults, exam, "You can't unpublish results for this exam.");
        if (exam.ResultsPublishedAt is null)
            throw ApiException.Conflict("These results aren't published.");
        audit.Record(caller.UserId, "exam.unpublish_results", "Exam", id, before: new { exam.ResultsPublishedAt }, examId: id, branchId: exam.BranchId);
        exam.ResultsPublishedAt = null;
        exam.ResultsPublishedBy = null;
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.NoContent();
    }

    private static async Task<SimilarityDto> SimilarityAsync(int id, AppDbContext db, Caller caller)
    {
        var exam = await db.Exams.AsNoTracking().SingleOrDefaultAsync(e => e.Id == id) ?? throw ApiException.NotFound("Exam");
        await caller.RequireVisibleAsync(Capability.ViewResults, exam, "You can't view results for this exam.");
        var attempts = (await db.Attempts.Where(a => a.ExamId == id && (a.Status == AttemptStatus.Submitted || a.Status == AttemptStatus.AutoSubmitted))
                .Select(a => new { a.QuestionId, a.QuestionText, Language = a.Language ?? "", a.Code, Who = new SimilarAttemptDto(a.Id, a.Student.FullName, a.Student.Username) })
                .ToListAsync())
            .Where(a => !string.IsNullOrWhiteSpace(a.Code)).ToList();

        var (pairs, tooShort) = (new List<SimilarPairDto>(), 0);
        foreach (var group in attempts.GroupBy(a => (a.QuestionId, a.Language)).Select(g => g.ToList()))
        {
            var found = Similarity.Compare(group.Select(a => a.Code).ToList(), group[0].Language, group[0].QuestionText);
            pairs.AddRange(found.Pairs.Select(p => new SimilarPairDto(p.Percent, group[p.A].QuestionText, group[p.A].Language, group[p.A].Who, group[p.B].Who)));
            tooShort += found.TooShort;
        }
        return new SimilarityDto(attempts.Count - tooShort, tooShort, pairs.OrderByDescending(p => p.Percent).ToList());
    }

    // The exam's audience as it is today, plus anyone who took it and has since moved on.
    // ponytail: for an old exam, students who joined the batch later show as absent; ask for the batch as of the exam's date if that matters.
    private static async Task<ExamResultsDto> ResultsAsync(AppDbContext db, Notifier notifier, Exam exam)
    {
        var latest = (await db.Attempts.Where(a => a.ExamId == exam.Id && a.Status != AttemptStatus.Voided)
                .Select(a => new
                {
                    a.Id, a.StudentId, a.AttemptNumber, a.Status, a.SubmittedAt, a.Strikes,
                    Auto = a.Grade!.AutoMarks, Manual = a.Grade.ManualMarks, Max = (int?)a.Grade.MaxMarks, GradedAt = a.Grade.AutoGradedAt,
                }).ToListAsync())
            .GroupBy(a => a.StudentId).ToDictionary(g => g.Key, g => g.MaxBy(a => a.AttemptNumber)!);
        var ids = (await notifier.StudentsInAsync(exam.Target)).Union(latest.Keys).ToList();
        var students = await db.Users.Where(u => ids.Contains(u.Id)).OrderBy(u => u.FullName).ThenBy(u => u.Username)
            .Select(u => new { u.Id, u.FullName, u.Username }).ToListAsync();

        var rows = students.Select(s =>
        {
            if (!latest.TryGetValue(s.Id, out var a))
                return new ResultRowDto(s.Id, s.FullName, s.Username, null, ResultStatus.Absent, null, null, null, null, null, false, false, 0);
            var closed = a.Status != AttemptStatus.InProgress; // a reopened attempt can still hold marks given by hand; they count once it closes
            var marks = closed ? a.Manual ?? a.Auto : null;
            decimal? percent = marks is null ? null : Math.Round(100 * marks.Value / a.Max!.Value, 2, MidpointRounding.AwayFromZero);
            var status = a.Status switch { AttemptStatus.InProgress => ResultStatus.InProgress, AttemptStatus.Submitted => ResultStatus.Submitted, _ => ResultStatus.AutoSubmitted };
            return new ResultRowDto(s.Id, s.FullName, s.Username, a.Id, status, a.SubmittedAt, marks, a.Max, percent, Grades.Passed(marks, a.Max, exam.PassPercent),
                closed && a.Manual is not null, closed && marks is null && a.GradedAt is not null, a.Strikes);
        }).ToList();

        var percents = rows.Where(r => r.Percent is not null).Select(r => r.Percent!.Value).ToList();
        var inProgress = rows.Count(r => r.Status == ResultStatus.InProgress);
        return new ExamResultsDto(exam.Id, exam.Title, exam.EndsAt, exam.PassPercent, exam.ResultsPublishedAt,
            await db.Users.Where(u => u.Id == exam.ResultsPublishedBy).Select(u => u.FullName).FirstOrDefaultAsync(),
            rows.Count, latest.Count, inProgress, percents.Count, latest.Count - inProgress - percents.Count, rows.Count(r => r.Passed == true),
            percents.Count == 0 ? null : Math.Round(percents.Average(), 2, MidpointRounding.AwayFromZero),
            percents.Count == 0 ? null : percents.Max(), percents.Count == 0 ? null : percents.Min(), rows);
    }

    // Two people pressing Publish at once: the second waits here, then sees it is done, so students are told once.
    private static async Task<Exam> LockExamAsync(AppDbContext db, int id) =>
        (await db.Exams.FromSql($"SELECT * FROM exams WHERE Id = {id} FOR UPDATE").ToListAsync()).SingleOrDefault() ?? throw ApiException.NotFound("Exam");
}
