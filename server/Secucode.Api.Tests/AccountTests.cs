using System.Net;
using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class AccountTests(ApiFixture api)
{
    private const string New = "Brand-new9";
    private readonly World _world = new(api);
    private HttpClient Anonymous => api.Factory.CreateClient();

    private async Task<TestUser> Faculty() => await _world.UserAsync(RoleNames.Faculty, (await _world.SectionAsync()).Department);

    [Fact]
    public async Task Changing_the_password_signs_out_every_other_session_but_not_this_one()
    {
        var user = await Faculty();
        var other = await _world.LoginResponseAsync(user, ClientKind.Desktop);
        var mine = await _world.LoginResponseAsync(user);

        var fresh = await (await _world.Client(mine.AccessToken).PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest(World.Password, New)))
            .ReadAsync<LoginResponse>();

        var audit = await _world.LastAuditAsync();
        Assert.Equal(("user.change_password", user.Id), (audit.Action, audit.ActorUserId));
        Assert.DoesNotContain(New, $"{audit.BeforeJson}{audit.AfterJson}{audit.Reason}");
        await (await _world.Client(fresh.AccessToken).GetAsync("/api/auth/me")).ExpectAsync(HttpStatusCode.OK);
        await (await Anonymous.PostJsonAsync("/api/auth/login", new LoginRequest(user.Username, World.Password, ClientKind.Web))).ExpectProblemAsync(HttpStatusCode.Unauthorized);
        await _world.LoginResponseAsync(user, password: New);
        // The other device tries first: its ended session must not end the new one.
        await (await Anonymous.PostJsonAsync("/api/auth/refresh", new RefreshRequest(other.RefreshToken))).ExpectProblemAsync(HttpStatusCode.Unauthorized);
        await (await Anonymous.PostJsonAsync("/api/auth/refresh", new RefreshRequest(fresh.RefreshToken))).ExpectAsync(HttpStatusCode.OK);
    }

    [Fact]
    public async Task A_wrong_current_password_changes_nothing_and_is_audited()
    {
        var user = await Faculty();
        var client = await _world.LoginAsync(user);

        // 400, not 401: the clients read a 401 as "your session is over".
        Assert.Equal(["currentPassword"], await (await client.PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest("wrong-one", New))).ValidationFieldsAsync());

        var audit = await _world.LastAuditAsync();
        Assert.Equal(("user.wrong_password", user.Id), (audit.Action, audit.ActorUserId));
        Assert.DoesNotContain("wrong-one", $"{audit.BeforeJson}{audit.AfterJson}{audit.Reason}");
        await _world.LoginResponseAsync(user);
    }

    [Fact]
    public async Task Wrong_current_passwords_share_the_sign_in_lock()
    {
        var user = await Faculty();
        var client = await _world.LoginAsync(user);
        for (var i = 0; i < 4; i++)
            await (await client.PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest("wrong", New))).ExpectAsync(HttpStatusCode.BadRequest);
        await (await client.PostJsonAsync("/api/auth/change-pin", new ChangePinRequest("wrong", "4321"))).ExpectAsync(HttpStatusCode.BadRequest);

        await (await client.PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest(World.Password, New))).ExpectProblemAsync(HttpStatusCode.TooManyRequests);
        await (await Anonymous.PostJsonAsync("/api/auth/login", new LoginRequest(user.Username, World.Password, ClientKind.Web))).ExpectProblemAsync(HttpStatusCode.TooManyRequests);

        api.Time.Advance(TimeSpan.FromMinutes(5) + TimeSpan.FromSeconds(1));
        await (await client.PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest(World.Password, New))).ExpectAsync(HttpStatusCode.OK);
    }

    [Fact]
    public async Task New_passwords_and_pins_follow_the_same_rules_as_everywhere_else()
    {
        var client = await _world.LoginAsync(await Faculty());
        Assert.Equal(["newPassword"], await (await client.PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest(World.Password, "12345"))).ValidationFieldsAsync());
        Assert.Equal(["currentPassword", "newPassword"], await (await client.PostJsonAsync("/api/auth/change-password", new { })).ValidationFieldsAsync());
        foreach (var bad in new[] { "123", "1234567", "12a4", "1234\n", "१२३४" })
            Assert.Equal(["newPin"], await (await client.PostJsonAsync("/api/auth/change-pin", new ChangePinRequest(World.Password, bad))).ValidationFieldsAsync());
    }

    [Fact]
    public async Task A_student_changes_their_pin()
    {
        var student = await _world.UserAsync(RoleNames.Student, (await _world.SectionAsync()).Batch);
        var client = await _world.LoginAsync(student);

        await (await client.PostJsonAsync("/api/auth/change-pin", new ChangePinRequest(World.Password, "908172"))).ExpectAsync(HttpStatusCode.NoContent);

        var hash = await _world.WithDb(db => db.Users.Where(u => u.Id == student.Id).Select(u => u.PinHash).SingleAsync());
        Assert.True(BCrypt.Net.BCrypt.Verify("908172", hash));
        var audit = await _world.LastAuditAsync();
        Assert.Equal("user.change_pin", audit.Action);
        Assert.DoesNotContain("908172", $"{audit.BeforeJson}{audit.AfterJson}{audit.Reason}");
    }

    [Fact]
    public async Task Both_need_a_signed_in_active_user()
    {
        await (await Anonymous.PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest(World.Password, New))).ExpectProblemAsync(HttpStatusCode.Unauthorized);
        await (await Anonymous.PostJsonAsync("/api/auth/change-pin", new ChangePinRequest(World.Password, "4321"))).ExpectProblemAsync(HttpStatusCode.Unauthorized);

        var user = await Faculty();
        var client = await _world.LoginAsync(user);
        await _world.WithDb(db => db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false)));
        await (await client.PostJsonAsync("/api/auth/change-password", new ChangePasswordRequest(World.Password, New))).ExpectProblemAsync(HttpStatusCode.Unauthorized);
    }
}
