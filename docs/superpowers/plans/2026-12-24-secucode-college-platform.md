# SecuCode College Platform: plan and progress

Spec: `docs/superpowers/specs/2026-12-24-secucode-college-platform-design.md`. Integration branch: `feature/college-platform` (local; not pushed).

**To resume after a cut:** read this file, then `git log --oneline feature/college-platform` and `git worktree list`. A part whose box is empty may have commits on its own branch `part/<name>`; look at `git log feature/college-platform..part/<name>` and carry on from there.

## Foundation
- [x] Contracts, entities, `CollegePlatform` migration (upgrades existing databases), permissions, `Notifier`, masters for subjects and rooms
- [x] Web types, menu, routes and stub pages, shared UI, exam editor split; desktop editor keeps web-only fields
- [x] `scripts/test-api.sh` (sharded API tests)

## Wave 1 (parallel worktrees)
- [x] A Admin (merged)
- [x] B Schedule (merged)
- [x] C Question bank (merged)
- [x] D Grading and results (merged)
- [x] Merge, full tests, browser check, review, fixes

## Wave 2
- [x] E Supervision: live monitor, corrections, evidence timeline, audit log (done directly on the integration branch).
- [x] F Students and notifications (done directly on the integration branch).
- [x] G Analytics, home, demo college
- [x] H Operations and desktop: HTTPS, CI, sample tests in the desktop app, README
- [x] Merge, full tests, browser check, review, fixes

## Finish
- [x] End-to-end test of the whole cycle, screenshots light and dark
- [x] README, final review, summary for the user (push and PR are the user's call)

## Notes

## Reviews and last fixes

Done since the ticks above: G's two pages, F's published result in the browser and the whole-cycle test (`cycle.spec.ts`), all four parts merged.

Security review of the API (read from code, nothing run). Fixed: PIN locks reachable from the sign-in form, sign-in timing, a password change ended by another device's old token, creators and invigilators keeping access after losing every role. Then fixed:

- [x] Invigilators and class coordinators get hidden tests before the exam: `ExamEndpoints.GetAsync`, include questions only if the caller can manage the exam or it has started
- [x] A head of one department can take over another department's staff by giving them a role: `Caller.CanManageUserAsync` accepts any one role in scope. Changing the person should need all of their current roles in scope; seeing them can stay as it is
- [x] `ExamEndpoints.IsStaffMemberAsync` accepts people whose staff role has ended as invigilators
- [x] A token already swapped for a newer one can still end every session, also after a password change: `AuthEndpoints.RefreshAsync`, only while its own chain is alive
- [x] The audit log stores only the number of tests: `ExamMapping.Snapshot`, store `q.TestCases`
- [x] No overall limit on code-runner containers (one shared limit around `ICodeRunner`)
- [x] `seed demo` must refuse in Production without `Seed__AllowDemo=true`; `start-all.ps1` then passes it
- [x] Results can be published while students can still start (refuse before the end unless everyone has finished; `cycle.spec.ts` publishes early)
- [x] `bankQuestionId` from another department is accepted: `EnsureReferencesExistAsync`

Correctness review of the API (2 and the demo dates were run, the rest read from code). Demo exam times are fixed. Then fixed:

- [x] Rewriting a question while someone writes it marks their answer with the new tests: `ExamEndpoints.SyncQuestions` should retire the used row and add a new one
- [x] Local runner: a child process that keeps the output open holds up marking past the time limit: `LocalCodeRunner`
- [x] A client that leaves out the new fields (old desktop build) clears subject, room and invigilator and resets the pass mark: `PassPercent` as `int?`, null on an update keeps all four
- [x] Two people editing one exam: the later save silently undoes the earlier one. Version in `ExamDto`, 409 on a mismatch
- [x] Lowering a question's marks under marks given by hand shows more than 100%: `GradingService`
- [x] Switching an exam off and on again tells students who already took it "New exam": `Notifier`
- [x] An exam whose invigilator was deactivated can't be saved: check the invigilator only when it changes

Review of the web app. Fixed:

- [x] `.pair` and `.seats` are each used by two pages (`results.css`, `admin.css`, `live.css`)
- [x] `QuestionsEditor.tsx`: the test section closes while the teacher types the missing output
- [x] Live monitor, home and the student's exam list go blank on one failed refresh
- [x] `Notifications.tsx`: an open result page doesn't refresh when results come out; the bell can't close its own panel
- [x] Home links every exam to its editor, also for people who can't edit it
- [x] `MarksPanel.tsx`: saving rebuilds the form and loses a comment being typed; pass or fail uses a rounded percentage
- [x] New or deactivated staff stay missing or listed among invigilators for 5 minutes
- [x] `AuditPage.tsx`: a five-digit year crashes the page
- [x] Evidence boxes for people who may not view evidence; "Password changed" beside an error; cached data after someone else signs in; light green text below 4.5:1

All of the above is done and tested (2026-12-26): API 220 + 6 sandbox tests, web 141, desktop 96, browser 31, and the production stack over HTTPS with all four languages.

Not checked: CI on GitHub (needs a push), a real proctored session with a webcam in the Windows app, and the marksheet CSV in Excel itself.
