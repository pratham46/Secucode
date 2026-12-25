using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Secucode.Api.Auth;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Grading;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class ResultsTests(ApiFixture api)
{
    private readonly World _world = new(api);

    private sealed record Setup(Section Section, TestUser Author, HttpClient Client, Exam Exam);

    private async Task<Setup> SetupAsync(int marks = 10, Action<Exam>? configure = null)
    {
        await _world.SetSwitchesAsync(true);
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var exam = await _world.ExamAsync(author.Id, s.Batch, questions: 1, configure: e => { e.Questions[0].Marks = marks; configure?.Invoke(e); });
        return new Setup(s, author, await _world.LoginAsync(author), exam);
    }

    // A student of the exam's batch, with an attempt marked by the grader unless marks is null.
    private async Task<(TestUser Student, Attempt Attempt)> TookItAsync(Setup x, decimal? marks, AttemptStatus status = AttemptStatus.Submitted, int max = 10, decimal? manual = null)
    {
        var student = await _world.UserAsync(RoleNames.Student, x.Section.Batch);
        var a = await _world.AttemptAsync(x.Exam.Id, student.Id, status);
        if (marks is not null || manual is not null)
            await GradeAsync(a.Id, marks, max, manual);
        return (student, a);
    }

    private Task GradeAsync(int attemptId, decimal? auto, int max = 10, decimal? manual = null) => _world.WithDb(async db =>
    {
        db.Grades.Add(new Grade { AttemptId = attemptId, MaxMarks = max, AutoMarks = auto, ManualMarks = manual, AutoGradedAt = _world.Now });
        await db.SaveChangesAsync();
    });

    private static async Task<ExamResultsDto> ResultsAsync(Setup x) => await (await x.Client.GetAsync($"/api/exams/{x.Exam.Id}/results")).ReadAsync<ExamResultsDto>();
    private static Task<HttpResponseMessage> PublishAsync(Setup x) => x.Client.PostAsync($"/api/exams/{x.Exam.Id}/results/publish", null);
    private Task<List<Notification>> NotificationsAsync(int userId) => _world.WithDb(db => db.Notifications.AsNoTracking().Where(n => n.UserId == userId).ToListAsync());

    [Fact]
    public async Task There_is_one_row_per_student_with_marks_and_a_verdict()
    {
        var x = await SetupAsync(configure: e => e.PassPercent = 40);
        var (pass, passAttempt) = await TookItAsync(x, 4);
        var (fail, _) = await TookItAsync(x, 3.99m);
        var (raised, _) = await TookItAsync(x, 1, manual: 18, max: 20);
        var (byHand, _) = await TookItAsync(x, null);
        await GradeAsync((await _world.WithDb(db => db.Attempts.SingleAsync(a => a.StudentId == byHand.Id))).Id, null);
        var (waiting, _) = await TookItAsync(x, null);
        var (working, _) = await TookItAsync(x, null, AttemptStatus.InProgress);
        var absent = await _world.UserAsync(RoleNames.Student, x.Section.Batch);
        await _world.UserAsync(RoleNames.Student, (await _world.SectionAsync()).Batch); // not in this exam

        var r = await ResultsAsync(x);

        ResultRowDto Row(TestUser u) => Assert.Single(r.Rows, row => row.StudentId == u.Id);
        Assert.Equal(7, r.Rows.Count);
        Assert.Equal((passAttempt.Id, ResultStatus.Submitted, 4m, 10, 40m, true, false), (Row(pass).AttemptId, Row(pass).Status, Row(pass).Marks, Row(pass).MaxMarks, Row(pass).Percent, Row(pass).Passed, Row(pass).Overridden));
        Assert.Equal((39.9m, false), (Row(fail).Percent, Row(fail).Passed));
        Assert.Equal((18m, 90m, true, true), (Row(raised).Marks, Row(raised).Percent, Row(raised).Passed, Row(raised).Overridden));
        Assert.Equal((null, null, true), (Row(byHand).Marks, Row(byHand).Passed, Row(byHand).NeedsMarking));
        Assert.Equal((null, null, false), (Row(waiting).Marks, Row(waiting).Passed, Row(waiting).NeedsMarking));
        Assert.Equal((ResultStatus.InProgress, null), (Row(working).Status, Row(working).Marks));
        Assert.Equal((ResultStatus.Absent, null, null), (Row(absent).Status, Row(absent).AttemptId, Row(absent).Passed));
        Assert.Equal((7, 6, 1, 3, 2, 2), (r.Students, r.Appeared, r.InProgress, r.Graded, r.Pending, r.Passed));
        Assert.Equal((56.63m, 90m, 39.9m), (r.Average, r.Highest, r.Lowest));
    }

    [Fact]
    public async Task Only_the_latest_attempt_that_was_not_voided_counts()
    {
        var x = await SetupAsync();
        var (retook, first) = await TookItAsync(x, 10, AttemptStatus.Voided);
        var second = await _world.AttemptAsync(x.Exam.Id, retook.Id, AttemptStatus.Submitted, attemptNumber: 2);
        await GradeAsync(second.Id, 2);
        var (onlyVoided, _) = await TookItAsync(x, 10, AttemptStatus.Voided);

        var r = await ResultsAsync(x);

        Assert.Equal((second.Id, 2m), (r.Rows.Single(row => row.StudentId == retook.Id).AttemptId, r.Rows.Single(row => row.StudentId == retook.Id).Marks));
        Assert.Equal((ResultStatus.Absent, null), (r.Rows.Single(row => row.StudentId == onlyVoided.Id).Status, r.Rows.Single(row => row.StudentId == onlyVoided.Id).Marks));
        Assert.Equal((1, 20m), (r.Appeared, r.Highest));
    }

    [Fact]
    public async Task A_student_who_took_the_exam_and_then_left_the_batch_stays_on_the_marksheet()
    {
        var x = await SetupAsync();
        var (left, _) = await TookItAsync(x, 7);
        await _world.WithDb(db => db.RoleAssignments.Where(a => a.UserId == left.Id).ExecuteDeleteAsync());
        await _world.WithDb(db => db.Users.Where(u => u.Id == left.Id).ExecuteUpdateAsync(u => u.SetProperty(y => y.IsActive, false)));
        Assert.Equal(7m, Assert.Single((await ResultsAsync(x)).Rows).Marks);
    }

    [Fact]
    public async Task Publishing_waits_until_everyone_is_done_and_marked()
    {
        var x = await SetupAsync(configure: e => e.IsActive = false);
        var (_, working) = await TookItAsync(x, null, AttemptStatus.InProgress);
        var (_, a) = await TookItAsync(x, null);
        var (_, b) = await TookItAsync(x, null);

        var why = await (await PublishAsync(x)).ExpectProblemAsync(HttpStatusCode.Conflict);
        Assert.Equal("1 attempt is still in progress and 2 attempts have no marks yet.", why);
        await _world.WithDb(db => db.Attempts.Where(y => y.Id == working.Id).ExecuteUpdateAsync(y => y.SetProperty(z => z.Status, AttemptStatus.Voided)));
        await GradeAsync(a.Id, 5);
        Assert.Equal("1 attempt has no marks yet.", await (await PublishAsync(x)).ExpectProblemAsync(HttpStatusCode.Conflict));
        await GradeAsync(b.Id, null, manual: 0);
        await (await PublishAsync(x)).ExpectAsync(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Publishing_tells_each_student_who_took_it_and_can_be_undone()
    {
        var x = await SetupAsync();
        var (student, attempt) = await TookItAsync(x, 5);
        var absent = await _world.UserAsync(RoleNames.Student, x.Section.Batch);

        // The absent student could still start and would see marks at once, so not before the exam is over or switched off.
        Assert.StartsWith("1 student can still start this exam.", await (await PublishAsync(x)).ExpectProblemAsync(HttpStatusCode.Conflict));
        await (await x.Client.PatchJsonAsync($"/api/exams/{x.Exam.Id}/active", new SetActiveRequest(false))).ExpectAsync(HttpStatusCode.OK);
        await (await PublishAsync(x)).ExpectAsync(HttpStatusCode.NoContent);

        var note = Assert.Single(await NotificationsAsync(student.Id));
        Assert.Equal((NotificationKind.ResultsPublished, $"/results/{attempt.Id}"), (note.Kind, note.Link));
        Assert.Contains(x.Exam.Title, note.Title);
        Assert.Empty(await NotificationsAsync(absent.Id));
        var audit = await _world.LastAuditAsync();
        Assert.Equal(("exam.publish_results", (int?)x.Exam.Id, (int?)x.Author.Id), (audit.Action, audit.ExamId, audit.ActorUserId));
        var r = await ResultsAsync(x);
        Assert.Equal((true, "Faculty Tester"), (r.PublishedAt is not null, r.PublishedByName));

        await (await PublishAsync(x)).ExpectProblemAsync(HttpStatusCode.Conflict); // no second round of notifications
        Assert.Single(await NotificationsAsync(student.Id));

        await (await x.Client.PostAsync($"/api/exams/{x.Exam.Id}/results/unpublish", null)).ExpectAsync(HttpStatusCode.NoContent);
        Assert.Null((await ResultsAsync(x)).PublishedAt);
        Assert.Equal("exam.unpublish_results", (await _world.LastAuditAsync()).Action);
        await (await x.Client.PostAsync($"/api/exams/{x.Exam.Id}/results/unpublish", null)).ExpectProblemAsync(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Two_people_publishing_at_once_notify_the_students_once()
    {
        var x = await SetupAsync();
        var (student, _) = await TookItAsync(x, 5);
        var codes = (await Task.WhenAll(PublishAsync(x), PublishAsync(x), PublishAsync(x))).Select(r => r.StatusCode).Order();
        Assert.Equal([HttpStatusCode.NoContent, HttpStatusCode.Conflict, HttpStatusCode.Conflict], codes);
        Assert.Single(await NotificationsAsync(student.Id));
    }

    [Fact]
    public async Task Reopened_or_regraded_after_publishing_means_no_marks_until_graded_again()
    {
        var x = await SetupAsync(configure: e => e.Questions[0].TestCases = [new("", "1")]); // World's attempts print 1
        var (_, reopened) = await TookItAsync(x, null);
        var (_, regraded) = await TookItAsync(x, null);
        await api.Factory.Services.GetRequiredService<GradingService>().GradePendingAsync(CancellationToken.None);
        await (await PublishAsync(x)).ExpectAsync(HttpStatusCode.NoContent);
        Assert.Equal((2, 100m), ((await ResultsAsync(x)).Graded, (await ResultsAsync(x)).Average));

        await (await x.Client.PostJsonAsync($"/api/attempts/{reopened.Id}/reopen", new ReopenAttemptRequest("Power cut", 10))).ExpectAsync(HttpStatusCode.OK);
        await (await x.Client.PostAsync($"/api/attempts/{regraded.Id}/regrade", null)).ExpectAsync(HttpStatusCode.OK);

        var r = await ResultsAsync(x);
        Assert.All(r.Rows, row => Assert.Null(row.Marks));
        Assert.Equal((0, 1, 1, null, null), (r.Graded, r.InProgress, r.Pending, r.Average, r.Highest));
    }

    [Fact]
    public async Task Marks_given_by_hand_do_not_count_while_a_reopened_attempt_is_being_retaken()
    {
        var x = await SetupAsync();
        await TookItAsync(x, null, AttemptStatus.InProgress, manual: 8);
        var r = await ResultsAsync(x);
        Assert.Equal((null, 0, 1), (Assert.Single(r.Rows).Marks, r.Graded, r.InProgress));
    }

    [Fact]
    public async Task Who_may_see_and_publish()
    {
        var x = await SetupAsync(configure: e => e.IsActive = false);
        await TookItAsync(x, 5);
        var stranger = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, (await _world.SectionAsync()).Department));
        var coordinator = await _world.LoginAsync(await _world.UserAsync(RoleNames.ClassCoordinator, x.Section.Year));
        var student = await _world.LoginAsync(await _world.UserAsync(RoleNames.Student, x.Section.Batch));
        async Task Expect(HttpClient c, HttpStatusCode view, HttpStatusCode publish)
        {
            await (await c.GetAsync($"/api/exams/{x.Exam.Id}/results")).ExpectAsync(view);
            await (await c.GetAsync($"/api/exams/{x.Exam.Id}/similarity")).ExpectAsync(view);
            await (await c.PostAsync($"/api/exams/{x.Exam.Id}/results/publish", null)).ExpectAsync(publish);
            await (await c.PostAsync($"/api/exams/{x.Exam.Id}/results/unpublish", null)).ExpectAsync(publish);
        }
        await Expect(stranger, HttpStatusCode.NotFound, HttpStatusCode.NotFound);
        await Expect(student, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden);
        await Expect(coordinator, HttpStatusCode.OK, HttpStatusCode.Forbidden);
        await Expect(await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, x.Section.Department)), HttpStatusCode.OK, HttpStatusCode.NoContent);
        await (await x.Client.GetAsync("/api/exams/999999/results")).ExpectProblemAsync(HttpStatusCode.NotFound);
    }
}
