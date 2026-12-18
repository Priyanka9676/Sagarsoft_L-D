# Sagarsoft L&D LMS — Backend

FastAPI service of the Sagarsoft Learning & Development LMS: one organisation, one application (no separate Super Admin app).
The web app that talks to this API is the web app (the `frontend/` folder). (Internal package and variable names still say
`kanvas`; everything a user sees says Sagarsoft.)

Code structure (routes → services → repositories, and where validation goes): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 1. What you need

| Tool | Version | Notes |
|---|---|---|
| Python | 3.11 or newer (3.12 recommended) | CI and Docker use 3.12 |
| PostgreSQL | 13 or newer | an empty database is enough; the schema and tables are created for you |
| Git | any | |

The tests do **not** need PostgreSQL (they run on in-memory SQLite). Running the API does.

---

## 2. Quick start (local)

Run every command from the project root (the folder that contains `app/`, `requirements.txt` and this file).

### Step 1 — Get the code

```bash
git clone https://github.com/Priyanka9676/SagarSoft_l-d_backend.git
cd SagarSoft_l-d_backend
```

### Step 2 — Create a virtual environment and install the packages

```powershell
# Windows PowerShell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

```bash
# macOS / Linux
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
```

> PowerShell blocks the activate script? Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, then activate again.

### Step 3 — Create the database

In `psql` (or pgAdmin) create an empty database. The schema inside it is created in Step 5.

```sql
CREATE DATABASE kanvas_db;
```

### Step 4 — Configure `.env`

```bash
# Windows PowerShell
Copy-Item .env.example .env
# macOS / Linux
cp .env.example .env
```

Open `.env` and fill in the values below. `.env` holds secrets and is gitignored — never commit it.

| Variable | What to put |
|---|---|
| `KANVAS_DATABASE_URL` | `postgresql://<user>:<password>@localhost:5432/kanvas_db` |
| `KANVAS_DB_SCHEMA` | the one schema every table lives in (e.g. `lms_ss`) |
| `KANVAS_LMS_JWT_SECRET` | **required**, at least 32 random characters. The one secret that signs every token. The app will not start without it |
| `KANVAS_CORS_ORIGINS` | JSON list of the web app's addresses, e.g. `["http://localhost:5173","http://localhost:5174"]` |
| `KANVAS_LMS_COOKIE_SECURE` | `false` for plain-http local development (keep `true` in production) |
| `KANVAS_LMS_REFRESH_COOKIE_SAMESITE` | `lax` for local development (`none` always sends the cookie as Secure, which needs https) |

Generate the secret:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

User e-mails are stored as plain, lower-cased text, so there are no encryption or hashing keys to keep.

Everything else in `.env.example` (file folders, SMTP e-mail, cookie and token options) is optional and commented in the file.

### Step 5 — Set up the database (first time only)

```bash
python -m app.setup_db
```

This creates the schema and tables, loads the reference data (roles, privileges, notification types, default certificate
template), and creates two first users: a **Super Admin** (`SUPERADMIN001`) and an **Admin**
(`ADMIN001`). **Each user's temporary password is printed once in the terminal — copy it now.** The command is safe to
re-run; what already exists is left alone.

Optional flags: `--admin-code`, `--admin-name`, `--super-admin-code`, `--super-admin-name`.

### Step 6 — Start the API

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Check it works:

- Health check: http://localhost:8000/health
- Interactive API docs: http://localhost:8000/docs

Stop it with `Ctrl + C`. After editing `.env`, restart it — settings are read once at startup.

### Step 7 — Start the web app

Run the web app in `frontend/` (see its own README), point it at `http://localhost:8000`, open it (e.g. http://localhost:5174) and sign in with employee code `ADMIN001` and the temporary
password from Step 5.

---

## 3. Everyday commands

```powershell
.\.venv\Scripts\Activate.ps1                       # activate the environment (Windows)
uvicorn app.main:app --reload                      # run the API
pip install -r requirements-dev.txt                # once, to get the test tools
python -m pytest -q                                # run all tests
python -m app.setup_db                             # re-run setup (adds anything new, e.g. after a git pull)
```

Reset a user's password (prints a new temporary password once):

```bash
python -m app.seed.create_user --employee-code ADMIN001 --name "Sagarsoft Admin"
# other roles: add --role super_admin | admin | l_and_d | hr | manager | employee
```

### Tests

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

No PostgreSQL is needed — each test uses its own in-memory SQLite copy of the schema. The settings must still be loadable
(your filled-in `.env` is enough; CI sets placeholder values instead).

---

## 4. Run with Docker

```bash
docker build -t sagarsoft-lms-api .
docker run --rm -p 8000:8000 --env-file .env -v sagarsoft-data:/data sagarsoft-lms-api
```

- Inside the container the database host must be reachable from Docker: use `host.docker.internal` instead of `localhost` in
  `KANVAS_DATABASE_URL` when PostgreSQL runs on your own machine.
- Uploaded files (SCORM packages, course covers, module media, HR policies) are stored under `/data`; keep that volume or they
  are lost.
- First time on a new database, run the setup inside the container:
  `docker run --rm --env-file .env sagarsoft-lms-api python -m app.setup_db`
- Run **one** instance only: each instance runs the background loops (maintenance and notification reminders).

---

## 5. Roles

Six roles can sign in: **super_admin**, **admin**, **l_and_d** (Learning & Development), **hr**, **manager**, **employee**.
What each role may do is a set of privileges stored in the database and edited on the Admin Panel's **Roles & Privileges**
page. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| App exits at start, complains about `KANVAS_LMS_JWT_SECRET` | Set it in `.env` to at least 32 characters |
| `connection refused` / `password authentication failed` | PostgreSQL is not running, or `KANVAS_DATABASE_URL` is wrong. The API checks the database at startup and stops on a bad config |
| `relation ... does not exist` | Run `python -m app.setup_db` (Step 5) |
| An existing database still has `tenant_id`, `status` or `email_enc` columns | Run the scripts in `sql_change_scripts/09-12-2026/` named `single_schema_*`, in order, first |
| Login works in Swagger but not in the web app | Add the web app's address to `KANVAS_CORS_ORIGINS`; locally set `KANVAS_LMS_COOKIE_SECURE=false` and `KANVAS_LMS_REFRESH_COOKIE_SAMESITE=lax` |
| Port 8000 already in use | `uvicorn app.main:app --port 8001` |
| No e-mails arrive | Set `KANVAS_LMS_EMAIL_NOTIFICATIONS=true` and the `KANVAS_LMS_SMTP_*` values (see Notifications) |

---

## 7. Notifications

In-app (the bell) and e-mail notifications for: course enrollment, upcoming classes, assessment deadlines, assignment
(assessment) submissions, announcements, course updates, certificate issuance and training reminders. The code is
in `app/notifications/` (routers, services, repositories, models and schemas; each `__init__.py` says what is where).

- **Users**: `/lms/notifications/me` — their own notifications, unread count, mark read / unread, dismiss.
- **Admin and HR**: `/lms/notifications/types` — per type: on/off, e-mail and in-app switches, recipient groups (learner,
  reporting manager, admins, HR), reminder days, texts with `{{ placeholders }}`, preview, a test send to oneself, reset to
  defaults.
- **History** (Admin and HR): `/lms/notifications/logs` — recipient, type, sent date and delivery status of every
  notification (both channels, with read state), summary, Excel / CSV export, resend of a failed e-mail.
- **Announcements** (`announcement.manage`): `/lms/announcements` — post to everyone, to some roles (narrowed by
  department and location), to the learners of a course or one batch, or to chosen people; normal or important.
  `GET /audience-options` (roles, departments, locations with their head counts), `GET /people?q=` (the person picker) and
  `POST /audience-preview` (how many people an audience holds, how they would be told) feed the compose screen. Existing
  databases: `sql_change_scripts/17-12-2026/announcement_audiences.sql`.

E-mail is off by default (`KANVAS_LMS_EMAIL_NOTIFICATIONS=false`): notifications are in-app only. To send e-mail set
`KANVAS_LMS_EMAIL_NOTIFICATIONS=true` plus `KANVAS_LMS_SMTP_HOST`, `_PORT`, `_USERNAME`, `_PASSWORD`, `_FROM` and
`KANVAS_LMS_APP_URL` (the address the "Open ..." button in each e-mail links to). E-mails are queued in the same transaction
as the event and sent right after the response; reminders are sent by a background loop every
`KANVAS_LMS_NOTIFICATION_SCHEDULER_MINUTES` (default 15), each one once.

An older database gets the notification tables and columns from `sql_change_scripts/03-12-2026/lms_notifications.sql`;
`python -m app.setup_db` adds the default row of every notification type (safe to re-run).

---

## Microsoft sign-in (SSO) and employee sync

Email / employee ID login always works. Microsoft sign-in is added when `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and
`AZURE_CLIENT_SECRET` are set in `.env` (restart the API after editing).

**On the Azure app registration** (Entra ID > App registrations):

1. Authentication > Add a platform > Web > redirect URI `http://localhost:8000/lms/auth/sso/callback`. In production add
   the API's public address and set `AZURE_REDIRECT_URI` to the same value.
2. For the employee sync: API permissions > Microsoft Graph > Application permissions > `User.Read.All` > Grant admin consent.

**Who can sign in:** someone with an active user here whose email matches their Microsoft sign-in name or email. Signing
in never creates a user.

**Sync:** Admin Panel > Users > *Sync from Microsoft* (needs `user.manage`). It shows a preview first. The same in the API:
`POST /lms/users/sync-azure?dryRun=true` (preview) and `?dryRun=false` (save). It creates new employees with the Employee
role, fills only empty fields of existing users, and deactivates Employees whose Microsoft account is disabled. Synced users
sign in with Microsoft; for password login an admin uses *Reset Password* on them.

## 8. Deploying to Railway

The repo includes a `Dockerfile` and `railway.json`, so Railway builds and runs it with no extra setup.

1. In a Railway project, add a **PostgreSQL** database service, then create the database
   (for example with `railway ssh --service Postgres`): `CREATE DATABASE kanvas_db;`. The schema is created by
   `python -m app.setup_db`.
2. Create a service from this repo in the same project and attach a **volume** mounted at `/data`.
   SCORM packages, course covers and module media are stored there.
3. Set the service variables listed in `.env.example`. At minimum:
   - `KANVAS_DATABASE_URL=postgresql://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/kanvas_db`
     (Railway fills in the references; traffic stays on the private network)
   - `KANVAS_DB_SCHEMA`, `KANVAS_LMS_JWT_SECRET`, `KANVAS_CORS_ORIGINS`
4. Once deployed, run the setup once against that database (`railway ssh`, then `python -m app.setup_db`).
5. Keep the service at **one replica**. Each instance runs the housekeeping loop, and the volume can only attach to one instance.

Railway checks `GET /health` before switching traffic to a new deploy.

---

## 9. Project layout

```
app/
  main.py          FastAPI app, startup checks, background loops
  setup_db.py      first-time database setup (schema, tables, reference data, first users)
  core/            settings, database, security, enums, constants
  models/          SQLAlchemy tables
  schemas/         request / response models
  routers/         the routes (URL, allowed roles)
  services/        the business rules
  repositories/    the database queries
  seed/            create_user.py (create / reset a user)
sql_change_scripts/  dated SQL scripts for upgrading an older database; initial_data/ = roles and privileges
tests/             pytest suite (in-memory SQLite)
docs/              ARCHITECTURE.md
```
