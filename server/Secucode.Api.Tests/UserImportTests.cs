using System.Net;
using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class UserImportTests(ApiFixture api)
{
    private const string Secret = "Zx-secret-77";
    private const string Pin = "480615";
    private readonly World _world = new(api);

    private sealed record Names(string Department, string Year, string Batch);

    private Task<Names> NamesAsync(Section s) => _world.WithDb(async db => new Names(
        (await db.Branches.SingleAsync(b => b.Id == s.BranchId)).Name,
        (await db.Classes.SingleAsync(c => c.Id == s.ClassId)).Name,
        (await db.Batches.SingleAsync(b => b.Id == s.BatchId)).Name));

    private static ImportUserRow Student(Names n, string? username = null) =>
        new(username ?? World.Unique("s"), "Neha Sharma", "neha@college.edu", Secret, Pin, "Student", n.Department, n.Year, n.Batch);

    private static ImportUserRow Staff(Names n, string role = "Faculty") =>
        new(World.Unique("t"), "Rahul Patil", null, Secret, null, role, n.Department, null, null);

    private static Task<HttpResponseMessage> Send(HttpClient c, bool dryRun, params ImportUserRow[] rows) =>
        c.PostJsonAsync("/api/users/import", new ImportUsersRequest(rows, dryRun));

    private Task<int> CountAsync(params ImportUserRow[] rows)
    {
        var names = rows.Select(r => r.Username!.Trim()).ToList();
        return _world.WithDb(db => db.Users.CountAsync(u => names.Contains(u.Username)));
    }

    [Fact]
    public async Task HOD_imports_students_and_staff_who_can_sign_in_with_one_audit_row_each()
    {
        var s = await _world.SectionAsync();
        var n = await NamesAsync(s);
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        // Names are matched whatever their case and with stray spaces, as people type them in a spreadsheet.
        var student = Student(n) with { Role = " STUDENT ", Department = n.Department.ToUpperInvariant(), Year = $" {n.Year} ", FullName = " Neha Sharma " };
        var staff = Staff(n);
        var before = await _world.AuditCountAsync();

        var result = await (await Send(hod, false, student, staff)).ReadAsync<ImportResult>();

        Assert.Equal(2, result.Created);
        Assert.Empty(result.Errors);
        Assert.Equal(before + 2, await _world.AuditCountAsync());
        var audits = await _world.WithDb(db => db.AuditLog.AsNoTracking().OrderByDescending(e => e.Id).Take(2).ToListAsync());
        Assert.All(audits, a =>
        {
            Assert.Equal(("user.create", s.BranchId), (a.Action, a.BranchId));
            Assert.DoesNotContain(Secret, a.AfterJson);
            Assert.DoesNotContain(Pin, a.AfterJson);
        });
        var user = await _world.WithDb(db => db.Users.Include(u => u.Assignments).AsNoTracking().SingleAsync(u => u.Username == student.Username));
        Assert.Equal("Neha Sharma", user.FullName);
        Assert.Equal(s.Batch, Assert.Single(user.Assignments).Scope);
        Assert.True(BCrypt.Net.BCrypt.Verify(Pin, user.PinHash));
        await _world.LoginResponseAsync(new TestUser(user.Id, user.Username), password: Secret);
        await _world.LoginResponseAsync(new TestUser(0, staff.Username!), password: Secret);
    }

    [Fact]
    public async Task One_bad_row_creates_nobody()
    {
        var s = await _world.SectionAsync();
        var n = await NamesAsync(s);
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        ImportUserRow[] rows = [Student(n), Student(n) with { FullName = " " }, Student(n)];
        var before = await _world.AuditCountAsync();

        var result = await (await Send(hod, false, rows)).ReadAsync<ImportResult>();

        Assert.Equal(0, result.Created);
        Assert.Equal(2, Assert.Single(result.Errors).Row);
        Assert.Equal(0, await CountAsync(rows));
        Assert.Equal(before, await _world.AuditCountAsync());
    }

    [Fact]
    public async Task A_dry_run_reports_the_same_problems_and_creates_nobody()
    {
        var s = await _world.SectionAsync();
        var n = await NamesAsync(s);
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        var good = Student(n);

        Assert.Empty((await (await Send(hod, true, good)).ReadAsync<ImportResult>()).Errors);
        Assert.Equal(0, await CountAsync(good));

        ImportUserRow[] bad = [good, Student(n) with { Role = "Wizard" }];
        var dry = await (await Send(hod, true, bad)).ReadAsync<ImportResult>();
        var real = await (await Send(hod, false, bad)).ReadAsync<ImportResult>();
        Assert.NotEmpty(dry.Errors);
        Assert.Equal(dry.Errors, real.Errors);
    }

    // The import must never be a way around the rules for adding one person.
    [Fact]
    public async Task Scope_and_rank_are_enforced_per_row_exactly_like_adding_one_person()
    {
        var mine = await _world.SectionAsync();
        var other = await _world.SectionAsync();
        var (m, o) = (await NamesAsync(mine), await NamesAsync(other));
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, mine.Department));
        var coordinator = await _world.LoginAsync(await _world.UserAsync(RoleNames.ClassCoordinator, mine.Year));

        (HttpClient Caller, ImportUserRow Row, Section Section)[] refused =
        [
            (hod, Staff(o), other),                                               // another department
            (hod, Student(o), other),
            (hod, Staff(m, "HOD"), mine),                                         // own rank
            (hod, Staff(m, "Principal") with { Department = null }, mine),        // above own rank
            (hod, Staff(m, "Super Admin") with { Department = null }, mine),
            (hod, Staff(m, "Sub-HOD") with { Year = m.Year }, mine),              // a level the role can't have
            (hod, Student(m) with { Batch = null }, mine),                        // students need a batch
            (hod, Student(m) with { Pin = null }, mine),                          // and a PIN
            (coordinator, Staff(m) with { Year = m.Year }, mine),                 // may enrol students, not staff
            (coordinator, Student(o), other),
        ];
        foreach (var (caller, row, section) in refused)
        {
            var single = new CreateUserRequest(row.Username!, row.Password!, row.FullName!, row.Email, row.Pin,
                [new AssignmentRequest(await _world.RoleIdAsync(row.Role!), row.Department is null ? null : section.BranchId,
                    row.Year is null ? null : section.ClassId, row.Batch is null ? null : section.BatchId, null, null)]);
            var res = await caller.PostJsonAsync("/api/users", single);
            var body = await res.Content.ReadAsStringAsync();
            Assert.True((int)res.StatusCode is 400 or 403, $"{row.Role}: {res.StatusCode}");

            var result = await (await Send(caller, false, row)).ReadAsync<ImportResult>();

            Assert.Equal(0, result.Created);
            // Same rule, same words.
            Assert.Contains(System.Text.Json.JsonSerializer.Serialize(Assert.Single(result.Errors).Message, Json.Options).Trim('"'), body);
        }
        Assert.Equal(0, await CountAsync(refused.Select(r => r.Row).ToArray()));
        Assert.Equal(1, (await (await Send(coordinator, false, Student(m))).ReadAsync<ImportResult>()).Created);
    }

    [Fact]
    public async Task Usernames_repeated_in_the_file_or_already_taken_are_reported()
    {
        var s = await _world.SectionAsync();
        var n = await NamesAsync(s);
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        var existing = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var twice = World.Unique("twin");
        ImportUserRow[] rows = [Student(n, twice), Student(n), Student(n, $" {twice.ToUpperInvariant()} "), Student(n, existing.Username.ToUpperInvariant())];

        var result = await (await Send(hod, false, rows)).ReadAsync<ImportResult>();

        Assert.Equal(0, result.Created);
        Assert.Equal([1, 3, 4], result.Errors.Select(e => e.Row).ToArray());
        Assert.Contains("more than once", result.Errors[0].Message);
        Assert.Contains("taken", result.Errors[2].Message);
    }

    [Fact]
    public async Task Every_problem_in_a_row_is_reported_without_repeating_the_password_or_pin()
    {
        var s = await _world.SectionAsync();
        var n = await NamesAsync(s);
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        // A shifted row puts the secrets in the wrong columns, so no cell may come back in a message.
        ImportUserRow[] rows =
        [
            new("a b", "", "no-at-sign", "x9!", "77", "Student", n.Department, n.Year, "No such batch"),
            new("asha k", "Kulkarni", "Asha", Secret, "asha@x", Secret, Pin, Secret, Pin),
            new(null, null, null, null, null, null, null, null, null),
        ];

        var res = await Send(hod, true, rows);
        var body = await res.Content.ReadAsStringAsync();
        var result = await res.ReadAsync<ImportResult>();

        Assert.Equal(6, result.Errors.Count(e => e.Row == 1)); // username, name, email, password, PIN, batch
        Assert.Contains(result.Errors, e => e.Row == 3 && e.Message.Contains("role", StringComparison.OrdinalIgnoreCase));
        foreach (var secret in new[] { Secret, Pin, "x9!", "\"77", "asha@x" })
            Assert.DoesNotContain(secret, body);
    }

    [Fact]
    public async Task Cells_are_text_so_leading_zeros_and_formula_characters_survive()
    {
        var s = await _world.SectionAsync();
        var n = await NamesAsync(s);
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));
        var row = Student(n) with { FullName = "=Asha, \"AK\"\nKulkarni", Password = " =1+1 ok ", Pin = "0042" };

        Assert.Equal(1, (await (await Send(hod, false, row)).ReadAsync<ImportResult>()).Created);

        var user = await _world.WithDb(db => db.Users.AsNoTracking().SingleAsync(u => u.Username == row.Username));
        Assert.Equal(row.FullName, user.FullName);
        Assert.True(BCrypt.Net.BCrypt.Verify("0042", user.PinHash));
        await _world.LoginResponseAsync(new TestUser(user.Id, user.Username), password: " =1+1 ok ");
    }

    [Fact]
    public async Task Only_people_who_manage_users_can_import_and_only_500_at_a_time()
    {
        var s = await _world.SectionAsync();
        var n = await NamesAsync(s);
        var faculty = await _world.LoginAsync(await _world.UserAsync(RoleNames.Faculty, s.Department));
        var hod = await _world.LoginAsync(await _world.UserAsync(RoleNames.Hod, s.Department));

        await (await Send(faculty, true, Student(n))).ExpectProblemAsync(HttpStatusCode.Forbidden);
        Assert.Equal(["rows"], await (await Send(hod, true)).ValidationFieldsAsync());
        Assert.Equal(["rows"], await (await hod.PostJsonAsync("/api/users/import", new { dryRun = true })).ValidationFieldsAsync());
        Assert.Equal(["rows"], await (await hod.PostJsonAsync("/api/users/import", new { dryRun = true, rows = new object?[] { null } })).ValidationFieldsAsync());
        var many = Enumerable.Range(0, 501).Select(_ => Student(n)).ToArray();
        Assert.Equal(["rows"], await (await Send(hod, true, many)).ValidationFieldsAsync());
        Assert.Empty((await (await Send(hod, true, many[..500])).ReadAsync<ImportResult>()).Errors);
    }
}
