namespace Secucode.Contracts;

// Input/Expected/Actual/Error are null when a student looks at a hidden test.
public sealed record TestResultDto(bool IsSample, int Weight, bool Passed, string? Input, string? Expected, string? Actual, string? Error,
    bool TimedOut, long DurationMs);

// Marks = ManualMarks ?? AutoMarks. AutoGradedAt null = the grader hasn't run yet.
public sealed record GradeDto(decimal? AutoMarks, decimal? ManualMarks, decimal? Marks, int MaxMarks, string? Comment,
    IReadOnlyList<TestResultDto> Results, DateTime? AutoGradedAt, string? GradedByName);
