using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Contracts;

namespace Secucode.Api.Features.Users;

public static class UserEndpoints
{
    private const int PageSize = 50;

    public static void MapUsers(this IEndpointRouteBuilder api)
    {
        var g = api.MapGroup("/users");
        g.MapGet("", ListAsync);
        g.MapPost("", CreateAsync);
        g.MapGet("/{id:int}", GetAsync);
        g.MapPut("/{id:int}", UpdateAsync);
        g.MapDelete("/{id:int}", DeactivateAsync);
        g.MapPost("/{id:int}/reset-password", ResetPasswordAsync);
        g.MapPost("/{id:int}/reset-pin", ResetPinAsync);
    }

    public static Task<User?> FindAsync(AppDbContext db, int id) =>
        db.Users.Include(u => u.Assignments).ThenInclude(a => a.Role).SingleOrDefaultAsync(u => u.Id == id);

    private static async Task<PageDto<UserDto>> ListAsync(AppDbContext db, Caller caller, int? roleId, int? branchId, string? search, int? page)
    {
        if (!await caller.HasAnywhereAsync(Capability.ManageUsers) && !await caller.HasAnywhereAsync(Capability.AssignRoles))
            throw ApiException.Forbidden("You can't view users.");

        var q = db.Users.Include(u => u.Assignments).ThenInclude(a => a.Role).AsNoTracking();
        if (roleId is not null) q = q.Where(u => u.Assignments.Any(a => a.RoleId == roleId));
        if (branchId is not null) q = q.Where(u => u.Assignments.Any(a => a.BranchId == branchId));
        if (!string.IsNullOrWhiteSpace(search)) q = q.Where(u => u.Username.Contains(search) || u.FullName.Contains(search));

        // ponytail: visibility is filtered in memory; fine for one college, push into SQL if users reach tens of thousands
        var visible = new List<User>();
        foreach (var u in await q.OrderBy(u => u.Username).ToListAsync())
            if (await caller.CanManageUserAsync(Capability.ManageUsers, u) || await caller.CanManageUserAsync(Capability.AssignRoles, u))
                visible.Add(u);

        var p = Math.Max(page ?? 1, 1);
        var items = visible.Skip((p - 1) * PageSize).Take(PageSize).Select(u => u.ToDto(caller.Today)).ToList();
        return new PageDto<UserDto>(items, visible.Count, p, PageSize);
    }

    private static async Task<IResult> CreateAsync(CreateUserRequest req, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        var username = req.Username?.Trim() ?? "";
        new Validator()
            .NewPerson(username, req.FullName, req.Email, req.Password, req.Pin)
            .Rule(req.Assignments is { Count: > 0 }, "assignments", "Give the user at least one role.")
            .ThrowIfInvalid();
        if (await db.Users.AnyAsync(u => u.Username == username))
            throw ApiException.Conflict($"The username '{username}' is taken.");

        var now = time.UtcNow();
        var user = NewUser(username, req.FullName!, req.Email, now);
        foreach (var a in req.Assignments!)
            user.Assignments.Add(await AssignmentRules.BuildAsync(db, caller, a, user.Assignments, req.Pin is not null, forNewUser: true, now));

        SetSecrets(user, req.Password!, req.Pin);
        await AddAsync(db, caller, audit, [user]);
        return Results.Created($"/api/users/{user.Id}", user.ToDto(caller.Today));
    }

    internal static User NewUser(string username, string fullName, string? email, DateTime now) => new()
    {
        Username = username, FullName = fullName.Trim(), Email = string.IsNullOrWhiteSpace(email) ? null : email.Trim(), CreatedAt = now,
    };

    internal static void SetSecrets(User user, string password, string? pin)
    {
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(password);
        user.PinHash = pin is null ? null : BCrypt.Net.BCrypt.HashPassword(pin);
    }

    // One transaction: everybody and their audit rows are saved, or nobody is.
    internal static async Task AddAsync(AppDbContext db, Caller caller, AuditWriter audit, IReadOnlyList<User> users)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        db.Users.AddRange(users);
        await db.SaveChangesAsync();
        foreach (var user in users)
            audit.Record(caller.UserId, "user.create", "User", user.Id, after: Snapshot(user), branchId: user.Assignments[0].BranchId);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
    }

    private static async Task<UserDto> GetAsync(int id, AppDbContext db, Caller caller)
    {
        var user = await FindAsync(db, id) ?? throw ApiException.NotFound("User");
        if (!await caller.CanManageUserAsync(Capability.ManageUsers, user) && !await caller.CanManageUserAsync(Capability.AssignRoles, user))
            throw ApiException.NotFound("User");
        return user.ToDto(caller.Today);
    }

    private static async Task<UserDto> UpdateAsync(int id, UpdateUserRequest req, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        var user = await ManageableAsync(db, caller, id);
        new Validator().NameAndEmail(req.FullName, req.Email).ThrowIfInvalid();

        var before = Snapshot(user);
        var deactivating = user.IsActive && !req.IsActive;
        user.FullName = req.FullName.Trim();
        user.Email = string.IsNullOrWhiteSpace(req.Email) ? null : req.Email.Trim();
        user.IsActive = req.IsActive;
        await using var tx = await db.Database.BeginTransactionAsync();
        audit.Record(caller.UserId, "user.update", "User", user.Id, before, Snapshot(user), branchId: user.Assignments.FirstOrDefault()?.BranchId);
        await db.SaveChangesAsync();
        if (deactivating) await RevokeSessionsAsync(db, user.Id, time);
        await tx.CommitAsync();
        return user.ToDto(caller.Today);
    }

    private static async Task<IResult> DeactivateAsync(int id, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        var user = await ManageableAsync(db, caller, id);
        var before = Snapshot(user);
        user.IsActive = false;
        await using var tx = await db.Database.BeginTransactionAsync();
        audit.Record(caller.UserId, "user.deactivate", "User", user.Id, before, Snapshot(user), branchId: user.Assignments.FirstOrDefault()?.BranchId);
        await db.SaveChangesAsync();
        await RevokeSessionsAsync(db, user.Id, time);
        await tx.CommitAsync();
        return Results.NoContent();
    }

    private static async Task<IResult> ResetPasswordAsync(int id, ResetPasswordRequest req, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        var user = await ManageableAsync(db, caller, id);
        new Validator().Password("newPassword", req.NewPassword).ThrowIfInvalid();
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
        await using var tx = await db.Database.BeginTransactionAsync();
        audit.Record(caller.UserId, "user.reset_password", "User", user.Id, branchId: user.Assignments.FirstOrDefault()?.BranchId);
        await db.SaveChangesAsync();
        await RevokeSessionsAsync(db, user.Id, time);
        await tx.CommitAsync();
        return Results.NoContent();
    }

    private static async Task<IResult> ResetPinAsync(int id, ResetPinRequest req, AppDbContext db, Caller caller, AuditWriter audit)
    {
        var user = await ManageableAsync(db, caller, id);
        new Validator().Pin("newPin", req.NewPin).ThrowIfInvalid();
        user.PinHash = BCrypt.Net.BCrypt.HashPassword(req.NewPin);
        audit.Record(caller.UserId, "user.reset_pin", "User", user.Id, branchId: user.Assignments.FirstOrDefault()?.BranchId);
        await db.SaveChangesAsync();
        return Results.NoContent();
    }

    private static async Task<User> ManageableAsync(AppDbContext db, Caller caller, int id)
    {
        var user = await FindAsync(db, id) ?? throw ApiException.NotFound("User");
        if (!await caller.CanManageUserAsync(Capability.ManageUsers, user))
            throw ApiException.Forbidden("You can't manage this user.");
        return user;
    }

    internal static Task RevokeSessionsAsync(AppDbContext db, int userId, TimeProvider time)
    {
        var now = time.UtcNow();
        return db.RefreshTokens.Where(t => t.UserId == userId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now));
    }

    private static object Snapshot(User u) => new
    {
        u.Username, u.FullName, u.Email, u.IsActive,
        Roles = u.Assignments.Select(a => new { Role = a.Role.Name, a.BranchId, a.ClassId, a.BatchId, a.ValidFrom, a.ValidTo }).ToList(),
    };
}
