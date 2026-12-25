using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Data;
using Secucode.Api.Features.Grading;
using Secucode.Contracts;

namespace Secucode.Api.Features.Students;

public static class StudentEndpoints
{
    public static void MapStudents(this IEndpointRouteBuilder api) => api.MapGet("/me/results", ResultsAsync);

    private static async Task<List<StudentResultDto>> ResultsAsync(AppDbContext db, Caller caller)
    {
        var rows = await db.Attempts.AsNoTracking()
            .Where(a => a.StudentId == caller.UserId && (a.Status == AttemptStatus.Submitted || a.Status == AttemptStatus.AutoSubmitted))
            .Select(a => new
            {
                a.Id, a.ExamId, a.AttemptNumber, a.SubmittedAt, a.StartedAt, a.Exam.Title, a.Exam.PassPercent, Published = a.Exam.ResultsPublishedAt != null,
                Subject = db.Subjects.Where(s => s.Id == a.Exam.SubjectId).Select(s => s.Name).FirstOrDefault(),
                Auto = a.Grade == null ? null : a.Grade.AutoMarks, Manual = a.Grade == null ? null : a.Grade.ManualMarks, Max = a.Grade == null ? (int?)null : a.Grade.MaxMarks,
            }).ToListAsync();

        // Only the newest attempt at an exam counts (an earlier one was voided and is not in this list).
        return rows.GroupBy(r => r.ExamId).Select(g => g.MaxBy(r => r.AttemptNumber)!)
            .Select(r =>
            {
                var marks = r.Published ? r.Manual ?? r.Auto : null;
                var max = r.Published ? r.Max : null;
                return new StudentResultDto(r.Id, r.ExamId, r.Title, r.Subject, r.SubmittedAt ?? r.StartedAt, r.Published, marks, max, r.PassPercent,
                    Grades.Passed(marks, max, r.PassPercent));
            })
            .OrderByDescending(r => r.TakenAt).ToList();
    }
}
