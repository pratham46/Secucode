namespace Secucode.Contracts;

// Link is an in-app path such as "/results/12".
public sealed record NotificationDto(long Id, NotificationKind Kind, string Title, string Body, string? Link, DateTime CreatedAt, DateTime? ReadAt);

// Unread counts all of them; Items are the newest 50.
public sealed record NotificationListDto(int Unread, IReadOnlyList<NotificationDto> Items);

// Ids null = all of the caller's notifications.
public sealed record MarkReadRequest(IReadOnlyList<long>? Ids);
