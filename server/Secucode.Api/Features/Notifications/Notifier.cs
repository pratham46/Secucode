using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Live;
using Secucode.Contracts;

namespace Secucode.Api.Features.Notifications;

// Add() puts rows in the caller's DbContext so they commit with the change they announce; call PushAsync() after SaveChanges
// to show them live. A push that is missed (user offline) is still in the list next time they look.
public sealed class Notifier(AppDbContext db, TimeProvider time, IHubContext<ExamHub> hub)
{
    private readonly List<Notification> _pending = [];

    public void Add(IEnumerable<int> userIds, NotificationKind kind, string title, string body, string? link = null)
    {
        var now = time.UtcNow();
        var rows = userIds.Distinct().Select(userId => new Notification
        {
            UserId = userId, Kind = kind, Title = Cut(title, 200), Body = Cut(body, 500), Link = link, CreatedAt = now,
        }).ToList();
        db.Notifications.AddRange(rows);
        _pending.AddRange(rows);
    }

    // What a changed exam means for its students: new to them, moved, or gone. Before or After is null for a new or deleted exam.
    // Texts carry no times: the server doesn't know the reader's time zone, the exam list does.
    public async Task AddExamChangeAsync(ExamNews? before, ExamNews? after)
    {
        var now = time.UtcNow();
        var had = before is { IsActive: true } && before.EndsAt > now ? await StudentsInAsync(before.Target) : [];
        var have = after is { IsActive: true } && after.EndsAt > now ? await StudentsInAsync(after.Target) : [];
        if (have.Except(had).ToList() is { Count: > 0 } added) // not new to those who took it before it was switched off and on
            Add(added.Except(await db.Attempts.Where(a => a.ExamId == after!.Id).Select(a => a.StudentId).ToListAsync()), NotificationKind.ExamScheduled, $"New exam: {after!.Title}", "Its time and place are in your exam list.", "/exams");
        if (before is not null && after is not null && (before.StartsAt, before.EndsAt, before.RoomId) != (after.StartsAt, after.EndsAt, after.RoomId))
        {
            var moved = (before.StartsAt, before.EndsAt) != (after.StartsAt, after.EndsAt);
            var place = before.RoomId == after.RoomId ? null
                : await db.Rooms.Where(r => r.Id == after.RoomId).Select(r => $"The room is now {r.Name}.").SingleOrDefaultAsync() ?? "It no longer has a room.";
            Add(have.Intersect(had), NotificationKind.ExamRescheduled, moved ? $"{after.Title} has a new time" : $"{after.Title} has a new room",
                string.Join(' ', new[] { moved ? "The new time is in your exam list." : null, place }.OfType<string>()), "/exams");
        }
        // Once someone has started, switching the exam off is housekeeping, not a cancellation.
        if (had.Except(have).ToList() is { Count: > 0 } dropped && !await db.Attempts.AnyAsync(a => a.ExamId == before!.Id))
            Add(dropped, NotificationKind.ExamCancelled, $"{before!.Title} is cancelled", "It is no longer in your exam list.", "/exams");
    }

    public async Task PushAsync()
    {
        foreach (var n in _pending)
            await hub.Clients.Group(LiveGroups.User(n.UserId)).SendAsync(LiveMessages.NotificationReceived, ToDto(n));
        _pending.Clear();
    }

    // Active students whose own batch is inside the target (what an exam's audience is).
    public async Task<List<int>> StudentsInAsync(Scope target)
    {
        var today = time.Today();
        return await db.RoleAssignments
            .Where(a => a.Role.IsStudent && a.User.IsActive
                && (a.ValidFrom == null || a.ValidFrom <= today) && (a.ValidTo == null || a.ValidTo >= today)
                && (target.BranchId == null || a.BranchId == target.BranchId)
                && (target.ClassId == null || a.ClassId == target.ClassId)
                && (target.BatchId == null || a.BatchId == target.BatchId))
            .Select(a => a.UserId).Distinct().ToListAsync();
    }

    public static NotificationDto ToDto(Notification n) => new(n.Id, n.Kind, n.Title, n.Body, n.Link, n.CreatedAt, n.ReadAt);

    public sealed record ExamNews(int Id, string Title, bool IsActive, Scope Target, DateTime StartsAt, DateTime EndsAt, int? RoomId);

    public static ExamNews News(Exam e) => new(e.Id, e.Title, e.IsActive, e.Target, e.StartsAt, e.EndsAt, e.RoomId);

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..(max - 1)] + "…";
}
