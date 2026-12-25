using System.Net;
using Secucode.Api.Auth;
using Secucode.Api.Data.Entities;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;
using static System.Net.HttpStatusCode;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class NotificationTests(ApiFixture api)
{
    private readonly World _world = new(api);
    private readonly DateTime _today = new World(api).Now.Date; // whole numbers: unchanged times must compare equal after the database

    private static async Task<NotificationListDto> ListAsync(HttpClient c) => await (await c.GetAsync("/api/notifications")).ReadAsync<NotificationListDto>();

    private static async Task<List<NotificationKind>> KindsAsync(HttpClient c) => (await ListAsync(c)).Items.Select(n => n.Kind).Reverse().ToList();

    private ExamRequest Request(Section s, bool active = true, int? batchId = null, double startsInHours = 24, int? roomId = null) =>
        new("Data Structures", _today.AddHours(startsInHours), _today.AddHours(startsInHours + 2), 60, ExamMode.WebAllowed, active, s.BranchId, s.ClassId, batchId ?? s.BatchId,
            true, true, true, true, [new QuestionInput(null, "Q")], RoomId: roomId);

    [Fact]
    public async Task Students_hear_about_the_life_of_their_exam_and_others_do_not()
    {
        await _world.SetSwitchesAsync(true);
        Section s = await _world.SectionAsync(), elsewhere = await _world.SectionAsync();
        var staff = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        var student = await _world.LoginAsync(await _world.UserAsync(RoleNames.Student, s.Batch));
        var outsider = await _world.LoginAsync(await _world.UserAsync(RoleNames.Student, elsewhere.Batch));

        var exam = await (await staff.PostJsonAsync("/api/exams", Request(s, active: false))).ReadAsync<ExamDto>(Created);
        Assert.Empty(await KindsAsync(student)); // a draft is nobody's business
        await staff.PatchJsonAsync($"/api/exams/{exam.Id}/active", new SetActiveRequest(true));
        await staff.PutJsonAsync($"/api/exams/{exam.Id}", Request(s) with { Title = "Data Structures 2", Questions = [new QuestionInput(exam.Questions![0].Id, "Q")] }); // no news in a new title
        await staff.PutJsonAsync($"/api/exams/{exam.Id}", Request(s, startsInHours: 48));
        await (await staff.DeleteAsync($"/api/exams/{exam.Id}")).ExpectAsync(NoContent);

        Assert.Equal([NotificationKind.ExamScheduled, NotificationKind.ExamRescheduled, NotificationKind.ExamCancelled], await KindsAsync(student));
        Assert.Empty(await KindsAsync(outsider));
        Assert.Empty(await KindsAsync(staff));
    }

    [Fact]
    public async Task Moving_an_exam_to_another_batch_tells_both_batches()
    {
        var s = await _world.SectionAsync();
        var otherBatch = (await _world.SectionAsync()).BatchId;
        var staff = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        var leaving = await _world.LoginAsync(await _world.UserAsync(RoleNames.Student, s.Batch));
        var joining = await _world.LoginAsync(await _world.UserAsync(RoleNames.Student, new Scope(s.BranchId, s.ClassId, otherBatch)));
        var exam = await (await staff.PostJsonAsync("/api/exams", Request(s))).ReadAsync<ExamDto>(Created);

        await staff.PutJsonAsync($"/api/exams/{exam.Id}", Request(s, batchId: otherBatch));

        Assert.Equal([NotificationKind.ExamScheduled, NotificationKind.ExamCancelled], await KindsAsync(leaving));
        Assert.Equal([NotificationKind.ExamScheduled], await KindsAsync(joining));
    }

    [Fact]
    public async Task Nothing_is_said_about_exams_that_are_over_or_switched_off_after_students_took_them()
    {
        var s = await _world.SectionAsync();
        var hod = await _world.UserAsync(RoleNames.Hod, s.Department);
        var staff = await _world.LoginAsync(hod);
        var studentUser = await _world.UserAsync(RoleNames.Student, s.Batch);
        var student = await _world.LoginAsync(studentUser);
        var taken = await _world.ExamAsync(hod.Id, s.Batch);
        await _world.AttemptAsync(taken.Id, studentUser.Id, AttemptStatus.Submitted);

        await staff.PatchJsonAsync($"/api/exams/{taken.Id}/active", new SetActiveRequest(false));
        await (await staff.PatchJsonAsync($"/api/exams/{taken.Id}/active", new SetActiveRequest(true))).ExpectAsync(OK); // back on: not a new exam to them
        await (await staff.PostJsonAsync("/api/exams", Request(s, startsInHours: -48))).ExpectAsync(Created);

        Assert.Empty(await KindsAsync(student));
    }

    [Fact]
    public async Task Corrections_tell_the_student_and_arrive_live()
    {
        await _world.SetSwitchesAsync(true);
        var s = await _world.SectionAsync();
        var hod = await _world.UserAsync(RoleNames.Hod, s.Department);
        var staff = await _world.LoginAsync(hod);
        var user = await _world.UserAsync(RoleNames.Student, s.Batch);
        var student = await _world.LoginAsync(user);
        var exam = await _world.ExamAsync(hod.Id, s.Batch);
        var attempt = await _world.AttemptAsync(exam.Id, user.Id);

        await staff.PostJsonAsync($"/api/attempts/{attempt.Id}/extend", new ExtendAttemptRequest(1, "r"));
        await staff.PostJsonAsync($"/api/exams/{exam.Id}/extend", new ExtendExamRequest(10, "r", false));
        await (await student.PostJsonAsync($"/api/attempts/{attempt.Id}/submit", new SubmitRequest("x", "Python", null))).ExpectAsync(OK);
        await staff.PostJsonAsync($"/api/attempts/{attempt.Id}/reopen", new ReopenAttemptRequest("r", 5));
        await staff.PostJsonAsync($"/api/attempts/{attempt.Id}/reset", new ResetAttemptRequest("secret reason", null));

        var items = (await ListAsync(student)).Items.Reverse().ToList();
        Assert.Equal([NotificationKind.TimeExtended, NotificationKind.TimeExtended, NotificationKind.AttemptReopened, NotificationKind.AttemptReset], items.Select(n => n.Kind));
        Assert.Equal(["You got 1 minute more.", "You got 10 minutes more.", "You have 5 minutes to finish.", "A teacher reset your attempt."], items.Select(n => n.Body));
        Assert.All(items, n => Assert.DoesNotContain("secret reason", n.Title + n.Body));
    }

    [Fact]
    public async Task Reading_marks_only_your_own()
    {
        var s = await _world.SectionAsync();
        TestUser a = await _world.UserAsync(RoleNames.Student, s.Batch), b = await _world.UserAsync(RoleNames.Student, s.Batch);
        var ids = await _world.WithDb(async db =>
        {
            var rows = new[] { a.Id, a.Id, a.Id, b.Id }.Select(u => new Notification { UserId = u, Kind = NotificationKind.ExamScheduled, Title = "T", Body = "B", CreatedAt = _world.Now }).ToList();
            db.Notifications.AddRange(rows);
            await db.SaveChangesAsync();
            return rows.Select(r => r.Id).ToList();
        });
        HttpClient ca = await _world.LoginAsync(a), cb = await _world.LoginAsync(b);

        await (await ca.PostJsonAsync("/api/notifications/read", new MarkReadRequest([ids[0], ids[3]]))).ExpectAsync(NoContent);
        Assert.Equal((2, 1), ((await ListAsync(ca)).Unread, (await ListAsync(cb)).Unread));
        await (await ca.PostJsonAsync("/api/notifications/read", new MarkReadRequest(null))).ExpectAsync(NoContent);
        Assert.Equal((0, 1), ((await ListAsync(ca)).Unread, (await ListAsync(cb)).Unread));
    }

    [Fact]
    public async Task Results_show_marks_only_after_publishing_and_only_the_attempt_that_counts()
    {
        var s = await _world.SectionAsync();
        var hod = await _world.UserAsync(RoleNames.Hod, s.Department);
        var user = await _world.UserAsync(RoleNames.Student, s.Batch);
        var published = await _world.ExamAsync(hod.Id, s.Batch, configure: e => { e.ResultsPublishedAt = _world.Now; e.PassPercent = 50; });
        var hidden = await _world.ExamAsync(hod.Id, s.Batch);
        var running = await _world.ExamAsync(hod.Id, s.Batch);
        await _world.AttemptAsync(published.Id, user.Id, AttemptStatus.Voided);
        var counts = await _world.AttemptAsync(published.Id, user.Id, AttemptStatus.Submitted, attemptNumber: 2);
        var unpublished = await _world.AttemptAsync(hidden.Id, user.Id, AttemptStatus.AutoSubmitted);
        await _world.AttemptAsync(running.Id, user.Id);
        await _world.WithDb(async db =>
        {
            db.Grades.Add(new Grade { AttemptId = counts.Id, MaxMarks = 20, AutoMarks = 4, ManualMarks = 10 });
            db.Grades.Add(new Grade { AttemptId = unpublished.Id, MaxMarks = 20, AutoMarks = 20 });
            await db.SaveChangesAsync();
        });

        var res = await (await _world.LoginAsync(user)).GetAsync("/api/me/results");
        var results = (await res.ReadAsync<List<StudentResultDto>>()).ToDictionary(r => r.ExamId);

        Assert.Equal([published.Id, hidden.Id], results.Keys.Order());
        Assert.Equal((counts.Id, 10m, 20, true), (results[published.Id].AttemptId, results[published.Id].Marks!.Value, results[published.Id].MaxMarks!.Value, results[published.Id].Passed!.Value));
        Assert.Equal((false, null, null, null), (results[hidden.Id].Published, results[hidden.Id].Marks, results[hidden.Id].MaxMarks, results[hidden.Id].Passed));
    }
}
