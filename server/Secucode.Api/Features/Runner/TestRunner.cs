using Microsoft.Extensions.Options;
using Secucode.Api.Common;
using Secucode.Contracts;

namespace Secucode.Api.Features.Runner;

// Runs code against test cases: sample runs, trying a bank question, and grading.
// Throws when the runner itself is down, so an outage never looks like a wrong answer.
public sealed class TestRunner(ICodeRunner runner, IOptions<RunnerOptions> options)
{
    private const int MaxKept = 2000; // characters of each text kept in a result
    private const int AtOnce = 3;

    public async Task<List<TestResultDto>> RunAsync(string language, string code, IReadOnlyList<TestCaseDto> tests, CancellationToken ct)
    {
        if (!options.Value.Languages.ContainsKey(language))
            throw new ApiException(400, $"{language} is not a supported language.");
        var results = new TestResultDto[tests.Count];
        // ponytail: compiled languages compile once per test; compile once and reuse if that ever gets slow.
        await Parallel.ForEachAsync(Enumerable.Range(0, tests.Count), new ParallelOptions { MaxDegreeOfParallelism = AtOnce, CancellationToken = ct }, async (i, token) =>
        {
            var t = tests[i];
            var r = await runner.RunAsync(new RunRequest(language, code, t.Input), token);
            results[i] = new TestResultDto(t.IsSample, t.Weight, !r.TimedOut && r.ExitCode == 0 && SameOutput(t.Expected, r.Stdout),
                Short(t.Input), Short(t.Expected), Short(r.Stdout), r.Stderr.Length == 0 ? null : Short(r.Stderr), r.TimedOut, r.DurationMs);
        });
        return [.. results];
    }

    // Spaces at the end of a line and blank lines at the end don't count.
    public static bool SameOutput(string expected, string actual) => Normalize(expected) == Normalize(actual);

    private static string Normalize(string s) => string.Join('\n', s.Split('\n').Select(line => line.TrimEnd())).TrimEnd('\n');

    private static string Short(string s) => s.Length <= MaxKept ? s : s[..MaxKept] + "…";
}
