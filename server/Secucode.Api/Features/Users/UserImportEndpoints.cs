using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Contracts;

namespace Secucode.Api.Features.Users;

public static class UserImportEndpoints
{
    private const int MaxRows = 500;

    public static void MapUserImport(this IEndpointRouteBuilder api) => api.MapPost("/users/import", ImportAsync);

    // Every row goes through the rules for adding one person. Messages never quote a cell: in a shifted row it could be a password.
    private static async Task<ImportResult> ImportAsync(ImportUsersRequest req, AppDbContext db, Caller caller, AuditWriter audit, TimeProvider time)
    {
        if (!await caller.HasAnywhereAsync(Capability.ManageUsers))
            throw ApiException.Forbidden("You can't add users.");
        new Validator()
            .Rule(req.Rows is { Count: >= 1 and <= MaxRows } && req.Rows.All(r => r is not null), "rows", $"Import 1 to {MaxRows} people at a time.")
            .ThrowIfInvalid();

        var rows = req.Rows;
        var roles = await db.Roles.ToDictionaryAsync(r => r.Name, StringComparer.OrdinalIgnoreCase);
        var departments = await IdsAsync(db.Branches);
        var years = await IdsAsync(db.Classes);
        var batches = await IdsAsync(db.Batches);
        var usernames = rows.Select(r => r.Username?.Trim() ?? "").ToList();
        var repeated = usernames.Where(u => u != "").GroupBy(u => u, StringComparer.OrdinalIgnoreCase).Where(g => g.Count() > 1)
            .Select(g => g.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var taken = (await db.Users.Where(u => usernames.Contains(u.Username)).Select(u => u.Username).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var now = time.UtcNow();
        var users = new List<User>();
        var errors = new List<ImportError>();
        for (var i = 0; i < rows.Count; i++)
        {
            var (row, username, pin) = (rows[i], usernames[i], Pin(rows[i]));
            var number = i + 1;
            void Note(ApiException ex) => errors.AddRange((ex.Errors?.Values.SelectMany(m => m) ?? [ex.Message]).Select(m => new ImportError(number, m)));

            var role = roles.GetValueOrDefault(row.Role?.Trim() ?? "");
            var departmentKnown = Find(departments, row.Department, out var departmentId);
            var yearKnown = Find(years, row.Year, out var yearId);
            var batchKnown = Find(batches, row.Batch, out var batchId);
            var user = UserEndpoints.NewUser(username, row.FullName ?? "", row.Email, now);
            users.Add(user);
            try
            {
                new Validator()
                    .NewPerson(username, row.FullName, row.Email, row.Password, pin)
                    .Rule(!repeated.Contains(username), "username", "This username is in the file more than once.")
                    .Rule(!taken.Contains(username), "username", "This username is already taken.")
                    .Rule(role is not null, "role", string.IsNullOrWhiteSpace(row.Role) ? "A role is required." : "There is no role with that name.")
                    .Rule(departmentKnown, "department", "There is no department with that name.")
                    .Rule(yearKnown, "year", "There is no year with that name.")
                    .Rule(batchKnown, "batch", "There is no batch with that name.")
                    .ThrowIfInvalid();
            }
            catch (ApiException ex) { Note(ex); }
            if (role is null || !departmentKnown || !yearKnown || !batchKnown)
                continue;
            try
            {
                user.Assignments.Add(await AssignmentRules.BuildAsync(caller, role, new Scope(departmentId, yearId, batchId), null, null,
                    existing: [], pin is not null, forNewUser: true, now));
            }
            catch (ApiException ex) { Note(ex); }
        }
        if (errors.Count > 0 || req.DryRun)
            return new ImportResult(0, errors);

        // Hashing is slow on purpose (two hashes per student), so use the cores but leave one for exams that are running.
        Parallel.For(0, users.Count, new ParallelOptions { MaxDegreeOfParallelism = Math.Max(1, Environment.ProcessorCount - 1) },
            i => UserEndpoints.SetSecrets(users[i], rows[i].Password!, Pin(rows[i])));
        await UserEndpoints.AddAsync(db, caller, audit, users);
        return new ImportResult(users.Count, []);
    }

    private static string? Pin(ImportUserRow row) => string.IsNullOrWhiteSpace(row.Pin) ? null : row.Pin.Trim();

    private static Task<Dictionary<string, int>> IdsAsync<T>(IQueryable<T> masters) where T : MasterEntity =>
        masters.ToDictionaryAsync(m => m.Name, m => m.Id, StringComparer.OrdinalIgnoreCase);

    // A blank cell means "not given" and is fine; a name nobody knows is not.
    private static bool Find(Dictionary<string, int> ids, string? name, out int? id)
    {
        id = ids.TryGetValue(name?.Trim() ?? "", out var found) ? found : null;
        return id is not null || string.IsNullOrWhiteSpace(name);
    }
}
