# Pulse — AI Student Feedback Analysis System

A secure, containerized stack for the Pulse student feedback platform:
**PostgreSQL + FastAPI backend + nginx/static frontend**, orchestrated with
Docker Compose and started with a single PowerShell script.

Implemented so far:

- **Sprint 1** — authentication and roles: sign in, student registration,
  server-side lockout, password change, admin user management.
- **Sprint 2** — feedback collection: anonymous course evaluations and service
  reviews, with personal data removed from comments before they are stored
  (stories 1.3, 1.4, 2.1, 2.2).
- **Sprint 3** — multilingual feedback analysis: sentiment classification,
  topic detection, aspect-based sentiment, and recurring-problem detection
  (stories 3.1–3.4).

---

## Requirements

- **Windows** with **PowerShell**
- **[Docker Desktop](https://www.docker.com/products/docker-desktop/)**, running

No Python, Node.js, or PostgreSQL installation is needed on your machine —
everything runs inside containers.

---

## Quick start

From the project root (`C:\SDU\pulse`):

```powershell
.\start.ps1
```

This script will:
1. Check that Docker Desktop is running (and start it for you if it isn't).
2. Create `.env` from `.env.example` on first run, with a random `JWT_SECRET`.
3. Build and start three containers: `db` (PostgreSQL), `backend` (FastAPI),
   `frontend` (nginx).
4. Wait for the backend health check and the frontend to respond.
5. Open **http://localhost:8080** in your default browser.

The first build downloads base images and Python packages, so it can take a
few minutes depending on your connection. Every run after that reuses Docker's
build cache and starts in seconds.

### Demo accounts

Seeded automatically on first startup (password for all of them: `Pulse#2026`):

| Login | Role |
|---|---|
| `240103083` | Student |
| `faculty@sdu.edu.kz` | Faculty |
| `manager@sdu.edu.kz` | Manager |
| `admin@sdu.edu.kz` | Administrator |

You do **not** select a role when signing in — the backend looks up the
account by login and returns whatever role it actually has.

### Registration

New **students** can self-register from the sign-in page ("Create an
account"): full name, 9-digit student ID, university email, optional
department, and a password. Faculty/manager/admin accounts are not
self-registrable — they're provisioned by an administrator, like in a real
university system. A successful registration signs the new account in
immediately.

### Admin: managing users

Signed in as `admin`, click **"Open admin panel"** to get a full-page view:

- **Stats** — total / active / banned / staff; click a tile to filter by it.
- **Search and filters** — by name, email, student ID or department, by
  role, and by status. Click a column header to sort.
- **Create / edit** (modal) — any role, department, student ID, password reset.
- **Ban / unban** — with an optional reason. A ban takes effect immediately:
  the user's existing sessions stop working and sign-in returns
  `403 ACCOUNT_BANNED` with the reason. Editing a profile never lifts a ban.
- **Delete** — permanently removes the account, after a confirmation.

An admin can't ban, delete or demote their own account. Reloading the page
while in the panel brings you back to it.

### Feedback forms (Sprint 2)

**Students** — sign in as `240103083` and click **"Give feedback"**:

- Two forms are open for *Fall 2026*: **Course evaluation** (10 courses, the
  student's own department listed first) and **Service review** (library,
  dormitory, cafeteria, …).
- Each form has 1–5 rating statements (clarity, materials, workload, … /
  staff, availability, quality, …) and an optional comment.
- Each course or service can be rated once per survey; submitted items are
  marked ✓.
- After submitting, the student sees their comment **exactly as it was
  stored**, with every removed item highlighted.

**Staff** — sign in as faculty, manager or admin and click **"View
responses"** to open **Feedback analytics**. It starts with overview metrics
(responses, course evaluations, service reviews, personal data removed), then
the four Sprint 3 cards — Sentiment overview (story 3.1), Most discussed topics
(3.2), Sentiment by topic (3.3) and Recurring negative themes (3.4) — and ends
with the **Feedback explorer**: one card per response, without authors, with
the masked comment, overall sentiment, per-question ratings and their average,
and each detected topic with its own sentiment. Responses can be filtered by
type, by course/service, by text, by sentiment, by topic, or to only those
where personal data was removed. Clicking a metric, a sentiment, a topic or a
recurring problem applies that filter to the explorer, and the active filters
are shown as removable chips. What each role sees is decided by the backend:

| Role | Sees responses for |
|---|---|
| Faculty | Only the courses they teach (the demo faculty account teaches CSS 101 and CSS 215) |
| Manager | Their department's courses + all services (all, if no department is set) |
| Admin | Everything |

Students can't read responses at all (`403`).

**How anonymity works (story 1.3).** A submission writes two rows that have
nothing in common except the survey:

- `feedback` — the ratings and the masked comment. There is **no user column**.
- `submission_receipts` — only *(user, survey, course/service)*, used to block
  a second submission.

Both store the date only (no time), and receipts have no sequential `id`, so
the two tables can't be matched up by row order or by timestamp.

**Personal data masking (story 1.4)** — `app/nlp/pii.py` runs before anything
is saved; the raw comment never reaches the database. It replaces:

| What | Replaced with | Example |
|---|---|---|
| Email | `[EMAIL]` | `name@stu.sdu.edu.kz` |
| Phone (10–15 digits) | `[PHONE]` | `+7 701 123 45 67`, `87011234567` |
| Student ID / IIN | `[ID]` | `240103083`, `040512501234` |
| Messenger handle | `[CONTACT]` | `@aigerim_b` |
| Name after a title | `[NAME]` | `Dr. …`, `teacher …`, `преподаватель …`, `… апай` |
| Self-introduction | `[NAME]` | `my name is …`, `меня зовут …` |
| Person with an account | `[NAME]` | Any name of someone in the `users` table, e.g. a bare surname |

Numbers that aren't phone-shaped, such as `2025 2026`, are left alone.

**Demo for a reviewer:**

1. As the student, submit a course evaluation for *CSS 215* with the comment
   `Nurlanovna explains well, call me 8 701 555 12 34`.
2. Look at the database:
   ```sql
   SELECT id, kind, course_id, service_id, ratings, created_at, text FROM feedback;
   SELECT * FROM submission_receipts;
   ```
   The comment is stored as `[NAME] explains well, call me [PHONE]`.
   `feedback` has no user column, and the receipt has no link to the feedback row.
3. Sign in as `faculty@sdu.edu.kz` → **View responses**. The response is shown
   as *Anonymous*.

Courses, services, rating questions, the two open surveys and 17 analyzed
sample responses are seeded on startup when their tables are empty
(`app/seed.py`). Sample responses are marked with `source = seed`, so they are
easy to distinguish from student submissions. You can also edit the catalogue
directly in the database (tables `courses`, `services`, `survey_questions`,
`surveys`). Set `SEED_DEMO_DATA=false` outside local demonstration environments.

### Feedback analysis (Sprint 3)

Every new comment is analyzed only **after** personal data is removed. The raw
comment is never passed to the analytics layer or stored. Existing Sprint 2
feedback is analyzed once when an upgraded database starts.

The local, dependency-free analyzer supports English, Russian and Kazakh:

| Story | Result |
|---|---|
| 3.1 Sentiment analysis | `positive`, `neutral` or `negative`, with a score and confidence; the written comment and average rating are combined. |
| 3.2 Topic detection | One or more editable university topics such as Teaching Quality, Workload, Assessment, Facilities or Digital Resources. |
| 3.3 Aspect-based sentiment | A separate sentiment per detected topic, so mixed comments such as “great instructor, but terrible workload” preserve both opinions. |
| 3.4 Common problem detection | Staff see recurring aspects with at least three negative mentions, ranked by frequency and negative share. |

Staff analytics remain role-scoped on the server: faculty see only their own
courses, department managers see their department plus university services,
and administrators see the university-wide view. `GET /api/analytics/overview`
returns the aggregate dashboard, while `GET /api/evaluations/responses` includes
the sentiment, topics and aspects for each response.

The default topic taxonomy is seeded from `app/nlp/lexicons.py` and can be
edited through the existing admin topic API. Analysis is deterministic and
runs offline; no student text is sent to an external AI service.

---

### Summaries, suggestions, quotes and keywords (Sprint 4)

The analytics page opens with a summary and follows the **Showing** selector at
the top: choose one course or service and every block on the page, from the
summary to the keyword cloud, is recalculated for it.

| Story | Where | How it works |
|---|---|---|
| 4.1 Feedback summary | **Summary**, first block | Mood, response count and average rating, then *What students value* and *What students want changed*, each with its most typical comment. **Rewrite with AI** asks Claude for a written summary when `ANTHROPIC_API_KEY` is set; comments are sent only after personal data has been removed. |
| 4.2 Improvement suggestions | **What students suggest** | Sentences that propose a change (“please add…”, “хотелось бы…”, “… керек”) are collected and grouped when several students ask for the same thing. |
| 4.3 Representative comments | **What students say, by topic** | For each topic, the three comments closest to the topic's centre (TF-IDF), with the tone of that topic in each comment. |
| 4.4 Keyword cloud | **Frequent words** | Larger words appear in more comments; colour shows the tone of those comments. Selecting a word filters the comments below. |

`GET /api/analytics/summary` and `GET /api/analytics/keywords` accept the same
`course_id` / `service_id` filters as `/api/analytics/overview`, and are scoped
by role on the server like every other analytics call.

### Staff dashboard and filters

Open **Feedback analytics → Dashboard** as a faculty member, manager or administrator.
The dashboard shows response counts, satisfaction out of five, sentiment distribution,
top topics and semester trends on one page. Managers also see paired comparisons and
negative trend alerts. Satisfaction gives each rated response equal weight:
it averages the stored answers per response and uses the stored overall rating for
legacy responses without valid answers. Sentiment shares use responses with a stored
analysis or correction. Topics count each response at most once per topic.

Open **Filters** to select the semester, feedback type, faculty, department,
course/service or instructor. The options come from the staff member's database
scope. Courses are linked to departments and instructors, and departments can
belong to a faculty. Valid filters with zero matching responses show an empty
state. Incompatible or inaccessible selections return HTTP 422.

Start the local stack with `docker compose up --build` and open
`http://localhost:8080`. Fresh demo installs include faculty links. On existing
databases the backend creates the new schema at startup. To enable faculty
filtering for existing departments, create the institution's faculty records in
`faculties` and set `departments.faculty_id` to the corresponding IDs. Departments
without this link remain available through the department filter.

`GET /api/meta` returns scoped filter options. `GET /api/analytics/overview`
returns the filtered counts, rating and sentiment coverage, sentiment shares and
top topics. Both require a valid staff JWT.

Use **Sentiment** or **Topics** inside **Semester trends** to switch metrics.
`GET /api/analytics/trends` applies the same filters as the overview. Select
**All semesters** to compare history. A selected semester shows one period.
Sentiment percentages use each semester's analyzed responses as the denominator.
Topic frequency counts responses mentioning the topic. A semester with available
analysis can have zero mentions. Missing feedback or analysis appears as a gap
or an unavailable state. The charts use the persisted Sprint 3 analysis fields
and need two semesters with sentiment data to show a change.

The overview, summary and report exports use the same rating and sentiment
calculations. The dashboard and Feedback explorer share semester, faculty,
department, instructor, course/service and response type. Text search, rating,
privacy and topic drill-downs filter the Explorer list and its cards locally.

### Sprint 6 workflows

| Story | Demo path | Expected result |
|---|---|---|
| 6.1 Manage surveys | Admin → **Surveys** → **New survey**. Add a custom rating statement, save a draft, edit it and publish it. Open **Give feedback** as a student, submit a response, then close the form as admin. | The student sees the custom form after publication. Closing blocks new responses and retains the response count. Published forms and forms with responses keep their question structure. |
| 6.2 Manage topic categories | Admin → **Topic categories**. Add a category with a distinct keyword or phrase, then rename it. Submit new feedback containing that phrase. | The renamed category appears in new analysis. Existing feedback labels and linked actions follow the rename. An inactive category stops matching new submissions. |
| 6.3 Correct AI results | Admin → **Feedback analytics → Feedback explorer** → **Correct analysis** on an anonymous response. Save a new sentiment or edit its topic labels. | The response is marked as manually corrected and the dashboard reflects the new labels. The correction audit records the administrator, previous and new labels, and the optional reason. |
| 6.4 Track improvement actions | Manager → **Feedback explorer** → **Recurring negative themes** → **Create action**. Enter the follow-up and change its status in **Improvement actions**. | The action retains the problem and scope, and its status persists as **Planned**, **In progress** or **Done**. |

Run the backend suite with `cd backend && python -m unittest discover -s tests`.
For the browser regression, use a disposable demo database with a visible course
coded `EMPTY 100` that has no feedback. Sign in as manager and evaluate
`frontend/tests/dashboard-regression.js` in the dashboard's browser console.
It checks empty-course metrics, type switching and independent API failures.

### Interface

One stylesheet, `frontend/public/pulse.css`, styles every screen in light and
dark mode and down to phone width. Literata (headings, summaries and quoted
comments) and Golos Text (interface) both cover the full Kazakh alphabet.
Wherever personal data was removed from a comment, a dark bar marks the place.
Staff screens follow the language picker through `frontend/public/staff-i18n.js`
(English, Russian, Kazakh).

---

## Deployment (public demo)

The public demo runs on three free services: the static frontend on **Vercel**,
the FastAPI backend on **Render** (Docker), and PostgreSQL on **Neon**.
Vercel forwards every `/api/*` request to Render (`frontend/public/vercel.json`),
so the browser only ever talks to one address and no CORS setup is needed.

1. **Neon** — create a project (region *AWS Europe Central, Frankfurt*) and copy
   its **pooled** connection string (`postgresql://…-pooler…?sslmode=require`).
2. **Render** — *New → Blueprint*, select this repository. `render.yaml` creates
   the `pulse-sdu-api` web service. When asked, paste the Neon string into
   `DATABASE_URL` and choose a `DEMO_PASSWORD` for the demo accounts.
   The first start creates the tables and loads the demo data (about a minute).
   Check `https://pulse-sdu-api.onrender.com/api/health`.
3. **Vercel** — *Add New → Project*, select this repository, set **Root Directory**
   to `frontend/public`, framework *Other*, no build command, then deploy.
   If Render gave the service a different address, change the `destination`
   in `frontend/public/vercel.json` to it.

Notes:

- The free Render service sleeps after about 15 minutes without requests; the
  first request afterwards takes up to a minute and may fail once through the
  Vercel proxy — refresh the page. Open the site a few minutes before a
  presentation.
- The public demo uses the `DEMO_PASSWORD` set in Render, not the password from
  this README. Never commit it. The sign-in page shows the demo-account hint
  only on `localhost`. The password is applied when the demo accounts are first
  created; to change it later, use **Change password** in the account.
- With `PUBLIC_DEPLOYMENT=true` (set in `render.yaml`) the backend refuses to
  start if `JWT_SECRET` or `DEMO_PASSWORD` is empty or equals a value published
  in this repository.
- The backend listens on `$PORT` when the platform sets it, and on 8000 otherwise.
  `DATABASE_URL` may use the `postgres://` or `postgresql://` form that hosting
  providers show.

### Alternative: a shared company server (cloud-001)

`docker-compose.server.yml` runs the whole stack next to other projects without
disturbing them: its own project name, network and database volume, limits of
about 0.9 GB RAM and 1.75 CPU cores, no Linux capabilities and a read-only
filesystem for the API and the web server. Only `127.0.0.1:8910` is published;
the host nginx forwards the site to it, and the database and the API are
reachable only inside the project's private network.

```bash
git clone https://github.com/ChiriNNi/Student-Feedback-AI.git ~/pulse-sdu && cd ~/pulse-sdu
cp deploy/server.env.example .env && chmod 600 .env   # fill POSTGRES_PASSWORD, JWT_SECRET, DEMO_PASSWORD
docker compose -f docker-compose.server.yml up -d --build
```

Then add the nginx site from `deploy/pulse.nginx.conf` and run certbot for it
(the commands are at the top of that file). To update: `git pull` and the same
`docker compose … up -d --build`. To remove everything:
`docker compose -f docker-compose.server.yml down -v`.

---

## Stopping / resetting

```powershell
.\start.ps1 -Down            # stop containers, keep the database
.\start.ps1 -Down -Volumes   # stop containers AND wipe the database
.\start.ps1 -Rebuild         # rebuild images from scratch (no cache) and start
```

Or with plain Docker Compose:

```bash
docker compose stop     # pause everything, no rebuild needed to resume
docker compose start    # resume
docker compose down     # stop and remove containers (keeps the named volume)
```

---

## Inspecting the database

The `db` service publishes PostgreSQL on `127.0.0.1:5433` by default (bound to
localhost only — not reachable from outside this machine).

**Quick way, no extra tools:**
```bash
docker compose exec db psql -U pulse -d pulse
```
```sql
\dt                          -- list tables
SELECT * FROM users;
\q
```

**Browser database viewer (recommended for a Sprint demo):** open
`http://localhost:8081` and sign in with:

| Field | Value |
|---|---|
| System | PostgreSQL |
| Server | `db` |
| Username | `pulse` |
| Password | `pulse` |
| Database | `pulse` |

Open the `feedback` table and choose **Select data** to show the stored
sentiment, topic, aspect and language analysis without using the terminal.

**GUI client** (e.g. [DBeaver](https://dbeaver.io/), pgAdmin, TablePlus) —
connect with:

| Field | Value |
|---|---|
| Host | `localhost` |
| Port | `5433` |
| Database | `pulse` |
| User | `pulse` |
| Password | `pulse` (or your `POSTGRES_PASSWORD` from `.env`) |

If port `5433` is already in use on your machine, change `DB_PORT` in `.env`.

---

## Configuration

All settings live in `.env` (created from `.env.example` on first run — see
that file for the full list and defaults). Notable ones:

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | Signs login session tokens. `start.ps1` generates a random one automatically. |
| `MAX_LOGIN_ATTEMPTS` / `LOCK_SECONDS` | Server-side brute-force lockout (default: 5 attempts, 30s lock). |
| `JWT_HOURS` / `JWT_REMEMBER_HOURS` | Session length — normal vs. "Remember me". |
| `SEED_DEMO_DATA` / `DEMO_PASSWORD` | Controls the demo accounts, catalogue and sample feedback. Set `SEED_DEMO_DATA=false` once you add real users. |
| `BACKEND_PORT` / `FRONTEND_PORT` / `DB_PORT` | Host ports, in case the defaults (8000 / 8080 / 5433) conflict with something else running on your machine. |

`.env` is git-ignored — never commit it.

---

## What's implemented

- Password hashing with **bcrypt** (never stored or logged in plain text).
- **JWT** session tokens with configurable expiry.
- Server-side **account lockout** after repeated failed attempts (enforced in
  the database, not the browser — cannot be bypassed by clearing local storage).
- Role is **never chosen by the client** — the backend resolves it from the
  account record, so the frontend can't claim a different role.
- Distinct, specific error responses: unknown login (404), wrong password
  (401, with remaining-attempts count), banned account (403, with the reason), temporary
  lock (423).
- **Change password** flow (current password verified before the change).
- **Password policy** (`app/passwords.py`, enforced server-side for
  registration, admin-created accounts and password changes): 8+ characters
  with letters and digits, and rejects common passwords (incl. leetspeak and
  "word + digits" like `P@ssw0rd1`, `Qwerty2026`), keyboard/alphabet sequences
  (`abcd1234`, `zxcv0987`), repetitive strings, and passwords containing the
  user's own name, email or student ID.
- **Session revocation on password change** — every JWT carries a
  `token_version`; changing the password (or an admin resetting it) bumps it,
  so all previously issued sessions stop working at once. The session that
  made the change gets a fresh token and stays signed in.
- **Student self-registration**, scoped to the `student` role only, with
  uniqueness checks on both email and student ID (including a race-safe
  fallback if two requests register the same login at the same time).
- **Admin user management** (`/api/admin/users`) — create/edit accounts of any
  role, ban/unban (`POST .../{id}/ban`, `.../{id}/unban`) and delete
  (`DELETE .../{id}`), gated by the `admin` role on the JWT; an admin can't
  ban, delete or demote their own account.
- **Anonymous feedback** (`/api/evaluations`): `GET /forms` (students),
  `POST /{survey_id}/submit` (students, once per item, `409` on a repeat),
  `GET /responses` (staff, scoped by role). Answers and participation receipts
  are stored separately and can't be joined (see *Feedback forms* above).
- **PII masking** before storage: emails, phones, IDs/IIN, messenger handles and
  names, including the names of everyone who has an account.
- The database port is bound to `127.0.0.1` only; the backend port is never
  required to be exposed beyond `nginx`'s proxy in a real deployment.

See [`.env.example`](.env.example) for the security-relevant settings to
review before deploying this anywhere beyond your own machine.

---

## Project structure

```
pulse/
├── backend/                 FastAPI application
│   ├── app/
│   │   ├── routers/auth.py  Login, register, /me, change-password, forgot-password
│   │   ├── routers/admin.py User management, topic categories and analysis corrections
│   │   ├── routers/surveys.py  Admin survey lifecycle and custom form questions
│   │   ├── routers/evaluations.py  Published forms, anonymous submission and scoped responses
│   │   ├── routers/actions.py  Improvement action tracking and trend alerts
│   │   ├── nlp/pii.py       Personal data masking for comments
│   │   ├── models.py        SQLAlchemy models (users, courses, feedback, ...)
│   │   ├── security.py      JWT + bcrypt helpers
│   │   ├── seed.py          Demo departments, users, courses, services, questions, surveys
│   │   └── main.py          App entrypoint and database upgrades
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── public/index.html    Sign-in, registration, feedback forms, responses, admin panel (single static file)
│   ├── nginx.conf           Proxies /api/* to the backend
│   └── Dockerfile
├── docker-compose.yml
├── .env.example
└── start.ps1
```
