using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Users;
using Secucode.Contracts;

namespace Secucode.Api.Features.Account;

// What people change about their own account. Everything here asks for the current password again.
public static class AccountEndpoints
{
    public static void MapAccount(this IEndpointRouteBuilder api)
    {
        api.MapPost("/auth/change-password", ChangePasswordAsync);
        api.MapPost("/auth/change-pin", ChangePinAsync);
    }

    // Ends every session and answers with a new one, so the caller stays signed in and everyone else is out.
    private static async Task<LoginResponse> ChangePasswordAsync(ChangePasswordRequest req, AppDbContext db, Caller caller, LoginThrottle throttle,
        TokenService tokens, AuditWriter audit, TimeProvider time)
    {
        CurrentPasswordGiven(req.CurrentPassword).Password("newPassword", req.NewPassword).ThrowIfInvalid();
        using var _ = await throttle.AcquireAsync(await UsernameAsync(db, caller));
        var user = await ConfirmAsync(db, caller, throttle, audit, req.CurrentPassword);

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
        await using var tx = await db.Database.BeginTransactionAsync();
        audit.Record(user.Id, "user.change_password", "User", user.Id, branchId: user.Assignments.FirstOrDefault()?.BranchId);
        await db.SaveChangesAsync();
        await UserEndpoints.RevokeSessionsAsync(db, user.Id, time);
        var session = await AuthEndpoints.IssueAsync(db, tokens, time, user, caller.Client, replacing: null);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return session;
    }

    private static async Task<IResult> ChangePinAsync(ChangePinRequest req, AppDbContext db, Caller caller, LoginThrottle throttle, AuditWriter audit)
    {
        CurrentPasswordGiven(req.CurrentPassword).Pin("newPin", req.NewPin).ThrowIfInvalid();
        using var _ = await throttle.AcquireAsync(await UsernameAsync(db, caller));
        var user = await ConfirmAsync(db, caller, throttle, audit, req.CurrentPassword);

        user.PinHash = BCrypt.Net.BCrypt.HashPassword(req.NewPin);
        audit.Record(user.Id, "user.change_pin", "User", user.Id, branchId: user.Assignments.FirstOrDefault()?.BranchId);
        await db.SaveChangesAsync();
        return Results.NoContent();
    }

    private static Validator CurrentPasswordGiven(string? password) =>
        new Validator().Rule(!string.IsNullOrEmpty(password), "currentPassword", "Enter your current password.");

    private static async Task<string> UsernameAsync(AppDbContext db, Caller caller)
    {
        var id = caller.UserId;
        return await db.Users.Where(u => u.Id == id && u.IsActive).Select(u => u.Username).SingleOrDefaultAsync()
            ?? throw ApiException.Unauthorized("This account is deactivated.");
    }

    // Read inside the gate, so the password checked is the current one even when two changes race.
    private static async Task<User> ConfirmAsync(AppDbContext db, Caller caller, LoginThrottle throttle, AuditWriter audit, string password)
    {
        var user = (await UserEndpoints.FindAsync(db, caller.UserId))!;
        if (AuthEndpoints.PasswordIsRight(throttle, user.Username, user, password))
            return user;
        audit.Record(user.Id, "user.wrong_password", "User", user.Id);
        await db.SaveChangesAsync();
        throw ApiException.Validation("currentPassword", "That isn't your current password."); // not 401: clients read that as "session over"
    }
}
