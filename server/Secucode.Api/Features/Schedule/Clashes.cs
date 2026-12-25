using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Contracts;

namespace Secucode.Api.Features.Schedule;

// The one definition of a clash, for the schedule and for the check before saving. Clashes warn, they never block.
public static class Clashes
{
    // What each exam clashes with, by exam id (0 = not saved yet). Exams without clashes are left out.
    // The others are picked by time alone, so a clash with an exam the caller filtered out is still found,
    // and it takes the same four queries for one exam or a whole term.
    public static async Task<Dictionary<int, List<ClashDto>>> FindAsync(AppDbContext db, DateOnly today, IEnumerable<Exam> exams)
    {
        var active = exams.Where(e => e.IsActive).ToList();
        if (active.Count == 0)
            return [];

        var (from, to) = (active.Min(e => e.StartsAt), active.Max(e => e.EndsAt));
        var others = await db.Exams.AsNoTracking().Where(e => e.IsActive && e.StartsAt < to && e.EndsAt > from)
            .OrderBy(e => e.StartsAt).ThenBy(e => e.Id).ToListAsync();
        var roomIds = active.Where(e => e.RoomId is not null).Select(e => e.RoomId!.Value).Distinct().ToList();
        var rooms = await db.Rooms.AsNoTracking().Where(r => roomIds.Contains(r.Id)).ToDictionaryAsync(r => r.Id);
        var staffIds = active.Where(e => e.InvigilatorId is not null).Select(e => e.InvigilatorId!.Value).Distinct().ToList();
        var staff = await db.Users.Where(u => staffIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName);
        var batches = await db.RoleAssignments
            .Where(a => a.Role.IsStudent && a.User.IsActive && (a.ValidFrom == null || a.ValidFrom <= today) && (a.ValidTo == null || a.ValidTo >= today))
            .GroupBy(a => new { a.BranchId, a.ClassId, a.BatchId }) // a student has exactly one assignment, so rows are students
            .Select(g => new { g.Key.BranchId, g.Key.ClassId, g.Key.BatchId, Students = g.Count() }).ToListAsync();

        // ponytail: every exam against every other; fine for a college's year, sweep by start time if it reaches tens of thousands
        return active.ToDictionary(e => e.Id, e => Of(e).ToList()).Where(x => x.Value.Count > 0).ToDictionary();

        IEnumerable<ClashDto> Of(Exam exam)
        {
            foreach (var other in others.Where(o => o.Id != exam.Id && o.StartsAt < exam.EndsAt && o.EndsAt > exam.StartsAt))
            {
                // Audiences form a tree (department > year > batch), so two overlap only when one contains the other.
                if (exam.Target.Contains(other.Target) || other.Target.Contains(exam.Target))
                    yield return With(ClashKind.Students, $"Some of these students have “{other.Title}” at the same time.");
                if (exam.RoomId is int r && r == other.RoomId)
                    yield return With(ClashKind.Room, $"{rooms[r].Name} is taken by “{other.Title}”.");
                if (exam.InvigilatorId is int i && i == other.InvigilatorId)
                    yield return With(ClashKind.Invigilator, $"{staff[i]} is invigilating “{other.Title}”.");

                ClashDto With(ClashKind kind, string message) => new(kind, message, other.Id, other.Title, other.StartsAt, other.EndsAt);
            }

            if (exam.RoomId is int id && rooms.TryGetValue(id, out var room) && room.Capacity is int seats)
            {
                var students = batches.Where(b => exam.Target.Contains(new Scope(b.BranchId, b.ClassId, b.BatchId))).Sum(b => b.Students);
                if (students > seats)
                    yield return new ClashDto(ClashKind.Capacity, $"{room.Name} has {seats} {(seats == 1 ? "seat" : "seats")} for {students} students.");
            }
        }
    }
}
