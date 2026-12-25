using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Secucode.Api.Data;
using Secucode.Api.Features.Runner;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class DemoCollegeTests(ApiFixture api)
{
    // Needs `python` and `node` on PATH.
    [Fact]
    public async Task Every_demo_answer_prints_what_the_demo_says()
    {
        var o = new RunnerOptions();
        var runner = new TestRunner(new LocalCodeRunner(Options.Create(o)), Options.Create(o));
        foreach (var p in DemoCollege.Problems)
        {
            Assert.Equal(p.Tests.Length, p.AlmostPrints.Length);
            await Check(p.Language, p.Right, [.. p.Tests.Select(t => t.Expected)]);
            await Check(p.Language, p.Almost, p.AlmostPrints);
            await Check("Python", DemoCollege.Echo, [.. p.Tests.Select(t => t.Input)]);
            Assert.Contains(DemoCollege.Results(p, p.AlmostPrints), r => !r.Passed);

            async Task Check(string language, string code, string?[] prints)
            {
                var really = await runner.RunAsync(language, code, p.Tests, CancellationToken.None);
                Assert.Equal(DemoCollege.Results(p, prints).Select(r => (p.Title, r.Passed, r.Actual!.TrimEnd(), r.Error is null)),
                    really.Select(r => (p.Title, r.Passed, r.Actual!.TrimEnd(), r.Error is null)));
            }
        }
    }

    [Fact]
    public async Task The_demo_term_is_complete_and_consistent()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseMySql(api.ConnectionString("demo_" + Guid.NewGuid().ToString("N")[..8]), DatabaseSetup.ServerVersion).Options;
        await using var db = new AppDbContext(options);
        try
        {
            await db.Database.MigrateAsync();
            await Seeder.EnsureReferenceDataAsync(db, api.Time);
            await Seeder.SeedDemoAsync(db, api.Time);
            await DemoCollege.AddAsync(db, api.Time);
            db.ChangeTracker.Clear();
            var now = api.Time.GetUtcNow().UtcDateTime;

            Assert.Equal(DemoCollege.Students + 2, await db.Users.CountAsync(u => u.Assignments.Any(a => a.Role.IsStudent)));
            var exams = await db.Exams.Include(e => e.Questions).OrderBy(e => e.StartsAt).ToListAsync();
            var attempts = await db.Attempts.Include(a => a.Grade).Include(a => a.Events).ToListAsync();
            Assert.Equal(DemoCollege.PastExams + 1, exams.Count(e => e.EndsAt < now));
            Assert.Equal(1, exams.Count(e => e.StartsAt <= now && e.EndsAt > now));
            Assert.Equal(3, exams.Count(e => e.StartsAt > now));
            Assert.Equal(exams.Select(e => e.Id), exams.Where(e => e.Questions.Count > 0).Select(e => e.Id));
            Assert.All(exams.Where(e => e.Title != "Sample Coding Test"), e => Assert.InRange(e.StartsAt.AddHours(5.5).Hour, 9, 16)); // working hours in India
            // Nobody, no room and no invigilator is in two places at once.
            Assert.All(exams, a => Assert.DoesNotContain(exams, b => a.Id < b.Id && a.StartsAt < b.EndsAt && b.StartsAt < a.EndsAt
                && (a.RoomId == b.RoomId || a.InvigilatorId == b.InvigilatorId || (a.BranchId == b.BranchId && a.ClassId == b.ClassId))));

            Assert.InRange(attempts.Count, 350, 550);
            Assert.All(attempts, a =>
            {
                Assert.Equal(a.Events.Count, a.Strikes);
                Assert.True(a.StartedAt <= now && (a.SubmittedAt is null || (a.SubmittedAt <= a.DeadlineAt && a.SubmittedAt <= now)));
                Assert.Equal(a.Status == AttemptStatus.InProgress, a.Grade is null);
                Assert.True(a.Grade?.Marks is null || (a.Grade.Marks >= 0 && a.Grade.Marks <= a.Grade.MaxMarks));
            });
            Assert.Equal(12, attempts.Count(a => a.Grade is { Marks: null })); // waiting for a person
            var share = attempts.Where(a => a.Grade?.Marks is not null).Average(a => a.Grade!.Marks!.Value / a.Grade.MaxMarks);
            Assert.InRange(share, 0.5m, 0.8m);
        }
        finally
        {
            await db.Database.EnsureDeletedAsync();
        }
    }
}
