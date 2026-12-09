# kanvas_backend

Kanvas Backend is the FastAPI service of a single-tenant LMS: one organisation, one application (the web app is
`kanvas_tenant_lms_frontend-develop`). There is no Super Admin.

Code structure (routes -> services -> repositories, and where validation goes): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requirements

- Python 3.11+
- PostgreSQL database
- Virtual environment support

## Install

From the project root:

```bash
cd kanvas_backend
python -m venv .venv
```

Activate the virtual environment:

```bash
# Windows PowerShell
.\.venv\Scripts\Activate.ps1

# macOS / Linux
source .venv/bin/activate
```

Install dependencies:

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt




## Run the app

Start the API server:

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Once it starts, open:

- API docs: http://localhost:8000/docs
- Health check: http://localhost:8000/health

## Common commands

```bash
# Activate environment
.\.venv\Scripts\Activate.ps1

# Run app
uvicorn app.main:app --reload

# Stop running app
Ctrl + C
```

## Configuration

Copy `.env.example` to `.env` and fill it in. `.env` holds secrets and is gitignored - never commit it.

## Initial setup (new database)

`KANVAS_DB_SCHEMA` and `KANVAS_LMS_SCHEMA` may be the same schema. Then, from the project root:

```bash
python -m app.setup_db --tenant-name Sagarsoft --tenant-code SAGARSOFT --domain localhost:5174
```

It creates the schema, the tables, the reference data, the one tenant and its first admin, and prints the admin's temporary
password once. It is safe to re-run. To reset that password later:

```bash
python -m app.seed.create_tenant_admin --tenant-code SAGARSOFT --employee-code ADMIN001 --name "Sagarsoft Admin"
```

A schema that still has the Super Admin's tables needs
`sql_change_scripts/02-12-2026/single_tenant_drop_super_admin_tables.sql` first. It stops if any of them holds data.

## Notifications

In-app (the bell) and e-mail notifications for: course enrollment, upcoming classes, assessment deadlines, assignment
(assessment) submissions, course announcements, course updates, certificate issuance and training reminders. The code is
in `app/services/notifications/` (its `__init__.py` lists what each module does).

- **Users**: `/lms/notifications/me` — their own notifications, unread count, mark read / unread, dismiss.
- **Admin and HR**: `/lms/notifications/types` — per type: on/off, e-mail and in-app
  switches, recipient groups (learner, reporting manager, admins, HR), reminder days, texts with `{{ placeholders }}`,
  preview, a test send to oneself, reset to defaults.
- **History** (Admin and HR): `/lms/notifications/logs` — recipient, type, sent date and delivery status of
  every notification (both channels, with read state), summary, Excel / CSV export, resend of a failed e-mail.
- **Announcements** (`announcement.manage`): `/lms/announcements`.

E-mails are queued in the same transaction as the event and sent right after the response; reminders are sent by a
background loop every `KANVAS_LMS_NOTIFICATION_SCHEDULER_MINUTES`, each one once. Without `KANVAS_LMS_SMTP_HOST`
in-app notifications still work and e-mails are recorded as skipped.

An older database gets the notification tables and columns from `sql_change_scripts/03-12-2026/lms_notifications.sql`;
`python -m app.setup_db` adds the default row of every notification type (safe to re-run).

## Structure, sign-in and roles

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the layout (`core/`, `models/`, `schemas/`, `routers/`, `services/`,
`repositories/`), the one access JWT, and the roles (admin, hr, manager, employee) with the privileges each one holds, edited on the
Admin Panel's Roles & Privileges page.

## Deploying to Railway

The repo includes a `Dockerfile` and `railway.json`, so Railway builds and runs it with no extra setup.

1. In a Railway project, add a **PostgreSQL** database service, then create the database and schema
   (for example with `railway ssh --service Postgres`):
   `CREATE DATABASE kanvas_db;` and, connected to `kanvas_db`, `CREATE SCHEMA kan;`
2. Create a service from this repo in the same project and attach a **volume** mounted at `/data`.
   SCORM packages, course covers and module media are stored there.
3. Set the service variables listed in `.env.example`. At minimum:
   - `KANVAS_DATABASE_URL=postgresql://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/kanvas_db`
     (Railway fills in the references; traffic stays on the private network)
   - `KANVAS_DB_SCHEMA`, `KANVAS_LMS_SCHEMA`, `KANVAS_LMS_JWT_SECRET`, `KANVAS_CORS_ORIGINS`
4. Keep the service at **one replica**. Each instance runs the housekeeping loop, and the volume can only attach to one instance.

Railway checks `GET /health` before switching traffic to a new deploy.
