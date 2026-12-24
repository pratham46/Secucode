using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Contracts;

namespace Secucode.Api.Features.Notifications;

public static class NotificationEndpoints
{
    private const int Shown = 50;

    public static void MapNotifications(this IEndpointRouteBuilder api)
    {
        api.MapGet("/notifications", ListAsync);
        api.MapPost("/notifications/read", MarkReadAsync);
    }

    private static async Task<NotificationListDto> ListAsync(AppDbContext db, Caller caller)
    {
        var mine = db.Notifications.AsNoTracking().Where(n => n.UserId == caller.UserId);
        var items = await mine.OrderByDescending(n => n.Id).Take(Shown).ToListAsync();
        return new NotificationListDto(await mine.CountAsync(n => n.ReadAt == null), items.Select(Notifier.ToDto).ToList());
    }

    // Other people's ids are simply not matched, so nothing about them leaks.
    private static async Task<IResult> MarkReadAsync(MarkReadRequest req, AppDbContext db, Caller caller, TimeProvider time)
    {
        var unread = db.Notifications.Where(n => n.UserId == caller.UserId && n.ReadAt == null);
        if (req.Ids is { } ids) unread = unread.Where(n => ids.Contains(n.Id));
        var now = time.UtcNow();
        await unread.ExecuteUpdateAsync(s => s.SetProperty(n => n.ReadAt, now));
        return Results.NoContent();
    }
}
