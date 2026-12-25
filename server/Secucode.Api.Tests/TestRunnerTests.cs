using Microsoft.Extensions.Options;
using Secucode.Api.Common;
using Secucode.Api.Features.Runner;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

// Needs `python` on PATH. No database.
public sealed class TestRunnerTests
{
    private static TestRunner Runner(Action<RunnerOptions>? configure = null)
    {
        var o = new RunnerOptions();
        configure?.Invoke(o);
        return new(new LocalCodeRunner(Options.Create(o)), Options.Create(o));
    }

    [Theory]
    [InlineData("5\n6", "5  \r\n6\n\n", true)]
    [InlineData("5", "5", true)]
    [InlineData("5", " 5", false)]
    [InlineData("5\n\n6", "5\n6", false)]
    [InlineData("Yes", "yes", false)]
    public void Only_trailing_space_is_forgiven(string expected, string actual, bool same) =>
        Assert.Equal(same, TestRunner.SameOutput(expected, actual));

    private sealed class CountingRunner : ICodeRunner
    {
        private int _now;
        public int Most;
        public async Task<RunResult> RunAsync(RunRequest request, CancellationToken ct)
        {
            Most = Math.Max(Most, Interlocked.Increment(ref _now));
            await Task.Delay(20, ct);
            Interlocked.Decrement(ref _now);
            return request.Code == "boom" ? throw new InvalidOperationException() : new RunResult("", "", 0, false, 0);
        }
    }

    [Fact]
    public async Task Runs_wait_for_a_place_and_give_it_back_even_after_a_failure()
    {
        var inner = new CountingRunner();
        var queued = new QueuedCodeRunner(inner, 1);
        await Assert.ThrowsAsync<InvalidOperationException>(() => queued.RunAsync(new RunRequest("Python", "boom", null), default));
        await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => queued.RunAsync(new RunRequest("Python", "", null), default))).WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(1, inner.Most);
    }

    [Fact]
    public async Task Each_test_gets_its_own_result_in_order()
    {
        var results = await Runner().RunAsync("Python", "n = int(input())\nprint(n * 2 if n < 3 else 1 // 0)",
            [new("1", "2", IsSample: true), new("2", "5", Weight: 3), new("3", "6")], default);

        Assert.Equal([true, false, false], results.Select(r => r.Passed));
        Assert.Equal((true, 1, "1", "2"), (results[0].IsSample, results[0].Weight, results[0].Input, results[0].Expected));
        Assert.Equal("4", results[1].Actual!.Trim());
        Assert.Contains("ZeroDivisionError", results[2].Error);
    }

    [Fact]
    public async Task Right_output_from_a_crashed_program_is_still_a_failure()
    {
        var results = await Runner().RunAsync("Python", "print(1)\nraise SystemExit(-1)", [new("", "1")], default);
        Assert.False(results[0].Passed);
    }

    [Fact]
    public async Task A_missing_interpreter_throws_instead_of_failing_the_student()
    {
        var runner = Runner(o => o.Languages["Python"].Run = "no-such-interpreter main.py");
        var e = await Assert.ThrowsAsync<ApiException>(() => runner.RunAsync("Python", "print(1)", [new("", "1")], default));
        Assert.Equal(503, e.Status);
    }
}
