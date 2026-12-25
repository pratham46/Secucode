# 🔐 SecuCode

SecuCode runs a college's coding exams from start to finish: set up, schedule, proctor, mark, publish, analyse.

- **Web app** (React, `clients/web`): everything staff do, and exams for students when the exam is marked *Web allowed*.
- **Windows app** (WPF, `clients/Secucode.Desktop`): the strict exam window for students, plus the basic exam pages for staff.
- **API** (ASP.NET Core 8, `server/Secucode.Api`): holds everything, runs and marks the code, and serves the web app.

---

## 📌 Features

**Staff, in the web app**

- **Home**: exams on now, the next 7 days, and what waits to be marked or published.
- **Schedule**: a week view and a list. Warns when students, a room or an invigilator are booked twice, or a room is too small. Exams can be moved until someone starts.
- **Question bank**: questions with sample and hidden test cases, difficulty and marks, shared within a department. **Try a solution** runs the tests before students see them.
- **Exams**: questions written directly or copied from the bank, marks per question, pass mark, room and invigilator. Each student gets one of the questions at random.
- **Live monitor**: one card per student with time left, strikes and last save, those who need a look first. Give more time to one student or everyone.
- **Marking**: every submission runs against the tests in the background. Marks can be changed by hand, with a comment; marks given by hand always win.
- **Results**: marksheet with search and CSV download, pairs of similar programs side by side, publish and unpublish. Students see nothing before publishing, and never what the hidden tests contain.
- **Corrections**: reset, reopen or extend an attempt, with a reason. Pictures and sound recorded during the attempt are on a timeline.
- **Analytics**: averages, pass rates, hardest exams and proctoring events by week and department.
- **People and roles**: CSV import (checked first, all or nothing), roles limited to a department, year or batch and to dates, and a permission grid the college can change. An audit log records what changed.

**Students**

- See their exams, start with a reference photo and PIN, and check their code against the sample tests while writing.
- Get notifications for new, moved and cancelled exams, extra time and results. Published results show marks, the teacher's comment and each test.
- The code runner has **Python, JavaScript, Java and C++** (5 s limit, 10 runs a minute). The countdown follows the server and submits at zero.

**Proctoring**

- **Windows app**: a face check every 3 s with OpenCV; no face, more than one, or a face that doesn't match the reference (LBPH) is a strike, and 3 in a row submit the exam. So does leaving the window 3 times or minimizing it (the focus check is off in Debug builds). Alt+Tab, Alt/Ctrl+Esc, the Win keys, Alt+F4, copy, paste and drag and drop are blocked. Microphone sound, frames of failed checks and a final screenshot are kept as evidence.
- **Web**: fullscreen is required; leaving it or switching tab or window 3 times submits the exam. Faces are counted in the browser but not matched. Frames and sound are kept as evidence, and copy and paste are blocked.

**Connection problems**: code is auto-saved every 30 s; while the connection is down, saves, evidence and the submission wait on disk and are sent in order when it returns.

## 🛠️ Tech

API: ASP.NET Core 8 · EF Core · MySQL 8 · SignalR · Docker (code sandbox). Web: React 18 · TypeScript · Vite · CodeMirror · MediaPipe. Desktop: C# / WPF (.NET 8) · Emgu CV (OpenCV) · NAudio.

---

## 🚀 Getting started

### Prerequisites

- Windows 10/11 for the desktop app, [.NET 8 SDK](https://dotnet.microsoft.com/download), Visual Studio 2022 (optional)
- For the API: MySQL 8.x on localhost (local run) or Docker Desktop (Docker Compose run)
- Students need a webcam to take an exam. A microphone is optional; a missing one is logged.
- For the API's local code runner (each is optional): `python`, `node`, `java` (JDK 11+), `g++` on `PATH`. The Docker run sandboxes code in containers instead.

---

## 🌐 Platform API

An ASP.NET Core 8 API (`server/Secucode.Api`) that the Windows app and the web app both use. It also serves the built web app at `/`. Designs: `docs/superpowers/specs/`.

**Run locally** (needs MySQL on localhost with root/root, and the .NET 8 SDK):

```powershell
$env:ASPNETCORE_ENVIRONMENT="Development"; $env:ASPNETCORE_URLS="http://localhost:8080"   # dev settings, desktop app's default address
dotnet run --project server/Secucode.Api -- seed demo   # creates database secucode_api and a whole demo college, then exits
dotnet run --project server/Secucode.Api           # API + Swagger UI at the URL it prints, /swagger
```

Demo logins: `superadmin / Admin@123`, `hod.cse / Hod@123`, `faculty.cse / Faculty@123`, `student1 / Student@123` (PIN `1234`).

`seed demo` adds three months of a believable college: about 170 people, past exams with marks and strikes, one exam running now, and more next week. Its other staff (for example `exam.controller`) use `Faculty@123`, all students `Student@123`. Plain `seed` creates only the five accounts above, `student2` included, and one exam. Both do nothing once there are users.

**Run with Docker** (code runs sandboxed in containers): copy `.env.example` to `.env`, set `JWT_KEY`, then
`docker compose up --build`, and seed once with `docker compose exec api dotnet Secucode.Api.dll seed`. For a demo server: `docker compose exec -e Seed__AllowDemo=true api dotnet Secucode.Api.dll seed demo`.

> **Warning:** the demo accounts have published passwords. In Production, `seed` refuses to run unless `Seed__AdminPassword` (the `superadmin` password) is set in `.env`, and `seed demo` also needs `Seed__AllowDemo=true`. Before real use, sign in as `superadmin`, then deactivate `hod.cse`, `faculty.cse`, `student1` and `student2` under **People** or give them new passwords. Never put real students on a server with the demo college.

**One-click test run:** double-click `start-all.cmd` (Docker Desktop installed). It creates `.env` if missing, starts MySQL + API with `docker compose`, seeds the demo college, opens the web app at `http://localhost:8080` and starts the desktop app. MySQL is published on `127.0.0.1:3307` (user `root`, password from `MYSQL_ROOT_PASSWORD`, default `secucode-root`) for MySQL Workbench.

**Live client contract:** SignalR runs `OnConnectedAsync` (joining the user's group) after the client's `start` returns, and pushes sent while a client is disconnected are lost. After every `connected` or `reconnected`, clients must re-read `GET /attempts/{id}` (it returns `DeadlineAt` and `ServerTime`); clients should also make refresh single-flight.

**Tests** (Docker Desktop must be running; `python` and `node` on PATH):

```powershell
bash scripts/test-api.sh                                             # fast suite, in parallel (Git Bash); add class names to run only those
dotnet test server/Secucode.Api.Tests --filter "Category=Docker"    # sandbox tests, pulls images on first run
```

**Run the desktop app** (Windows): start the API first (above), then

```powershell
dotnet run --project clients/Secucode.Desktop        # Debug: focus-loss checks are off
dotnet run --project clients/Secucode.Desktop -c Release
```

Sign in with a demo account. The server address (default `http://localhost:8080`) is under **Server settings** on the sign-in screen and is saved in `%LocalAppData%\Secucode\settings.json`. During an exam, unsent work is kept in `%LocalAppData%\Secucode\outbox\` and sent when the connection returns.

**Desktop tests** (Docker Desktop running; `python` on PATH): `dotnet test clients/Secucode.Desktop.Tests`. Hardware checks (webcam, microphone, screenshot): `dotnet run --project clients/Secucode.Desktop.Checks`.

**Run the web app** (Node 22+; start the API first, above):

```powershell
cd clients/web
npm install                 # also copies MediaPipe's WASM into public/
npm run dev                 # http://localhost:5173, proxies /api and /hubs to http://localhost:8080
npm run build               # builds into server/Secucode.Api/wwwroot; the API then serves it at /
```

Students need Chrome or Edge on a computer with a webcam. Browsers only allow the webcam on `https://` or `localhost`, so a college server needs HTTPS:

**HTTPS on a college server:** set `SITE_ADDRESS` in `.env` to the server's domain or IP address, open ports 80 and 443, then

```powershell
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

- **Public domain** (`exams.college.edu`): the certificate is obtained and renewed automatically (Caddy, Let's Encrypt).
- **IP address or a `.local` name inside the college network:** Caddy signs the certificate itself. Save its root certificate and install it on each lab computer once, as an administrator (or through Group Policy):

```powershell
docker compose -f docker-compose.yml -f docker-compose.https.yml cp caddy:/data/caddy/pki/authorities/local/root.crt secucode-root.crt
certutil -addstore -f Root secucode-root.crt      # on each lab computer
```

In the desktop app, set the server address to `https://...`. Port 8080 is closed in this setup.

**Web tests:** `npm test` (unit). `npx playwright install chromium` once, then `npm run e2e` (Docker Desktop running): starts a throwaway MySQL on port 3317, the API on 8090 and the app on 5174, and runs Chromium with a fake camera and microphone. `bash scripts/test-e2e.sh` runs the same tests in four parallel parts (`SHARDS=2` for a smaller computer). Screenshots go to `clients/web/test-results/screens/`. To photograph every page of the demo college: `E2E_SEED="seed demo" npx playwright test`.

**CI:** GitHub Actions (`.github/workflows`) runs the API, web and desktop tests on every pull request and on `main`.

---

## 🗂️ Project layout

```
server/Secucode.Api/             the API
  Auth/                          sign-in, tokens, Caller (who may do what), default roles
  Data/                          EF Core entities, migrations, seed, demo college
  Features/                      one folder per area: Exams, Attempts, Schedule, QuestionBank, Grading, Runner, Live, ...
server/Secucode.Contracts/       request and response records shared with the desktop app
server/Secucode.Api.Tests/       integration tests against a real MySQL
clients/Secucode.Desktop/        WPF app, a client of the API
  Api/                           ApiClient (tokens, refresh, problem+json), LiveConnection (SignalR)
  Outbox/                        AttemptOutbox: disk-backed, ordered exam writes
  Theme/                         hand-built Fluent-style theme (tokens, controls, motion, InfoBar)
  Shell/                         main window: title bar, sidebar navigation
  Proctoring/                    webcam, microphone, keyboard lockdown, screenshots
  Features/Login, Settings, Student (exams, start, ExamWindow), Staff (exams, editor, attempts)
clients/Secucode.Desktop.Tests/  client tests against the real API
clients/Secucode.Desktop.Checks/ hardware smoke checks
clients/Secucode_installer/      Visual Studio Installer project (.vdproj)
clients/web/                     React + TypeScript web app (Vite)
  src/api, auth, ui, theme       API client, session rules, hand-built UI kit, charts and theme tokens
  src/features/                  one folder per area: home, schedule, questions, staff (exams), live, results, admin, ...
  src/proctoring/                strikes, attempt queue, timer, face detection, audio, focus guard
  e2e/                           Playwright tests
scripts/                         the test suites in parallel parts
deploy/Caddyfile                 HTTPS for a college server
project diagrams/, project ss/
```

---

## ⚠️ Known limitations

- The API's local runner (`Runner:Mode = Local`, the default outside Docker) runs student code **unsandboxed** on the server. Use the Docker Compose run (`Runner__Mode: Docker`) for real exams.
- The face-match threshold (`MatchMaxDistance` in `clients/Secucode.Desktop/Proctoring/FaceMonitor.cs`) needs calibrating on real webcams and lighting.
- Every attempt has one question. An exam with several questions per student isn't possible yet.
- If a language isn't installed on the server (local runner only), its submissions wait until the marks are given by hand.
- Students who join a batch later appear as absent in its earlier exams.
- The API must run as a single instance: sign-in locks, live updates and the marking queue are kept in its memory.
- Notifications appear inside the app only; there is no e-mail or SMS.
- Ctrl+Alt+Del can't be blocked by any app. Leaving the window that way is caught by the focus check instead.

## 💡 Future improvements

- Several questions per attempt, with sections
- Import of a college's timetable, and calendar feeds
- E-mail or SMS for new exams and results
- Face matching in the web app

## 👨‍🏫 Author

Pratham Mewada – [LinkedIn](https://www.linkedin.com/in/pratham-mewada/)
