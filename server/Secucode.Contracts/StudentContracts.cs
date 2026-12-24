namespace Secucode.Contracts;

// One finished exam of the signed-in student. Marks and Passed stay null until the results are published;
// published with null marks = not marked.
public sealed record StudentResultDto(int AttemptId, int ExamId, string ExamTitle, string? SubjectName, DateTime TakenAt, bool Published,
    decimal? Marks, int? MaxMarks, int PassPercent, bool? Passed);
