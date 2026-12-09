# Spec: Course launch / player screen (`/my-learning/:enrollmentId`)

Scope: **frontend only** (`kanvas-lms-frontend`). No backend change is required: `GET /lms/enrollments/{id}/progress`
already returns `status` (`enrolled | in_progress | completed`) and `progressPct`, and `GET /lms/courses/{id}` already
returns `modules[]` and `passScore`.

Files involved:

| File | Role |
|---|---|
| `src/features/self-service/CoursePlayerPage.tsx` | the launch screen + player |
| `src/features/self-service/MyLearningPage.tsx` | course cards (button label) |
| `src/api/types.ts` | `ProgressData` gets `status` |
| `src/styles/theme.scss` | `.player-frame` size |

---

## 1. Layout (reference: the Course Outline screenshot)

Two columns on desktop (outline 300px fixed, content fluid); on narrow screens the outline stacks above the content.

```
┌───────────────────────┐  ┌───────────────────────────────────────────────┐
│ ☰ Course Outline      │  │ 🚀 Overall Progress                      67%   │
│ 4 modules + final     │  │ [██████████████████░░░░░░░]                   │
│ assessment            │  └───────────────────────────────────────────────┘
│                       │  ┌───────────────────────────────────────────────┐
│ ▌1. Excel Essentials  │  │ 1. Excel Essentials                    ⏱ 5 min │
│    ⏱ 5 min            │  │ ───────────────────────────────────────────── │
│  2. Entering and ...  │  │   [ Start course / Continue course ]          │
│  3. Formatting ...    │  │   (or the SCORM player once launched)         │
│  4. Basic Excel ...   │  └───────────────────────────────────────────────┘
│ 🔒 Final Assessment   │
│    Pass ≥ 70%         │
└───────────────────────┘
```

### 1.1 Course Outline card (left) - **new, this was missing**

- Title `Course Outline` with a list icon; subtitle `{n} modules + final assessment`
  (omit `+ final assessment` when the course has no final quiz).
- One row per `course.modules`, sorted by `order`: `{order}. {title}` and `⏱ {duration} min` when `duration` is set.
- The **current module** row is highlighted (light blue/green background, left accent border). The current module is
  the one returned by `currentModuleIndex(modules, progress.lessonLocation)`.
- **No per-module status.** Per the product decision only overall progress is shown, so there are no ticks,
  circles or per-module percentages in the outline. Rows are orientation only.
- Clicking a row selects it: it becomes the highlighted module, the content card shows its title/duration, and the
  next Start/Continue launches that module (`launchCourse(courseId, { enrollmentId, moduleId })`).
- **Final Assessment** row at the bottom: lock icon + `Pass ≥ {course.passScore}%`.
  - Locked (greyed, not clickable) until the SCORM content is finished.
  - Unlocked once the enrolment status is `in_progress` and the SCORM part is complete; clicking opens the existing
    "Final assessment" tab (`QuizPanel`).
  - Hidden entirely when the course has no final assessment.
- Not in scope: the optional "Knowledge Check" rows from the screenshot (the LMS API has no per-module quiz).

### 1.2 Overall Progress card (right, top)

- Rocket icon + `Overall Progress`, the percentage on the right with a trophy icon, one green bar.
- Value is `progressPct` (live value from the last progress response, else `enrollment.progressPct`).
- This is the **only** progress indicator on the screen.

### 1.3 Content card (right, below progress)

- Header: `{order}. {module.title}` (green, large) and `⏱ {duration} min` on the right; divider below.
- **Before launch:** a single primary button.
  - `Start course` when the enrolment status is `enrolled`.
  - `Continue course` when the enrolment status is `in_progress`.
  - Helper text: "Your progress is saved automatically and the course resumes at your last position."
- **After launch:** the SCORM player iframe replaces the button (see section 3).
- The screenshot's `Next` button is for text modules and is **not** used: SCORM content has its own navigation.
- Expired and not completed: show the existing "This course has expired" result instead of the button.

---

## 2. Button label rule (applies everywhere)

The label depends only on the **enrolment status**, never on `progressPct`, saved bookmark or time spent.

| Enrolment status | Label |
|---|---|
| `enrolled` | `Start course` |
| `in_progress` | `Continue course` |
| `completed` | no launch button (certificate / feedback actions instead) |

- **Course player page:** status = latest `status` from `getProgress`, falling back to `enrollment.status`.
- **My Learning cards:** status = `item.status` from the My Learning list.
- Do **not** flip the label at launch time. It changes only when the backend sets `in_progress`
  (after the first save that reports a real lesson status), as it does today.
- Remove the `hasStarted(...)` heuristic.

---

## 3. SCORM player ("popup") size

- `.player-frame`: `width: 100%`, `height: 82vh`, `min-height: 600px` (was `70vh`).
- If the player is later moved into a modal: `width: min(1280px, 96vw)`, `height: 86vh`, close button top-right.
- The iframe, `sandbox` flags and `frame-ancestors` handling are unchanged.

---

## 4. Progress refresh - no polling

There must be **no `setInterval` / periodic fetch** of progress.

The SCORM player page (served from the API origin) posts to its parent window:
`{ source: 'kanvas-scorm', type: 'ready' | 'initialize' | 'update' | 'commit' | 'finish', ... }`.

Refresh rules for `GET /lms/enrollments/{id}/progress`:

| Trigger | Action |
|---|---|
| `finish` message | refresh once (after ~1.5 s so the player's save lands first) |
| `commit` message | refresh, **throttled to at most one request per 30 s** (trailing) |
| `update` message | ignore (fires on every `LMSSetValue`) |
| Learner returns to the tab (`visibilitychange`, visible) | refresh once |
| Learner closes / leaves the player | refresh once |
| "Refresh progress" button | refresh once |

Message validation (required): `ev.origin === new URL(playerUrl).origin`,
`ev.source === iframe.contentWindow`, and `data.source === 'kanvas-scorm'`.

On every refresh, update **both** the percentage and the status from the one response. If the status becomes
`completed`, refetch the enrolment so the certificate id appears.

Note: the current code already has no timer, but it fires one request per `commit` (courses such as Articulate Rise
commit very often). The 30 s throttle above is what removes that request storm.

---

## 5. Acceptance criteria

1. The outline card appears on the left with all modules, durations and the locked Final Assessment row; the current
   module is highlighted; no per-module ticks or percentages anywhere.
2. One overall progress bar with the percentage; value matches `enrollment.progressPct`.
3. A new enrolment (`enrolled`) shows `Start course`; once the status is `in_progress` both the player page and the
   My Learning card show `Continue course`.
4. The label does not change just because the course was launched.
5. The player area is visibly larger than before (>= 600 px tall, ~82 % of the viewport).
6. In the Network tab, with a course open for several minutes and no interaction, **zero** progress requests are made.
   During play, requests occur only on `finish`, throttled `commit`, tab return, leave, or the manual button.
7. `npx tsc --noEmit` and the existing tests pass.

## 6. Open questions

- Should clicking an outline module be allowed freely, or only the current/next one?
- Should the Final Assessment unlock on SCORM completion only, or also require every module to be `completed`?
- Is a real modal (overlay with close button) wanted for the player, or is the larger inline frame enough?
