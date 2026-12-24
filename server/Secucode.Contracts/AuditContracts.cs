namespace Secucode.Contracts;

// EntityName: whose account or attempt it was, and the exam's title, as they are called now (null when gone).
public sealed record AuditEntryDto(long Id, int? ActorUserId, string? ActorName, string Action, string EntityType, string EntityId,
    int? ExamId, int? BranchId, string? Reason, string? BeforeJson, string? AfterJson, string? Client, string? Ip, DateTime OccurredAt,
    string? EntityName = null, string? ExamTitle = null);
