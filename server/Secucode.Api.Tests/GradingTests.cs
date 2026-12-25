using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Secucode.Api.Auth;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Grading;
using Secucode.Api.Features.Runner;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

// Needs `python` on PATH. The hosted loop is off in tests (Grading:Enabled=false); tests run single passes.
[Collection(ApiCollection.Name)]
public sealed class GradingTests(ApiFixture api)
{
    private const string Echo = "print(input())";
    private readonly World _world = new(api);
    private GradingService Grader => api.Factory.Services.GetRequiredService<GradingService>();
    private Task PassAsync() => Grader.GradePendingAsync(CancellationToken.None);

    private sealed record Setup(Section Section, TestUser Author, TestUser Student, Exam Exam, Attempt Attempt);

    private async Task<Setup> SetupAsync(string code = Echo, string? language = "Python", AttemptStatus status = AttemptStatus.Submitted, int marks = 10, params TestCaseDto[] tests)
    {
        await _world.SetSwitchesAsync(true);
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var student = await _world.UserAsync(RoleNames.Student, s.Batch);
        var exam = await _world.ExamAsync(author.Id, s.Batch, questions: 1, configure: e => (e.Questions[0].Marks, e.Questions[0].TestCases) = (marks, [.. tests]));
        return new Setup(s, author, student, exam, await AttemptAsync(exam, student, code, language, status));
    }

    private async Task<Attempt> AttemptAsync(Exam exam, TestUser student, string code, string? language = "Python", AttemptStatus status = AttemptStatus.Submitted)
    {
        var a = await _world.AttemptAsync(exam.Id, student.Id, status);
        await _world.WithDb(db => db.Attempts.Where(x => x.Id == a.Id).ExecuteUpdateAsync(x => x.SetProperty(y => y.Code, code).SetProperty(y => y.Language, language)));
        return a;
    }

    private Task<Grade?> GradeAsync(int attemptId) => _world.WithDb(db => db.Grades.AsNoTracking().SingleOrDefaultAsync(g => g.AttemptId == attemptId));

    [Fact]
    public async Task Marks_follow_the_weight_of_the_tests_that_passed()
    {
        // Echoes its input: passes the tests worth 1 of 3.
        var x = await SetupAsync(marks: 10, tests: [new("a", "a", IsSample: true), new("b", "x", Weight: 2)]);

        await PassAsync();

        var g = (await GradeAsync(x.Attempt.Id))!;
        Assert.Equal((3.33m, null, 3.33m, 10), (g.AutoMarks, g.ManualMarks, g.Marks, g.MaxMarks));
        Assert.Equal([true, false], g.Results.Select(r => r.Passed));
        Assert.NotNull(g.AutoGradedAt);
    }

    [Fact]
    public async Task Only_closed_attempts_are_graded()
    {
        var running = await SetupAsync(status: AttemptStatus.InProgress, tests: new TestCaseDto("a", "a"));
        var voided = await SetupAsync(status: AttemptStatus.Voided, tests: new TestCaseDto("a", "a"));
        var auto = await SetupAsync(status: AttemptStatus.AutoSubmitted, tests: new TestCaseDto("a", "a"));

        await PassAsync();

        Assert.Null(await GradeAsync(running.Attempt.Id));
        Assert.Null(await GradeAsync(voided.Attempt.Id));
        Assert.Equal(10m, (await GradeAsync(auto.Attempt.Id))!.Marks);
    }

    [Theory]
    [InlineData(Echo, "Python", false)] // no tests
    [InlineData(Echo, "Cobol", true)]   // nothing here can run it
    public async Task What_cannot_be_tested_waits_for_a_person(string code, string language, bool hasTests)
    {
        var x = await SetupAsync(code, language, tests: hasTests ? [new TestCaseDto("a", "a")] : []);
        await PassAsync();
        var g = (await GradeAsync(x.Attempt.Id))!;
        Assert.Equal((null, true, 0), (g.AutoMarks, g.AutoGradedAt is not null, g.Results.Count));
    }

    [Fact]
    public async Task Nothing_submitted_is_zero_even_when_no_language_was_ever_saved()
    {
        var x = await SetupAsync(" \n", null, tests: [new TestCaseDto("a", "a", IsSample: true), new TestCaseDto("b", "b")]);
        await PassAsync();
        var g = (await GradeAsync(x.Attempt.Id))!;
        Assert.Equal(0m, g.AutoMarks);
        Assert.Equal([(true, false), (false, false)], g.Results.Select(r => (r.IsSample, r.Passed)));
    }

    [Fact]
    public async Task Cut_off_output_with_a_split_emoji_can_still_be_stored()
    {
        var x = await SetupAsync("import sys\nsys.stdout.reconfigure(encoding='utf-8')\nprint('a' * 1999 + '\\U0001F600' * 5)", tests: new TestCaseDto("", "a"));
        await PassAsync();
        Assert.Equal(0m, (await GradeAsync(x.Attempt.Id))!.AutoMarks);
    }

    [Fact]
    public async Task A_broken_runner_leaves_the_attempt_pending_and_does_not_hold_up_the_others()
    {
        var stuck = await SetupAsync(tests: new TestCaseDto("a", "a"));
        var fine = await SetupAsync("console.log(require('fs').readFileSync(0, 'utf8'))", "JavaScript", tests: new TestCaseDto("a", "a"));
        var options = new RunnerOptions();
        options.Languages["Python"].Run = "no-such-interpreter main.py";
        var runner = Options.Create(options);
        var grader = new GradingService(api.Factory.Services.GetRequiredService<IServiceScopeFactory>(), new TestRunner(new LocalCodeRunner(runner), runner), runner,
            api.Time, Options.Create(new GradingOptions()), NullLogger<GradingService>.Instance);

        await grader.GradePendingAsync(CancellationToken.None);
        Assert.Null(await GradeAsync(stuck.Attempt.Id));
        Assert.Equal(10m, (await GradeAsync(fine.Attempt.Id))!.Marks);

        options.Languages["Python"].Run = "python main.py";
        api.Time.Advance(TimeSpan.FromMinutes(5));
        await grader.GradePendingAsync(CancellationToken.None);
        Assert.Equal(10m, (await GradeAsync(stuck.Attempt.Id))!.Marks);
    }

    // The program says it has started and waits to be told to go on, so the test can act in the middle of the grading.
    private async Task WhileGradingAsync(Func<Setup, Task> act, Func<Setup, Task> check)
    {
        var dir = Directory.CreateTempSubdirectory("secucode_test_").FullName.Replace('\\', '/');
        var x = await SetupAsync($"import os, time\nopen('{dir}/started', 'w').close()\nwhile not os.path.exists('{dir}/go'): time.sleep(0.02)\nprint('a')", tests: new TestCaseDto("", "a"));
        var pass = PassAsync();
        while (!File.Exists($"{dir}/started") && !pass.IsCompleted)
            await Task.Delay(20);
        await act(x);
        await File.WriteAllTextAsync($"{dir}/go", "");
        await pass;
        await check(x);
        Directory.Delete(dir, recursive: true);
    }

    [Fact]
    public Task A_result_for_an_attempt_reopened_meanwhile_is_dropped() => WhileGradingAsync(
        async x => await (await (await _world.LoginAsync(x.Author)).PostJsonAsync($"/api/attempts/{x.Attempt.Id}/reopen", new ReopenAttemptRequest("Power cut", 10))).ExpectAsync(HttpStatusCode.OK),
        async x => Assert.Null(await GradeAsync(x.Attempt.Id)));

    [Fact]
    public Task A_result_for_an_attempt_reset_meanwhile_is_dropped() => WhileGradingAsync(
        async x => await (await (await _world.LoginAsync(x.Author)).PostJsonAsync($"/api/attempts/{x.Attempt.Id}/reset", new ResetAttemptRequest("Power cut", null))).ExpectAsync(HttpStatusCode.OK),
        async x => Assert.Null(await GradeAsync(x.Attempt.Id)));

    [Fact]
    public Task Code_submitted_again_meanwhile_gets_its_own_marks() => WhileGradingAsync(
        async x =>
        {
            await (await (await _world.LoginAsync(x.Author)).PostJsonAsync($"/api/attempts/{x.Attempt.Id}/reopen", new ReopenAttemptRequest("Power cut", 10))).ExpectAsync(HttpStatusCode.OK);
            api.Time.Advance(TimeSpan.FromSeconds(1));
            await (await (await _world.LoginAsync(x.Student)).PostJsonAsync($"/api/attempts/{x.Attempt.Id}/submit", new SubmitRequest("print('wrong')", "Python", null))).ExpectAsync(HttpStatusCode.OK);
        },
        async x =>
        {
            Assert.Null(await GradeAsync(x.Attempt.Id));
            await PassAsync();
            Assert.Equal(0m, (await GradeAsync(x.Attempt.Id))!.Marks);
        });

    [Fact]
    public Task Tests_edited_meanwhile_are_the_ones_that_count() => WhileGradingAsync(
        x => _world.WithDb(async db =>
        {
            (await db.Questions.SingleAsync(q => q.ExamId == x.Exam.Id)).TestCases = [new("", "b")];
            await db.SaveChangesAsync();
        }),
        async x =>
        {
            Assert.Null(await GradeAsync(x.Attempt.Id));
            await PassAsync();
            Assert.Equal(0m, (await GradeAsync(x.Attempt.Id))!.Marks);
        });

    [Fact]
    public Task Marks_given_by_hand_meanwhile_are_kept() => WhileGradingAsync(
        async x => await (await (await _world.LoginAsync(x.Author)).PutJsonAsync($"/api/attempts/{x.Attempt.Id}/grade", new GradeRequest(4, "Half right"))).ExpectAsync(HttpStatusCode.OK),
        async x =>
        {
            var g = (await GradeAsync(x.Attempt.Id))!;
            Assert.Equal((10m, 4m, 4m, "Half right"), (g.AutoMarks, g.ManualMarks, g.Marks, g.Comment));
        });

    [Fact]
    public async Task Manual_marks_win_and_survive_a_regrade_with_the_current_tests()
    {
        var x = await SetupAsync(marks: 10, tests: new TestCaseDto("a", "a"));
        await PassAsync();
        var author = await _world.LoginAsync(x.Author);

        var graded = await (await author.PutJsonAsync($"/api/attempts/{x.Attempt.Id}/grade", new GradeRequest(6.5m, "  Good, but see me  "))).ReadAsync<GradeDto>();
        Assert.Equal((10m, 6.5m, 6.5m, "Good, but see me", "Faculty Tester"), (graded.AutoMarks, graded.ManualMarks, graded.Marks, graded.Comment, graded.GradedByName));
        var audit = await _world.LastAuditAsync();
        Assert.Equal(("attempt.grade", x.Attempt.Id.ToString(), (int?)x.Exam.Id, (int?)x.Author.Id), (audit.Action, audit.EntityId, audit.ExamId, audit.ActorUserId));

        await _world.WithDb(async db =>
        {
            var q = await db.Questions.SingleAsync(q => q.ExamId == x.Exam.Id);
            (q.TestCases, q.Marks) = ([new("a", "a"), new("b", "x")], 20);
            await db.SaveChangesAsync();
        });
        Assert.Equal(1, (await (await author.PostAsync($"/api/attempts/{x.Attempt.Id}/regrade", null)).ReadAsync<RegradeResult>()).Queued);
        Assert.Equal("attempt.regrade", (await _world.LastAuditAsync()).Action);
        var waiting = (await GradeAsync(x.Attempt.Id))!;
        Assert.Equal((null, 6.5m, null, 0), (waiting.AutoMarks, waiting.Marks, waiting.AutoGradedAt, waiting.Results.Count));

        await PassAsync();
        var g = (await GradeAsync(x.Attempt.Id))!;
        Assert.Equal((10m, 6.5m, 20, "Good, but see me"), (g.AutoMarks, g.ManualMarks, g.MaxMarks, g.Comment));

        // The question is worth less now, but 6.5 of 20 can't become 6.5 of 5.
        await _world.WithDb(db => db.Questions.Where(q => q.ExamId == x.Exam.Id).ExecuteUpdateAsync(q => q.SetProperty(z => z.Marks, 5)));
        await (await author.PostAsync($"/api/attempts/{x.Attempt.Id}/regrade", null)).ExpectAsync(HttpStatusCode.OK);
        await PassAsync();
        g = (await GradeAsync(x.Attempt.Id))!;
        Assert.Equal((10m, 6.5m, 20), (g.AutoMarks, g.ManualMarks, g.MaxMarks));

        var cleared = await (await author.PutJsonAsync($"/api/attempts/{x.Attempt.Id}/grade", new GradeRequest(null, null))).ReadAsync<GradeDto>();
        Assert.Equal((10m, null, null, null), (cleared.Marks, cleared.ManualMarks, cleared.Comment, cleared.GradedByName));
    }

    [Fact]
    public async Task Marks_can_be_given_before_the_grader_has_run()
    {
        var x = await SetupAsync(marks: 5, tests: new TestCaseDto("a", "a"));
        var author = await _world.LoginAsync(x.Author);
        var g = await (await author.PutJsonAsync($"/api/attempts/{x.Attempt.Id}/grade", new GradeRequest(5, null))).ReadAsync<GradeDto>();
        Assert.Equal((5m, 5, null), (g.Marks, g.MaxMarks, g.AutoGradedAt));
    }

    [Fact]
    public async Task Bad_marks_and_attempts_that_are_not_closed_are_refused()
    {
        var x = await SetupAsync(marks: 10);
        var author = await _world.LoginAsync(x.Author);
        async Task Refused(string field, GradeRequest r) =>
            Assert.Equal([field], await (await author.PutJsonAsync($"/api/attempts/{x.Attempt.Id}/grade", r)).ValidationFieldsAsync());
        await Refused("marks", new GradeRequest(-0.5m, null));
        await Refused("marks", new GradeRequest(10.01m, null));
        await Refused("marks", new GradeRequest(3.333m, null));
        await Refused("comment", new GradeRequest(1, new string('x', 2001)));

        var running = await SetupAsync(status: AttemptStatus.InProgress);
        author = await _world.LoginAsync(running.Author);
        await (await author.PutJsonAsync($"/api/attempts/{running.Attempt.Id}/grade", new GradeRequest(1, null))).ExpectProblemAsync(HttpStatusCode.Conflict);
        await (await author.PostAsync($"/api/attempts/{running.Attempt.Id}/regrade", null)).ExpectProblemAsync(HttpStatusCode.Conflict);
        await (await author.PostAsync($"/api/exams/{running.Exam.Id}/regrade", null)).ExpectProblemAsync(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Only_people_who_may_grade_the_exam_can_grade_it()
    {
        var x = await SetupAsync();
        var stranger = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, (await _world.SectionAsync()).Department));
        var coordinator = await _world.LoginAsync(await _world.UserAsync(RoleNames.ClassCoordinator, x.Section.Year)); // sees results, doesn't mark
        var student = await _world.LoginAsync(x.Student);
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, x.Section.Department));

        async Task Expect(HttpClient c, HttpStatusCode code)
        {
            await (await c.PutJsonAsync($"/api/attempts/{x.Attempt.Id}/grade", new GradeRequest(1, null))).ExpectAsync(code);
            await (await c.PostAsync($"/api/attempts/{x.Attempt.Id}/regrade", null)).ExpectAsync(code);
            await (await c.PostAsync($"/api/exams/{x.Exam.Id}/regrade", null)).ExpectAsync(code);
        }
        await Expect(stranger, HttpStatusCode.NotFound);
        await Expect(coordinator, HttpStatusCode.Forbidden);
        await Expect(student, HttpStatusCode.Forbidden);
        await Expect(hod, HttpStatusCode.OK);
        Assert.Equal(("exam.regrade", (int?)x.Exam.Id), ((await _world.LastAuditAsync()).Action, (await _world.LastAuditAsync()).ExamId));
    }

    [Fact]
    public async Task Sample_runs_use_only_the_sample_tests_and_never_mention_the_others()
    {
        var x = await SetupAsync(status: AttemptStatus.InProgress, tests: [new("shown", "shown", IsSample: true), new("SECRET-IN", "SECRET-OUT", Weight: 7)]);
        var student = await _world.LoginAsync(x.Student);

        var res = await student.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/run-samples", new RunSamplesRequest("Python", Echo));
        var raw = await res.Content.ReadAsStringAsync();
        Assert.True(Assert.Single(await res.ReadAsync<List<TestResultDto>>()).Passed);
        Assert.DoesNotContain("SECRET", raw);
        Assert.Equal(Echo, (await _world.ReloadAttemptAsync(x.Attempt.Id)).Code); // running is not saving

        Assert.Equal(["language"], await (await student.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/run-samples", new RunSamplesRequest("Cobol", Echo))).ValidationFieldsAsync());
        Assert.Equal(["code"], await (await student.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/run-samples", new RunSamplesRequest("Python", new string('x', 70_000)))).ValidationFieldsAsync());
        await (await (await _world.LoginAsync(x.Author)).PostJsonAsync($"/api/attempts/{x.Attempt.Id}/run-samples", new RunSamplesRequest("Python", Echo))).ExpectProblemAsync(HttpStatusCode.NotFound);

        await _world.WithDb(db => db.Attempts.Where(a => a.Id == x.Attempt.Id).ExecuteUpdateAsync(a => a.SetProperty(y => y.Status, AttemptStatus.Submitted)));
        await (await student.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/run-samples", new RunSamplesRequest("Python", Echo))).ExpectProblemAsync(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Sample_runs_share_the_limit_on_running_code()
    {
        var x = await SetupAsync(status: AttemptStatus.InProgress);
        var student = await _world.LoginAsync(x.Student);
        for (var i = 0; i < 10; i++)
            Assert.Empty(await (await student.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/run-samples", new RunSamplesRequest("Python", Echo))).ReadAsync<List<TestResultDto>>());
        await (await student.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/run-samples", new RunSamplesRequest("Python", Echo))).ExpectAsync(HttpStatusCode.TooManyRequests);
    }

    [Fact]
    public async Task Students_see_marks_only_after_publishing_and_never_what_a_hidden_test_was()
    {
        var x = await SetupAsync("s = input()\nprint(s + '-ACTUAL')\nraise SystemExit('BOOM-' + s)", tests: [new("open", "open", IsSample: true), new("SECRET-IN", "SECRET-OUT")]);
        await PassAsync();
        var student = await _world.LoginAsync(x.Student);
        var url = $"/api/attempts/{x.Attempt.Id}";

        var before = await student.GetStringAsync(url);
        Assert.Null(JsonSerializer.Deserialize<AttemptDetailDto>(before, Json.Options)!.Grade);
        Assert.DoesNotContain("SECRET", before);

        await _world.WithDb(db => db.Exams.Where(e => e.Id == x.Exam.Id).ExecuteUpdateAsync(e => e.SetProperty(y => y.ResultsPublishedAt, _world.Now)));
        var after = await student.GetStringAsync(url);
        Assert.Equal(2, JsonSerializer.Deserialize<AttemptDetailDto>(after, Json.Options)!.Grade!.Results.Count);
        Assert.Contains("open-ACTUAL", after);
        Assert.DoesNotContain("SECRET", after);
        Assert.Contains("SECRET-OUT", await (await _world.LoginAsync(x.Author)).GetStringAsync(url));
    }

    [Fact]
    public async Task A_reopened_attempt_shows_no_old_marks_even_when_results_are_out()
    {
        var x = await SetupAsync(tests: new TestCaseDto("a", "a"));
        await PassAsync();
        var (author, student) = (await _world.LoginAsync(x.Author), await _world.LoginAsync(x.Student));
        await _world.WithDb(db => db.Exams.Where(e => e.Id == x.Exam.Id).ExecuteUpdateAsync(e => e.SetProperty(y => y.ResultsPublishedAt, _world.Now)));
        async Task<GradeDto?> Seen() => (await (await student.GetAsync($"/api/attempts/{x.Attempt.Id}")).ReadAsync<AttemptDetailDto>()).Grade;
        Assert.Equal(10m, (await Seen())!.Marks);

        await (await author.PutJsonAsync($"/api/attempts/{x.Attempt.Id}/grade", new GradeRequest(null, "Well done"))).ExpectAsync(HttpStatusCode.OK);
        await (await author.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/reopen", new ReopenAttemptRequest("Power cut", 10))).ExpectAsync(HttpStatusCode.OK);
        Assert.Null(await Seen());
        await (await student.PostJsonAsync($"/api/attempts/{x.Attempt.Id}/submit", new SubmitRequest("print('no')", "Python", null))).ExpectAsync(HttpStatusCode.OK);
        var waiting = (await Seen())!;
        Assert.Equal((null, null, 0, "Well done"), (waiting.Marks, waiting.AutoGradedAt, waiting.Results.Count, waiting.Comment));

        await PassAsync();
        Assert.Equal((0m, "Well done"), ((await Seen())!.Marks, (await Seen())!.Comment));
    }
}
