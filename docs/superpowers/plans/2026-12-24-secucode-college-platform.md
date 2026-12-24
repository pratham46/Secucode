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
- [ ] C Question bank (`part/questions`)
- [ ] D Grading and results (`part/grading`)
- [ ] Merge, full tests, browser check, review, fixes

## Wave 2
- [x] E Supervision: live monitor, corrections, evidence timeline, audit log (done directly on the integration branch). Left: list of students who haven't started (needs D's results endpoint)
- [x] F Students and notifications (done directly on the integration branch). Left: check a published result in the browser (needs D)
- [ ] G Analytics, home, demo college. Done on the integration branch: API, `seed demo`. Left: the two pages, staff land on `/home`
- [ ] H Operations and desktop. Done: HTTPS (`docker-compose.https.yml`), CI. Left: sample tests in the desktop app (needs D), README
- [ ] Merge, full tests, browser check, review, fixes

## Finish
- [ ] End-to-end test of the whole cycle, screenshots light and dark
- [ ] README, final review, summary for the user (push and PR are the user's call)

## Notes
