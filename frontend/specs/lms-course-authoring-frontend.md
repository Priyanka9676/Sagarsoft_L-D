# Frontend spec: LMS Content page = replica of the platform "LMS Course Content" page, with tenant course authoring

Project: `C:\Users\abhiram.bhagavathula\Desktop\kanvas\kanvas_tenant_lms_frontend` (React 19 + Vite + TypeScript + Ant Design).
**Only this project changes, and only the existing LMS Content menu** (`/lms-content`). There is no new menu item and no
new route. `C:\Users\abhiram.bhagavathula\Desktop\kanvas\kavas_frontend` is a read-only reference to copy the look and
the forms from (the platform admin app's "LMS Course Content" page, `src\pages\LmsContent.tsx` and
`src\components\lms-content\*`). Do not edit it, and do not edit the duplicate copies under `Desktop\kanvas\kanvas\` or
`Desktop\kanvas-internal\`.
Backend counterpart (source of truth for payloads): `kanvas_backend/specs/lms-course-authoring-backend.md`.

**Start from the working tree, not from `main`.** `LmsContentPage.tsx`, `ContentCoursePreview.tsx`, `theme.scss`,
`antd-overrides.css`, `Sidebar.tsx`, `types.ts` and `mock/index.ts` already have uncommitted changes (for example the
`quizQuestionCount` tiles, the controlled hover popover and the new card styles). The "Today (LMS)" column in A.2
describes that working tree. Build on it; do not discard it. Already present in `src/components/ui`: `StatCard`,
`Toolbar`, `DataTable`, `ConfirmModal`, `State`, `StatusBadge`. Still to add: `ListCard`, `Badge`, `IconButton`, `Tabs`,
`CoursePicker`.

Follow the existing conventions: API functions in `src/api/*.ts` using `get/post/put/buildPath` from `./client`, paths in
a `...Paths` const, types in `src/api/types.ts`, data loading via `useQuery`, errors via `useNotify`, privileges via
`useAuth().has(P.x)`, styles in `src/styles/theme.scss`. Follow `specs/look-and-feel.md` (the product is called "LMS";
the word "Kanvas" must not appear in code, assets or UI). Do not commit.

**Build status:** all backend APIs are built (verified at service level; run them once over HTTP with a tenant token
before relying on them). The frontend is **not started**.

---------------------------------------------------------------------------------------------------------------

## Part A. Behaviour

### A.0 Rules that apply everywhere
1. **One page.** LMS Content (`/lms-content`, `LmsContentPage.tsx`) becomes a replica of the platform LMS Course Content
   page: same layout, tabs, toolbar, cards, rows, forms and modals. Same route, same menu entry, same privilege
   (`P.contentView`).
2. **Edits only on courses the tenant created** (`isTenantCreation: true`). Courses assigned from the platform are
   **preview only**: no Edit, no Deactivate, no module or quiz changes, never offered in the Modules / Quiz pickers. They
   are changed in Kanvas. The backend enforces the same (404 on any write to a course the tenant did not create); the UI
   must also never offer the actions on such a course.
3. There is **no approval flow** and **no delete**. Taking something out of use is **Deactivate** (A.5).
4. Every call needs `content.view`.
5. Certificates always use the default template: there is **no Certificate Templates tab** and no template picker.
6. Edits use **PUT** with a partial body (send only what changed; omitted fields stay as they are).

### A.1 Data: two calls, one merged list
Both calls hit `GET /lms/content/courses` (`listContentCourses`):

| Call | Returns | Used for |
|---|---|---|
| `listContentCourses()` (no parameter) | every **Active** course of the tenant, assigned and created | the base list |
| `listContentCourses({ isTenantCreation: true })` | only the courses the tenant **created**, **including Inactive ones** and all their modules (Active and Inactive) | the Modules / Quiz pickers, and to show Inactive created courses |

- **Which statuses the page shows:** courses created in Kanvas and assigned to the tenant appear **only when Active**;
  courses the tenant created appear **Active and Inactive**. There is no pending / approval state anywhere on the page
  (tenant courses are approved at creation), so the only status filter values are All / Active / Inactive.
- **Courses tab list** = the second call's courses plus the first call's courses, de-duplicated by `id` (the
  created-courses entry wins, because it carries the Inactive modules). Result: all Active courses (assigned and created)
  plus the tenant's Inactive created courses, which is what the All / Active / Inactive filter needs.
- **Modules / Quiz Questions pickers** use only the second call (`isTenantCreation: true`).
- Give the two calls different `useQuery` keys. After any create, edit or deactivate, `invalidate` and `refetch` both.
- Each course carries `isTenantCreation`, `status`, `moduleCount` (Active modules), `quizQuestionCount` (the real
  number of questions; already handled in the frontend), `modules[]` (each with `status`), and, for the edit form,
  `quizQuestionsPerAttempt`, `certValidMonths` and `completionMessage`.

### A.2 The page: copy the platform LMS Course Content page
Header (set in `navConfig.ts` for `/lms-content`; the menu label stays "LMS Content"): subtitle "Create and edit your
organisation's courses, modules and quiz questions. Assigned courses are preview only."

**Tabs** (`Tabs` component, underline style, as on the platform page): **Courses | Modules | Quiz Questions**. (No
Certificate Templates tab.) The Modules and Quiz tabs share a selected course (`CoursePicker`, 280px, as on the platform
page). Keep tab and course in the URL (`?tab=modules&course=12`).

**Courses tab** (port of `CoursesTab.tsx`). `LmsContentPage.tsx` was already ported from it, so most classes exist. Bring it
fully in line. Differences to remove (file refs are for the LMS app):

| Area | Today (LMS) | Make it like the platform page |
|---|---|---|
| Stat cards | `StatGrid`: Total, Modules, Categories | Three `StatCard`s with a hint line: **Total Courses**, **Active Courses**, **Inactive Courses** (counted over the merged list). |
| Toolbar | plain `.content-toolbar` div, `Segmented` view toggle, search left, no status filter, no button | Port `ListCard` + `Toolbar` + `pill-toolbar` (`src/styles/shared/pill-list.css`): search "Title or course code" (300px); `Segmented` **All / Active / Inactive, default Active**; category `Select` "All categories" (180px); the bordered two-button list/grid toggle (lucide `List` / `LayoutGrid`, active button `#f1e9fb` / `#5c2d91`); primary **New Course** button. |
| Default view | grid | **list** (as the platform page). |
| Groups | grid: first group open; list: all open; 44px icon, 18px title, no accent bar; alphabetical | **All groups collapsed on first load**; 36px icon tile, 15px/650 title, 12px/16px padding, 3px accent bar (`::before`); category order from `GET /lms/authoring/options` (`categoryTypes`), with any other category after them (keep the existing fallback colours). Empty group: "No courses match your filters in this layer." |
| Grid card | status chip always green "SCORM"/"Standard"; footer Eye only | Real **status chip** (Active green / Inactive slate, with dot; add the missing `.is-inactive` style to `theme.scss`). Keep the 16:9 cover (cover image, gradient + ImageOff fallback), category chip, 2-line title, "Code · X", stat tiles (Modules always shown even at 0; Questions from `quizQuestionCount` when > 0; Pass; Duration), hover popover, footer buttons per A.3. |
| List row | `CoverThumb` 52px, SCORM/Standard pill | `CoverThumb` **40px**, real Active/Inactive pill, the same icon buttons; expanded detail adds "Quiz: N questions" and "Certificate: Default template". |

Colours and class names to reuse are in the LMS `theme.scss` (`.course-grid-card`, `.course-grid-cover`, `.course-row`,
`.course-status-pill`, `.course-group*`, `.tenant-action`) and the platform `theme.scss` lines 105-343. Covers use
`coverSrc()` / `absoluteUrl()`. The Full preview modal (`ContentCoursePreview.tsx`) stays as it is.

**Modules tab** (port of `ModulesTab.tsx` + `ModuleFormModal.tsx`), for the selected tenant-created course:
- `DataTable` sorted by `order`: Title, Type `Badge`, Duration, Status `Badge`, Actions: Pencil (edit) and Eye (preview).
  **No delete button.** Toolbar: **Add module**. Empty text "No modules yet for this course."
- Rows with `status: 'Inactive'` are shown with a slate Inactive badge.
- If the selected course is Inactive: notice "This course is inactive. Re-activate it to make changes." and Add / Edit
  disabled (UI rule only).
- If the tenant has created no courses: picker shows "You have not created any courses yet." with a link to the Courses
  tab / New Course.

**Quiz Questions tab** (port of `QuizQuestionsTab.tsx` + `QuizQuestionFormModal.tsx`): question cards/rows for the selected
course, **Add question**, Pencil (edit). No delete. Disabled with "Add at least one module first" when the course has
no modules (the server also answers 409). Questions come from `GET /lms/content/courses/{id}/quiz`, which includes
`moduleId`. The same Inactive-course notice applies.

### A.3 Row/card actions and markings

**Actions** (icon buttons with tooltips, in the card footer / list row):

| Course | Buttons |
|---|---|
| Assigned from the platform (`isTenantCreation: false`) | Eye "Full preview" only |
| Created by the tenant, Active | Pencil "Edit course" (blue), Ban "Deactivate" (amber), Eye "Full preview" (purple) |
| Created by the tenant, Inactive | Pencil "Edit course", CheckCircle2 "Re-Activate" (green), Eye "Full preview" |

**New Course** (toolbar) opens the course form empty. On success, refetch both lists, switch to the Modules tab with the
new course selected so the user adds modules next.

**Markings**, on the grid card cover and in the list row (next to the code):
1. **Tenant-created marking**: purple pill "Created by you" (icon `Building2` or `Sparkles`, bg `#f0e8fa`, text
   `#5c2d91`, same pill style as `.course-grid-category`). Shown when `isTenantCreation` is true. Grid: on the cover,
   top-right (the status chip stays top-left).
2. **No-modules marking**: **red** banner/pill "No modules" (icon `AlertTriangle`; white text on `#dc2626` over the
   cover, `#fee2e2` / `#dc2626` as a pill in list rows). Shown when `moduleCount === 0` (Active modules) **and**
   `isTenantCreation` is true. Grid: a red strip laid **over the bottom of the cover image** (also over the gradient
   fallback) so it is visible at a glance.
3. A tenant-created course with no modules shows **both** markings together. A platform course with no modules does not
   get the red marking (the tenant cannot fix it); see open question 2.
4. Markings are text + icon, not colour alone. In the hover popover and the expanded list row, say it in words:
   "Created by your organisation" and "No modules yet. Learners cannot start it until you add one."

### A.4 Forms
**Course form** (port of `ManualCourseModal.tsx`, used for New and Edit). Fields: title, **course code**, category
(Select from `GET /lms/authoring/options`; no level field for now), description, cover image, what you'll learn
(dynamic list with a trailing blank input), pass score, duration hours, quiz question count (blank = all), certificate
valid months, completion message. Plus a read-only line "Default certificate template". No price, type, status or
template fields. Careful with the names: the form's "Quiz question count" field is sent as `quizQuestionCount` but is
prefilled from the course's `quizQuestionsPerAttempt`; the course's `quizQuestionCount` is the real number of questions.
- **Code:** optional on create (capital letters, numbers, `-`, `_`, max 20, upper-cased as typed, blank = generated).
  A taken code returns 409 `Course code 'X' is already in use`: show it on the field. Codes are unique across all
  organisations, so a clash can be with another organisation's course. **Read-only on edit** (the code cannot change).
- **Cover:** uploads **immediately** on file pick to `POST /lms/authoring/uploads/cover`; send the returned filename as
  `coverImage` on save. When editing, omit `coverImage` to keep the current cover.
- **Validation** (port `courseValidation.ts`): name 3-150, description 10-2000 if given, up to 20 outcomes of 3-200
  chars and unique, pass score 0-100, duration >0 and <=1000, quiz count `all` or 1-9999, certificate valid months
  1-120, completion message 5-1000 if given. Backend 422 `fieldErrors` show on the fields.
- Create: `POST /lms/authoring/courses`. Edit: `PUT /lms/authoring/courses/{id}` with only the changed fields.
- Never send `price`, `type`, `status` (except in the deactivate flow), `lmsCourseId`, `scormPackage`,
  `certificateTemplate`; the server ignores them.

**Module form** (port of `ModuleFormModal.tsx`). Types: text, image, video, document, hybrid, scorm. Fields: title,
sequence order (default max+1), duration in minutes, content (rich text, see open question 1), media or SCORM package
by type, and on **edit** a **Status** select (Active / Inactive; Inactive hides the module from learners, no reason
needed).
- Media: uploads **immediately** on pick to `POST /lms/authoring/uploads/media?kind=<type>`; send the filename as
  `media`. On edit, omit `media` to keep the file; clearing it sends `media: null`. Client checks mirror the Kanvas
  extension lists and max size.
- SCORM: ZIP to `POST /lms/authoring/uploads/scorm` (shows title, version, file count); send `packageId` as
  `scormPackage`. On edit: pick a new ZIP to replace, or "Remove SCORM" sends `removeScorm: true`. If the modal is
  closed without saving, nothing needs cleaning (the server purges unattached packages after 24 h).
- Create: `POST .../courses/{id}/modules`. Edit: `PUT .../courses/{id}/modules/{moduleId}`. A module cannot be moved to
  another course.

**Quiz question form** (port of `QuizQuestionFormModal.tsx`): type (single choice / true false / multi choice),
category (default "Final Assessment"), question text 3-1000, marks 1-100, options 2-6 (true/false fixed to
True/False), correct answer(s) (multi choice needs 2+), explanation up to 1000, optional module selector (blank = final
assessment; modules of the selected course only).
- Create: `POST .../courses/{id}/quiz-questions`. Edit: `PUT .../courses/{id}/quiz-questions/{questionId}` (the question
  stays in its course; the module may change).

### A.5 Deactivate / Re-activate a course
- **Deactivate** (Ban, Active tenant-created courses): `ConfirmModal` with a required **reason** textarea (3+
  characters, Confirm disabled until valid). Sends `PUT /lms/authoring/courses/{id}` with
  `{ status: 'Inactive', reason }`. Copy: "Learners will no longer see this course or be able to start it. You can
  re-activate it later."
- **Re-activate** (CheckCircle2, Inactive tenant-created courses): plain confirm, sends `{ status: 'Active' }` (no reason).
- After success, refetch both lists. With the default Active filter a deactivated course disappears from the Courses tab
  until the user picks the Inactive (or All) filter, where it shows with the Inactive chip/pill. Existing enrolments are
  not deleted.
- Inactive course: Edit course stays allowed; Add / Edit module and question are disabled with the notice in A.2.

### A.6 Error and empty states
- 404 on any write (course not found / not yours): show the message and refetch.
- 409 on course create: duplicate code (field error). 409 on module save: SCORM package already attached; ask the user
  to upload the ZIP again. 400: unknown SCORM package or a module not in this course. 422: unknown media file / cover
  image (re-upload and retry) or a rule violation (show the message on the field).
- 409 on question create: "Add at least one module first".
- Upload failure (422): show the server message on the field, keep the form.
- No courses at all: "No courses are assigned to your organisation yet." plus the New Course button (existing wording
  kept; New Course is always available to users with `content.view`).

---------------------------------------------------------------------------------------------------------------

## Part B. API layer

New file `src/api/authoring.ts`, paths in `authoringPaths`, merged into `ROUTES` in `src/api/paths.ts` for mock/tests.
Uploads use `post(path, { form })` (no manual Content-Type). Edits use the existing `put` helper. No `del` helper is
needed (there is no delete).

```ts
export const authoringPaths = {
  OPTIONS:      '/lms/authoring/options',
  UPLOAD_COVER: '/lms/authoring/uploads/cover',
  UPLOAD_MEDIA: '/lms/authoring/uploads/media',
  UPLOAD_SCORM: '/lms/authoring/uploads/scorm',
  COURSES:      '/lms/authoring/courses',
  COURSE:       '/lms/authoring/courses/{courseId}',
  MODULES:      '/lms/authoring/courses/{courseId}/modules',
  MODULE:       '/lms/authoring/courses/{courseId}/modules/{moduleId}',
  QUIZ:         '/lms/authoring/courses/{courseId}/quiz-questions',
  QUESTION:     '/lms/authoring/courses/{courseId}/quiz-questions/{questionId}',
}

// existing call in src/api/learning.ts, gains one optional query parameter
listContentCourses({ isTenantCreation }?: { isTenantCreation?: boolean }, signal?)
                                        -> GET  /lms/content/courses[?isTenantCreation=true] -> CourseDetail[] (| Paged, as today)
getContentQuiz(courseId, signal?)       -> GET  /lms/content/courses/{id}/quiz  (existing; items gain moduleId)

getAuthoringOptions(signal?)            -> GET  OPTIONS      -> AuthoringOptions
uploadCover(file: File)                 -> POST UPLOAD_COVER -> { coverImage: string }
uploadModuleMedia(file, kind)           -> POST UPLOAD_MEDIA?kind= -> { media: string }
uploadScorm(file: File)                 -> POST UPLOAD_SCORM -> ScormUpload
createCourse(body: TenantCourseInput)   -> POST COURSES      -> TenantCourse
updateCourse(courseId, body: TenantCourseUpdate)               -> PUT COURSE   -> TenantCourse
createModule(courseId, body: TenantModuleInput)                -> POST MODULES -> TenantModule
updateModule(courseId, moduleId, body: TenantModuleUpdate)     -> PUT MODULE   -> TenantModule
createQuizQuestion(courseId, body: TenantQuizInput)            -> POST QUIZ    -> TenantQuizQuestion
updateQuizQuestion(courseId, questionId, body: Partial<TenantQuizInput>) -> PUT QUESTION -> TenantQuizQuestion
```

Types (`src/api/types.ts`):
```ts
interface AuthoringOptions { categoryTypes: string[] }

// The existing `CourseDetail` (what listContentCourses returns) gains these fields from GET /lms/content/courses.
// `quizQuestionCount` is ALREADY there (your develop change: `quizQuestionCount?: number` in types.ts, used by
// `tilesOf()` in LmsContentPage.tsx): keep it as it is, do not add it again.
interface CourseDetail /* existing fields, including quizQuestionCount?: number, plus: */ {
  isTenantCreation: boolean
  status: 'Active' | 'Inactive'
  quizQuestionsPerAttempt?: string | null // the course SETTING "all" / a number / blank; prefill the form's "Quiz question count" with it
  certValidMonths?: number | null
  completionMessage?: string | null
  // each item of the existing inline `modules` array gains: status: 'Active' | 'Inactive'
}
// ContentQuizQuestion (existing) gains: moduleId: number | null     // null = final assessment

// Same body as the platform course form; only these fields are sent.
interface TenantCourseInput {
  name: string; category: string; code?: string; level?: string; description?: string; learningOutcomes?: string[]
  passScore?: number; durationHours?: number; quizQuestionCount?: string; certValidMonths?: number
  completionMessage?: string; coverImage?: string
}
// PUT body: partial, no `code`. status + reason is the deactivate / re-activate switch.
type TenantCourseUpdate = Partial<Omit<TenantCourseInput, 'code'>> & { status?: 'Active' | 'Inactive'; reason?: string }
// Response of createCourse / updateCourse. NOT the same shape as the list item: the setting comes back as
// `quizQuestionsPerAttempt` (same name as on the list); the body's `quizQuestionCount` is not echoed. Refetch the lists
// after a write instead of merging this object into them (it has no moduleCount, modules or real question count).
interface TenantCourse extends Omit<TenantCourseInput, 'quizQuestionCount'> {
  id: number; code: string; quizQuestionsPerAttempt?: string | null; certificateTemplate: string; status: string
  isTenantCreation: boolean; tenantCreatorId: number
}

type ModuleType = 'text' | 'image' | 'video' | 'document' | 'hybrid' | 'scorm'
interface TenantModuleInput {
  order: number; title: string; type: ModuleType; duration?: string; content?: string; media?: string; scormPackage?: string
}
// null on `media` / `duration` clears them; null on title / type / order / content / status is ignored by the server.
type TenantModuleUpdate = Partial<Omit<TenantModuleInput, 'media' | 'duration'>> & {
  status?: 'Active' | 'Inactive'; removeScorm?: boolean; media?: string | null; duration?: string | null
}
interface TenantModule extends TenantModuleInput {
  id: number; courseId: number; status: string; launchFile?: string; scormTitle?: string; scormVersion?: string
}
interface ScormUpload {
  packageId: string; title: string; version: string; launchFile: string
  modules: { id: string; title: string; href: string }[]; sizeBytes: number; fileCount: number
}

type QuizType = 'single choice' | 'true false' | 'multi choice'
interface TenantQuizInput {
  moduleId?: number | null; type: QuizType; category: string; text: string; options: string[]
  correctIndex: number; correctIndices?: number[]; marks: number; explanation?: string
}
// courseId in the URL decides the course; a courseId in the body is ignored. A `status`/`courseId` on a module body is ignored.
interface TenantQuizQuestion extends TenantQuizInput {
  id: number; courseId: number; course: string; module: string | null; correctIndices: number[]
}
```
Add no new privilege constant (use `P.contentView`). Update `src/api/mock/index.ts` and `src/test/server.ts` with these
endpoints and with the new fields on the course list (including an Inactive created course and a created course with
no modules).

---------------------------------------------------------------------------------------------------------------

## Part C. Files involved (all inside `kanvas_tenant_lms_frontend`)

| File | Change |
|---|---|
| `src/api/authoring.ts` | new, Part B |
| `src/api/learning.ts` | `listContentCourses` gets `isTenantCreation` |
| `src/api/types.ts`, `src/api/paths.ts` | new types, merged paths, new fields on the content course/module/question types |
| `src/features/learning-management/LmsContentPage.tsx` | becomes the tabbed page (Courses / Modules / Quiz Questions), URL state, the two list calls and merge |
| `src/features/learning-management/content/CoursesTab.tsx` | the catalog (extracted from today's `LmsContentPage.tsx`), restyled per A.2, actions and markings per A.3 |
| `src/features/learning-management/content/*` | `ModulesTab`, `ModuleFormModal`, `QuizQuestionsTab`, `QuizQuestionFormModal`, `CourseFormModal`, `CoursePicker`, `DeactivateCourseModal`, `courseValidation.ts`, `moduleValidation.ts` |
| `src/components/ui/*` | `ListCard`, `Toolbar` / pill toolbar, `Badge` tones, `IconButton`, `StatCard`, `Tabs` if not already present (port from the platform app) |
| `src/layouts/navConfig.ts` | subtitle for `/lms-content` (label unchanged); **no new item** |
| `src/styles/theme.scss`, `src/styles/shared/pill-list.css`, `src/styles/screens/lms-content.css` | `.course-grid-status.is-inactive`, marking styles, group header/accent bar, 40px thumb, pill toolbar |
| `src/api/mock/index.ts`, `src/test/server.ts` | mock handlers and fixtures |
| `src/App.tsx` | **no change** (same `/lms-content` route) |

## Tests (vitest + testing-library, mirror `src/test/*`)
- The page makes both list calls (with and without `isTenantCreation=true`); the Courses tab shows the merged,
  de-duplicated list; the pickers show only tenant-created courses.
- Platform-assigned courses show the Eye button only: no Edit, Deactivate, Add module or Add question for them anywhere.
- Markings: a created course shows "Created by you"; created + no modules shows both; a platform course with no modules
  shows neither; an Inactive course shows the Inactive chip and appears only under the All / Inactive filters.
- Replica checks: default view is list, groups start collapsed, default status filter is Active, stat cards are Total /
  Active / Inactive, no Certificate Templates tab.
- Course form: validation messages, 409 duplicate code on the field, code read-only on edit, cover upload sends
  `coverImage`, edit sends only changed fields via PUT, New Course then lands on the Modules tab.
- Deactivate: Confirm disabled until a 3+ character reason; sends `{status:'Inactive', reason}`; Re-activate sends
  `{status:'Active'}`.
- Modules tab: sorted by order, Inactive badge, no delete button, Add/Edit disabled for an Inactive course, media and
  SCORM upload send the returned values, `removeScorm`, status change via PUT.
- Quiz tab: disabled with no modules; true/false fixes options; multi choice needs 2+ answers; module change via PUT.
- Everything is hidden / blocked without `content.view` (existing route guard).

## Open questions
1. Is Tiptap (rich text) allowed as a new dependency here, or do we use a plain textarea for module content?
2. Should the red "No modules" marking also appear on **platform-assigned** courses that have no modules? (Default in
   this spec: no, because the tenant cannot fix them.)
3. Page header: keep the menu label "LMS Content" with the new subtitle (this spec), or rename it "LMS Course Content"
   like the platform page?
4. Certificate Templates tab: omitted because certificates always use the default template. Show a read-only tab
   instead?
5. The Courses tab merges two list calls to include Inactive created courses. If you would rather have one call, the
   backend can instead return the tenant's Inactive created courses in the plain list (small backend change).
6. The backend allows adding modules and questions to an Inactive course; this spec blocks it in the UI. Keep that?

## Out of scope
Delete of courses, modules or questions; certificate template selection; course-level SCORM; pricing; approval
screens; a separate menu for authoring; any change to `kavas_frontend` or to the duplicate repo copies; backend code.
