namespace Secucode.Contracts;

// Capacity is only used by rooms.
public sealed record MasterDto(int Id, string Name, int? Capacity = null);

public sealed record MasterRequest(string Name, int? Capacity = null);

public sealed record SettingsDto(bool AllowQuestionEditAfterAttempts, bool AllowAttemptReset, bool AllowAttemptReopen, bool AllowTimeExtension);
