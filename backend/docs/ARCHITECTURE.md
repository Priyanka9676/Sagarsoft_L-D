# Backend structure

One FastAPI application with one database, laid out by layer:

```
app/
  main.py          the FastAPI app: middleware, error handlers, routers, background loops
  setup_db.py      first-time setup of a new database (python -m app.setup_db)
  core/            what every layer uses
    config.py        settings (KANVAS_* environment variables / .env)
    database.py      engine, sessions, declarative bases, get_db / get_read_db
    security.py      the access token (JWT), passwords, cookies, effective privileges, current_user / require_privilege
    cors.py          the CORS middleware
    constants.py     shared constants
    enums.py         shared enums (RoleCode, EnrollmentStatus ...)
    exceptions.py    application exceptions
    utils.py         small helpers (time, text)
  models/          SQLAlchemy tables, one module per area; import them from `app.models`
  schemas/         Pydantic request/response models, one module per area
  routers/         the HTTP routes
  services/        the business rules
  repositories/    the database queries
  seed/            command-line helpers (create_tenant_admin)
```

There is no serializers module: turning a row into an answer (`brand_admin_out`, `certificate_template_out`,
`course_out` ...) is part of the service that owns the feature.

## The layers

A request goes down through the layers and the answer comes back up:

```
HTTP request
   │
   ▼
routers/<feature>.py        the route: URL, allowed roles, request/response schemas. Calls services, returns the answer.
   │
   ▼
services/<feature>.py       what the feature does: rules, permissions on data, audit. Commits, flushes, rolls back.
   │
   ▼
repositories/<feature>.py   every database call: select, insert (add), update, delete, get, refresh.
   │
   ▼
models/                     the tables
```

| Layer | Does | Never does |
|---|---|---|
| **Router** | Declares the URL and method, the privilege needed (`require_privilege(...)`), the body and response schemas, the status code. Calls service functions and returns what they answer. | Rules, database access, building responses by hand, importing repositories or models. |
| **Schema** | Validates input: types, required fields, lengths, allowed values. Shapes output (`...Out`). | Database checks (those are rules, in the service). |
| **Service** | The rules: "the name must be unique", "only the owner may edit", "notify the learners". Raises `HTTPException` (404, 409 ...). Records the audit entry. Ends the transaction: `db.commit()`, `db.flush()` when it needs a new row's id, `db.rollback()`. | Any other use of the session: queries, `add`, `get`, `delete`, `refresh` go through a repository. |
| **Repository** | One function per database call, named for what it does or returns: `by_id`, `name_taken`, `add`, `delete_question`. Takes the `Session` first. | Rules, HTTP errors, `commit` / `flush` / `rollback` (the calling service decides those). |

`tests/test_architecture.py` enforces all three rows: routers make no session calls and import no repositories or
models; services use the session only for commit / flush / rollback; repositories never commit, flush or roll back.

**Where validation lives:** the *shape* of the data (required, length, format, allowed values) in the schema, so a bad
request gets a 422 before any code runs. *Rules that need the database* (unique name, the item exists, the user may
change it) in the service.

## Authentication: one JWT

- **Login** (`POST /lms/auth/login`, employee code or e-mail + password) answers with the **access token**, a JWT
  (`sub` login id, `uid` user id, `role`, `ep` token epoch; 15 minutes), and the user: id, name, `role`, `roleName` and
  the role's privilege codes, which the web app's menus and route guards read. Only the six roles below may sign in.
- The web app sends it as `Authorization: Bearer`. On every request `current_user` re-checks the user, the tenant and
  the role in the database, and that `ep` still equals the user's `token_epoch` (a password change ends every token).
- **Refresh** (`POST /lms/auth/refresh`): an opaque random value in an HttpOnly cookie (path `/lms/auth`), stored hashed
  and rotated on each use. It is not a JWT; it only obtains a new access token.
- **The SCORM player** is an iframe and cannot send a header, so launching a course puts the same access token in an
  HttpOnly cookie (path `/lms/content`), next to a cookie naming the launch (enrolment + package). Each player request
  re-checks both in the database; the token is renewed on the way out once half its life has passed, and the player
  pings `/lms/content/{courseId}/session` every 5 minutes while open.

## Roles and privileges

Six roles (`RoleCode`) may sign in: **super_admin**, **admin**, **l_and_d** (Learning & Development), **hr**, **manager**,
**employee**. Super Admin holds every privilege by default; L&D runs training (courses, batches, enrolments,
announcements, calendar, every report) but not users, roles or settings
(`sql_change_scripts/09-12-2026/lms_roles_super_admin_l_and_d.sql`). What a role may do is a set of
**privileges** kept in the database and edited on the Admin Panel's **Roles & Privileges** page:

- `lms.privileges`: the catalog (`code`, `name`, `module`). `lms.roles`: the roles.
- `lms.role_privileges`: rows with `tenant_id` NULL are the defaults (from `sql_change_scripts/initial_data/02_lms_rbac_and_templates.sql`
  and the later privilege scripts); rows with the tenant's id are its overrides (`is_active` true grants, false revokes).
  The page writes only override rows; "Reset" puts the role back to the defaults. The admin and Super Admin roles always keep
  `role.manage` and `user.manage`.
- The effective set (defaults overlaid by overrides) is worked out once per request (`ctx.privileges`). The `policies`
  module counts only while General Policy Documents is switched on.
- API: `GET /lms/roles`, `GET /lms/privileges`, `PUT /lms/roles/{id}/privileges`, `POST /lms/roles/{id}/privileges/reset`
  (`role.manage`).

Routes name the privilege they need, never a role:

```python
@router.post("", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(body: CategoryIn, request: Request, ctx: AuthContext = Depends(require_privilege("settings.manage"))):
    return service.create(ctx, request, body)
```

`require_privilege(a, b)` needs both, `require_any_privilege(a, b)` either. A service that decides on data by privilege
uses `ctx.has("...")` (e.g. a colleague's certificate). Restoring a removed policy also needs the
admin role (`require_privilege("policy.admin", role=RoleCode.ADMIN)`).

## Example: Course Categories

The template for a new feature. Copy its shape.

- [routers/categories.py](../app/routers/categories.py): the routes, each one line calling the service.
- [schemas/platform.py](../app/schemas/platform.py): `CategoryIn` / `CategoryUpdate` / `CategoryOut`, with the limits
  as annotated types.
- [services/categories.py](../app/services/categories.py): sorting, the unique-name rule (409), audit, commit.
- [repositories/categories.py](../app/repositories/categories.py): `all_categories`, `by_id`, `name_taken`,
  `course_counts`, `add`.

```python
# service: the rules
def create(ctx, request, body: CategoryIn) -> CategoryOut:
    if repo.name_taken(ctx.db, body.name):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Category '{body.name}' already exists")
    category = CourseCategory(name=body.name, type=body.type, ...)
    repo.add(ctx.db, category)
    ...audit, commit, return CategoryOut

# repository: the query
def name_taken(db: Session, name: str, exclude_id: int | None = None) -> bool:
    stmt = select(CourseCategory.id).where(func.lower(CourseCategory.name) == name.lower())
    ...
```

## Adding a feature

1. `models/<area>.py`: the table, exported from `models/__init__.py`.
2. `schemas/<area>.py`: the `...In` / `...Update` / `...Out` models, with the limits on the fields.
3. `repositories/<feature>.py`: the database calls it needs.
4. `services/<feature>.py`: the use cases (`list_all`, `create`, `update` ...), each taking `ctx: AuthContext`.
5. `routers/<feature>.py`: the routes with their privileges (add a new privilege with a SQL script); register the router in `routers/__init__.py`.
6. Tests under `tests/`. `test_architecture.py` checks the layering automatically.

## Reuse

- A database call two services need lives once, in a repository (e.g. `repositories/branding.py` is used by the
  sign-in page, the Branding page, certificates and notification e-mails).
- A rule two services need lives in the service that owns it, and the other one calls it.
- Shared limits and types are defined once in `schemas/` and reused by every model that has the field.
