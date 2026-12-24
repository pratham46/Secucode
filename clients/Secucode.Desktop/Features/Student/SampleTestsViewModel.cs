using Secucode.Contracts;
using Secucode.Desktop.Api;
using Secucode.Desktop.Theme;

namespace Secucode.Desktop.Features.Student;

// The question's sample tests, and checking the code on screen against them. A check only reads: nothing is saved or
// queued, and an answer that comes after the exam ended is dropped.
public sealed class SampleTestsViewModel(ApiClient api, ExamSession session)
{
    public List<SampleRow> Samples { get; private set; } = [];
    public bool HasSamples => Samples.Count > 0;
    public bool Busy { get; private set; }
    public InfoSeverity Severity { get; private set; }
    public string Message { get; private set; } = "";
    public List<SampleResultRow> Results { get; private set; } = [];

    public void Show(IReadOnlyList<TestCaseDto>? samples) =>
        Samples = (samples ?? []).Select((s, i) => new SampleRow(samples!.Count > 1 ? $"Sample {i + 1}" : "Sample", s)).ToList();

    public async Task CheckAsync(string language, string code)
    {
        if (Busy || !HasSamples || session.Ended) return;
        Busy = true;
        Results = [];
        (Severity, Message) = (InfoSeverity.Info, "Running the sample tests…");
        try
        {
            var results = await api.RunSamplesAsync(session.Attempt.Id, new RunSamplesRequest(language, code));
            if (session.Ended) return;
            Results = results.Select((r, i) => new SampleResultRow(i + 1, r)).ToList();
            var passed = results.Count(r => r.Passed);
            (Severity, Message) = (passed == results.Count ? InfoSeverity.Success : InfoSeverity.Warning,
                $"{passed} of {results.Count} sample {(results.Count == 1 ? "test" : "tests")} passed");
        }
        catch (ApiError error)
        {
            if (session.Ended) return;
            (Severity, Message) = (InfoSeverity.Error,
                error.IsNetwork ? "No answer from the server. Checking samples needs a connection. Your code is safe on this PC; try again in a moment."
                : error.Status == 429 ? "Too many runs. Wait a moment and try again."
                : error.Display);
        }
        finally
        {
            Busy = false;
        }
    }
}

public sealed record LabelledText(string Label, string Text)
{
    // Line ends at the end don't count when outputs are compared, so they are not shown as blank lines.
    public static LabelledText Of(string label, string? text) => new(label, (text ?? "").TrimEnd('\r', '\n'));
}

public sealed record SampleRow(string Name, TestCaseDto Test)
{
    public IReadOnlyList<LabelledText> Texts => [LabelledText.Of("Input", Test.Input), LabelledText.Of("Output", Test.Expected)];
}

public sealed record SampleResultRow(int Number, TestResultDto Result)
{
    public string Name => $"Sample {Number}";
    public bool Passed => Result.Passed;
    public string Duration => $"{Result.DurationMs} ms";

    public string Outcome =>
        Passed ? "Passed" : Result.TimedOut ? "Failed: too slow" : Result.Error is not null ? "Failed: error" : "Failed: wrong output";

    // Why it failed. "Got" is left out only when the program printed nothing and the error says why.
    public IReadOnlyList<LabelledText> Texts
    {
        get
        {
            if (Passed) return [];
            List<LabelledText> texts = [LabelledText.Of("Input", Result.Input), LabelledText.Of("Expected", Result.Expected)];
            if (!string.IsNullOrEmpty(Result.Actual) || (Result.Error is null && !Result.TimedOut)) texts.Add(LabelledText.Of("Got", Result.Actual));
            if (Result.Error is { } error) texts.Add(LabelledText.Of("Error", error));
            if (Result.TimedOut) texts.Add(new("Error", "Stopped: it ran longer than 5 seconds"));
            return texts;
        }
    }
}
