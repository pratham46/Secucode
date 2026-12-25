using Secucode.Api.Auth;
using Secucode.Api.Data.Entities;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;
using static System.Net.HttpStatusCode;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class AnalyticsTests(ApiFixture api)
{
    private readonly World _world = new(api);

    private string Range(double fromDays = -60, double toDays = 1) =>
        $"from={_world.Now.AddDays(fromDays):yyyy-MM-ddTHH:mm:ssZ}&to={_world.Now.AddDays(toDays):yyyy-MM-ddTHH:mm:ssZ}";

    // A finished exam with one attempt per mark (out of 10; null = not marked).
    private async Task<Exam> FinishedAsync(int author, Section s, double daysAgo, decimal?[] marks, Action<Exam>? configure = null, int strikes = 0)
    {
        var exam = await _world.ExamAsync(author, s.Batch, startsIn: TimeSpan.FromDays(-daysAgo), configure: configure);
        foreach (var m in marks)
        {
            var student = await _world.UserAsync(RoleNames.Student, s.Batch);
            var a = await _world.AttemptAsync(exam.Id, student.Id, AttemptStatus.Submitted);
            await _world.WithDb(async db =>
            {
                db.Grades.Add(new Grade { AttemptId = a.Id, MaxMarks = 10, AutoMarks = m, AutoGradedAt = _world.Now });
                (await db.Attempts.FindAsync(a.Id))!.Strikes = strikes;
                if (strikes > 0) db.AttemptEvents.Add(new AttemptEvent { AttemptId = a.Id, Type = AttemptEventType.TabHidden, OccurredAt = _world.Now });
                await db.SaveChangesAsync();
            });
        }
        return exam;
    }

    [Fact]
    public async Task Numbers_add_up_and_stay_inside_the_readers_department()
    {
        Section s = await _world.SectionAsync(), other = await _world.SectionAsync();
        var hod = await _world.UserAsync(RoleNames.Hod, s.Department);
        var hard = await FinishedAsync(hod.Id, s, 20, [2, 4, null]);
        await FinishedAsync(hod.Id, s, 3, [10, 9], e => e.PassPercent = 95, strikes: 2);
        await FinishedAsync(hod.Id, other, 3, [0, 0]);
        var voided = await _world.UserAsync(RoleNames.Student, s.Batch);
        await _world.AttemptAsync(hard.Id, voided.Id, AttemptStatus.Voided);
        await _world.ExamAsync(hod.Id, s.Batch, startsIn: TimeSpan.FromDays(400)); // not started: not in the numbers

        // The head of the department created the other department's exam too, so read as a colleague.
        var reader = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        var a = await (await reader.GetAsync($"/api/analytics?{Range()}")).ReadAsync<AnalyticsDto>();

        Assert.Equal(new AnalyticsTotalsDto(2, 5, 5, 4, 62.5m, 50m, 4), a.Totals); // (20+40+100+90)/4; 40 and 100 pass
        Assert.Equal([s.BranchId], a.Departments.Select(d => d.BranchId));
        Assert.Equal([0, 0, 1, 0, 1, 0, 0, 0, 0, 2], a.Scores);
        Assert.Equal([new EventCountDto(AttemptEventType.TabHidden, 2)], a.Events);
        Assert.Equal([(hard.Id, 30m, 50m), (a.Hardest[1].ExamId, 95m, 50m)], a.Hardest.Select(h => (h.ExamId, h.AveragePercent, h.PassRate)));
        Assert.All(a.Weeks, w => Assert.Equal(DayOfWeek.Monday, w.WeekStart.DayOfWeek));
        Assert.Equal((a.Weeks[^1].WeekStart.DayNumber - a.Weeks[0].WeekStart.DayNumber) / 7 + 1, a.Weeks.Count); // weeks without exams are there too
        Assert.Equal((5, 4), (a.Weeks.Sum(w => w.Attempts), a.Weeks.Sum(w => w.Strikes)));
        Assert.Contains(a.Weeks, w => w is { Exams: 0, AveragePercent: null });
    }

    [Fact]
    public async Task Filters_and_empty_periods_work()
    {
        var s = await _world.SectionAsync();
        var hod = await _world.UserAsync(RoleNames.Hod, s.Department);
        var subject = await _world.WithDb(async db => { var x = new Subject { Name = World.Unique("Sub") }; db.Add(x); await db.SaveChangesAsync(); return x.Id; });
        await FinishedAsync(hod.Id, s, 10, [5], e => e.SubjectId = subject);
        await FinishedAsync(hod.Id, s, 10, [5]);
        var c = await _world.LoginAsync(hod);
        async Task<AnalyticsDto> Get(string q) => await (await c.GetAsync($"/api/analytics?{q}")).ReadAsync<AnalyticsDto>();

        Assert.Equal(1, (await Get($"{Range()}&subjectId={subject}")).Totals.Exams);
        Assert.Equal(0, (await Get($"{Range()}&branchId={s.BranchId + 100_000}")).Totals.Exams);
        var empty = await Get(Range(-5));
        Assert.Equal((0, null, null), (empty.Totals.Exams, empty.Totals.AveragePercent, empty.Totals.PassRate));
        Assert.Empty(empty.Weeks);
        Assert.Equal(["to"], await (await c.GetAsync($"/api/analytics?{Range(1, -1)}")).ValidationFieldsAsync());

        var student = await _world.LoginAsync(await _world.UserAsync(RoleNames.Student, s.Batch));
        await (await student.GetAsync($"/api/analytics?{Range()}")).ExpectProblemAsync(Forbidden);
        await (await student.GetAsync("/api/home")).ExpectProblemAsync(Forbidden);
    }

    [Fact]
    public async Task Home_shows_what_is_on_and_what_waits_for_this_person()
    {
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var live = await _world.ExamAsync(author.Id, s.Batch);
        var strikes = await _world.AttemptAsync(live.Id, (await _world.UserAsync(RoleNames.Student, s.Batch)).Id);
        await _world.WithDb(async db => { (await db.Attempts.FindAsync(strikes.Id))!.Strikes = 1; await db.SaveChangesAsync(); });
        await _world.AttemptAsync(live.Id, (await _world.UserAsync(RoleNames.Student, s.Batch)).Id, AttemptStatus.Submitted);
        var next = await _world.ExamAsync(author.Id, s.Batch, startsIn: TimeSpan.FromDays(2));
        await _world.ExamAsync(author.Id, s.Batch, startsIn: TimeSpan.FromDays(2), configure: e => e.IsActive = false);
        await _world.ExamAsync(author.Id, s.Batch, startsIn: TimeSpan.FromDays(20));
        var toMark = await FinishedAsync(author.Id, s, 2, [5, null, null]);
        var toPublish = await FinishedAsync(author.Id, s, 2, [5, 7]);
        await FinishedAsync(author.Id, s, 2, [5], e => e.ResultsPublishedAt = _world.Now);

        async Task<HomeDto> Home(TestUser u) => await (await (await _world.LoginAsync(u)).GetAsync("/api/home")).ReadAsync<HomeDto>();
        var mine = await Home(author);
        var l = Assert.Single(mine.Live);
        Assert.Equal((live.Id, 1, 1, 1), (l.Id, l.Writing, l.Finished, l.NeedALook));
        Assert.Equal([next.Id], mine.Next.Select(e => e.Id));
        Assert.Equal([(toMark.Id, 2)], mine.ToMark.Select(t => (t.ExamId, t.Count)));
        Assert.Equal([(toPublish.Id, 2)], mine.ToPublish.Select(t => (t.ExamId, t.Count)));

        var colleague = await Home(await _world.UserAsync(RoleNames.Faculty, s.Department)); // faculty reach only their own exams
        Assert.Empty(colleague.Live.Concat<object>(colleague.Next).Concat(colleague.ToMark).Concat(colleague.ToPublish));
    }
}
