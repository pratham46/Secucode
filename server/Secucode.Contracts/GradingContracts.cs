namespace Secucode.Contracts;

// Input/Expected/Actual/Error are null when a student looks at a hidden test.
public sealed record TestResultDto(bool IsSample, int Weight, bool Passed, string? Input, string? Expected, string? Actual, string? Error,
    bool TimedOut, long DurationMs);

// Marks = ManualMarks ?? AutoMarks. AutoGradedAt null = the grader hasn't run yet.
public sealed record GradeDto(decimal? AutoMarks, decimal? ManualMarks, decimal? Marks, int MaxMarks, string? Comment,
    IReadOnlyList<TestResultDto> Results, DateTime? AutoGradedAt, string? GradedByName);

public sealed record RunSamplesRequest(string Language, string Code);

// The whole manual part of a grade: null marks removes the override, a null comment removes the comment.
public sealed record GradeRequest(decimal? Marks, string? Comment);

public sealed record RegradeResult(int Queued);

// Absent = no attempt that counts (a voided one doesn't). Before the exam ends it only means "not started yet".
public enum ResultStatus { Absent, InProgress, Submitted, AutoSubmitted }

// Marks, Percent and Passed are null until the attempt is closed and marked. NeedsMarking: the grader is done and couldn't give marks.
public sealed record ResultRowDto(int StudentId, string StudentName, string Username, int? AttemptId, ResultStatus Status, DateTime? SubmittedAt,
    decimal? Marks, int? MaxMarks, decimal? Percent, bool? Passed, bool Overridden, bool NeedsMarking, int Strikes);

// Average, Highest and Lowest are percentages, because students of one exam can get questions with different marks.
// Pending = closed attempts without marks.
public sealed record ExamResultsDto(int ExamId, string Title, DateTime EndsAt, int PassPercent, DateTime? PublishedAt, string? PublishedByName,
    int Students, int Appeared, int InProgress, int Graded, int Pending, int Passed, decimal? Average, decimal? Highest, decimal? Lowest,
    IReadOnlyList<ResultRowDto> Rows);

public sealed record SimilarAttemptDto(int AttemptId, string StudentName, string Username);

public sealed record SimilarPairDto(int Percent, string QuestionText, string Language, SimilarAttemptDto A, SimilarAttemptDto B);

// TooShort = programs with too little of their own to compare.
public sealed record SimilarityDto(int Compared, int TooShort, IReadOnlyList<SimilarPairDto> Pairs);
