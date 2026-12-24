using System.Net;
using Secucode.Api.Auth;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class QuestionBankTests(ApiFixture api)
{
    private const string Url = "/api/question-bank";
    private readonly World _world = new(api);

    private static BankQuestionRequest Request(int branchId, string? title = null) =>
        new(title ?? World.Unique("Sum"), "Add two numbers.", branchId, null, Difficulty.Easy, 10, [new("2 3", "5", IsSample: true)]);

    private async Task<HttpClient> LoginAsync(string role, Scope scope) => await _world.LoginAsync(await _world.UserAsync(role, scope));

    private static async Task<BankQuestionDto> CreateAsync(HttpClient client, BankQuestionRequest req) =>
        await (await client.PostJsonAsync(Url, req)).ReadAsync<BankQuestionDto>(HttpStatusCode.Created);

    private static async Task<PageDto<BankQuestionDto>> ListAsync(HttpClient client, string query = "") =>
        await (await client.GetAsync($"{Url}?{query}")).ReadAsync<PageDto<BankQuestionDto>>();

    [Fact]
    public async Task A_question_is_created_changed_and_deleted_with_its_whitespace_kept_and_every_step_audited()
    {
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var client = await _world.LoginAsync(author);
        TestCaseDto[] tests = [new("  2\n 3 \n", " 5\n", IsSample: true), new("", "0", Weight: 3)];

        var created = await CreateAsync(client, Request(s.BranchId, "  Sum of two  ") with { TestCases = tests, Marks = 25, Difficulty = Difficulty.Hard });
        Assert.Equal(("Sum of two", 25, Difficulty.Hard, author.Id, "Faculty Tester", 0, true),
            (created.Title, created.Marks, created.Difficulty, created.OwnerId, created.OwnerName, created.UsedInExams, created.CanEdit));
        Assert.Equal(tests, created.TestCases);
        var audit = await _world.LastAuditAsync();
        Assert.Equal(("bank_question.create", created.Id.ToString(), s.BranchId, author.Id), (audit.Action, audit.EntityId, audit.BranchId, audit.ActorUserId));

        var updated = await (await client.PutJsonAsync($"{Url}/{created.Id}", Request(s.BranchId, "Sum") with { TestCases = null })).ReadAsync<BankQuestionDto>();
        Assert.Equal(("Sum", 0), (updated.Title, updated.TestCases.Count));
        Assert.Equal("Sum", (await (await client.GetAsync($"{Url}/{created.Id}")).ReadAsync<BankQuestionDto>()).Title);
        audit = await _world.LastAuditAsync();
        Assert.Equal("bank_question.update", audit.Action);
        Assert.Contains("Sum of two", audit.BeforeJson);

        await (await client.DeleteAsync($"{Url}/{created.Id}")).ExpectAsync(HttpStatusCode.NoContent);
        Assert.Equal("bank_question.delete", (await _world.LastAuditAsync()).Action);
        await (await client.GetAsync($"{Url}/{created.Id}")).ExpectProblemAsync(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Everyone_with_the_permission_in_the_department_sees_a_question_but_only_its_owner_or_the_whole_departments_head_changes_it()
    {
        var s = await _world.SectionAsync();
        var other = await _world.SectionAsync();
        var question = await CreateAsync(await LoginAsync(RoleNames.Faculty, s.Department), Request(s.BranchId));
        var batchHead = World.Unique("Batch head");
        await _world.CustomRoleAsync(batchHead, 350, ScopeLevels.Batch, (Capability.ManageQuestionBank, Reach.InScope));

        async Task Check(string role, Scope scope, bool sees, bool edits)
        {
            var client = await LoginAsync(role, scope);
            Assert.Equal(sees, (await ListAsync(client, $"search={question.Title}")).Total == 1);
            var get = await client.GetAsync($"{Url}/{question.Id}");
            if (sees) Assert.Equal(edits, (await get.ReadAsync<BankQuestionDto>()).CanEdit);
            else await get.ExpectProblemAsync(HttpStatusCode.NotFound);

            var put = await client.PutJsonAsync($"{Url}/{question.Id}", Request(s.BranchId, question.Title));
            await put.ExpectAsync(edits ? HttpStatusCode.OK : sees ? HttpStatusCode.Forbidden : HttpStatusCode.NotFound);
            if (!edits) await (await client.DeleteAsync($"{Url}/{question.Id}")).ExpectProblemAsync(sees ? HttpStatusCode.Forbidden : HttpStatusCode.NotFound);
        }

        await Check(RoleNames.Faculty, s.Department, sees: true, edits: false);
        await Check(RoleNames.Faculty, s.Batch, sees: true, edits: false);
        await Check(batchHead, s.Batch, sees: true, edits: false); // in scope, but not over the whole department
        await Check(RoleNames.Hod, s.Department, sees: true, edits: true);
        await Check(RoleNames.Principal, Scope.Institution, sees: true, edits: true);
        await Check(RoleNames.Faculty, other.Department, sees: false, edits: false);
        await Check(RoleNames.Hod, other.Department, sees: false, edits: false);
    }

    [Fact]
    public async Task Without_the_permission_nothing_in_the_bank_is_available()
    {
        var s = await _world.SectionAsync();
        var question = await CreateAsync(await LoginAsync(RoleNames.Faculty, s.Department), Request(s.BranchId));

        foreach (var client in new[] { await LoginAsync(RoleNames.Student, s.Batch), await LoginAsync(RoleNames.ClassCoordinator, s.Year) })
        {
            await (await client.GetAsync(Url)).ExpectProblemAsync(HttpStatusCode.Forbidden);
            await (await client.GetAsync($"{Url}/{question.Id}")).ExpectProblemAsync(HttpStatusCode.Forbidden);
            await (await client.PostJsonAsync(Url, Request(s.BranchId))).ExpectProblemAsync(HttpStatusCode.Forbidden);
            await (await client.PutJsonAsync($"{Url}/{question.Id}", Request(s.BranchId))).ExpectProblemAsync(HttpStatusCode.Forbidden);
            await (await client.DeleteAsync($"{Url}/{question.Id}")).ExpectProblemAsync(HttpStatusCode.Forbidden);
            await (await client.PostJsonAsync($"{Url}/try", new TryCodeRequest("Python", "print(1)", [new("", "1")]))).ExpectProblemAsync(HttpStatusCode.Forbidden);
        }
    }

    [Fact]
    public async Task A_question_can_only_be_put_in_a_department_the_caller_works_in()
    {
        var s = await _world.SectionAsync();
        var other = await _world.SectionAsync();
        var client = await LoginAsync(RoleNames.Faculty, s.Department);
        var question = await CreateAsync(client, Request(s.BranchId));

        await (await client.PostJsonAsync(Url, Request(other.BranchId))).ExpectProblemAsync(HttpStatusCode.Forbidden);
        await (await client.PutJsonAsync($"{Url}/{question.Id}", Request(other.BranchId))).ExpectProblemAsync(HttpStatusCode.Forbidden);

        var principal = await LoginAsync(RoleNames.Principal, Scope.Institution);
        await (await principal.PutJsonAsync($"{Url}/{question.Id}", Request(other.BranchId))).ExpectAsync(HttpStatusCode.OK);
        await (await client.GetAsync($"{Url}/{question.Id}")).ExpectProblemAsync(HttpStatusCode.NotFound); // moved away, so the owner no longer sees it
    }

    [Fact]
    public async Task Bad_input_is_refused_field_by_field()
    {
        var s = await _world.SectionAsync();
        var client = await LoginAsync(RoleNames.Principal, Scope.Institution);
        var good = Request(s.BranchId);
        async Task Refused(string field, BankQuestionRequest r) => Assert.Equal([field], await (await client.PostJsonAsync(Url, r)).ValidationFieldsAsync());

        await Refused("title", good with { Title = "  " });
        await Refused("title", good with { Title = new string('x', 201) });
        await Refused("text", good with { Text = "" });
        await Refused("text", good with { Text = new string('x', 10_001) });
        await Refused("branchId", good with { BranchId = 999_999 });
        await Refused("subjectId", good with { SubjectId = 999_999 });
        await Refused("difficulty", good with { Difficulty = (Difficulty)9 });
        await Refused("marks", good with { Marks = 0 });
        await Refused("marks", good with { Marks = 1001 });
        await Refused("testCases", good with { TestCases = [new("1", " \n")] });
        await Refused("testCases", good with { TestCases = [new("1", "1", Weight: 0)] });
        await Refused("testCases", good with { TestCases = Enumerable.Repeat(new TestCaseDto("1", "1"), 21).ToList() });
    }

    [Fact]
    public async Task The_list_is_searched_filtered_and_paged_newest_change_first()
    {
        var s = await _world.SectionAsync();
        var other = await _world.SectionAsync();
        var client = await LoginAsync(RoleNames.Principal, Scope.Institution);
        var subject = await _world.WithDb(async db =>
        {
            var x = new Data.Entities.Subject { Name = World.Unique("DSA") };
            db.Subjects.Add(x);
            await db.SaveChangesAsync();
            return x.Id;
        });
        var word = World.Unique("needle");
        var inTitle = await CreateAsync(client, Request(s.BranchId, $"100% {word}") with { SubjectId = subject });
        api.Time.Advance(TimeSpan.FromSeconds(1));
        var inText = await CreateAsync(client, Request(other.BranchId) with { Text = $"Find the {word} here.", Difficulty = Difficulty.Hard });
        async Task Finds(string query, params int[] ids) => Assert.Equal(ids, (await ListAsync(client, query)).Items.Select(q => q.Id));

        await Finds($"search={word}", inText.Id, inTitle.Id);
        await Finds($"search=%20{word.ToUpperInvariant()}%20", inText.Id, inTitle.Id);
        await Finds($"search=100%25%20{word}", inTitle.Id);
        await Finds($"search={word}&subjectId={subject}", inTitle.Id);
        await Finds($"search={word}&difficulty=Hard", inText.Id);
        await Finds($"search={word}&branchId={s.BranchId}", inTitle.Id);
        await Finds($"search={word}&page=2");

        for (var i = 0; i < 26; i++)
            await CreateAsync(client, Request(s.BranchId));
        var second = await ListAsync(client, $"branchId={s.BranchId}&page=2");
        Assert.Equal((27, 2, 25, 2), (second.Total, second.Page, second.PageSize, second.Items.Count));
        Assert.Equal(inTitle.Id, second.Items[^1].Id);
    }

    [Fact]
    public async Task Exams_keep_their_copy_when_the_bank_question_is_changed_or_deleted()
    {
        var s = await _world.SectionAsync();
        var client = await LoginAsync(RoleNames.Faculty, s.Department);
        var question = await CreateAsync(client, Request(s.BranchId));
        ExamRequest Exam(params QuestionInput[] questions) => new(World.Unique("Exam"), _world.Now.AddDays(1), _world.Now.AddDays(1).AddHours(2), 60,
            ExamMode.WebAllowed, true, s.BranchId, null, null, true, true, true, true, questions);
        var copy = new QuestionInput(null, question.Text, question.Marks, question.TestCases, question.Id);
        var exam = await (await client.PostJsonAsync("/api/exams", Exam(copy, copy))).ReadAsync<ExamDto>(HttpStatusCode.Created);
        await (await client.PostJsonAsync("/api/exams", Exam(copy))).ExpectAsync(HttpStatusCode.Created);

        var changed = await (await client.PutJsonAsync($"{Url}/{question.Id}", Request(s.BranchId) with { Text = "Changed", Marks = 99, TestCases = [] })).ReadAsync<BankQuestionDto>();
        Assert.Equal(2, changed.UsedInExams); // exams, not copies
        await (await client.DeleteAsync($"{Url}/{question.Id}")).ExpectAsync(HttpStatusCode.NoContent);

        var kept = (await (await client.GetAsync($"/api/exams/{exam.Id}")).ReadAsync<ExamDto>()).Questions!;
        Assert.Equal(2, kept.Count);
        Assert.All(kept, q => Assert.Equal((question.Text, question.Marks, (int?)null), (q.Text, q.Marks, q.BankQuestionId)));
        Assert.All(kept, q => Assert.Equal(question.TestCases, q.TestCases));
    }

    [Fact]
    public async Task Trying_a_solution_runs_it_against_the_tests_that_were_sent()
    {
        var s = await _world.SectionAsync();
        var client = await LoginAsync(RoleNames.Faculty, s.Department);
        async Task<HttpResponseMessage> Try(string language, string code, params TestCaseDto[] tests) =>
            await client.PostJsonAsync($"{Url}/try", new TryCodeRequest(language, code, tests));

        var results = await (await Try("Python", "print(int(input()) * 2)", new("2", "4", IsSample: true), new("3", "7", Weight: 5))).ReadAsync<List<TestResultDto>>();
        Assert.Equal([(true, true, 1), (false, false, 5)], results.Select(r => (r.Passed, r.IsSample, r.Weight)));
        Assert.Equal(("3", "7", "6"), (results[1].Input, results[1].Expected, results[1].Actual!.Trim()));

        Assert.Equal(["language"], await (await Try("COBOL", "x", new TestCaseDto("", "1"))).ValidationFieldsAsync());
        Assert.Equal(["code"], await (await Try("Python", " ", new TestCaseDto("", "1"))).ValidationFieldsAsync());
        Assert.Equal(["code"], await (await Try("Python", new string('x', 65_537), new TestCaseDto("", "1"))).ValidationFieldsAsync());
        Assert.Equal(["testCases"], await (await Try("Python", "print(1)")).ValidationFieldsAsync());
        Assert.Equal(["testCases"], await (await Try("Python", "print(1)", new TestCaseDto("", ""))).ValidationFieldsAsync());

        for (var i = 6; i < 10; i++)
            await Try("COBOL", "x");
        await (await Try("COBOL", "x")).ExpectProblemAsync(HttpStatusCode.TooManyRequests); // shares the limit on running code
    }
}
