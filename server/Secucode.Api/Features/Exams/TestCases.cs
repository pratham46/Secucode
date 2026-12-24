using Secucode.Api.Common;
using Secucode.Contracts;

namespace Secucode.Api.Features.Exams;

// Limits shared by exam questions and the question bank.
public static class TestCases
{
    public const int MaxPerQuestion = 20;
    public const int MaxChars = 10_000;
    public const int MaxMarks = 1000;

    public static Validator TestCaseRules(this Validator v, IReadOnlyList<TestCaseDto>? tests, string field) => v
        .Rule((tests?.Count ?? 0) <= MaxPerQuestion, field, $"A question can have up to {MaxPerQuestion} test cases.")
        .Rule(tests?.All(t => t is not null && (t.Input?.Length ?? 0) <= MaxChars && (t.Expected?.Length ?? 0) <= MaxChars) ?? true, field, "Test input and expected output can be up to 10,000 characters each.")
        .Rule(tests?.All(t => t is not null && !string.IsNullOrWhiteSpace(t.Expected)) ?? true, field, "Every test case needs an expected output.")
        .Rule(tests?.All(t => t is not null && t.Weight is >= 1 and <= 100) ?? true, field, "A test case's weight must be between 1 and 100.");

    public static List<TestCaseDto> Clean(IEnumerable<TestCaseDto> tests) => tests.Select(t => t with { Input = t.Input ?? "" }).ToList();
}
