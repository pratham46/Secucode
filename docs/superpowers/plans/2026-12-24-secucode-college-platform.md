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
- [ ] Merge, full tests, browser check, review, fixes

## Wave 2
- [x] E Supervision: live monitor, corrections, evidence timeline, audit log (done directly on the integration branch).
- [x] F Students and notifications (done directly on the integration branch). Left: check a published result in the browser (needs D)
- [ ] G Analytics, home, demo college. Done on the integration branch: API, `seed demo`. Left: the two pages, staff land on `/home`
- [ ] H Operations and desktop. Done: HTTPS (`docker-compose.https.yml`), CI. Left: sample tests in the desktop app (needs D), README
- [ ] Merge, full tests, browser check, review, fixes

## Finish
- [ ] End-to-end test of the whole cycle, screenshots light and dark
- [ ] README, final review, summary for the user (push and PR are the user's call)

## Notes

## Where this stopped (2026-12-24, usage limit)

Done since the ticks above: G's two pages, F's published result in the browser and the whole-cycle test (`cycle.spec.ts`), all four parts merged.

Security review of the API (read from code, nothing run). Fixed: PIN locks reachable from the sign-in form, sign-in timing, a password change ended by another device's old token, creators and invigilators keeping access after losing every role. Still open:

- [ ] Invigilators and class coordinators get hidden tests before the exam: `ExamEndpoints.GetAsync`, include questions only if the caller can manage the exam or it has started
- [ ] A head of one department can take over another department's staff by giving them a role: `Caller.CanManageUserAsync` accepts any one role in scope. Changing the person should need all of their current roles in scope; seeing them can stay as it is
- [ ] `ExamEndpoints.IsStaffMemberAsync` accepts people whose staff role has ended as invigilators
- [ ] A token already swapped for a newer one can still end every session, also after a password change: `AuthEndpoints.RefreshAsync`, only while its own chain is alive
- [ ] The audit log stores only the number of tests: `ExamMapping.Snapshot`, store `q.TestCases`
- [ ] No overall limit on code-runner containers (one shared limit around `ICodeRunner`)
- [ ] `seed demo` must refuse in Production without `Seed__AllowDemo=true`; `start-all.ps1` then passes it
- [ ] Results can be published while students can still start (refuse before the end unless everyone has finished; `cycle.spec.ts` publishes early)
- [ ] `bankQuestionId` from another department is accepted: `EnsureReferencesExistAsync`

Not finished: the correctness review of the API and the review of the web app (stopped, run them again), merging `part/desktop` ("Check samples" in the exam window, worktree `.worktrees/desktop`), README, Docker-category API tests, desktop suite, one full `scripts/test-e2e.sh` run after the last fixes.
