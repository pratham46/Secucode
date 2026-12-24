using System.Net;
using System.Net.Http.Json;
using Secucode.Contracts;
using Secucode.Desktop.Api;
using Secucode.Desktop.Features.Student;
using Secucode.Desktop.Outbox;
using Secucode.Desktop.Theme;

namespace Secucode.Desktop.Tests;

public sealed class SampleTestsViewModelTests : IAsyncLifetime
{
    private static readonly DateTime Now = new(2026, 12, 24, 10, 0, 0, DateTimeKind.Utc);
    private static readonly TestCaseDto[] TwoSamples = [new("1 2", "3", IsSample: true), new("", "0", IsSample: true)];
    private readonly string _root = Directory.CreateTempSubdirectory("secucode_samples_").FullName;
    private readonly Server _server = new();
    private AttemptOutbox _outbox = null!;
    private ExamSession _session = null!;
    private SampleTestsViewModel _vm = null!;

    public Task InitializeAsync()
    {
        _outbox = new AttemptOutbox(_root, 3, new FakeSender());
        _session = new ExamSession(new AttemptDto(3, 1, 2, 1, "Add two numbers", AttemptStatus.InProgress, ClientKind.Desktop, Now,
            Now.AddMinutes(30), null, "Python", "", 0, null, Now, null), _outbox, () => Now);
        _vm = new SampleTestsViewModel(new ApiClient(new HttpClient(_server) { BaseAddress = new Uri("http://exam.test") }), _session);
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        await _outbox.DisposeAsync();
        Directory.Delete(_root, recursive: true);
    }

    // The network, answered by hand, so a test decides when and how the server replies.
    private sealed class Server : HttpMessageHandler
    {
        public TaskCompletionSource<HttpResponseMessage> Answer { get; private set; } = new();
        public List<string> Requests { get; } = [];

        public void Results(params TestResultDto[] results) =>
            Answer.SetResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(results, options: Json.Options) });

        public void Refuse(int status, string title, string detail) =>
            Answer.SetResult(new HttpResponseMessage((HttpStatusCode)status) { Content = JsonContent.Create(new { title, detail }) });

        public void Next() => Answer = new();

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Requests.Add($"{request.Method} {request.RequestUri!.AbsolutePath} {await request.Content!.ReadAsStringAsync(ct)}");
            return await Answer.Task;
        }
    }

    private static TestResultDto Pass() => new(true, 1, true, "1 2", "3", "3\n", null, false, 40);
    private static TestResultDto Fail(string actual = "", string? error = null, bool timedOut = false) =>
        new(true, 1, false, "1 2", "3", actual, error, timedOut, 41);

    [Fact]
    public async Task Without_samples_there_is_nothing_to_check()
    {
        Assert.False(_vm.HasSamples);
        _vm.Show(null); // an older server sends none
        _vm.Show([]);
        Assert.False(_vm.HasSamples);

        await _vm.CheckAsync("Python", "x");

        Assert.Empty(_server.Requests);
    }

    [Fact]
    public void Samples_show_their_input_and_expected_output()
    {
        _vm.Show([TwoSamples[0]]);
        Assert.Equal("Sample", Assert.Single(_vm.Samples).Name);

        _vm.Show(TwoSamples);

        Assert.True(_vm.HasSamples);
        Assert.Equal(["Sample 1", "Sample 2"], _vm.Samples.Select(s => s.Name));
        Assert.Equal([new LabelledText("Input", "1 2"), new LabelledText("Output", "3")], _vm.Samples[0].Texts);
    }

    [Fact]
    public async Task One_check_runs_at_a_time_and_a_second_press_does_nothing()
    {
        _vm.Show(TwoSamples);

        var first = _vm.CheckAsync("Python", "print(3)");
        Assert.True(_vm.Busy);
        Assert.Equal((InfoSeverity.Info, "Running the sample tests…"), (_vm.Severity, _vm.Message));
        await _vm.CheckAsync("Python", "print(4)");
        Assert.True(_vm.Busy);
        _server.Results(Pass(), Fail("4\n"));
        await first;

        Assert.False(_vm.Busy);
        Assert.Equal("POST /api/attempts/3/run-samples {\"language\":\"Python\",\"code\":\"print(3)\"}", Assert.Single(_server.Requests));
        Assert.Equal((InfoSeverity.Warning, "1 of 2 sample tests passed"), (_vm.Severity, _vm.Message));
    }

    [Fact]
    public async Task Every_result_says_in_words_what_happened_and_a_failed_one_shows_why()
    {
        _vm.Show(TwoSamples);
        _server.Results(Pass(), Fail("4\n"), Fail(error: "NameError"), Fail("3\n", timedOut: true), Fail());

        await _vm.CheckAsync("Python", "x");

        LabelledText input = new("Input", "1 2"), expected = new("Expected", "3");
        Assert.Equal(["Passed", "Failed: wrong output", "Failed: error", "Failed: too slow", "Failed: wrong output"], _vm.Results.Select(r => r.Outcome));
        Assert.Empty(_vm.Results[0].Texts);
        Assert.Equal([input, expected, new("Got", "4\n")], _vm.Results[1].Texts);
        Assert.Equal([input, expected, new("Error", "NameError")], _vm.Results[2].Texts);
        Assert.Equal([input, expected, new("Got", "3\n"), new("Error", "Stopped: it ran longer than 5 seconds")], _vm.Results[3].Texts);
        Assert.Equal([input, expected, new("Got", "")], _vm.Results[4].Texts); // printed nothing
    }

    [Theory]
    [InlineData(1, "1 of 1 sample test passed")]
    [InlineData(2, "2 of 2 sample tests passed")]
    public async Task All_passed_is_a_success(int count, string message)
    {
        _vm.Show(TwoSamples);
        _server.Results(Enumerable.Repeat(Pass(), count).ToArray());

        await _vm.CheckAsync("Python", "x");

        Assert.Equal((InfoSeverity.Success, message), (_vm.Severity, _vm.Message));
    }

    [Fact]
    public async Task An_answer_after_the_exam_ended_is_ignored()
    {
        _vm.Show(TwoSamples);
        var check = _vm.CheckAsync("Python", "x");
        _session.Submit("x", "Python", "Done", null, null);
        _server.Results(Pass(), Pass());

        await check;

        Assert.Empty(_vm.Results);
        Assert.NotEqual(InfoSeverity.Success, _vm.Severity);
        await _vm.CheckAsync("Python", "x"); // and nothing new starts
        Assert.Single(_server.Requests);
    }

    [Fact]
    public async Task A_refusal_after_the_exam_ended_is_ignored_too()
    {
        _vm.Show(TwoSamples);
        var check = _vm.CheckAsync("Python", "x");
        _session.Abandon("Signed out");
        _server.Refuse(409, "Conflict", "This attempt is closed.");

        await check;

        Assert.NotEqual(InfoSeverity.Error, _vm.Severity);
    }

    [Theory]
    [InlineData(400, "Code is required and must be under 64 KB.", "Code is required and must be under 64 KB.")]
    [InlineData(409, "Time is up for this attempt.", "Time is up for this attempt.")]
    [InlineData(429, "Slow down.", "Too many runs. Wait a moment and try again.")]
    [InlineData(503, "'node' is not installed on the server.", "'node' is not installed on the server.")]
    public async Task A_refusal_is_explained_and_the_next_check_works(int status, string detail, string shown)
    {
        _vm.Show(TwoSamples);
        _server.Refuse(status, "Refused", detail);
        await _vm.CheckAsync("Python", "x");
        Assert.Equal((InfoSeverity.Error, shown), (_vm.Severity, _vm.Message));
        Assert.Empty(_vm.Results);
        Assert.False(_vm.Busy);

        _server.Next();
        _server.Results(Pass(), Pass());
        await _vm.CheckAsync("Python", "x");
        Assert.Equal(InfoSeverity.Success, _vm.Severity);
    }

    [Fact]
    public async Task Offline_says_a_connection_is_needed_and_drops_the_old_results()
    {
        _vm.Show(TwoSamples);
        _server.Results(Pass(), Pass());
        await _vm.CheckAsync("Python", "x");
        _server.Next();
        _server.Answer.SetException(new HttpRequestException("refused"));

        await _vm.CheckAsync("Python", "y");

        Assert.Equal(InfoSeverity.Error, _vm.Severity);
        Assert.Contains("needs a connection", _vm.Message);
        Assert.Empty(_vm.Results); // they were about other code
        Assert.False(_vm.Busy);
    }
}
