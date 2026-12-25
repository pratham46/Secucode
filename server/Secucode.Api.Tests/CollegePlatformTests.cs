using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Secucode.Api.Auth;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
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

        // Whoever is no longer staff loses both, the invigilator and the author.
        await _world.WithDb(db => db.RoleAssignments.Where(a => a.UserId == invigilator.Id || a.UserId == author.Id)
            .ExecuteUpdateAsync(x => x.SetProperty(a => a.ValidTo, _world.Today.AddDays(-1))));
        await (await client.GetAsync($"/api/exams/{exam.Id}")).ExpectProblemAsync(HttpStatusCode.NotFound);
        await (await (await _world.LoginAsync(author)).DeleteAsync($"/api/exams/{exam.Id}")).ExpectProblemAsync(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task The_invigilator_sees_the_questions_only_once_the_exam_starts()
    {
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var invigilator = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var client = await _world.LoginAsync(invigilator);
        var later = await _world.ExamAsync(author.Id, s.Batch, startsIn: TimeSpan.FromMinutes(5), configure: e => e.InvigilatorId = invigilator.Id);
        var open = await _world.ExamAsync(author.Id, s.Batch, configure: e => e.InvigilatorId = invigilator.Id);
        async Task<ExamDto> Get(HttpClient c, Exam e) => await (await c.GetAsync($"/api/exams/{e.Id}")).ReadAsync<ExamDto>();

        Assert.Null((await Get(client, later)).Questions);
        Assert.NotNull((await Get(client, open)).Questions);
        Assert.NotNull((await Get(await _world.LoginAsync(author), later)).Questions);
    }

    [Fact]
    public async Task Saving_over_someone_elses_change_is_refused()
    {
        var s = await _world.SectionAsync();
        var author = await _world.LoginAsync(await _world.UserAsync(RoleNames.Faculty, s.Department));
        var exam = await (await author.PostJsonAsync("/api/exams", Request(s, new QuestionInput(null, "Q")))).ReadAsync<ExamDto>(HttpStatusCode.Created);
        var loaded = await (await author.GetAsync($"/api/exams/{exam.Id}")).ReadAsync<ExamDto>();
        var mine = Request(s, new QuestionInput(loaded.Questions![0].Id, "Q")) with { Title = "Mine", Version = loaded.Version };
        await (await author.PutJsonAsync($"/api/exams/{exam.Id}", mine with { Title = "Theirs" })).ExpectAsync(HttpStatusCode.OK);

        Assert.Contains("Someone else", await (await author.PutJsonAsync($"/api/exams/{exam.Id}", mine)).ExpectProblemAsync(HttpStatusCode.Conflict));

        var now = await (await author.GetAsync($"/api/exams/{exam.Id}")).ReadAsync<ExamDto>();
        Assert.Equal("Theirs", now.Title);
        await (await author.PutJsonAsync($"/api/exams/{exam.Id}", mine with { Version = now.Version })).ExpectAsync(HttpStatusCode.OK);
        await (await author.PutJsonAsync($"/api/exams/{exam.Id}", mine with { Version = null })).ExpectAsync(HttpStatusCode.OK);
    }

    [Fact]
    public async Task An_exam_whose_invigilator_left_can_still_be_edited_and_an_older_client_keeps_what_it_does_not_know()
    {
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var gone = await _world.UserAsync(RoleNames.Faculty, s.Department, validTo: _world.Today.AddDays(-1));
        var exam = await _world.ExamAsync(author.Id, s.Batch, configure: e => { e.InvigilatorId = gone.Id; e.PassPercent = 55; });
        var client = await _world.LoginAsync(author);

        var saved = await (await client.PutJsonAsync($"/api/exams/{exam.Id}", Request(s, new QuestionInput(null, "Q")) with { InvigilatorId = gone.Id, PassPercent = 60 })).ReadAsync<ExamDto>();
        Assert.Equal((gone.Id, 60), (saved.InvigilatorId, saved.PassPercent));
        saved = await (await client.PutJsonAsync($"/api/exams/{exam.Id}", Request(s, new QuestionInput(null, "Q")) with { PassPercent = null })).ReadAsync<ExamDto>();
        Assert.Equal((gone.Id, 60), (saved.InvigilatorId, saved.PassPercent));

        Assert.Equal(["invigilatorId"], await (await client.PostJsonAsync("/api/exams", Request(s, new QuestionInput(null, "Q")) with { InvigilatorId = gone.Id })).ValidationFieldsAsync());
    }

    [Fact]
    public async Task Rewriting_a_question_someone_was_given_starts_a_new_one_and_a_corrected_test_does_not()
    {
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var client = await _world.LoginAsync(author);
        var exam = await _world.ExamAsync(author.Id, s.Batch, questions: 1, configure: e => { e.Questions[0].Marks = 30; e.Questions[0].TestCases = [new("1", "1")]; });
        var attempt = await _world.AttemptAsync(exam.Id, (await _world.UserAsync(RoleNames.Student, s.Batch)).Id);
        async Task<QuestionDto> Save(QuestionInput q) =>
            Assert.Single((await (await client.PutJsonAsync($"/api/exams/{exam.Id}", Request(s, q))).ReadAsync<ExamDto>()).Questions!);

        Assert.Equal(attempt.QuestionId, (await Save(new QuestionInput(attempt.QuestionId, "Question 1", TestCases: [new("1", "2")]))).Id); // a wrong test put right
        Assert.Equal(attempt.QuestionId, (await Save(new QuestionInput(attempt.QuestionId, "Question one"))).Id); // a typo

        var other = await Save(new QuestionInput(attempt.QuestionId, "Something else", TestCases: [new("7", "49")]));
        Assert.NotEqual(attempt.QuestionId, other.Id);
        Assert.Equal(30, other.Marks);
        Assert.Contains("49", (await _world.LastAuditAsync()).AfterJson);
        var old = await _world.WithDb(db => db.Questions.SingleAsync(q => q.Id == attempt.QuestionId));
        Assert.Equal((true, "2"), (old.IsDeleted, old.TestCases.Single().Expected));
    }

    [Fact]
    public async Task Another_departments_bank_question_cannot_be_used()
    {
        var (mine, theirs) = (await _world.SectionAsync(), await _world.SectionAsync());
        var other = await _world.LoginAsync(await _world.UserAsync(RoleNames.Faculty, theirs.Department));
        var bank = await (await other.PostJsonAsync("/api/question-bank", new BankQuestionRequest("Theirs", "Text", theirs.Department.BranchId!.Value, null, Difficulty.Easy, 10, [new("1", "1")])))
            .ReadAsync<BankQuestionDto>(HttpStatusCode.Created);
        var author = await _world.LoginAsync(await _world.UserAsync(RoleNames.Faculty, mine.Department));

        Assert.Equal(["questions"], await (await author.PostJsonAsync("/api/exams", Request(mine, new QuestionInput(null, "Q", BankQuestionId: bank.Id)))).ValidationFieldsAsync());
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
