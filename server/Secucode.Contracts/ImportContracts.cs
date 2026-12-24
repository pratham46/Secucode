namespace Secucode.Contracts;

// One line of a CSV: every cell is text, and roles, departments, years and batches are given by name.
public sealed record ImportUserRow(string? Username, string? FullName, string? Email, string? Password, string? Pin,
    string? Role, string? Department, string? Year, string? Batch);

public sealed record ImportUsersRequest(IReadOnlyList<ImportUserRow> Rows, bool DryRun);

// Row counts from 1 in the order the rows were sent.
public sealed record ImportError(int Row, string Message);

public sealed record ImportResult(int Created, IReadOnlyList<ImportError> Errors);
