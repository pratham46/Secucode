namespace Secucode.Contracts;

// Averages and pass rates are percentages with one decimal, over marked attempts; null = nothing marked yet.
public sealed record AnalyticsDto(AnalyticsTotalsDto Totals, IReadOnlyList<WeekStatsDto> Weeks, IReadOnlyList<DepartmentStatsDto> Departments,
    IReadOnlyList<int> Scores, IReadOnlyList<EventCountDto> Events, IReadOnlyList<ExamStatsDto> Hardest);

public sealed record AnalyticsTotalsDto(int Exams, int Students, int Attempts, int Marked, decimal? AveragePercent, decimal? PassRate, int Strikes);

// Weeks start on Monday (UTC) and have no gaps between the first and the last.
public sealed record WeekStatsDto(DateOnly WeekStart, int Exams, int Attempts, decimal? AveragePercent, int Strikes);

public sealed record DepartmentStatsDto(int BranchId, string Name, int Exams, int Attempts, decimal? AveragePercent, decimal? PassRate);

public sealed record EventCountDto(AttemptEventType Type, int Count);

public sealed record ExamStatsDto(int ExamId, string Title, DateTime StartsAt, int Marked, decimal AveragePercent, decimal PassRate);

// The staff start page: what is on now, what is next, and what waits for this person.
public sealed record HomeDto(IReadOnlyList<LiveExamDto> Live, IReadOnlyList<HomeExamDto> Next, IReadOnlyList<HomeTaskDto> ToMark, IReadOnlyList<HomeTaskDto> ToPublish);

public sealed record LiveExamDto(int Id, string Title, DateTime EndsAt, int BranchId, int? ClassId, int? BatchId, string? RoomName, int Writing, int Finished, int NeedALook);

public sealed record HomeExamDto(int Id, string Title, DateTime StartsAt, DateTime EndsAt, int BranchId, int? ClassId, int? BatchId, string? RoomName, bool CanManage);

// Count = attempts: waiting for marks, or ready to publish.
public sealed record HomeTaskDto(int ExamId, string Title, DateTime EndedAt, int Count);
