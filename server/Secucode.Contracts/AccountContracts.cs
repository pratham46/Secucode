namespace Secucode.Contracts;

public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);

public sealed record ChangePinRequest(string CurrentPassword, string NewPin);
