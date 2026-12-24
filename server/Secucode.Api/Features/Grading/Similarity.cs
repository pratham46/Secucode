using System.Text.RegularExpressions;

namespace Secucode.Api.Features.Grading;

// Finds programs that share most of their structure. Every identifier counts as the same token and layout and comments as nothing,
// so renaming variables or reformatting doesn't hide a copy. It only points at pairs worth reading; a person decides.
public static partial class Similarity
{
    public const int MinPercent = 60;
    private const int Gram = 6;            // tokens in one fingerprint
    private const int MinOwn = 30;         // with fewer fingerprints of its own, a program is too short to say anything about
    private const int MaxTokens = 10_000;  // of each program, so one huge submission can't slow the page down

    // Programs for one question in one language. Pairs hold positions in the list, most similar first.
    public static (List<(int A, int B, int Percent)> Pairs, int TooShort) Compare(IReadOnlyList<string> programs, string language, string questionText)
    {
        var prints = programs.Select(p => Fingerprints(p, language)).ToList();

        // What most programs have in common, or the question gave them, is a template or the obvious way to write it.
        // In a group of up to 3 nothing is "common": there it could just as well be three people sharing one program.
        var seenIn = new Dictionary<int, int>();
        foreach (var f in prints.SelectMany(p => p))
            seenIn[f] = seenIn.GetValueOrDefault(f) + 1;
        var given = Fingerprints(questionText, language);
        var common = Math.Max(3, programs.Count / 2);
        foreach (var p in prints)
            p.RemoveWhere(f => seenIn[f] > common || given.Contains(f));

        var owners = new Dictionary<int, List<int>>();
        for (var i = 0; i < prints.Count; i++)
            if (prints[i].Count >= MinOwn)
                foreach (var f in prints[i])
                    (owners.TryGetValue(f, out var list) ? list : owners[f] = []).Add(i);

        var shared = new int[prints.Count, prints.Count];
        foreach (var list in owners.Values)
            for (var x = 0; x < list.Count; x++)
                for (var y = x + 1; y < list.Count; y++)
                    shared[list[x], list[y]]++;

        var pairs = new List<(int A, int B, int Percent)>();
        for (var a = 0; a < prints.Count; a++)
            for (var b = a + 1; b < prints.Count; b++)
                if (shared[a, b] > 0 && 200 * shared[a, b] / (prints[a].Count + prints[b].Count) is >= MinPercent and var percent)
                    pairs.Add((a, b, percent));
        return (pairs.OrderByDescending(p => p.Percent).ToList(), prints.Count(p => p.Count < MinOwn));
    }

    private static HashSet<int> Fingerprints(string code, string language)
    {
        var tokens = (language.Equals("Python", StringComparison.OrdinalIgnoreCase) ? PythonToken() : CToken()).Matches(code)
            .Where(m => !m.Groups["skip"].Success)
            .Select(m => m.Groups["text"].Success ? "\"" : m.Groups["name"].Success && !Known.Contains(m.Value) ? "x" : m.Value)
            .Take(MaxTokens).ToList();
        var prints = new HashSet<int>();
        for (var i = 0; i + Gram <= tokens.Count; i++)
        {
            var hash = new HashCode();
            for (var j = i; j < i + Gram; j++)
                hash.Add(tokens[j]);
            prints.Add(hash.ToHashCode());
        }
        return prints;
    }

    // An unclosed comment or string runs to the end instead of failing to match, which keeps hostile input linear.
    [GeneratedRegex("""(?<skip>\#[^\n]*|;)|(?<text>\"\"\"[\s\S]*?(\"\"\"|\z)|'''[\s\S]*?('''|\z)|"(\\[\s\S]|[^"\\\n])*"?|'(\\[\s\S]|[^'\\\n])*'?)|(?<name>[\p{L}_][\w]*)|\d[\w.]*|[^\s\w]""")]
    private static partial Regex PythonToken();

    [GeneratedRegex("""(?<skip>//[^\n]*|/\*[\s\S]*?(\*/|\z)|;)|(?<text>"(\\[\s\S]|[^"\\\n])*"?|'(\\[\s\S]|[^'\\\n])*'?|`(\\[\s\S]|[^`\\])*`?)|(?<name>[\p{L}_$][\w$]*)|\d[\w.]*|[^\s\w]""")]
    private static partial Regex CToken();

    // Names a copier can't change: keywords and everyday library names of the supported languages.
    private static readonly HashSet<string> Known =
    [
        "if", "else", "elif", "for", "while", "do", "switch", "case", "default", "break", "continue", "return", "try", "except", "catch", "finally", "throw", "raise",
        "def", "lambda", "function", "class", "struct", "new", "delete", "this", "self", "super", "import", "from", "as", "include", "using", "namespace", "with", "yield", "async", "await",
        "in", "of", "is", "not", "and", "or", "None", "True", "False", "null", "undefined", "true", "false", "pass", "global", "nonlocal", "static", "public", "private", "protected", "final",
        "const", "let", "var", "auto", "void", "int", "long", "float", "double", "char", "bool", "boolean", "str", "String", "string", "vector", "map", "set", "list", "dict", "tuple",
        "print", "input", "range", "len", "sum", "min", "max", "abs", "sorted", "enumerate", "zip", "split", "join", "append", "push", "pop", "sort", "reverse",
        "console", "log", "require", "Math", "System", "out", "println", "printf", "Scanner", "nextInt", "nextLine", "cin", "cout", "endl", "std", "main",
    ];
}
