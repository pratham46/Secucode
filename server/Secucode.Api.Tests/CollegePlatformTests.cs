using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Secucode.Api.Auth;
using Secucode.Api.Data;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class CollegePlatformTests(ApiFixture api)
{
    private readonly World _world = new(api);

    private ExamRequest Request(Section s, params QuestionInput[] questions) => new(World.Unique("Exam"), _world.Now.AddDays(1), _world.Now.AddDays(1).AddHours(2), 60,
        ExamMode.WebAllowed, true, s.BranchId, s.ClassId, s.BatchId, true, true, true, true, questions);

    [Fact]
    public async Task Upgrading_an_existing_college_keeps_its_questions_and_grants_the_new_permissions()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseMySql(api.ConnectionString("upgrade_" + Guid.NewGuid().ToString("N")[..8]), DatabaseSetup.ServerVersion).Options;
        await using var db = new AppDbContext(options);
        try
        {
            await db.GetService<IMigrator>().MigrateAsync("Initial");
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO roles (Id, Name, `Rank`, IsSystem, IsStudent, AllowedScopeLevels, CreatedAt) VALUES
                    (1, 'Super Admin', 1000, 1, 0, 1, NOW()), (2, 'HOD', 700, 0, 0, 2, NOW()), (3, 'Faculty', 300, 0, 0, 14, NOW()), (4, 'Student', 0, 0, 1, 8, NOW());
                INSERT INTO branches (Id, Name) VALUES (1, 'CSE');
                INSERT INTO users (Id, Username, PasswordHash, FullName, IsActive, CreatedAt) VALUES (1, 'old', 'x', 'Old User', 1, NOW());
                INSERT INTO exams (Id, Title, StartsAt, EndsAt, DurationMinutes, Mode, IsActive, BranchId, CreatedBy, CreatedAt,
                    AllowQuestionEditAfterAttempts, AllowAttemptReset, AllowAttemptReopen, AllowTimeExtension)
                    VALUES (1, 'Old exam', NOW(), NOW(), 60, 'WebAllowed', 1, 1, 1, NOW(), 1, 1, 1, 1);
                INSERT INTO questions (Id, ExamId, Text, SortOrder, IsDeleted) VALUES (1, 1, 'Old question', 0, 0);
                """);

            await db.Database.MigrateAsync();
            await Seeder.EnsureReferenceDataAsync(db, api.Time);

            var question = await db.Questions.SingleAsync();
            Assert.Equal((10, 0), (question.Marks, question.TestCases.Count));
            Assert.Equal(40, (await db.Exams.SingleAsync()).PassPercent);
            var grants = await db.RoleCapabilities.Where(c => c.Capability == Capability.GradeAttempts).ToDictionaryAsync(c => c.RoleId, c => c.Reach);
            Assert.Equal(new Dictionary<int, Reach> { [1] = Reach.InScope, [2] = Reach.InScope, [3] = Reach.OwnOnly }, grants);
            Assert.Equal(Enum.GetValues<Capability>().Length, await db.RoleCapabilities.CountAsync(c => c.RoleId == 1));
        }
        finally
        {
            await db.Database.EnsureDeletedAsync();
        }
    }

    [Fact]
    public async Task Marks_and_test_cases_are_saved_and_an_older_client_that_omits_them_does_not_wipe_them()
    {
        var s = await _world.SectionAsync();
        var author = await _world.LoginAsync(await _world.UserAsync(RoleNames.Faculty, s.Department));
        TestCaseDto[] tests = [new("2 3", "5", IsSample: true), new("10 20", "30", Weight: 3)];

        var created = await (await author.PostJsonAsync("/api/exams", Request(s, new QuestionInput(null, "Add two numbers", 25, tests)) with { PassPercent = 0 }))
            .ReadAsync<ExamDto>(HttpStatusCode.Created);
        var q = Assert.Single(created.Questions!);
        Assert.Equal(25, q.Marks);
        Assert.Equal(tests, q.TestCases);
        Assert.Equal(0, created.PassPercent);

        // The old shape: id and text only.
        var updated = await (await author.PutJsonAsync($"/api/exams/{created.Id}", Request(s, new QuestionInput(q.Id, "Add two integers")))).ReadAsync<ExamDto>();
        q = Assert.Single(updated.Questions!);
        Assert.Equal(("Add two integers", 25), (q.Text, q.Marks));
        Assert.Equal(tests, q.TestCases);
    }

    [Fact]
    public async Task Bad_test_cases_marks_and_references_are_refused()
    {
        var s = await _world.SectionAsync();
        var author = await _world.LoginAsync(await _world.UserAsync(RoleNames.Faculty, s.Department));
        var student = await _world.UserAsync(RoleNames.Student, s.Batch);
        async Task Refused(string field, ExamRequest r) => Assert.Equal([field], await (await author.PostJsonAsync("/api/exams", r)).ValidationFieldsAsync());

        await Refused("questions", Request(s, new QuestionInput(null, "Q", 0)));
        await Refused("questions", Request(s, new QuestionInput(null, "Q", 5, [new TestCaseDto("1", " ")])));
        await Refused("questions", Request(s, new QuestionInput(null, "Q", 5, Enumerable.Repeat(new TestCaseDto("1", "1"), 21).ToList())));
        await Refused("questions", Request(s, new QuestionInput(null, "Q", BankQuestionId: 999_999)));
        await Refused("passPercent", Request(s, new QuestionInput(null, "Q")) with { PassPercent = 101 });
        await Refused("subjectId", Request(s, new QuestionInput(null, "Q")) with { SubjectId = 999_999 });
        await Refused("roomId", Request(s, new QuestionInput(null, "Q")) with { RoomId = 999_999 });
        await Refused("invigilatorId", Request(s, new QuestionInput(null, "Q")) with { InvigilatorId = student.Id });
    }

    [Fact]
    public async Task The_invigilator_can_watch_the_exam_but_not_change_it()
    {
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var invigilator = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var colleague = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var exam = await _world.ExamAsync(author.Id, s.Batch, configure: e => e.InvigilatorId = invigilator.Id);
        var client = await _world.LoginAsync(invigilator);

        await (await client.GetAsync($"/api/exams/{exam.Id}/attempts")).ExpectAsync(HttpStatusCode.OK);
        await (await client.PatchJsonAsync($"/api/exams/{exam.Id}/active", new SetActiveRequest(false))).ExpectProblemAsync(HttpStatusCode.Forbidden);
        await (await (await _world.LoginAsync(colleague)).GetAsync($"/api/exams/{exam.Id}/attempts")).ExpectProblemAsync(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Rooms_have_a_capacity_and_a_room_or_subject_in_use_cannot_be_deleted()
    {
        var admin = await _world.LoginAsync(await _world.UserAsync(RoleNames.SuperAdmin, Scope.Institution));
        var s = await _world.SectionAsync();
        var room = await (await admin.PostJsonAsync("/api/rooms", new MasterRequest(World.Unique("Lab"), 60))).ReadAsync<MasterDto>(HttpStatusCode.Created);
        var subject = await (await admin.PostJsonAsync("/api/subjects", new MasterRequest(World.Unique("DSA")))).ReadAsync<MasterDto>(HttpStatusCode.Created);
        Assert.Equal((60, (int?)null), (room.Capacity, subject.Capacity));
        Assert.Equal(["capacity"], await (await admin.PutJsonAsync($"/api/rooms/{room.Id}", new MasterRequest(room.Name, 0))).ValidationFieldsAsync());

        var exam = await (await admin.PostJsonAsync("/api/exams", Request(s, new QuestionInput(null, "Q")) with { RoomId = room.Id, SubjectId = subject.Id }))
            .ReadAsync<ExamDto>(HttpStatusCode.Created);
        Assert.Equal((room.Id, subject.Id), (exam.RoomId, exam.SubjectId));
        await (await admin.DeleteAsync($"/api/rooms/{room.Id}")).ExpectProblemAsync(HttpStatusCode.Conflict);
        await (await admin.DeleteAsync($"/api/subjects/{subject.Id}")).ExpectProblemAsync(HttpStatusCode.Conflict);
        await (await admin.DeleteAsync($"/api/exams/{exam.Id}")).ExpectAsync(HttpStatusCode.NoContent);
        await (await admin.DeleteAsync($"/api/rooms/{room.Id}")).ExpectAsync(HttpStatusCode.NoContent);
    }
}
