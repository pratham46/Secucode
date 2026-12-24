namespace Secucode.Contracts;

public sealed record BankQuestionRequest(string Title, string Text, int BranchId, int? SubjectId, Difficulty Difficulty, int Marks, IReadOnlyList<TestCaseDto>? TestCases);

// CanEdit: the caller may change and delete it, not only see and use it.
public sealed record BankQuestionDto(int Id, string Title, string Text, int BranchId, int? SubjectId, Difficulty Difficulty, int Marks,
    IReadOnlyList<TestCaseDto> TestCases, int OwnerId, string OwnerName, int UsedInExams, bool CanEdit);

public sealed record TryCodeRequest(string Language, string Code, IReadOnlyList<TestCaseDto> TestCases);
