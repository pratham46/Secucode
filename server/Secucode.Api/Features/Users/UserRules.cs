using System.Text.RegularExpressions;
using Secucode.Api.Common;

namespace Secucode.Api.Features.Users;

// What a person's own details must look like. The People form, the CSV import, resets and "change my password" all use these.
public static partial class UserRules
{
    public static Validator NewPerson(this Validator v, string username, string? fullName, string? email, string? password, string? pin) => v
        .Rule(UsernamePattern().IsMatch(username), "username", "Username must be 3-100 letters, digits, dots, dashes or underscores.")
        .Password("password", password)
        .NameAndEmail(fullName, email)
        .Rule(pin is null || PinPattern().IsMatch(pin), "pin", PinMessage);

    public static bool IsUsername(string text) => UsernamePattern().IsMatch(text);

    public static Validator NameAndEmail(this Validator v, string? fullName, string? email) => v
        .Rule(!string.IsNullOrWhiteSpace(fullName) && fullName.Trim().Length <= 200, "fullName", "Full name is required (up to 200 characters).")
        .Rule(string.IsNullOrWhiteSpace(email) || (email.Contains('@') && email.Trim().Length <= 200), "email", "That email address isn't valid.");

    public static Validator Password(this Validator v, string field, string? password) =>
        v.Rule((password?.Length ?? 0) >= 6, field, "Password must be at least 6 characters.");

    public static Validator Pin(this Validator v, string field, string? pin) =>
        v.Rule(pin is not null && PinPattern().IsMatch(pin), field, PinMessage);

    private const string PinMessage = "PIN must be 4 to 6 digits.";

    [GeneratedRegex(@"^[A-Za-z0-9._-]{3,100}\z")]
    private static partial Regex UsernamePattern();

    // Not \d and $: those also accept digits of other scripts and a trailing newline, which nobody could type at the exam.
    [GeneratedRegex(@"^[0-9]{4,6}\z")]
    private static partial Regex PinPattern();
}
