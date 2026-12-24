using System.Net;
using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Data.Entities;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class ScheduleTests(ApiFixture api)
{
    private readonly World _world = new(api);

    // Hours on one day ten days ahead: At(10) is 10:00 UTC, At(-1) is 23:00 the evening before.
    private DateTime At(double hours) => _world.Now.Date.AddDays(10).AddHours(hours);

    private Task<Exam> ExamAsync(TestUser author, Scope target, double from, double to, Action<Exam>? configure = null) =>
        _world.ExamAsync(author.Id, target, startsIn: At(from) - _world.Now, window: TimeSpan.FromHours(to - from), configure: configure);

    private Task<int> RoomAsync(int? capacity = null) => _world.WithDb(async db =>
    {
        var room = new Room { Name = World.Unique("Lab"), Capacity = capacity };
        db.Rooms.Add(room);
        await db.SaveChangesAsync();
        return room.Id;
    });

    private Task<TestUser> FacultyAsync(Section s) => _world.UserAsync(RoleNames.Faculty, s.Department);

    private string Url(double from, double to, string filters) => $"/api/schedule?from={At(from):O}&to={At(to):O}{filters}";

    private async Task<List<ScheduleExamDto>> ScheduleAsync(HttpClient client, string filters, double from = 0, double to = 24) =>
        await (await client.GetAsync(Url(from, to, filters))).ReadAsync<List<ScheduleExamDto>>();

    private async Task<List<ClashDto>> CheckAsync(HttpClient client, Scope audience, double from, double to, int? examId = null, int? room = null, int? invigilator = null) =>
        await (await client.PostJsonAsync("/api/schedule/clashes",
            new ClashCheckRequest(examId, At(from), At(to), audience.BranchId!.Value, audience.ClassId, audience.BatchId, room, invigilator))).ReadAsync<List<ClashDto>>();

    [Fact]
    public async Task Any_staff_member_sees_every_exam_in_the_range_with_names_but_no_questions()
    {
        var s = await _world.SectionAsync();
        var author = await FacultyAsync(s);
        var invigilator = await FacultyAsync(s);
        var outsider = await FacultyAsync(await _world.SectionAsync());
        var room = await RoomAsync();
        var overMidnight = await ExamAsync(author, s.Department, -1, 1);
        var inside = await ExamAsync(author, s.Batch, 10, 12, e => { e.RoomId = room; e.InvigilatorId = invigilator.Id; e.IsActive = false; });
        await ExamAsync(author, s.Batch, -3, 0);  // ends as the range starts
        await ExamAsync(author, s.Batch, 24, 26); // starts as the range ends
        var filter = $"&branchId={s.BranchId}";

        var seen = await ScheduleAsync(await _world.LoginAsync(outsider), filter);

        Assert.Equal([overMidnight.Id, inside.Id], seen.Select(e => e.Id));
        Assert.All(seen, e => Assert.Equal((false, false), (e.CanManage, e.CanViewResults)));
        var names = await _world.WithDb(async db => (
            Branch: (await db.Branches.SingleAsync(b => b.Id == s.BranchId)).Name, Class: (await db.Classes.SingleAsync(c => c.Id == s.ClassId)).Name,
            Batch: (await db.Batches.SingleAsync(b => b.Id == s.BatchId)).Name, Room: (await db.Rooms.SingleAsync(r => r.Id == room)).Name));
        var e = seen[1];
        Assert.Equal((names.Branch, names.Class, names.Batch, names.Room), (e.BranchName, e.ClassName, e.BatchName, e.RoomName));
        Assert.Equal(("Faculty Tester", "Faculty Tester", (string?)null, false), (e.InvigilatorName, e.CreatedByName, e.SubjectName, e.IsActive));
        Assert.Equal(DateTimeKind.Utc, e.StartsAt.Kind);

        var raw = await (await (await _world.LoginAsync(author)).GetAsync(Url(0, 24, filter))).ExpectAsync(HttpStatusCode.OK);
        Assert.DoesNotContain("Question 1", raw.GetRawText());

        var asAuthor = (await ScheduleAsync(await _world.LoginAsync(author), filter))[1];
        var asInvigilator = (await ScheduleAsync(await _world.LoginAsync(invigilator), filter))[1];
        Assert.Equal((true, true), (asAuthor.CanManage, asAuthor.CanViewResults));
        Assert.Equal((false, true), (asInvigilator.CanManage, asInvigilator.CanViewResults));
    }

    [Fact]
    public async Task The_schedule_filters_by_year_subject_room_and_staff()
    {
        var s = await _world.SectionAsync();
        var otherYear = (await _world.SectionAsync()).ClassId;
        var author = await FacultyAsync(s);
        var helper = await FacultyAsync(s);
        var room = await RoomAsync();
        var subject = await _world.WithDb(async db =>
        {
            var x = new Subject { Name = World.Unique("Subject") };
            db.Subjects.Add(x);
            await db.SaveChangesAsync();
            return x.Id;
        });
        var everyone = await ExamAsync(author, s.Department, 8, 9);
        var year = await ExamAsync(author, s.Year, 10, 11, e => { e.RoomId = room; e.InvigilatorId = helper.Id; });
        var other = await ExamAsync(helper, new Scope(s.BranchId, otherYear, null), 12, 13, e => e.SubjectId = subject);
        var client = await _world.LoginAsync(author);
        async Task Shows(string filter, params Exam[] expected) =>
            Assert.Equal(expected.Select(e => e.Id), (await ScheduleAsync(client, $"&branchId={s.BranchId}{filter}")).Select(e => e.Id));

        await Shows("", everyone, year, other);
        await Shows($"&classId={s.ClassId}", everyone, year); // the whole department's exam is this year's exam too
        await Shows($"&subjectId={subject}", other);
        await Shows($"&roomId={room}", year);
        await Shows($"&staffId={helper.Id}", year, other); // invigilates one, created the other
    }

    [Fact]
    public async Task The_schedule_needs_a_sensible_range_and_is_for_staff_only()
    {
        var s = await _world.SectionAsync();
        var staff = await _world.LoginAsync(await FacultyAsync(s));
        var student = await _world.LoginAsync(await _world.UserAsync(RoleNames.Student, s.Batch));

        Assert.Equal(["from", "to"], await (await staff.GetAsync("/api/schedule")).ValidationFieldsAsync());
        Assert.Equal(["to"], await (await staff.GetAsync(Url(5, 5, ""))).ValidationFieldsAsync());
        Assert.Equal(["to"], await (await staff.GetAsync(Url(0, 24 * 400, ""))).ValidationFieldsAsync());

        await (await student.GetAsync(Url(0, 24, ""))).ExpectProblemAsync(HttpStatusCode.Forbidden);
        await (await student.GetAsync("/api/staff-options")).ExpectProblemAsync(HttpStatusCode.Forbidden);
        await (await student.PostJsonAsync("/api/schedule/clashes", new ClashCheckRequest(null, At(1), At(2), s.BranchId))).ExpectProblemAsync(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Exams_clash_when_one_audience_is_inside_the_other()
    {
        var s = await _world.SectionAsync();
        var elsewhere = await _world.SectionAsync();
        var author = await FacultyAsync(s);
        var batchExam = await ExamAsync(author, s.Batch, 10, 12);
        var departmentExam = await ExamAsync(author, s.Department, 14, 16);
        var client = await _world.LoginAsync(author);

        foreach (var audience in new[] { s.Batch, s.Year, s.Department })
        {
            var clash = Assert.Single(await CheckAsync(client, audience, 11, 13));
            Assert.Equal((ClashKind.Students, (int?)batchExam.Id, batchExam.Title), (clash.Kind, clash.ExamId, clash.ExamTitle));
            Assert.Equal((At(10), At(12)), (clash.StartsAt!.Value, clash.EndsAt!.Value));
        }
        Assert.Equal(departmentExam.Id, Assert.Single(await CheckAsync(client, s.Batch, 15, 17)).ExamId);

        Assert.Empty(await CheckAsync(client, new Scope(s.BranchId, s.ClassId, elsewhere.BatchId), 11, 13)); // another batch
        Assert.Empty(await CheckAsync(client, new Scope(s.BranchId, elsewhere.ClassId, null), 11, 13));      // another year
        Assert.Empty(await CheckAsync(client, elsewhere.Department, 11, 17));                                // another department
        Assert.Empty(await CheckAsync(client, new Scope(elsewhere.BranchId, s.ClassId, s.BatchId), 11, 13)); // same year and batch names, another department
    }

    [Fact]
    public async Task Touching_times_inactive_exams_and_the_exam_itself_do_not_clash()
    {
        var s = await _world.SectionAsync();
        var author = await FacultyAsync(s);
        var exam = await ExamAsync(author, s.Batch, 10, 11);
        await ExamAsync(author, s.Batch, 20, 22, e => e.IsActive = false);
        var overMidnight = await ExamAsync(author, s.Batch, 23, 25);
        var client = await _world.LoginAsync(author);

        Assert.Empty(await CheckAsync(client, s.Batch, 11, 12));
        Assert.Empty(await CheckAsync(client, s.Batch, 9, 10));
        Assert.Empty(await CheckAsync(client, s.Batch, 20, 22));
        Assert.Empty(await CheckAsync(client, s.Batch, 10, 11.5, examId: exam.Id));
        Assert.Equal(exam.Id, Assert.Single(await CheckAsync(client, s.Batch, 10, 11.5)).ExamId);
        Assert.Equal(overMidnight.Id, Assert.Single(await CheckAsync(client, s.Batch, 24.5, 26)).ExamId);

        // The schedule agrees: an inactive exam neither has clashes nor causes them.
        await ExamAsync(author, s.Batch, 21, 22);
        Assert.All(await ScheduleAsync(client, $"&branchId={s.BranchId}"), e => Assert.Empty(e.Clashes));
    }

    [Fact]
    public async Task A_room_an_invigilator_and_too_few_seats_are_reported()
    {
        var s = await _world.SectionAsync();
        var elsewhere = await _world.SectionAsync();
        var author = await FacultyAsync(s);
        var invigilator = await FacultyAsync(s);
        var room = await RoomAsync(capacity: 2);
        for (var i = 0; i < 3; i++)
            await _world.UserAsync(RoleNames.Student, s.Batch);
        await _world.UserAsync(RoleNames.Student, s.Batch, active: false);
        await _world.UserAsync(RoleNames.Student, s.Batch, validTo: _world.Today.AddDays(-1));
        await _world.UserAsync(RoleNames.Student, elsewhere.Batch);
        var other = await ExamAsync(author, elsewhere.Batch, 10, 12, e => { e.RoomId = room; e.InvigilatorId = invigilator.Id; });
        var client = await _world.LoginAsync(author);

        var clashes = await CheckAsync(client, s.Batch, 11, 13, room: room, invigilator: invigilator.Id);

        Assert.Equal([ClashKind.Room, ClashKind.Invigilator, ClashKind.Capacity], clashes.Select(c => c.Kind));
        Assert.Equal([other.Id, other.Id, null], clashes.Select(c => c.ExamId));
        Assert.Contains("2 seats", clashes[2].Message);
        Assert.Contains("3 students", clashes[2].Message);

        Assert.Empty(await CheckAsync(client, elsewhere.Batch, 13, 14, room: room, invigilator: invigilator.Id)); // one student, free slot
        Assert.Empty(await CheckAsync(client, s.Batch, 11, 13, room: await RoomAsync(capacity: 3)));             // exactly enough seats
        Assert.Empty(await CheckAsync(client, s.Batch, 11, 13, room: await RoomAsync()));                        // capacity unknown
        Assert.Equal(["endsAt"], await (await client.PostJsonAsync("/api/schedule/clashes", new ClashCheckRequest(null, At(2), At(2), s.BranchId))).ValidationFieldsAsync());
        Assert.Equal(["batchId"], await (await client.PostJsonAsync("/api/schedule/clashes", new ClashCheckRequest(null, At(2), At(3), s.BranchId, null, s.BatchId))).ValidationFieldsAsync());
    }

    [Fact]
    public async Task The_schedule_marks_clashes_with_exams_the_filter_or_the_range_leaves_out()
    {
        var s = await _world.SectionAsync();
        var elsewhere = await _world.SectionAsync();
        var author = await FacultyAsync(s);
        var room = await RoomAsync();
        var a = await ExamAsync(author, s.Batch, 10, 12, e => e.RoomId = room);
        var b = await ExamAsync(author, elsewhere.Batch, 11, 13, e => e.RoomId = room);
        var night = await ExamAsync(author, s.Batch, -2, 1);
        var evening = await ExamAsync(author, s.Batch, -4, -1); // over before the range starts, but it clashes with the night exam
        var client = await _world.LoginAsync(author);

        var mine = await ScheduleAsync(client, $"&branchId={s.BranchId}");
        Assert.Equal([night.Id, a.Id], mine.Select(e => e.Id));
        Assert.Equal((ClashKind.Students, (int?)evening.Id), (Assert.Single(mine[0].Clashes).Kind, mine[0].Clashes[0].ExamId));
        Assert.Equal((ClashKind.Room, (int?)b.Id), (Assert.Single(mine[1].Clashes).Kind, mine[1].Clashes[0].ExamId));
        var theirs = Assert.Single(await ScheduleAsync(client, $"&branchId={elsewhere.BranchId}"));
        Assert.Equal((ClashKind.Room, (int?)a.Id), (Assert.Single(theirs.Clashes).Kind, theirs.Clashes[0].ExamId));
    }

    [Fact]
    public async Task Rescheduling_moves_the_exam_records_why_and_tells_its_students()
    {
        var s = await _world.SectionAsync();
        var author = await FacultyAsync(s);
        var invigilator = await FacultyAsync(s);
        var student = await _world.UserAsync(RoleNames.Student, s.Batch);
        var outsider = await _world.UserAsync(RoleNames.Student, (await _world.SectionAsync()).Batch);
        var room = await RoomAsync();
        var exam = await ExamAsync(author, s.Batch, 10, 12);
        var client = await _world.LoginAsync(author);

        var moved = await (await client.PostJsonAsync($"/api/exams/{exam.Id}/reschedule", new RescheduleRequest(At(34), At(36), room, invigilator.Id, " Power cut "))).ReadAsync<ScheduleExamDto>();

        Assert.Equal((At(34), At(36), (int?)room, (int?)invigilator.Id), (moved.StartsAt, moved.EndsAt, moved.RoomId, moved.InvigilatorId));
        var saved = await _world.WithDb(db => db.Exams.SingleAsync(e => e.Id == exam.Id));
        Assert.Equal((At(34), At(36), (int?)room), (saved.StartsAt, saved.EndsAt, saved.RoomId));
        var audit = await _world.LastAuditAsync();
        Assert.Equal(("exam.reschedule", "Power cut", (int?)exam.Id, (int?)s.BranchId), (audit.Action, audit.Reason, audit.ExamId, audit.BranchId));
        Assert.NotEqual(audit.BeforeJson, audit.AfterJson);

        int[] people = [student.Id, outsider.Id, author.Id, invigilator.Id];
        Task<List<Notification>> SentAsync() => _world.WithDb(db => db.Notifications.Where(n => people.Contains(n.UserId)).ToListAsync());
        var note = Assert.Single(await SentAsync());
        Assert.Equal((student.Id, NotificationKind.ExamRescheduled, "/exams"), (note.UserId, note.Kind, note.Link));
        Assert.Contains(exam.Title, note.Title);

        // Another invigilator is no news for students, and they can't see an inactive exam at all.
        await (await client.PostJsonAsync($"/api/exams/{exam.Id}/reschedule", new RescheduleRequest(At(34), At(36), room))).ExpectAsync(HttpStatusCode.OK);
        await _world.WithDb(db => db.Exams.Where(e => e.Id == exam.Id).ExecuteUpdateAsync(x => x.SetProperty(e => e.IsActive, false)));
        await (await client.PostJsonAsync($"/api/exams/{exam.Id}/reschedule", new RescheduleRequest(At(40), At(42)))).ExpectAsync(HttpStatusCode.OK);
        Assert.Single(await SentAsync());
    }

    [Fact]
    public async Task Rescheduling_checks_permission_then_input_then_whether_anyone_has_started()
    {
        var s = await _world.SectionAsync();
        var author = await FacultyAsync(s);
        var invigilator = await FacultyAsync(s);
        var student = await _world.UserAsync(RoleNames.Student, s.Batch);
        var exam = await ExamAsync(author, s.Batch, 10, 12, e => e.InvigilatorId = invigilator.Id);
        var url = $"/api/exams/{exam.Id}/reschedule";
        var good = new RescheduleRequest(At(12), At(14));
        var bad = new RescheduleRequest(At(12), At(12));
        var client = await _world.LoginAsync(author);

        await (await (await _world.LoginAsync(invigilator)).PostJsonAsync(url, bad)).ExpectProblemAsync(HttpStatusCode.Forbidden);
        await (await (await _world.LoginAsync(student)).PostJsonAsync(url, good)).ExpectProblemAsync(HttpStatusCode.Forbidden);
        await (await client.PostJsonAsync("/api/exams/99999999/reschedule", good)).ExpectProblemAsync(HttpStatusCode.NotFound);
        await (await (await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department))).PostJsonAsync(url, good)).ExpectAsync(HttpStatusCode.OK);

        await _world.AttemptAsync(exam.Id, student.Id, AttemptStatus.Submitted);
        async Task Refused(string field, RescheduleRequest r) => Assert.Equal([field], await (await client.PostJsonAsync(url, r)).ValidationFieldsAsync());
        await Refused("endsAt", bad);
        await Refused("endsAt", new RescheduleRequest(_world.Now.AddHours(-3), _world.Now.AddHours(-1))); // nobody could take it
        await Refused("roomId", good with { RoomId = 99_999_999 });
        await Refused("invigilatorId", good with { InvigilatorId = student.Id });
        await Refused("reason", good with { Reason = new string('x', 501) });

        Assert.Contains("started", await (await client.PostJsonAsync(url, good)).ExpectProblemAsync(HttpStatusCode.Conflict));
        Assert.True(Assert.Single(await ScheduleAsync(client, $"&branchId={s.BranchId}")).HasStarted);
    }

    [Fact]
    public async Task Staff_options_list_active_staff_once_and_can_be_narrowed_to_a_department()
    {
        var s = await _world.SectionAsync();
        var teacher = await FacultyAsync(s);
        await _world.AssignAsync(teacher.Id, RoleNames.Hod, s.Department);
        var principal = await _world.UserAsync(RoleNames.Principal, Scope.Institution);
        var elsewhere = await FacultyAsync(await _world.SectionAsync());
        int[] hidden =
        [
            (await _world.UserAsync(RoleNames.Student, s.Batch)).Id,
            (await _world.UserAsync(RoleNames.Faculty, s.Department, active: false)).Id,
            (await _world.UserAsync(RoleNames.Faculty, s.Department, validTo: _world.Today.AddDays(-1))).Id,
        ];
        var client = await _world.LoginAsync(teacher);

        var all = await (await client.GetAsync("/api/staff-options")).ReadAsync<List<StaffOptionDto>>();
        Assert.Equal([RoleNames.Hod, RoleNames.Faculty], Assert.Single(all, o => o.Id == teacher.Id).Roles); // highest role first
        Assert.Contains(all, o => o.Id == elsewhere.Id);
        Assert.DoesNotContain(all, o => hidden.Contains(o.Id));

        var here = await (await client.GetAsync($"/api/staff-options?branchId={s.BranchId}")).ReadAsync<List<StaffOptionDto>>();
        Assert.Contains(here, o => o.Id == teacher.Id);
        Assert.Contains(here, o => o.Id == principal.Id); // whole-college roles belong to every department
        Assert.DoesNotContain(here, o => o.Id == elsewhere.Id);
    }
}
