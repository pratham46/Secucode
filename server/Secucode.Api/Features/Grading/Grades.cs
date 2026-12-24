using Microsoft.EntityFrameworkCore;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Contracts;

namespace Secucode.Api.Features.Grading;

// What the grader, the marking endpoints and corrections share about grade rows.
public static class Grades
{
    public static bool IsClosed(this Attempt a) => a.Status is AttemptStatus.Submitted or AttemptStatus.AutoSubmitted;

    // From the exact numbers, not a rounded percentage, so everyone sees the same outcome.
    public static bool? Passed(decimal? marks, int? max, int passPercent) => marks is { } m && max is > 0 ? 100 * m >= passPercent * max : null;

    public static decimal Marks(int max, IReadOnlyList<TestResultDto> results) =>
        Math.Round((decimal)max * results.Where(r => r.Passed).Sum(r => r.Weight) / results.Sum(r => r.Weight), 2, MidpointRounding.AwayFromZero);

    // Whoever writes a grade takes the attempt's row first (inside a transaction), so marks can't land on an attempt that is being
    // reopened, reset or graded at the same moment. FOR UPDATE reads the latest committed row.
    public static async Task<Attempt> LockAttemptAsync(AppDbContext db, int id, CancellationToken ct = default) =>
        (await db.Attempts.FromSql($"SELECT * FROM attempts WHERE Id = {id} FOR UPDATE").AsNoTracking().ToListAsync(ct)).Single();

    public static async Task<Grade> GetOrAddAsync(AppDbContext db, int attemptId, CancellationToken ct = default)
    {
        if (await db.Grades.SingleOrDefaultAsync(g => g.AttemptId == attemptId, ct) is { } existing)
            return existing;
        var added = new Grade { AttemptId = attemptId };
        db.Grades.Add(added);
        return added;
    }

    // Forgets the automatic marks, so nobody sees stale ones, and with that queues the attempts for the grader. What a person entered stays.
    public static Task ClearAutoAsync(AppDbContext db, IReadOnlyCollection<int> attemptIds) =>
        db.Grades.Where(g => attemptIds.Contains(g.AttemptId)).ExecuteUpdateAsync(s => s
            .SetProperty(g => g.AutoMarks, (decimal?)null)
            .SetProperty(g => g.AutoGradedAt, (DateTime?)null)
            .SetProperty(g => g.Results, new List<TestResultDto>()));
}
