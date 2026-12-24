using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Grading;
using Secucode.Api.Features.Runner;
using Secucode.Contracts;

namespace Secucode.Api.Data;

// "seed demo": three departments, 162 more students and a term of exams with answers and marks, so every screen has something to show.
// The same every time apart from the dates, which follow today. The outputs below are what the answers really print: DemoCollegeTests runs them.
public static class DemoCollege
{
    public const int Students = 162, PastExams = 26;

    // Almost = an answer with one mistake; AlmostPrints = its output per test, null where it crashes.
    public sealed record Problem(string Title, Difficulty Difficulty, int Marks, string Text, TestCaseDto[] Tests, string Language, string Right, string Almost, string?[] AlmostPrints);

    // The weak answer to every problem: it only repeats its input.
    public const string Echo = "# ran out of time\nprint(input())\n";

    public static readonly Problem[] Problems =
    [
        new("Count the vowels", Difficulty.Easy, 10, "Read one line of text and print how many vowels (a, e, i, o, u) it has. Capital letters count too.",
            [new("hello world", "3", true), new("SKY", "0"), new("Education", "5"), new("AEIOU aeiou", "10", Weight: 2)], "Python",
            "line = input().lower()\nprint(sum(c in \"aeiou\" for c in line))\n",
            "line = input()\nprint(sum(c in \"aeiou\" for c in line))\n", ["3", "0", "4", "5"]),
        new("Palindrome check", Difficulty.Easy, 10, "Read one line. Print Yes if it reads the same backwards, ignoring spaces and capital letters. Otherwise print No.",
            [new("Never odd or even", "Yes", true), new("level", "Yes"), new("python", "No"), new("Nurses run", "Yes", Weight: 2)], "Python",
            "s = input().lower().replace(\" \", \"\")\nprint(\"Yes\" if s == s[::-1] else \"No\")\n",
            "s = input()\nprint(\"Yes\" if s == s[::-1] else \"No\")\n", ["No", "Yes", "No", "No"]),
        new("Second largest number", Difficulty.Medium, 20, "Read whole numbers separated by spaces and print the second largest different one. Print None if there isn't one.",
            [new("4 9 2 7", "7", true), new("5 5 3", "3"), new("8", "None", Weight: 2), new("-1 -5 -3", "-3")], "Python",
            "nums = sorted(set(map(int, input().split())))\nprint(nums[-2] if len(nums) > 1 else \"None\")\n",
            "nums = sorted(map(int, input().split()))\nprint(nums[-2])\n", ["7", "5", null, "-3"]),
        new("Balanced brackets", Difficulty.Hard, 25, "Read a line made of the brackets ( ) [ ] { }. Print Yes if every bracket is closed by the right kind in the right order, otherwise No.",
            [new("([]{})", "Yes", true), new("([)]", "No", Weight: 2), new("(((", "No"), new("}{", "No")], "Python",
            "pairs = {\")\": \"(\", \"]\": \"[\", \"}\": \"{\"}\nstack = []\nok = True\nfor c in input():\n    if c in pairs:\n        if not stack or stack.pop() != pairs[c]:\n            ok = False\n            break\n    else:\n        stack.append(c)\nprint(\"Yes\" if ok and not stack else \"No\")\n",
            "s = input()\nok = all(s.count(a) == s.count(b) for a, b in [\"()\", \"[]\", \"{}\"])\nprint(\"Yes\" if ok else \"No\")\n", ["Yes", "Yes", "No", "Yes"]),
        new("Fibonacci number", Difficulty.Medium, 15, "Read n and print the n-th Fibonacci number. The 0th is 0 and the 1st is 1.",
            [new("10", "55", true), new("0", "0"), new("1", "1"), new("50", "12586269025", Weight: 2)], "Python",
            "a, b = 0, 1\nfor _ in range(int(input())):\n    a, b = b, a + b\nprint(a)\n",
            "a, b = 1, 1\nfor _ in range(int(input()) - 1):\n    a, b = b, a + b\nprint(a)\n", ["55", "1", "1", "12586269025"]),
        new("Greatest common divisor", Difficulty.Medium, 15, "Read two whole numbers separated by a space and print the largest number that divides both.",
            [new("12 18", "6", true), new("7 13", "1"), new("0 5", "5"), new("1071 462", "21", Weight: 2)], "JavaScript",
            "let [a, b] = require('fs').readFileSync(0, 'utf8').split(' ').map(Number);\nwhile (b) [a, b] = [b, a % b];\nconsole.log(a);\n",
            "const [a, b] = require('fs').readFileSync(0, 'utf8').split(' ').map(Number);\nlet best = 1;\nfor (let i = 1; i <= Math.min(a, b); i++) if (a % i === 0 && b % i === 0) best = i;\nconsole.log(best);\n", ["6", "1", "1", "21"]),
        new("Most frequent word", Difficulty.Hard, 25, "Read one line and print the word that appears most often. If several do, print the one that comes first in the alphabet.",
            [new("the cat and the dog", "the", true), new("b a b a", "a"), new("one", "one"), new("to be or not to be", "be", Weight: 2)], "Python",
            "from collections import Counter\nwords = Counter(input().split())\nprint(min(words, key=lambda w: (-words[w], w)))\n",
            "from collections import Counter\nprint(Counter(input().split()).most_common(1)[0][0])\n", ["the", "b", "one", "to"]),
        new("Run-length encoding", Difficulty.Medium, 20, "Read a word and write each run of the same letter as the letter and its length: aaabbc becomes a3b2c1.",
            [new("aaabbc", "a3b2c1", true), new("abc", "a1b1c1"), new("zzzzzzzzzzzz", "z12"), new("aabaa", "a2b1a2", Weight: 2)], "Python",
            "from itertools import groupby\nprint(\"\".join(f\"{c}{len(list(run))}\" for c, run in groupby(input())))\n",
            "s = input()\nprint(\"\".join(f\"{c}{s.count(c)}\" for c in sorted(set(s))))\n", ["a3b2c1", "a1b1c1", "z12", "a4b1"]),
    ];

    private static readonly string[] First =
    [
        "Aarav", "Ananya", "Vihaan", "Diya", "Aditya", "Isha", "Rohan", "Kavya", "Arjun", "Meera", "Siddharth", "Riya",
        "Kabir", "Sneha", "Yash", "Pooja", "Nikhil", "Tanvi", "Omkar", "Shruti", "Farhan", "Zoya", "Joel", "Simran",
    ];
    private static readonly string[] Last =
    [
        "Deshmukh", "Joshi", "Shaikh", "Pawar", "Iyer", "Gaikwad", "Mehta", "Fernandes", "Reddy",
        "Kadam", "Nair", "Chavan", "Singh", "More", "Banerjee", "Shinde", "Gupta", "Jadhav",
    ];

    // Everybody shares one hash: hashing 170 times would take half a minute and make nothing safer, the password is published.
    public static async Task AddAsync(AppDbContext db, TimeProvider time)
    {
        var now = time.UtcNow();
        var random = new Random(2026);
        var roles = await db.Roles.ToDictionaryAsync(r => r.Name, r => r.Id);
        string studentHash = BCrypt.Net.BCrypt.HashPassword("Student@123"), pinHash = BCrypt.Net.BCrypt.HashPassword("1234"), staffHash = BCrypt.Net.BCrypt.HashPassword("Faculty@123");

        var it = new Branch { Name = "Information Technology" };
        var entc = new Branch { Name = "Electronics and Telecommunication" };
        var se = new SchoolClass { Name = "SE" };
        Subject[] subjects = [new() { Name = "Programming in Python" }, new() { Name = "Data Structures" }, new() { Name = "Design of Algorithms" }];
        Room[] rooms = [new() { Name = "Lab 1", Capacity = 30 }, new() { Name = "Lab 2", Capacity = 30 }, new() { Name = "Seminar Hall", Capacity = 80 }];
        db.AddRange(it, entc, se);
        db.AddRange(subjects);
        db.AddRange(rooms);
        await db.SaveChangesAsync();
        Branch[] branches = [await db.Branches.SingleAsync(b => b.Name == "Computer Engineering"), it, entc];
        SchoolClass[] years = [se, await db.Classes.SingleAsync(c => c.Name == "TE"), await db.Classes.SingleAsync(c => c.Name == "BE")];
        var batches = await db.Batches.OrderBy(b => b.Name).ToListAsync();

        User Person(string username, string fullName, string hash, string? pin, string role, Scope scope)
        {
            var user = new User { Username = username, FullName = fullName, PasswordHash = hash, PinHash = pin, CreatedAt = now.AddDays(-120) };
            user.Assignments.Add(new RoleAssignment { RoleId = roles[role], BranchId = scope.BranchId, ClassId = scope.ClassId, BatchId = scope.BatchId, CreatedAt = user.CreatedAt });
            db.Users.Add(user);
            return user;
        }

        var faculty = new List<User[]>
        {
            new[] { await db.Users.SingleAsync(u => u.Username == "faculty.cse"), Person("sunita.rao", "Prof. Sunita Rao", staffHash, null, RoleNames.Faculty, new Scope(branches[0].Id, null, null)) },
            new[] { Person("faculty.it", "Prof. Manoj Bhosale", staffHash, null, RoleNames.Faculty, new Scope(it.Id, null, null)), Person("leena.dsouza", "Prof. Leena D'Souza", staffHash, null, RoleNames.Faculty, new Scope(it.Id, null, null)) },
            new[] { Person("faculty.entc", "Prof. Harish Menon", staffHash, null, RoleNames.Faculty, new Scope(entc.Id, null, null)), Person("anjali.wagh", "Prof. Anjali Wagh", staffHash, null, RoleNames.Faculty, new Scope(entc.Id, null, null)) },
        };
        Person("exam.controller", "Dr. Vinod Sathe", staffHash, null, RoleNames.ExamController, Scope.Institution);

        var students = new List<(User User, Scope Scope, double Skill)>();
        for (var i = 0; i < Students; i++)
        {
            var scope = new Scope(branches[i % 3].Id, years[i / 3 % 3].Id, batches[i / 9 % 2].Id);
            string first = First[i % First.Length], last = Last[(i + i / First.Length) % Last.Length];
            students.Add((Person($"{first}.{last}".ToLowerInvariant(), $"{first} {last}", studentHash, pinHash, RoleNames.Student, scope), scope, 0.25 + 0.6 * random.NextDouble()));
        }
        await db.SaveChangesAsync();
        foreach (var known in await db.Users.Where(u => u.Username == "student1" || u.Username == "student2").Include(u => u.Assignments).ToListAsync())
            students.Add((known, known.Assignments[0].Scope, 0.8));

        db.BankQuestions.AddRange(Problems.Select((p, i) => new BankQuestion
        {
            Title = p.Title, Text = p.Text, BranchId = branches[i % 3].Id, SubjectId = subjects[i % 3].Id, Difficulty = p.Difficulty, Marks = p.Marks, TestCases = [.. p.Tests],
            OwnerId = faculty[i % 3][0].Id, CreatedAt = now.AddDays(-100 + i), UpdatedAt = now.AddDays(-100 + i),
        }));

        Exam NewExam(string title, int branch, int year, DateTime startsAt, int minutes, params Problem[] problems)
        {
            var teacher = faculty[branch][year % 2];
            var exam = new Exam
            {
                Title = title, StartsAt = startsAt, EndsAt = startsAt.AddMinutes(minutes + 30), DurationMinutes = minutes, Mode = ExamMode.WebAllowed,
                BranchId = branches[branch].Id, ClassId = years[year].Id, CreatedBy = teacher.Id, CreatedAt = startsAt.AddDays(-7), SubjectId = subjects[year].Id,
                RoomId = rooms[(branch + year) % 3].Id, InvigilatorId = faculty[branch][(year + 1) % 2].Id,
            };
            exam.Questions.AddRange(problems.Select((p, i) => new Question { Text = p.Text, Marks = p.Marks, TestCases = [.. p.Tests], SortOrder = i }));
            db.Exams.Add(exam);
            return exam;
        }

        // The term so far: two exams a week, the last one three days ago.
        var past = new List<(Exam Exam, Problem[] Problems)>();
        for (var i = 0; i < PastExams; i++)
        {
            int slot = PastExams - 1 - i, group = i * 4 % 9; // every class in turn, about three times each
            var startsAt = Weekday(now.Date.AddDays(-3 - slot * 7 / 2)).AddHours(i % 2 == 0 ? 4.5 : 8.5); // 10:00 or 14:00 in India
            int year = group / 3;
            Problem[] problems = [Problems[(i * 3 + year) % Problems.Length], Problems[(i * 3 + year + 4) % Problems.Length]];
            var exam = NewExam($"{subjects[year].Name}: {(i / 9) switch { 0 => "unit test 1", 1 => "unit test 2", _ => "practical" }}", group % 3, year, startsAt, i / 9 == 2 ? 60 : 45, problems);
            if (slot > 0) // the newest one is marked but not published yet
                (exam.ResultsPublishedAt, exam.ResultsPublishedBy) = (startsAt.AddDays(1), exam.CreatedBy);
            past.Add((exam, problems));
        }
        await db.SaveChangesAsync();
        foreach (var (exam, _) in past)
        {
            void Log(string action, DateTime at) => db.AuditLog.Add(new AuditEntry
            {
                ActorUserId = exam.CreatedBy, Action = action, EntityType = "Exam", EntityId = exam.Id.ToString(), ExamId = exam.Id, BranchId = exam.BranchId, Client = "Web", OccurredAt = at,
            });
            Log("exam.create", exam.CreatedAt);
            if (exam.ResultsPublishedAt is { } published)
                Log("exam.publish_results", published);
        }

        foreach (var (exam, problems) in past)
            foreach (var (student, scope, skill) in students.Where(s => exam.Target.Contains(s.Scope)))
                if (random.NextDouble() < 0.92) // the others were absent
                    db.Attempts.Add(Finished(random, exam, problems, student.Id, skill));

        // One question a person has to mark.
        var written = NewExam("Data Structures: short answer", 0, 1, Weekday(now.Date.AddDays(-2)).AddHours(6.5), 30);
        written.Questions.Add(new Question { Text = "When would you choose a linked list over an array? Answer in a few sentences.", Marks = 10 });
        await db.SaveChangesAsync();
        foreach (var (student, _, _) in students.Where(s => written.Target.Contains(s.Scope)).Take(12))
            db.Attempts.Add(Written(random, written, student.Id));

        // The exam from the small seed is open now, with the class at work.
        var live = await db.Exams.Include(e => e.Questions).SingleAsync(e => e.Title == "Sample Coding Test");
        (live.SubjectId, live.RoomId, live.InvigilatorId) = (subjects[1].Id, rooms[0].Id, faculty[0][1].Id);
        live.Questions[0].TestCases = [new("", string.Join('\n', Enumerable.Range(1, 10)), true)];
        live.Questions[1].TestCases = [new("5", "15", true), new("1", "1"), new("100", "5050", Weight: 2)];
        foreach (var (student, _, _) in students.Where(s => live.Target.Contains(s.Scope) && !s.User.Username.StartsWith("student")).Take(13))
            db.Attempts.Add(InProgress(random, live, student.Id, now));

        // The week ahead.
        NewExam("Programming in Python: practical", 0, 0, Weekday(now.Date.AddDays(1)).AddHours(4.5), 60, Problems[2], Problems[4]);
        NewExam("Data Structures: practical", 0, 1, Weekday(now.Date.AddDays(3)).AddHours(8.5), 60, Problems[3], Problems[7]);
        NewExam("Design of Algorithms: unit test 3", 1, 2, Weekday(now.Date.AddDays(4)).AddHours(4.5), 45, Problems[5], Problems[6]);
        await db.SaveChangesAsync();

        foreach (var a in await db.Attempts.Where(a => a.Student.Username.StartsWith("student") && a.Exam.ResultsPublishedAt != null).Include(a => a.Exam).ToListAsync())
            db.Notifications.Add(new Notification
            {
                UserId = a.StudentId, Kind = NotificationKind.ResultsPublished, Title = $"Results are out: {a.Exam.Title}", Body = "See your marks and how your code did in each test.",
                Link = $"/results/{a.Id}", CreatedAt = a.Exam.ResultsPublishedAt!.Value, ReadAt = a.Exam.ResultsPublishedAt < now.AddDays(-14) ? a.Exam.ResultsPublishedAt.Value.AddHours(3) : null,
            });
        await db.SaveChangesAsync();
    }

    // What an answer earns, exactly as the grader would record it.
    public static List<TestResultDto> Results(Problem p, IReadOnlyList<string?> prints) =>
        [.. p.Tests.Select((t, i) => new TestResultDto(t.IsSample, t.Weight, prints[i] is { } text && TestRunner.SameOutput(t.Expected, text), t.Input, t.Expected,
            prints[i] is null ? "" : prints[i] + "\n", prints[i] is null ? "IndexError: list index out of range" : null, false, 45 + 7 * i))];

    private static Attempt Finished(Random random, Exam exam, Problem[] problems, int studentId, double skill)
    {
        var pick = random.Next(problems.Length);
        var problem = problems[pick];
        var luck = skill + (random.NextDouble() - 0.5) * 0.5 - (problem.Difficulty - Difficulty.Medium) * 0.08;
        var (language, code, results) = luck switch
        {
            > 0.6 => (problem.Language, problem.Right, Results(problem, [.. problem.Tests.Select(t => t.Expected)])),
            > 0.32 => (problem.Language, problem.Almost, Results(problem, problem.AlmostPrints)),
            _ => ("Python", Echo, Results(problem, [.. problem.Tests.Select(t => t.Input)])),
        };
        var started = exam.StartsAt.AddSeconds(random.Next(20, 600));
        var late = random.NextDouble() < 0.08;
        var ended = late ? started.AddMinutes(exam.DurationMinutes) : started.AddSeconds(random.Next(12 * 60, exam.DurationMinutes * 60));
        var attempt = Closed(exam, exam.Questions[pick], studentId, started, ended, late, language, code);
        attempt.Events = Events(random, started, ended);
        attempt.Strikes = attempt.Events.Count;
        attempt.Grade = new Grade
        {
            MaxMarks = problem.Marks, Results = results, AutoGradedAt = ended.AddSeconds(8),
            AutoMarks = Grades.Marks(problem.Marks, results),
        };
        return attempt;
    }

    private static Attempt Written(Random random, Exam exam, int studentId)
    {
        var started = exam.StartsAt.AddSeconds(random.Next(20, 300));
        var ended = started.AddSeconds(random.Next(8 * 60, 28 * 60));
        string[] answers =
        [
            "When items are added and removed in the middle often. A list only changes two links, an array has to move everything after it.",
            "Linked list is better when we don't know the size before. Array has fixed size.",
            "If you need to read by position, use an array. If you mostly insert at the front, a linked list is faster because nothing is copied.",
        ];
        var attempt = Closed(exam, exam.Questions[0], studentId, started, ended, false, "Python", answers[random.Next(answers.Length)]);
        attempt.Grade = new Grade { MaxMarks = exam.Questions[0].Marks, AutoGradedAt = ended.AddSeconds(8) };
        return attempt;
    }

    private static Attempt Closed(Exam exam, Question q, int studentId, DateTime started, DateTime ended, bool late, string language, string code) => new()
    {
        ExamId = exam.Id, StudentId = studentId, AttemptNumber = 1, QuestionId = q.Id, QuestionText = q.Text, Client = ClientKind.Web,
        StartedAt = started, DeadlineAt = started.AddMinutes(exam.DurationMinutes), SubmittedAt = ended, LastSavedAt = ended,
        Status = late ? AttemptStatus.AutoSubmitted : AttemptStatus.Submitted, SubmitReason = late ? "Deadline passed" : null, Language = language, Code = code,
    };

    private static Attempt InProgress(Random random, Exam exam, int studentId, DateTime now)
    {
        var q = exam.Questions[random.Next(exam.Questions.Count)];
        var started = now.AddSeconds(-random.Next(20, 280));
        var events = random.NextDouble() < 0.35 ? Events(random, started, now, atLeast: 1) : [];
        return new Attempt
        {
            ExamId = exam.Id, StudentId = studentId, AttemptNumber = 1, QuestionId = q.Id, QuestionText = q.Text, Client = ClientKind.Web,
            StartedAt = started, DeadlineAt = started.AddMinutes(exam.DurationMinutes), Status = AttemptStatus.InProgress, Language = "Python",
            Code = "n = int(input())\ntotal = 0\n", LastSavedAt = now.AddSeconds(-random.Next(5, 20)), Events = events, Strikes = events.Count,
        };
    }

    // Most students have none, a few have several.
    private static List<AttemptEvent> Events(Random random, DateTime from, DateTime to, int atLeast = 0)
    {
        AttemptEventType[] kinds = [AttemptEventType.TabHidden, AttemptEventType.TabHidden, AttemptEventType.FaceMissing, AttemptEventType.FullscreenExited, AttemptEventType.MultipleFaces];
        var count = Math.Max(atLeast, random.NextDouble() < 0.78 ? 0 : random.Next(1, 5));
        return [.. Enumerable.Range(0, count).Select(_ => new AttemptEvent { Type = kinds[random.Next(kinds.Length)], OccurredAt = from + (to - from) * random.NextDouble() }).OrderBy(e => e.OccurredAt)];
    }

    private static DateTime Weekday(DateTime day) => day.DayOfWeek == DayOfWeek.Sunday ? day.AddDays(1) : day;
}
