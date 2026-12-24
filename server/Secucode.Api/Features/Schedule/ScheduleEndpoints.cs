using Microsoft.EntityFrameworkCore;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Secucode.Api.Data;
using Secucode.Api.Data.Entities;
using Secucode.Api.Features.Exams;
using Secucode.Api.Features.Notifications;
using Secucode.Contracts;

namespace Secucode.Api.Features.Schedule;

// Any staff member sees when, where and for whom every exam is, so they can plan around it; questions and results stay behind their own permissions.
public static class ScheduleEndpoints
{
    public static void MapSchedule(this IEndpointRouteBuilder api)
    {
        api.MapGet("/schedule", ListAsync);
        api.MapPost("/schedule/clashes", CheckAsync);
        api.MapPost("/exams/{id:int}/reschedule", RescheduleAsync);
        api.MapGet("/staff-options", StaffOptionsAsync);
    }

    private static async Task<List<ScheduleExamDto>> ListAsync(AppDbContext db, Caller caller, DateTime? from, DateTime? to,
        int? branchId, int? classId, int? subjectId, int? roomId, int? staffId)
    {
        await caller.RequireStaffAsync();
        new Validator()
            .Rule(from is not null, "from", "Say when the range starts.")
            .Rule(to is not null && (from is null || to > from), "to", "The range must end after it starts.")
            .Rule(from is null || to is null || to - from <= TimeSpan.FromDays(366), "to", "Ask for a year at most.")
            .ThrowIfInvalid();

        var (start, end) = (ExamEndpoints.ToUtc(from!.Value), ExamEndpoints.ToUtc(to!.Value));
        var q = db.Exams.Where(e => e.StartsAt < end && e.EndsAt > start);
        if (branchId is not null) q = q.Where(e => e.BranchId == branchId);
        if (classId is not null) q = q.Where(e => e.ClassId == classId || e.ClassId == null); // a whole department's exam is also each year's
        if (subjectId is not null) q = q.Where(e => e.SubjectId == subjectId);
        if (roomId is not null) q = q.Where(e => e.RoomId == roomId);
        if (staffId is not null) q = q.Where(e => e.InvigilatorId == staffId || e.CreatedBy == staffId);
        return await ToDtosAsync(db, caller, q);
    }

    private static async Task<List<ClashDto>> CheckAsync(ClashCheckRequest req, AppDbContext db, Caller caller)
    {
        await caller.RequireStaffAsync();
        var exam = new Exam
        {
            Id = req.ExamId ?? 0, StartsAt = ExamEndpoints.ToUtc(req.StartsAt), EndsAt = ExamEndpoints.ToUtc(req.EndsAt),
            BranchId = req.BranchId, ClassId = req.ClassId, BatchId = req.BatchId, RoomId = req.RoomId, InvigilatorId = req.InvigilatorId,
        };
        await ValidateSlot(exam)
            .Rule(exam.Target.IsValidShape, "batchId", "A batch needs a year.")
            .CheckReferencesAsync(db, req.RoomId, req.InvigilatorId);
        return (await Clashes.FindAsync(db, caller.Today, [exam])).GetValueOrDefault(exam.Id) ?? [];
    }

    private static async Task<ScheduleExamDto> RescheduleAsync(int id, RescheduleRequest req, AppDbContext db, Caller caller, AuditWriter audit,
        TimeProvider time, Notifier notifier)
    {
        var exam = await db.Exams.SingleOrDefaultAsync(e => e.Id == id) ?? throw ApiException.NotFound("Exam");
        await caller.RequireOnExamAsync(Capability.ManageExams, exam, "You can't reschedule this exam.");

        var before = Slot(exam);
        exam.StartsAt = ExamEndpoints.ToUtc(req.StartsAt);
        exam.EndsAt = ExamEndpoints.ToUtc(req.EndsAt);
        exam.RoomId = req.RoomId;
        exam.InvigilatorId = req.InvigilatorId;
        await ValidateSlot(exam)
            .Rule(exam.EndsAt <= exam.StartsAt || exam.EndsAt > time.UtcNow(), "endsAt", "That time is already over.")
            .Rule((req.Reason?.Trim().Length ?? 0) <= 500, "reason", "The reason can be up to 500 characters.")
            .CheckReferencesAsync(db, req.RoomId, req.InvigilatorId);
        if (await db.Attempts.AnyAsync(a => a.ExamId == id))
            throw ApiException.Conflict("Students have already started this exam, so it can't be moved.");

        audit.Record(caller.UserId, "exam.reschedule", "Exam", id, before, Slot(exam), string.IsNullOrWhiteSpace(req.Reason) ? null : req.Reason.Trim(), id, exam.BranchId);
        // The text can't name the time: the server doesn't know the students' time zone.
        var news = new List<string>();
        if ((exam.StartsAt, exam.EndsAt) != (before.StartsAt, before.EndsAt))
            news.Add("Open your exams to see the new time.");
        if (exam.RoomId != before.RoomId)
            news.Add(exam.RoomId is null ? "It no longer has a room." : $"The room is now {await db.Rooms.Where(r => r.Id == exam.RoomId).Select(r => r.Name).SingleAsync()}.");
        if (news.Count > 0 && exam.IsActive) // students can't see an inactive exam, and don't care who invigilates
            notifier.Add(await notifier.StudentsInAsync(exam.Target), NotificationKind.ExamRescheduled, $"“{exam.Title}” has been rescheduled", string.Join(' ', news), "/exams");
        await db.SaveChangesAsync();
        await notifier.PushAsync();
        return (await ToDtosAsync(db, caller, db.Exams.Where(e => e.Id == id))).Single();
    }

    private static async Task<List<StaffOptionDto>> StaffOptionsAsync(AppDbContext db, Caller caller, int? branchId)
    {
        await caller.RequireStaffAsync();
        var today = caller.Today;
        var rows = await db.RoleAssignments
            .Where(a => !a.Role.IsStudent && a.User.IsActive && (a.ValidFrom == null || a.ValidFrom <= today) && (a.ValidTo == null || a.ValidTo >= today)
                && (branchId == null || a.BranchId == null || a.BranchId == branchId))
            .OrderBy(a => a.User.FullName).ThenBy(a => a.UserId).ThenByDescending(a => a.Role.Rank)
            .Select(a => new { a.UserId, a.User.FullName, Role = a.Role.Name }).ToListAsync();
        return rows.GroupBy(r => (r.UserId, r.FullName))
            .Select(g => new StaffOptionDto(g.Key.UserId, g.Key.FullName, g.Select(r => r.Role).Distinct().ToList())).ToList();
    }

    // One query for the exams with their names, then the fixed handful in Clashes.
    private static async Task<List<ScheduleExamDto>> ToDtosAsync(AppDbContext db, Caller caller, IQueryable<Exam> exams)
    {
        var rows = await exams.AsNoTracking().OrderBy(e => e.StartsAt).ThenBy(e => e.Id).Select(e => new
        {
            Exam = e,
            Branch = db.Branches.Where(x => x.Id == e.BranchId).Select(x => x.Name).First(),
            Class = db.Classes.Where(x => x.Id == e.ClassId).Select(x => x.Name).FirstOrDefault(),
            Batch = db.Batches.Where(x => x.Id == e.BatchId).Select(x => x.Name).FirstOrDefault(),
            Subject = db.Subjects.Where(x => x.Id == e.SubjectId).Select(x => x.Name).FirstOrDefault(),
            Room = db.Rooms.Where(x => x.Id == e.RoomId).Select(x => x.Name).FirstOrDefault(),
            Invigilator = db.Users.Where(x => x.Id == e.InvigilatorId).Select(x => x.FullName).FirstOrDefault(),
            Creator = db.Users.Where(x => x.Id == e.CreatedBy).Select(x => x.FullName).First(),
            HasStarted = db.Attempts.Any(a => a.ExamId == e.Id),
        }).ToListAsync();
        var clashes = await Clashes.FindAsync(db, caller.Today, rows.Select(r => r.Exam));

        var result = new List<ScheduleExamDto>();
        foreach (var r in rows)
        {
            var e = r.Exam;
            result.Add(new ScheduleExamDto(e.Id, e.Title, e.StartsAt, e.EndsAt, e.DurationMinutes, e.Mode, e.IsActive,
                e.BranchId, e.ClassId, e.BatchId, e.SubjectId, e.RoomId, e.InvigilatorId, e.CreatedBy,
                r.Branch, r.Class, r.Batch, r.Subject, r.Room, r.Invigilator, r.Creator, r.HasStarted,
                await caller.CanOnExamAsync(Capability.ManageExams, e), await caller.CanOnExamAsync(Capability.ViewResults, e),
                clashes.GetValueOrDefault(e.Id) ?? []));
        }
        return result;
    }

    private sealed record ExamSlot(DateTime StartsAt, DateTime EndsAt, int? RoomId, int? InvigilatorId);

    private static ExamSlot Slot(Exam e) => new(e.StartsAt, e.EndsAt, e.RoomId, e.InvigilatorId);

    private static Validator ValidateSlot(Exam e) => new Validator().Rule(e.EndsAt > e.StartsAt, "endsAt", "The exam must end after it starts.");

    private static async Task CheckReferencesAsync(this Validator v, AppDbContext db, int? roomId, int? invigilatorId)
    {
        if (roomId is int r) v.Rule(await db.Rooms.AnyAsync(x => x.Id == r), "roomId", "That room doesn't exist.");
        if (invigilatorId is int i) v.Rule(await ExamEndpoints.IsStaffMemberAsync(db, i), "invigilatorId", "The invigilator must be an active staff member.");
        v.ThrowIfInvalid();
    }
}
