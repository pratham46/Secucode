using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Users;
using Secucode.Contracts;

namespace Secucode.Api.Auth;

public static class AuthEndpoints
{
    public static void MapAuth(this IEndpointRouteBuilder api)
    {
        var g = api.MapGroup("/auth");
        g.MapPost("/login", LoginAsync).AllowAnonymous();
        g.MapPost("/refresh", RefreshAsync).AllowAnonymous();
        g.MapPost("/logout", LogoutAsync);
        g.MapGet("/me", MeAsync);
    }

    private static async Task<LoginResponse> LoginAsync(LoginRequest req, AppDbContext db, TokenService tokens, LoginThrottle throttle,
        AuditWriter audit, TimeProvider time)
    {
        new Validator()
            .Rule(!string.IsNullOrWhiteSpace(req.Username), "username", "Username is required.")
            .Rule(!string.IsNullOrEmpty(req.Password), "password", "Password is required.")
            .ThrowIfInvalid();

        var username = req.Username.Trim();
        // Nobody can have such a name. Keeps "pin:42" (the lock on student 42's exam PIN) out of reach of this form,
        // and "ásha", which the database reads as "asha", from being a fresh set of tries.
        if (!UserRules.IsUsername(username))
            throw ApiException.Unauthorized("Invalid username or password.");
        using var _ = await throttle.AcquireAsync(username);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Username == username);
        if (!PasswordIsRight(throttle, username, user, req.Password))
        {
            audit.Record(null, "auth.login_failed", "User", username);
            await db.SaveChangesAsync();
            throw ApiException.Unauthorized("Invalid username or password.");
        }

        audit.Record(user.Id, "auth.login", "User", user.Id, after: new { req.Client });
        var response = await IssueAsync(db, tokens, time, user, req.Client, replacing: null);
        await db.SaveChangesAsync();
        return response;
    }

    private static readonly string NobodysHash = BCrypt.Net.BCrypt.HashPassword(Guid.NewGuid().ToString());

    // Every password check counts towards one lock per username. Hold the username's gate (AcquireAsync) from here until the result is saved.
    internal static bool PasswordIsRight(LoginThrottle throttle, string username, [NotNullWhen(true)] User? user, string password)
    {
        if (throttle.IsLocked(username))
            throw ApiException.TooManyRequests("Too many failed attempts. Try again in a few minutes.");
        var right = BCrypt.Net.BCrypt.Verify(password, user?.PasswordHash ?? NobodysHash); // also for unknown names, so the time taken doesn't tell them apart
        if (user is null || !user.IsActive || !right)
        {
            throttle.Fail(username);
            return false;
        }
        throttle.Succeed(username);
        return true;
    }

    private static async Task<LoginResponse> RefreshAsync(RefreshRequest req, AppDbContext db, TokenService tokens, TimeProvider time)
    {
        var hash = TokenService.Hash(req.RefreshToken ?? "");
        var now = time.UtcNow();
        var rt = await db.RefreshTokens.SingleOrDefaultAsync(t => t.TokenHash == hash)
            ?? throw ApiException.Unauthorized("Invalid refresh token.");

        // Ended by signing out or a new password, not swapped for a newer token: nothing was stolen, so other sessions stay.
        if (rt is { RevokedAt: not null, ReplacedById: null })
            throw ApiException.Unauthorized("Your session ended. Please sign in again.");

        // Conditional revoke makes rotation atomic: only one concurrent refresh can win.
        var won = rt.RevokedAt is null && rt.ExpiresAt > now
            && await db.RefreshTokens.Where(t => t.Id == rt.Id && t.RevokedAt == null)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now)) == 1;
        if (rt.RevokedAt is not null || (!won && rt.ExpiresAt > now))
        {
            // A rotated token came back: assume it was stolen and sign the user out everywhere. Once its own session
            // is over there is nothing left to protect, and an old token must not be able to end later sessions.
            if (rt.RevokedAt is null || await SessionIsOpenAsync(db, rt))
                await db.RefreshTokens.Where(t => t.UserId == rt.UserId && t.RevokedAt == null)
                    .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now));
            throw ApiException.Unauthorized("This session was already used. Please sign in again.");
        }
        if (rt.ExpiresAt <= now)
            throw ApiException.Unauthorized("Your session expired. Please sign in again.");

        var user = await db.Users.SingleAsync(u => u.Id == rt.UserId);
        if (!user.IsActive)
            throw ApiException.Unauthorized("This account is deactivated.");

        var response = await IssueAsync(db, tokens, time, user, rt.Client, replacing: rt);
        await db.SaveChangesAsync();
        return response;
    }

    // Follows the token to the newest one of its session.
    private static async Task<bool> SessionIsOpenAsync(AppDbContext db, RefreshToken rt)
    {
        var tokens = await db.RefreshTokens.Where(t => t.UserId == rt.UserId).Select(t => new { t.Id, t.ReplacedById, t.RevokedAt }).ToDictionaryAsync(t => t.Id);
        var last = tokens[rt.Id];
        while (last.ReplacedById is { } next)
            last = tokens[next];
        return last.RevokedAt is null;
    }

    private static async Task<IResult> LogoutAsync(RefreshRequest req, AppDbContext db, Caller caller, TimeProvider time)
    {
        var hash = TokenService.Hash(req.RefreshToken ?? "");
        var userId = caller.UserId;
        var rt = await db.RefreshTokens.SingleOrDefaultAsync(t => t.TokenHash == hash && t.UserId == userId);
        if (rt is { RevokedAt: null })
        {
            rt.RevokedAt = time.UtcNow();
            await db.SaveChangesAsync();
        }
        return Results.NoContent();
    }

    private static async Task<MeResponse> MeAsync(Caller caller, AppDbContext db)
    {
        var userId = caller.UserId;
        var user = await db.Users.Include(u => u.Assignments).ThenInclude(a => a.Role).AsNoTracking()
            .SingleOrDefaultAsync(u => u.Id == userId && u.IsActive)
            ?? throw ApiException.Unauthorized("This account is deactivated.");

        var capabilities = (await caller.ActiveAssignmentsAsync())
            .SelectMany(a => a.Role.Capabilities.Select(c => new EffectiveCapabilityDto(c.Capability, c.Reach, a.Scope.ToDto(), a.Role.Name)))
            .ToList();
        return new MeResponse(user.ToDto(caller.Today), capabilities);
    }

    internal static async Task<LoginResponse> IssueAsync(AppDbContext db, TokenService tokens, TimeProvider time, User user,
        ClientKind client, RefreshToken? replacing)
    {
        var now = time.UtcNow();
        var (access, expires) = tokens.CreateAccessToken(user.Id, client);
        var raw = TokenService.NewRefreshToken();
        var refresh = new RefreshToken
        {
            UserId = user.Id, Client = client, TokenHash = TokenService.Hash(raw),
            CreatedAt = now, ExpiresAt = now.AddDays(tokens.RefreshTokenDays),
        };
        db.RefreshTokens.Add(refresh);
        if (replacing is not null)
        {
            replacing.RevokedAt = now;
            replacing.ReplacedBy = refresh;
        }

        await db.Entry(user).Collection(u => u.Assignments).Query().Include(a => a.Role).LoadAsync();
        return new LoginResponse(access, raw, expires, user.ToDto(time.Today()));
    }
}
