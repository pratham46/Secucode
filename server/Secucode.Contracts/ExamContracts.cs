namespace Secucode.Contracts;

// One program run: feed Input on stdin, compare stdout with Expected. Samples are shown to students; the rest stay hidden.
public sealed record TestCaseDto(string Input, string Expected, bool IsSample = false, int Weight = 1);

// Marks/TestCases null = keep what the question has (10 marks and no tests for a new one), so older clients can't wipe them.
public sealed record QuestionInput(int? Id, string Text, int? Marks = null, IReadOnlyList<TestCaseDto>? TestCases = null, int? BankQuestionId = null);

public sealed record QuestionDto(int Id, string Text, int SortOrder, int Marks = 10, IReadOnlyList<TestCaseDto>? TestCases = null, int? BankQuestionId = null);

// Target: BranchId alone = whole department; + ClassId = that year; + BatchId = that batch.
// PassPercent null = an older client that sends none of the last fields: a saved exam keeps its subject, room, invigilator and pass mark.
// Version = ExamDto.Version as loaded: refused with 409 if the exam has changed since. Null skips the check.
public sealed record ExamRequest(string Title, DateTime StartsAt, DateTime EndsAt, int DurationMinutes, ExamMode Mode, bool IsActive,
    int BranchId, int? ClassId, int? BatchId,
    bool AllowQuestionEditAfterAttempts, bool AllowAttemptReset, bool AllowAttemptReopen, bool AllowTimeExtension,
    IReadOnlyList<QuestionInput> Questions,
    int? SubjectId = null, int? RoomId = null, int? InvigilatorId = null, int? PassPercent = null, string? Version = null);

public sealed record ExamDto(int Id, string Title, DateTime StartsAt, DateTime EndsAt, int DurationMinutes, ExamMode Mode, bool IsActive,
    int BranchId, int? ClassId, int? BatchId, int CreatedBy, string CreatedByName,
    bool AllowQuestionEditAfterAttempts, bool AllowAttemptReset, bool AllowAttemptReopen, bool AllowTimeExtension,
    IReadOnlyList<QuestionDto>? Questions,
    int? SubjectId = null, int? RoomId = null, int? InvigilatorId = null, int PassPercent = 40, DateTime? ResultsPublishedAt = null, string? Version = null);

public sealed record StudentExamDto(int Id, string Title, DateTime StartsAt, DateTime EndsAt, int DurationMinutes, ExamMode Mode, int? InProgressAttemptId,
    string? SubjectName = null, string? RoomName = null);

public sealed record SetActiveRequest(bool IsActive);
