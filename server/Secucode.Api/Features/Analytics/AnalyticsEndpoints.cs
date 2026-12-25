using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Grading;
using Secucode.Contracts;

namespace Secucode.Api.Features.Analytics;

public static class AnalyticsEndpoints
{
    private const int HardestShown = 8;
    private const int LongestRangeDays = 750;
    private const int HomeLookbackDays = 90;

    public static void MapAnalytics(this IEndpointRouteBuilder api)
    {
        api.MapGet("/analytics", AnalyticsAsync);
        api.MapGet("/home", HomeAsync);
    }

    private sealed record Row(int ExamId, int StudentId, int Strikes, decimal? Marks, int? Max)
    {
        public decimal? Percent => Marks is { } m && Max is > 0 ? m * 100 / Max : null;
    }

    private static async Task<AnalyticsDto> AnalyticsAsync(AppDbContext db, Caller caller, TimeProvider time, DateTime from, DateTime to, int? branchId, int? subjectId)
    {
        await caller.RequireStaffAsync();
        (from, to) = (Utc(from), Utc(to));
        new Validator().Rule(to > from && (to - from).TotalDays <= LongestRangeDays, "to", "Choose a period of up to two years.").ThrowIfInvalid();

        var now = time.UtcNow();
        var inRange = await db.Exams.AsNoTracking()
            .Where(e => e.StartsAt >= from && e.StartsAt <= to && e.StartsAt <= now && (branchId == null || e.BranchId == branchId) && (subjectId == null || e.SubjectId == subjectId))
            .ToListAsync();
        var exams = new Dictionary<int, Exam>();
        foreach (var e in inRange)
            if (await caller.CanOnExamAsync(Capability.ViewResults, e))
                exams.Add(e.Id, e);
        var ids = exams.Keys.ToList();
        // ponytail: rows are added up in memory; a term of a large college is tens of thousands of small rows
        var rows = await Counted(db.Attempts, ids)
            .Select(a => new Row(a.ExamId, a.StudentId, a.Strikes, a.Grade == null ? null : a.Grade.ManualMarks ?? a.Grade.AutoMarks, a.Grade == null ? null : a.Grade.MaxMarks))
            .ToListAsync();
        var events = await db.AttemptEvents.Where(e => Counted(db.Attempts, ids).Any(a => a.Id == e.AttemptId))
            .GroupBy(e => e.Type).Select(g => new { g.Key, Count = g.Count() }).ToListAsync();
        var branches = await db.Branches.ToDictionaryAsync(b => b.Id, b => b.Name);

        bool Passed(Row r) => Grades.Passed(r.Marks, r.Max, exams[r.ExamId].PassPercent) == true;
        decimal? PassRate(IEnumerable<Row> some) => some.Where(r => r.Percent is not null).ToList() is { Count: > 0 } marked ? Round(100m * marked.Count(Passed) / marked.Count) : null;

        var byExam = rows.ToLookup(r => r.ExamId);
        var scores = new int[10]; // 0-9, 10-19, ... 90-100
        foreach (var p in rows.Select(r => r.Percent).OfType<decimal>())
            scores[Math.Clamp((int)(p / 10), 0, 9)]++;

        return new AnalyticsDto(
            new AnalyticsTotalsDto(exams.Count, rows.Select(r => r.StudentId).Distinct().Count(), rows.Count, rows.Count(r => r.Percent is not null), Average(rows), PassRate(rows), rows.Sum(r => r.Strikes)),
            Weeks(exams.Values, byExam),
            exams.Values.GroupBy(e => e.BranchId).Select(g =>
            {
                var its = g.SelectMany(e => byExam[e.Id]).ToList();
                return new DepartmentStatsDto(g.Key, branches[g.Key], g.Count(), its.Count, Average(its), PassRate(its));
            }).OrderBy(d => d.Name).ToList(),
            scores,
            events.OrderByDescending(e => e.Count).ThenBy(e => e.Key).Select(e => new EventCountDto(e.Key, e.Count)).ToList(),
            exams.Values.Select(e => (Exam: e, Marked: byExam[e.Id].Where(r => r.Percent is not null).ToList())).Where(x => x.Marked.Count > 0)
                .Select(x => new ExamStatsDto(x.Exam.Id, x.Exam.Title, x.Exam.StartsAt, x.Marked.Count, Average(x.Marked)!.Value, PassRate(x.Marked)!.Value))
                .OrderBy(x => x.AveragePercent).ThenBy(x => x.ExamId).Take(HardestShown).ToList());
    }

    private static List<WeekStatsDto> Weeks(IReadOnlyCollection<Exam> exams, ILookup<int, Row> byExam)
    {
        if (exams.Count == 0)
            return [];
        static DateOnly Monday(DateTime d) => DateOnly.FromDateTime(d).AddDays(-(((int)d.DayOfWeek + 6) % 7));
        var byWeek = exams.ToLookup(e => Monday(e.StartsAt));
        DateOnly first = byWeek.Min(g => g.Key), last = byWeek.Max(g => g.Key);
        var weeks = new List<WeekStatsDto>();
        for (var week = first; week <= last; week = week.AddDays(7))
        {
            var rows = byWeek[week].SelectMany(e => byExam[e.Id]).ToList();
            weeks.Add(new WeekStatsDto(week, byWeek[week].Count(), rows.Count, Average(rows), rows.Sum(r => r.Strikes)));
        }
        return weeks;
    }

    private static async Task<HomeDto> HomeAsync(AppDbContext db, Caller caller, TimeProvider time)
    {
        await caller.RequireStaffAsync();
        var now = time.UtcNow();
        DateTime oldest = now.AddDays(-HomeLookbackDays), week = now.AddDays(7);
        var exams = await db.Exams.AsNoTracking().Where(e => e.EndsAt > oldest && e.StartsAt < week).OrderBy(e => e.StartsAt).ToListAsync();
        var rooms = await db.Rooms.ToDictionaryAsync(r => r.Id, r => r.Name);
        var ids = exams.Select(e => e.Id).ToList();
        var counts = (await db.Attempts.Where(a => ids.Contains(a.ExamId) && a.Status != AttemptStatus.Voided).GroupBy(a => a.ExamId).Select(g => new
        {
            g.Key,
            Writing = g.Count(a => a.Status == AttemptStatus.InProgress),
            NeedALook = g.Count(a => a.Status == AttemptStatus.InProgress && a.Strikes > 0),
            Closed = g.Count(a => a.Status != AttemptStatus.InProgress),
            // Marked by the grader and still without marks: a question without tests, so a person has to look.
            Waiting = g.Count(a => a.Status != AttemptStatus.InProgress && a.Grade != null && a.Grade.AutoGradedAt != null && (a.Grade.ManualMarks ?? a.Grade.AutoMarks) == null),
            Marked = g.Count(a => a.Status != AttemptStatus.InProgress && a.Grade != null && (a.Grade.ManualMarks ?? a.Grade.AutoMarks) != null),
        }).ToListAsync()).ToDictionary(x => x.Key);

        var home = (Live: new List<LiveExamDto>(), Next: new List<HomeExamDto>(), ToMark: new List<HomeTaskDto>(), ToPublish: new List<HomeTaskDto>());
        foreach (var e in exams)
        {
            var c = counts.GetValueOrDefault(e.Id);
            var room = e.RoomId is int r ? rooms.GetValueOrDefault(r) : null;
            if (e.IsActive && e.EndsAt > now && (await caller.CanOnExamAsync(Capability.ViewResults, e) || await caller.CanOnExamAsync(Capability.ManageExams, e)))
            {
                if (e.StartsAt <= now)
                    home.Live.Add(new LiveExamDto(e.Id, e.Title, e.EndsAt, e.BranchId, e.ClassId, e.BatchId, room, c?.Writing ?? 0, c?.Closed ?? 0, c?.NeedALook ?? 0));
                else
                    home.Next.Add(new HomeExamDto(e.Id, e.Title, e.StartsAt, e.EndsAt, e.BranchId, e.ClassId, e.BatchId, room, await caller.CanOnExamAsync(Capability.ManageExams, e)));
            }
            if (c is null)
                continue;
            if (c.Waiting > 0 && await caller.CanOnExamAsync(Capability.GradeAttempts, e))
                home.ToMark.Add(new HomeTaskDto(e.Id, e.Title, e.EndsAt, c.Waiting));
            if (e.EndsAt <= now && e.ResultsPublishedAt is null && c.Writing == 0 && c.Closed > 0 && c.Marked == c.Closed && await caller.CanOnExamAsync(Capability.PublishResults, e))
                home.ToPublish.Add(new HomeTaskDto(e.Id, e.Title, e.EndsAt, c.Closed));
        }
        return new HomeDto(home.Live, home.Next, home.ToMark, home.ToPublish);
    }

    // Finished attempts that count: a reset one is voided, so there is at most one per student and exam.
    private static IQueryable<Attempt> Counted(IQueryable<Attempt> attempts, List<int> examIds) =>
        attempts.Where(a => examIds.Contains(a.ExamId) && (a.Status == AttemptStatus.Submitted || a.Status == AttemptStatus.AutoSubmitted));

    private static decimal? Average(IEnumerable<Row> rows) => rows.Average(r => r.Percent) is { } p ? Round(p) : null;

    private static decimal Round(decimal d) => Math.Round(d, 1, MidpointRounding.AwayFromZero);

    private static DateTime Utc(DateTime d) => d.Kind == DateTimeKind.Local ? d.ToUniversalTime() : DateTime.SpecifyKind(d, DateTimeKind.Utc);
}
