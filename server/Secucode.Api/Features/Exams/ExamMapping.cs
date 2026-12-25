using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Contracts;

namespace Secucode.Api.Features.Exams;

public static class ExamMapping
{
    public static async Task<ExamDto> ToDtoAsync(AppDbContext db, Exam e, bool includeQuestions)
    {
        var creator = await db.Users.Where(u => u.Id == e.CreatedBy).Select(u => u.FullName).SingleAsync();
        return ToDto(e, creator, includeQuestions);
    }

    public static ExamDto ToDto(Exam e, string creatorName, bool includeQuestions) => new(
        e.Id, e.Title, e.StartsAt, e.EndsAt, e.DurationMinutes, e.Mode, e.IsActive, e.BranchId, e.ClassId, e.BatchId,
        e.CreatedBy, creatorName, e.AllowQuestionEditAfterAttempts, e.AllowAttemptReset, e.AllowAttemptReopen, e.AllowTimeExtension,
        includeQuestions
            ? e.Questions.Where(q => !q.IsDeleted).OrderBy(q => q.SortOrder).Select(q => new QuestionDto(q.Id, q.Text, q.SortOrder, q.Marks, q.TestCases, q.BankQuestionId)).ToList()
            : null,
        e.SubjectId, e.RoomId, e.InvigilatorId, e.PassPercent, e.ResultsPublishedAt, includeQuestions ? Version(e) : null);

    // Changes whenever anything the editor shows changes. Needs Questions loaded.
    public static string Version(Exam e) => Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(
        new { Exam = Snapshot(e), Ids = e.Questions.Where(q => !q.IsDeleted).OrderBy(q => q.SortOrder).Select(q => q.Id) })))[..16];

    public static object Snapshot(Exam e) => new
    {
        e.Title, e.StartsAt, e.EndsAt, e.DurationMinutes, e.Mode, e.IsActive, e.BranchId, e.ClassId, e.BatchId,
        e.AllowQuestionEditAfterAttempts, e.AllowAttemptReset, e.AllowAttemptReopen, e.AllowTimeExtension,
        e.SubjectId, e.RoomId, e.InvigilatorId, e.PassPercent,
        Questions = e.Questions.Where(q => !q.IsDeleted).OrderBy(q => q.SortOrder).Select(q => new { q.Text, q.Marks, q.TestCases }).ToList(),
    };
}
