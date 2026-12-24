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

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..(max - 1)] + "…";
}
