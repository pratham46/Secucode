namespace Secucode.Contracts;

public enum ClashKind { Students, Room, Invigilator, Capacity }

// The exam fields describe the other exam; Capacity is about the exam itself and leaves them null.
// Message never contains a time: the server only knows UTC, so clients format StartsAt/EndsAt themselves.
public sealed record ClashDto(ClashKind Kind, string Message, int? ExamId = null, string? ExamTitle = null, DateTime? StartsAt = null, DateTime? EndsAt = null);

public sealed record ScheduleExamDto(int Id, string Title, DateTime StartsAt, DateTime EndsAt, int DurationMinutes, ExamMode Mode, bool IsActive,
    int BranchId, int? ClassId, int? BatchId, int? SubjectId, int? RoomId, int? InvigilatorId, int CreatedBy,
    string BranchName, string? ClassName, string? BatchName, string? SubjectName, string? RoomName, string? InvigilatorName, string CreatedByName,
    bool HasStarted, bool CanManage, bool CanViewResults, IReadOnlyList<ClashDto> Clashes);

// ExamId: the exam being edited, so it doesn't clash with itself. Null for a new one.
public sealed record ClashCheckRequest(int? ExamId, DateTime StartsAt, DateTime EndsAt, int BranchId, int? ClassId = null, int? BatchId = null,
    int? RoomId = null, int? InvigilatorId = null);

// The whole new slot: a null room or invigilator means the exam has none, not "keep the old one".
public sealed record RescheduleRequest(DateTime StartsAt, DateTime EndsAt, int? RoomId = null, int? InvigilatorId = null, string? Reason = null);

public sealed record StaffOptionDto(int Id, string FullName, IReadOnlyList<string> Roles);
