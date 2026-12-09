# Frontend spec: module progress player + batch scheduling filters

Project: `C:\Users\abhiram.bhagavathula\Desktop\kanvas-internal\kanvas-lms-frontend` (React + Vite + TypeScript + Ant Design).
Only this project changes. Backend counterpart (source of truth for payloads):
`kanvas_internal_backend/specs/module-progress-and-scheduling-backend.md`.

Follow the existing conventions: API functions in `src/api/*.ts` using `get/put/post/buildPath` from `./client`,
paths in a `...Paths` const, types in `src/api/types.ts`, data loading via `useQuery`, errors via `useNotify`, privileges
via `useAuth().has(P.x)`. Keep the look and feel (antd + existing classes). Do not commit.

---------------------------------------------------------------------------------------------------------------

## Part A. Course player: per-module Complete & Next, no polling

File: `src/features/self-service/CoursePlayerPage.tsx` (+ new small components under `src/features/self-service/`).

### A.1 Behaviour
1. Module viewer by `type` (from the course module list):
   - `text` / `hybrid` / `document` / `image`: render the module `content` HTML and media from the module content endpoint.
     Render admin HTML safely (use the existing sanitiser if present; otherwise add DOMPurify) and render media
     through `<img>`, `<video>` or a link/`<iframe>` for documents.
   - `video`: native `<video controls>` with the media URL; on load seek to `videoPositionSeconds`.
   - `scorm`: keep the existing launch + iframe flow unchanged (`launchCourse`, `moduleId: activeModule.id`).
2. When a module becomes the active module, call `saveModuleProgress(..., {action: 'start'})` once (not for already
   completed modules). Do not call it on every re-render.
3. Footer buttons below the viewer. SCORM modules get the same footer below the player, but the button is
   **disabled until the learner's SCORM is finished** (player reports completed/passed, or the server status is
   completed); the server re-checks and answers 409 otherwise:
   - **Complete & Next** for any module that is not last: calls `action: 'complete'`, then moves to `nextModuleId`.
   - **Complete** for the last module: calls `action: 'complete'`; then, if the course has a final assessment, switch to
     the quiz tab when unlocked, else show completion state.
   - Buttons are disabled while saving; show errors with `useNotify` (409/403/404 messages).
   - Already completed module: show "Completed" tag and a plain **Next** button (no API call).
4. Update from each response only: overall progress %, enrolment status, outline check marks. No extra GET.
5. Outline (left list): check icon for `completed`, dot for `in_progress`, resume at `resumeModuleId` from
   `getProgress` instead of the old `currentModuleIndex(lessonLocation)` guess (keep the function exported if tests use
   it, but stop using it for non-SCORM resume).
6. **Remove all polling-style refresh**: delete the `visibilitychange` -> `refreshProgress()` effect and any interval.
   Keep the existing `postMessage` 'progress' relay from the SCORM iframe (it is event-driven, not polling) and the
   explicit "Refresh progress" button.
7. Video position saving (`action: 'save'`, `videoPositionSeconds: Math.floor(currentTime)`), no timers:
   - on `pause` and `ended`;
   - when the learner switches module or clicks Complete & Next (included in the complete call);
   - when the tab/window is closing or hidden (`visibilitychange` -> hidden and `pagehide`) using
     `fetch(url, { method: 'PUT', keepalive: true, headers: { Authorization, Content-Type }, body })` through a small
     helper in `src/api/client.ts`/`self.ts` that reuses the existing auth header logic (sendBeacon cannot set headers).
     Skip when position is unchanged since the last save.
8. Final assessment unlock: `allModulesCompleted` (or every module completed) AND, for SCORM, existing status rule.

### A.2 API calls (add to `src/api/self.ts`, paths in `selfPaths`)
```ts
MODULE_PROGRESS: '/lms/enrollments/{id}/modules/{moduleId}/progress',
MODULE_CONTENT:  '/lms/enrollments/{id}/modules/{moduleId}',

saveModuleProgress(enrollmentId, moduleId, body: { action: 'start'|'save'|'complete'; videoPositionSeconds?: number })
  -> PUT  -> ModuleProgressResult
getModuleContent(enrollmentId, moduleId, signal?) -> GET -> ModuleContent
getProgress(id) // existing; response gains courseModules + resumeModuleId
```
Types (`src/api/types.ts`):
```ts
type ModuleStatus = 'not_started' | 'in_progress' | 'completed'
interface CourseModuleProgress { moduleId: number; order: number; title: string; type: string; status: ModuleStatus; videoPositionSeconds: number|null; completedAt: string|null }
interface ProgressData { /* existing fields */ courseModules?: CourseModuleProgress[]; resumeModuleId?: number|null }
interface ModuleProgressResult { moduleId: number; status: 'in_progress'|'completed'; videoPositionSeconds: number|null; completedAt: string|null; enrollment: { status: EnrollmentStatus; progressPct: number }; nextModuleId: number|null; allModulesCompleted: boolean }
interface ModuleContent { id: number; order: number; title: string; type: string; duration: string|null; content: string; mediaUrl: string|null; hasScorm: boolean; status: ModuleStatus; videoPositionSeconds: number|null }
```
Update the mock handlers (`src/api/mock/index.ts`) and test server (`src/test/server.ts`) with these endpoints.

### A.3 Edge cases
Expired enrolment (403): show the existing expired state. Offline/failed `keepalive` save: ignore silently.
Module list empty or SCORM-only course: keep today's Start/Continue flow. Strict-mode double effects must not send
duplicate `start` calls (guard with a ref).

---------------------------------------------------------------------------------------------------------------

## Part B. Create batch: Location -> Department -> Users, with already-assigned handling

Files: `src/features/learning-management/CreateBatchModal.tsx`, `UserMultiSelect.tsx`, `src/api/admin.ts`,
`src/api/learning.ts` (createBatch), `src/api/types.ts`.

### B.1 UI (top to bottom inside "Create batch")
1. Course, batch name, dates (unchanged).
2. **Location** select: options from `getUserFilterOptions()`, first option **All** (default selected).
3. **Department** select: options from `getUserFilterOptions({location})`, first option **All** (default). Changing
   Location reloads departments and resets Department to All.
4. **Search bar** (antd `Input.Search`, placed above the user list): name / employee code, debounced (reuse `useDebounced`,
   300 ms), sends `q`.
5. **User list** (existing multi-select): queries `listUsers({ q, location, department, courseId, isActive: 'true', page, pageSize })`.
   - Rows with `alreadyAssigned = true` are disabled (cannot be selected) and show a tag:
     `Already assigned (enrolled)`, `Already assigned (completed)` or `In pending batch: <batch name>`.
   - "Add all shown" never adds disabled rows.
6. **Summary line** under the list from `eligibleCount` / `assignedCount`: "42 will be added | 8 already assigned (skipped)".
   A **View assigned** link/toggle filters the list to assigned users so the admin can see exactly who is skipped.
7. **Select-all mode**: when no users are hand-picked, a checkbox/button "Select all eligible (N)" (N = `eligibleCount`)
   sets `selectAllEligible = true`. In this mode submit sends `location`/`department` (`'ALL'` when All) and
   `excludeUserIds` (users the admin un-ticked), not thousands of ids. Picking individual users switches back to the
   explicit `userIds` mode.
8. **At least one employee required**: the Create button is disabled and the form rule fails unless
   (explicit selection >= 1) or (select-all mode with `eligibleCount - excluded >= 1`). Show "Select at least one learner".
9. Submit success message: `Batch created: {addedCount} added, {skippedCount} skipped (already assigned)`.
   Handle 409 (list names of the conflicting users from `userIds` using the known user map) and 422.
10. Changing the course re-queries the list (assigned flags depend on `courseId`); the course must be chosen before the
    list is enabled.

### B.2 API calls
```ts
// src/api/admin.ts
getUserFilterOptions(query?: { location?: string }, signal?) -> GET /lms/users/filter-options -> { locations: string[]; departments: string[] }
listUsers(query: { q?, location?, department?, courseId?, isActive?, page?, pageSize? }) // existing; items gain alreadyAssigned, assignedReason, assignedBatchName; envelope gains eligibleCount, assignedCount
// src/api/learning.ts
createBatch(body: { courseId; name; startDate; endDate; dueDate?; userIds?: number[]; location?: string; department?: string; excludeUserIds?: number[] })
  -> POST /lms/batches -> { batchId: string; addedCount: number; skippedCount: number }
```
Types: extend `LmsUser` with `alreadyAssigned?: boolean; assignedReason?: 'enrolled'|'completed'|'pending_batch'|null; assignedBatchName?: string|null`;
users page type with `eligibleCount?: number; assignedCount?: number`.

---------------------------------------------------------------------------------------------------------------

## Part C. Approvals (no code change expected)
`BatchDetailDrawer.tsx` and `LmsAdminPage.tsx` already gate Approve/Reject and the Approvals tab on `P.batchApprove`.
HR loses that privilege through the role-privilege screen (done by the user). Verify nothing else (e.g. buttons in the
batch list) lets a user without `batch.approve` act; fix only if found. Update mock/test privilege fixtures if needed.

## Tests (vitest + testing-library, mirror `src/test/*`)
- Player: start called once per module; Complete & Next calls complete, advances, updates progress %; last module shows
  Complete; SCORM module shows no Complete button; video resumes at saved position; pause saves position;
  no `visibilitychange` refresh GET; 409/403 shown.
- Create batch: Location -> Department cascade and All defaults; assigned users disabled with tag; summary counts;
  select-all sends `location`/`department` (not userIds); Create disabled with nothing selectable; search sends `q`.
- Privilege: user without `batch.approve` sees no Approve/Reject.

## Out of scope
Backend code, `kanvas_internal_frontend`, role-privilege management screens, SCORM runtime internals.
