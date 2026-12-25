using System.Collections.Concurrent;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Runner;
using Secucode.Contracts;

namespace Secucode.Api.Features.Grading;

public sealed class GradingOptions
{
    public bool Enabled { get; set; } = true;
    public int IntervalSeconds { get; set; } = 10;
}

// Marks closed attempts against their question's test cases. Which ones are waiting is read from the database, so a restart loses nothing.
public sealed class GradingService(IServiceScopeFactory scopes, TestRunner tests, IOptions<RunnerOptions> runner, TimeProvider time,
    IOptions<GradingOptions> options, ILogger<GradingService> log) : BackgroundService
{
    private static readonly TimeSpan MaxDelay = TimeSpan.FromMinutes(2);

    // Attempts whose grading failed wait longer after each failure. In memory: after a restart they are simply tried again.
    private readonly ConcurrentDictionary<int, (TimeSpan Delay, DateTime RetryAt)> _failed = new();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.Enabled)
            return;
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(options.Value.IntervalSeconds), time);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await GradePendingAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogError(ex, "Looking for attempts to grade failed; will retry on the next tick.");
            }
        }
    }

    // One pass over everything that is waiting.
    // ponytail: one attempt at a time (its tests run three at once); grade a few side by side if a big exam ever takes too long.
    public async Task GradePendingAsync(CancellationToken ct)
    {
        foreach (var id in await PendingAsync(ct))
        {
            if (_failed.TryGetValue(id, out var f) && time.UtcNow() < f.RetryAt)
                continue;
            try
            {
                await GradeAsync(id, ct);
                _failed.TryRemove(id, out _);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                // The runner is down or this attempt is trouble: it stays pending (never a zero) and the others go on.
                var delay = f.Delay == default ? TimeSpan.FromSeconds(options.Value.IntervalSeconds) : f.Delay * 2;
                delay = delay < MaxDelay ? delay : MaxDelay;
                _failed[id] = (delay, time.UtcNow() + delay);
                log.LogWarning(ex, "Grading attempt {AttemptId} failed; it will be tried again in {Delay}.", id, delay);
            }
        }
    }

    private async Task<List<int>> PendingAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Attempts
            .Where(a => (a.Status == AttemptStatus.Submitted || a.Status == AttemptStatus.AutoSubmitted)
                && (a.Grade == null || a.Grade.AutoGradedAt == null || a.Grade.AutoGradedAt < a.SubmittedAt))
            .OrderBy(a => a.SubmittedAt).Select(a => a.Id).ToListAsync(ct);
    }

    private async Task GradeAsync(int id, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var a = await db.Attempts.AsNoTracking().Include(x => x.Question).SingleAsync(x => x.Id == id, ct);
        var q = a.Question;
        var results = await RunAsync(a.Language, a.Code, q.TestCases, ct);
        ct.ThrowIfCancellationRequested(); // a run cut short by a shutdown looks like a timeout

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var now = await Grades.LockAttemptAsync(db, id, ct);
        if (!now.IsClosed() || now.SubmittedAt != a.SubmittedAt)
            return; // reopened, reset or submitted again while the tests ran: this result is for old code
        var current = await db.Questions.AsNoTracking().SingleAsync(x => x.Id == q.Id, ct);
        if (current.Marks != q.Marks || !current.TestCases.SequenceEqual(q.TestCases))
            return; // edited while the tests ran: the next pass uses the new tests

        var g = await Grades.GetOrAddAsync(db, id, ct);
        if (!(g.ManualMarks > q.Marks)) // marks given by hand out of a higher maximum keep it: 18 of 20 must not become 18 of 10
            g.MaxMarks = q.Marks;
        g.AutoMarks = results.Count == 0 ? null : Grades.Marks(g.MaxMarks, results);
        g.Results = results;
        g.AutoGradedAt = time.UtcNow();
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    // Empty = nothing to go by, so a person has to give the marks: no tests, or code this server can't run at all.
    private async Task<List<TestResultDto>> RunAsync(string? language, string code, List<TestCaseDto> cases, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(code)) // nothing submitted (then there may be no language either): every test fails
            return cases.Select(t => new TestResultDto(t.IsSample, t.Weight, false, t.Input, t.Expected, "", null, false, 0)).ToList();
        var o = runner.Value;
        if (language is null || !o.Languages.ContainsKey(language) || Encoding.UTF8.GetByteCount(code) > o.MaxCodeBytes)
            return [];
        return await tests.RunAsync(language, code, cases, ct);
    }
}
