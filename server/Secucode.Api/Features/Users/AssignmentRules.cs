using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Contracts;

namespace Secucode.Api.Features.Users;

// Shared by user creation, the CSV import and the assignment endpoints. Spec §5.5.
public static class AssignmentRules
{
    public static async Task<RoleAssignment> BuildAsync(AppDbContext db, Caller caller, AssignmentRequest req,
        IReadOnlyCollection<RoleAssignment> existing, bool userHasPin, bool forNewUser, DateTime now)
    {
        var role = await db.Roles.SingleOrDefaultAsync(r => r.Id == req.RoleId)
            ?? throw ApiException.Validation("roleId", "That role doesn't exist.");
        var scope = new Scope(req.BranchId, req.ClassId, req.BatchId);
        await EnsureScopeExistsAsync(db, scope);
        return await BuildAsync(caller, role, scope, req.ValidFrom, req.ValidTo, existing, userHasPin, forNewUser, now);
    }

    // The rules themselves, for a role and scope known to exist (the import looks both up by name).
    public static async Task<RoleAssignment> BuildAsync(Caller caller, Role role, Scope scope, DateOnly? validFrom, DateOnly? validTo,
        IReadOnlyCollection<RoleAssignment> existing, bool userHasPin, bool forNewUser, DateTime now)
    {
        new Validator()
            .Rule(scope.IsValidShape, "scope", "A year needs a department, and a batch needs a year.")
            .Rule(role.AllowedScopeLevels.HasFlag(scope.Level), "scope", $"{role.Name} can only be given for {Words(role.AllowedScopeLevels)}.")
            .Rule(validFrom is null || validTo is null || validTo >= validFrom, "validTo", "End date must be on or after the start date.")
            .Rule(!role.IsSystem || validTo is null, "validTo", "Super Admin assignments can't have an end date.")
            .ThrowIfInvalid();
        await CheckPermissionAsync(caller, role, scope, forNewUser);

        if (role.IsStudent ? existing.Count > 0 : existing.Any(a => a.Role.IsStudent))
            throw ApiException.Conflict(role.IsStudent ? "A student can't hold any other role." : "A student can't also hold staff roles.");
        if (role.IsStudent && !userHasPin)
            throw ApiException.Validation("pin", "Students need a PIN.");

        return new RoleAssignment
        {
            Role = role, RoleId = role.Id, BranchId = scope.BranchId, ClassId = scope.ClassId, BatchId = scope.BatchId,
            ValidFrom = validFrom, ValidTo = validTo, CreatedBy = caller.UserId, CreatedAt = now,
        };
    }

    // Student assignments need ManageUsers; every other role needs AssignRoles; creating a user always needs ManageUsers.
    public static async Task CheckPermissionAsync(Caller caller, Role role, Scope scope, bool forNewUser)
    {
        if (!await caller.OutranksAsync(role))
            throw ApiException.Forbidden("You can only assign roles below your own.");
        if ((forNewUser || role.IsStudent) && !await caller.CanAsync(Capability.ManageUsers, scope))
            throw ApiException.Forbidden("You can't manage users in that department, year or batch.");
        if (!role.IsStudent && !await caller.CanAsync(Capability.AssignRoles, scope))
            throw ApiException.Forbidden("You can't assign roles in that department, year or batch.");
    }

    public static object Snapshot(RoleAssignment a) =>
        new { a.UserId, Role = a.Role.Name, a.BranchId, a.ClassId, a.BatchId, a.ValidFrom, a.ValidTo };

    private static string Words(ScopeLevels levels) => string.Join(" or ", new[]
    {
        (ScopeLevels.Institution, "the whole college"), (ScopeLevels.Department, "a department"), (ScopeLevels.Year, "a year"), (ScopeLevels.Batch, "a batch"),
    }.Where(l => levels.HasFlag(l.Item1)).Select(l => l.Item2));

    private static async Task EnsureScopeExistsAsync(AppDbContext db, Scope s)
    {
        var v = new Validator();
        if (s.BranchId is int b) v.Rule(await db.Branches.AnyAsync(x => x.Id == b), "branchId", "That department doesn't exist.");
        if (s.ClassId is int c) v.Rule(await db.Classes.AnyAsync(x => x.Id == c), "classId", "That year doesn't exist.");
        if (s.BatchId is int t) v.Rule(await db.Batches.AnyAsync(x => x.Id == t), "batchId", "That batch doesn't exist.");
        v.ThrowIfInvalid();
    }
}
