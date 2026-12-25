# SecuCode College Platform — Sub-projects 3–7

**Date:** 2026-12-24
**Status:** Building (the user said "go ahead … go all out"; decisions below marked *(my call)* were made without them)
**Builds on:** sub-projects 0–2 (backend, desktop client, web app), all merged into `main`.

## 1. What SecuCode should become

One system that runs a college's whole coding-exam cycle:

**set up → schedule → proctor → grade → publish → analyse**

Before this work only *proctor* was complete. Users, roles, corrections and the audit log had an API but no screens; grading, the question bank, scheduling, results, notifications and analytics did not exist.

**Success:** on one laptop, a college can be shown the full cycle in a browser. An admin imports a class from CSV. A teacher builds a question with test cases in the question bank, schedules an exam, and is warned about a room clash. Students take it; the teacher watches it live, extends one student's time, and sees every submission already marked, with two suspiciously similar ones flagged. The HOD publishes the results. Students get a notification and see their marks. The principal sees the trends.

### Decisions

| Decision | Choice |
|---|---|
| Where staff manage things | The **web app**. The Windows app stays the strict exam client and keeps its existing staff pages. *(my call)* |
| Questions per attempt | Still **one random question per student**, as in an Indian practical exam. Several questions per attempt would change the attempt model in both clients and is out of scope. *(my call)* |
| Clashes | **Warn, never block.** Staff often overlap exams on purpose. *(my call)* |
| Grading | Automatic from test cases, in the background, with a manual override that always wins. *(my call)* |
| Copy detection | Added; it wasn't on the roadmap. Computed on request, never decides anything by itself. *(my call)* |
| Packages | No new npm or NuGet packages. Charts are hand-written SVG; CSV is a small parser. *(my call)* |

### Out of scope
Several questions per attempt; e-mail/SMS; parent accounts; semester/credit/GPA; LMS or ERP integration; mobile layouts for exams; more than one API instance; face matching on the web.

## 2. Foundation (done first, on `feature/college-platform`)

- **One migration, `CollegePlatform`,** holds every table and column below. The parallel parts must not add migrations.
- **Capabilities:** `ManageQuestionBank`, `GradeAttempts`, `PublishResults`. Granted InScope to Principal, Exam Controller, HOD, Sub-HOD; OwnOnly to Faculty; everything to Super Admin. Existing databases get them in the migration.
- **Masters:** `subjects`, `rooms` (+ optional `capacity`), same endpoints as departments (`/api/subjects`, `/api/rooms`).
- **Exam** gains `SubjectId`, `RoomId`, `InvigilatorId` (may view attempts and watch live), `PassPercent` (default 40), `ResultsPublishedAt/By`.
- **Question** gains `Marks` (default 10), `TestCases` (JSON list), `BankQuestionId`. In `QuestionInput`, null marks/tests means "keep", so the desktop editor can't wipe them.
- **New tables:** `bank_questions`, `grades` (one per attempt), `notifications`.
- **`AttemptDetailDto`** carries `Samples` (sample tests, for everyone) and `Grade` (staff always; the student only after publishing, with hidden tests' contents removed).
- **`Notifier`** (`Features/Notifications/Notifier.cs`): `Add(userIds, kind, title, body, link)` before SaveChanges, `PushAsync()` after, `StudentsInAsync(scope)`.
- **Web:** permission-based menu (`shell/nav.ts`), a route and stub page for every area, `useMasters()`, and `Tabs`, `Pager`, `Stat`, `EmptyState` in `ui/`.

## 3. Rules for every part

- Follow the existing code: minimal APIs per feature folder, `Caller` for permissions, `Validator` + `ApiException`, `AuditWriter` in the same SaveChanges/transaction as every staff change, `TimeProvider` for time, UTC everywhere. On the web: function components, react-query, `useAuth().api`, `ui/` components, tokens only (never raw colours), native elements first.
- Order of checks: capability (403) → input (400) → state (409). A target the caller can't see at all is 404.
- Request/response records live in `server/Secucode.Contracts`, one file per part. TypeScript types used by one part live in that part's folder; shared ones in `api/types.ts`.
- Every page: loading, error (with retry) and empty states; works with keyboard, light, dark and reduced motion; fits at 1280 px and doesn't break at 900 px.
- Every rule that can go wrong gets a test: API integration tests in a new `*Tests.cs`; Vitest for pure logic.
- Words: *department, year, batch* (not branch, class); *exam, attempt, marks, results*. Buttons say what they do.

## 4. Parts

### A. Admin
**API** (`Features/Users/UserImportEndpoints.cs`, `Features/Account/AccountEndpoints.cs`)
- `POST /api/users/import` `{ rows: [{ username, fullName, email?, password, pin?, role, department?, year?, batch? }], dryRun }` → `{ created, errors: [{ row, message }] }`. Names are matched case-insensitively to roles and masters. Same rules and permissions as creating one user. All or nothing: any error creates nobody. Up to 500 rows. Password hashing runs in parallel. One audit row per user.
- `POST /api/auth/change-password` `{ currentPassword, newPassword }` and `POST /api/auth/change-pin` `{ currentPassword, newPin }` for the signed-in user. A wrong current password is throttled like sign-in. Changing the password signs out every other session. Audited.

**Web** (`features/admin/`, `features/settings/`)
- **People:** search, role and department filters, pager; add and edit a person (details, active); role assignments with scope and dates (add, change dates, remove); reset password/PIN; deactivate. Students need a PIN and a batch.
- **Import:** choose or paste a CSV, download a template, preview rows with problems marked, dry run, then import.
- **Roles:** list with rank; create, rename, delete; a permission grid (capability × none / own exams / in scope) with plain descriptions; the Super Admin role is read-only.
- **College setup:** tabs for departments, years, batches, subjects, rooms (with capacity) and institution switches.
- **Settings:** change password; change PIN for students.

### B. Schedule
**API** (`Features/Schedule/`)
- `GET /api/schedule?from=&to=&branchId=&classId=&subjectId=&roomId=&staffId=` (any staff): every exam in the range with names (department, year, batch, subject, room, invigilator, creator), `canManage`, `canViewResults` and its clashes. No questions.
- `POST /api/schedule/clashes` `{ examId?, startsAt, endsAt, branchId, classId?, batchId?, roomId?, invigilatorId? }` → list of `{ kind, examId?, examTitle?, startsAt?, endsAt?, message }`. Kinds: `Students` (audiences overlap), `Room`, `Invigilator`, `Capacity` (more students in the audience than seats). Only active exams clash. Touching ends (10–11, 11–12) don't.
- `POST /api/exams/{id}/reschedule` `{ startsAt, endsAt, roomId?, invigilatorId?, reason? }` (`ManageExams` or creator). 409 once anyone has started. Audited. Notifies the students (`ExamRescheduled`).
- `GET /api/staff-options?branchId=` → `{ id, fullName, roles }` for the invigilator field (any staff).

**Web** (`features/schedule/`, `features/staff/ScheduleFields.tsx`)
- Week view (days × hours, overlapping exams side by side, now-line) and a list view; previous/next/today; filters kept in the URL. Clashes marked. Selecting an exam shows its details with links (edit, attempts, live, results) and **Reschedule**, which shows clashes for the new time before saving.
- Exam editor: invigilator field, and live clash warnings under the schedule (debounced).

### C. Question bank
**API** (`Features/QuestionBank/`)
- `GET /api/question-bank?search=&subjectId=&difficulty=&branchId=&page=`, `POST`, `PUT /{id}`, `DELETE /{id}`. A question belongs to a department and an owner.
  - **See and use:** `ManageQuestionBank` (any reach) in an assignment that is institution-wide or in that department.
  - **Edit and delete:** the owner, or InScope reach over the whole department.
  - Deleting never affects exams that copied it. Audited.
- `POST /api/question-bank/try` `{ language, code, testCases }` → test results, for checking a solution against the tests. Uses the `run` rate limit.

**Web** (`features/questions/`, `features/staff/QuestionsEditor.tsx`)
- Bank: search and filters, table (title, subject, difficulty, marks, tests, used in N exams, owner), editor with a test-case editor (input, expected, sample, weight) and **Try a solution** with per-test results.
- Exam editor: marks per question, test cases per question, **Add from bank** (search, multi-select, copies text, marks and tests).

### D. Grading and results
**API** (`Features/Grading/`)
- **Grader:** a background service (like `AutoCloseService`) that grades closed attempts whose grade is missing, has no `AutoGradedAt`, or is older than `SubmittedAt`. Marks = question marks × passed weight ÷ total weight, 2 decimals. No tests → `AutoMarks` null, `AutoGradedAt` set (needs a person). Output is compared ignoring trailing spaces on lines and trailing blank lines. A runner failure leaves the attempt pending and is retried; it never becomes a zero. Never overwrites `ManualMarks` or `Comment`.
- `POST /api/attempts/{id}/run-samples` `{ language, code }` (own attempt in progress; `run` rate limit) → results of the sample tests.
- `PUT /api/attempts/{id}/grade` `{ marks?, comment? }` (`GradeAttempts`): null marks removes the override. 0…max. Audited.
- `POST /api/attempts/{id}/regrade`, `POST /api/exams/{id}/regrade` (`GradeAttempts`): queue for the grader again, with the question's current tests.
- `GET /api/exams/{id}/results` (`ViewResults`): one row per student in the audience, `Absent` included, latest non-voided attempt, marks, percent, passed, strikes, overridden; plus appeared, graded, pending, passed, average, highest, lowest.
- `POST /api/exams/{id}/results/publish` / `unpublish` (`PublishResults`). 409 while attempts are in progress or ungraded, saying how many, or while an active exam is still open and some students haven't started (deactivate it to publish early). Notifies the students (`ResultsPublished`). Audited.
- `GET /api/exams/{id}/similarity` (`ViewResults`): pairs of attempts at the same question with similar code (token fingerprints, so renaming variables or reformatting doesn't hide copying), highest first, 60 % and above.

**Web** (`features/results/`, `features/student/ExamPage.tsx`, `features/staff/AttemptDetailPage.tsx`)
- Results page: stats, marksheet (sort, search, pass/fail, absent), CSV export, publish/unpublish with confirmation, **Similar code** tab with a side-by-side view.
- Attempt detail: marks panel (test results, override, comment, run again).
- Student exam page: sample tests shown with the question; **Run sample tests**.

### E. Supervision
**Web** (`features/live/`, `features/staff/`, `features/audit/`); the API exists.
- **Live monitor:** a card per student (status, time left, strikes, last event, last saved), updated over SignalR (`JoinExam`), sorted by who needs attention; counts; extend time for everyone; open an attempt; not-started students listed.
- **Corrections** on the attempt page: reset, reopen, extend with a reason and minutes; offered only with the capability, the server's reason shown when a switch is off.
- **Evidence:** a timeline that pairs events with their pictures, a larger view with next/previous, audio.
- **Audit log:** filters (who, what, exam, dates) in the URL, pager, before/after shown as a readable list of changed fields.

### F. Students and notifications
**API** (`Features/Students/`, `Features/Notifications/`)
- `GET /api/me/results`: the student's closed attempts, newest first; marks only for published exams.
- `GET /api/notifications` → `{ unread, items }` (latest 50); `POST /api/notifications/read` `{ ids? }` (null = all).
- Sends: exam created active, activated or deactivated/deleted before anyone started (`ExamScheduled`, `ExamCancelled`); time extended, attempt reset, attempt reopened.

**Web** (`features/student/`, `shell/`)
- Dashboard: next exam with a live countdown, open and upcoming exams with subject and room, recent results.
- Results list and a result page: marks, pass/fail, comment, per-test outcome, own code.
- Notification bell for everyone: unread count, list, opens the link, live over SignalR.

### G. Analytics, staff home, demo college
**API** (`Features/Analytics/`, `Data/DemoCollege.cs`), limited to exams the caller may view results for.
- `GET /api/analytics?from=&to=&branchId=&subjectId=`: totals, per week (exams, attempts, average, strikes), per department (average, pass rate), score distribution, proctoring events by type, hardest exams.
- `GET /api/home`: exams live now, next 7 days, waiting for marks, ready to publish.
- `seed demo`: on top of `seed`, a believable college (4 departments, 3 years, about 150 students, 15 staff, subjects, rooms, question bank, 3 months of finished and graded exams with strikes, exams today and next week, including clashes). Runs once; refuses in Production unless `Seed__AllowDemo=true`.

**Web** (`features/home/`, `features/analytics/`)
- Home: the staff landing page. What's live, what's next, what needs me.
- Analytics: date range, department and subject filters; charts with accessible tables behind them.

### H. Operations and desktop
- **HTTPS:** a Compose override (`docker-compose.https.yml`) with Caddy in front of the API (own domain → automatic certificate; LAN → Caddy's internal CA), documented. Without HTTPS browsers block the webcam everywhere except localhost.
- **CI:** GitHub Actions: API tests, web tests and build on Ubuntu; desktop build and tests on Windows.
- **Desktop app:** shows sample tests with the question and runs them.
- README brought up to date.

## 5. Order

Wave 1 (in parallel): A, B, C, D. Wave 2: E, F, G, H. Each part on its own branch and worktree, merged into `feature/college-platform` after its tests pass. After each wave: full test suites, browser check, review, fixes. Progress: `docs/superpowers/plans/2026-12-24-secucode-college-platform.md`.
