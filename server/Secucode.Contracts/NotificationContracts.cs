namespace Secucode.Contracts;

// Link is an in-app path such as "/results/12".
public sealed record NotificationDto(long Id, NotificationKind Kind, string Title, string Body, string? Link, DateTime CreatedAt, DateTime? ReadAt);
