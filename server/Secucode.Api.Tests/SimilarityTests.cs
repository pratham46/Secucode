using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Grading;
using Secucode.Api.Tests.Infrastructure;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

[Collection(ApiCollection.Name)]
public sealed class SimilarityTests(ApiFixture api)
{
    private readonly World _world = new(api);

    private const string Original = """
        def read_numbers():
            count = int(input())
            return [int(v) for v in input().split()][:count]

        def longest_run(values):
            best, current = 0, 0
            previous = None
            for value in values:
                if previous is not None and value > previous:
                    current += 1
                else:
                    current = 1
                best = max(best, current)
                previous = value
            return best

        print(longest_run(read_numbers()))
        """;

    // The same program: new names, comments, spacing and quotes.
    private const string Disguised = """
        # my own work!!
        def getInput( ):
            n=int( input() )
            return [ int(q) for q in input().split() ][ :n ]   # numbers
        def solve( arr ):
            res,run = 0,0
            last = None

            for item in arr:
                if last is not None and item>last:
                    run+=1
                else:
                    run=1
                res=max( res,run )
                last=item
            return res
        print( solve( getInput() ) )
        """;

    private const string Different = """
        import sys
        data = sys.stdin.read().split()
        numbers = list(map(int, data[1:]))
        lengths = [1] * len(numbers)
        i = 1
        while i < len(numbers):
            lengths[i] = lengths[i - 1] + 1 if numbers[i - 1] < numbers[i] else 1
            i += 1
        lengths.sort(reverse=True)
        sys.stdout.write(str(lengths[0]) + "\n")
        """;

    private static List<(int A, int B, int Percent)> Pairs(params string[] programs) => Similarity.Compare(programs, "Python", "Find the longest increasing run.").Pairs;

    [Fact]
    public void Renaming_and_reformatting_does_not_hide_a_copy()
    {
        var pair = Assert.Single(Pairs(Original, Different, Disguised));
        Assert.Equal((0, 2), (pair.A, pair.B));
        Assert.InRange(pair.Percent, 95, 100);
    }

    [Fact]
    public void Three_who_copied_in_a_small_group_are_all_found() => Assert.Equal(3, Pairs(Original, Disguised, Original).Count);

    [Fact]
    public void Two_short_programs_that_are_naturally_the_same_are_not_flagged()
    {
        const string sum = "n = int(input())\ntotal = 0\nfor i in range(1, n + 1):\n    total += i\nprint(total)";
        var (pairs, tooShort) = Similarity.Compare([sum, sum], "Python", "");
        Assert.Empty(pairs);
        Assert.Equal(2, tooShort);
    }

    [Fact]
    public void A_shared_template_does_not_count()
    {
        // Everyone starts from the same long template and adds a line or two.
        var programs = Enumerable.Range(0, 8).Select(i => Original + $"\nprint({string.Join(" + ", Enumerable.Repeat("x", i + 1))})").ToArray();
        Assert.Empty(Pairs(programs));
        // Two of them also share a real solution on top of it.
        programs[2] += "\n" + Different;
        programs[5] += "\n" + Different.Replace("numbers", "nums").Replace("lengths", "best");
        var pair = Assert.Single(Pairs(programs));
        Assert.Equal((2, 5), (pair.A, pair.B));
    }

    [Fact]
    public void Code_given_in_the_question_does_not_count() =>
        Assert.Empty(Similarity.Compare([Original, Disguised], "Python", "Fix this program:\n" + Original).Pairs);

    [Fact]
    public void Comments_are_ignored_in_every_language()
    {
        static string Java(string v, string note) => $$"""
            import java.util.*; {{note}}
            public class Main { public static void main(String[] args) {
              Scanner {{v}} = new Scanner(System.in); {{note}}
              int n{{v}} = {{v}}.nextInt(); long sum{{v}} = 0;
              for (int i = 0; i < n{{v}}; i++) { int x{{v}} = {{v}}.nextInt(); if (x{{v}} % 2 == 0) sum{{v}} += x{{v}} * x{{v}}; else sum{{v}} -= x{{v}}; }
              System.out.println("Total: " + sum{{v}}); } }
            """;
        var pair = Assert.Single(Similarity.Compare([Java("a", "// one"), Java("b", "/* two \n three */")], "Java", "").Pairs);
        Assert.Equal(100, pair.Percent);
    }

    [Fact]
    public void A_whole_year_is_compared_quickly_even_with_hostile_input()
    {
        var random = new Random(1);
        string Program(int lines) => string.Join('\n', Enumerable.Range(0, lines).Select(_ => $"v{random.Next(9)} = {random.Next(50)} {"+-*/%"[random.Next(5)]} f{random.Next(9)}({random.Next(50)}, [v{random.Next(9)}])"));
        var copied = Program(300);
        string[] programs = [.. Enumerable.Range(0, 100).Select(_ => Program(300)), .. Enumerable.Repeat(copied, 95),
            string.Concat(Enumerable.Repeat("/*", 128_000)), new string('"', 256_000), new string('\'', 255_999), string.Concat(Enumerable.Repeat("\"\"\"a", 64_000)), string.Concat(Enumerable.Repeat("a b ", 64_000))];
        foreach (var language in new[] { "Python", "C++" })
        {
            var clock = Stopwatch.StartNew();
            Assert.Equal(95 * 94 / 2, Similarity.Compare(programs, language, "").Pairs.Count);
            Assert.True(clock.ElapsedMilliseconds < 5000, $"{language}: {clock.ElapsedMilliseconds} ms");
        }
    }

    [Fact]
    public async Task Pairs_are_found_per_question_among_submitted_attempts_only()
    {
        var s = await _world.SectionAsync();
        var author = await _world.UserAsync(RoleNames.Faculty, s.Department);
        var exam = await _world.ExamAsync(author.Id, s.Batch, questions: 2);
        async Task<Attempt> Took(string code, int question = 0, AttemptStatus status = AttemptStatus.Submitted)
        {
            var a = await _world.AttemptAsync(exam.Id, (await _world.UserAsync(RoleNames.Student, s.Batch)).Id, status);
            await _world.WithDb(db => db.Attempts.Where(x => x.Id == a.Id).ExecuteUpdateAsync(x => x.SetProperty(y => y.Code, code).SetProperty(y => y.QuestionId, exam.Questions[question].Id)));
            return a;
        }
        var a = await Took(Original);
        var b = await Took(Disguised);
        await Took(Different);
        await Took("print(1)");
        await Took(" ");
        await Took(Original, question: 1);
        await Took(Original, status: AttemptStatus.Voided);
        await Took(Original, status: AttemptStatus.InProgress);

        var r = await (await (await _world.LoginAsync(author)).GetAsync($"/api/exams/{exam.Id}/similarity")).ReadAsync<SimilarityDto>();

        var pair = Assert.Single(r.Pairs);
        Assert.Equal(new[] { a.Id, b.Id }.Order(), new[] { pair.A.AttemptId, pair.B.AttemptId }.Order());
        Assert.Equal(("Question 1", "Python"), (pair.QuestionText, pair.Language));
        Assert.Equal((4, 1), (r.Compared, r.TooShort));
    }
}
