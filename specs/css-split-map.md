# CSS split map

Which lines of which original stylesheet went into which file under `src/styles/`. The split moved rules without changing them; the files are imported in the original cascade order by `src/styles/index.css`.

**Line numbers refer to the four original files as they were immediately before the split** (the working copies at that moment, which already included the brand-colour changes, so they differ slightly from the last commit). They are kept here so an old line number can be traced to its new home.

| Original file | Lines at the time of the split |
|---|---|
| `antd-overrides.css` | 1734 |
| `PillUI.css` | 677 |
| `reports.css` | 390 |
| `dashboard.css` | 158 |

## By new file

### `base/` - Building blocks used everywhere in the app

| New file | Taken from (original file: lines) | What it holds |
|---|---|---|
| `tokens.css` | `antd-overrides.css`: 1-26 | Design tokens (:root) and page defaults. The brand colour variables are in brand-colors.css |
| `buttons.css` | `antd-overrides.css`: 27-40 | Buttons: the primary (brand colour) and default/danger button look, everywhere in the app |
| `cards.css` | `antd-overrides.css`: 41-47 | Cards (antd Card), everywhere in the app |
| `tables.css` | `antd-overrides.css`: 69-150 | Tables: the antd table look and pagination, everywhere in the app |
| `dropdowns.css` | `antd-overrides.css`: 151-227 | Dropdown panels: select lists, menus and popovers, everywhere in the app |
| `tooltips.css` | `antd-overrides.css`: 228-239, `antd-overrides.css`: 1589-1601 | Tooltips: the brand bubble, every antd Tooltip in the app |
| `brand-colors.css` | `antd-overrides.css`: 328-347 | Brand colour variables: every brand colour in the app. src/brand/brandTheme.ts sets them on <html> from the domain's brand; these are the defaults (Kanvas purple) |
| `forms.css` | `antd-overrides.css`: 986-1058 | Form fields: labels, required star, field style, dropdown arrow and icon sizes, everywhere in the app |
| `toasts.css` | `antd-overrides.css`: 1059-1065 | Toast messages (antd notifications), everywhere in the app |
| `typography.css` | `antd-overrides.css`: 1729-1733 | One typeface everywhere, including controls rendered outside the React tree |
| `tenant-table.css` | `PillUI.css`: 660-666 | Tables: the .tenant-table look (heading, cell and pill measures like the platform's Tenants table). Loaded after the report rules, which it overrides |

### `shell/` - The frame around every logged-in page

| New file | Taken from (original file: lines) | What it holds |
|---|---|---|
| `sidebar.css` | `antd-overrides.css`: 348-563, `antd-overrides.css`: 892-953, `antd-overrides.css`: 971-979, `antd-overrides.css`: 1612-1620, `PillUI.css`: 653-659 | App shell: the left sidebar (logo, nav links, collapse handle, mobile drawer, footer) |
| `topbar.css` | `antd-overrides.css`: 564-728, `antd-overrides.css`: 878-882, `antd-overrides.css`: 954-970, `antd-overrides.css`: 980-985, `antd-overrides.css`: 1621-1635 | App shell: the top bar and the main content column (title, company, bell, profile pill, menu button, page padding) |

### `modals/` - Popups and side panels

| New file | Taken from (original file: lines) | What it holds |
|---|---|---|
| `modal.css` | `antd-overrides.css`: 240-277 | Modals: the one look for every popup, always opened centred |
| `confirm-modal.css` | `antd-overrides.css`: 278-310, `antd-overrides.css`: 1715-1728, `antd-overrides.css`: 1734-1734 | Confirmation popups (ConfirmModal / confirmDialog / .kv-confirm) |
| `drawer.css` | `antd-overrides.css`: 311-327 | Drawer (batch details side panel): the same chrome as a modal, opens from the right |
| `popup-motion.css` | `antd-overrides.css`: 1129-1154 | Popup open / close motion, as in the admin app |
| `course-status-modal.css` | `antd-overrides.css`: 1155-1376 | Deactivate / Re-Activate course popup (CourseStatusModal) |
| `course-preview-modal.css` | `antd-overrides.css`: 1377-1552 | Course preview popup: a learner-style player with the outline on the left |
| `authoring-popups.css` | `antd-overrides.css`: 1553-1588, `antd-overrides.css`: 1602-1611, `antd-overrides.css`: 1656-1714 | Authoring popups (BrandModal, .brand-modal): the platform's popup form look - labels, fields, placeholders, close button |
| `change-password-modal.css` | `antd-overrides.css`: 1636-1655 | Change Password popup (src/layouts/ChangePasswordModal.tsx) |
| `score-report-modal.css` | `reports.css`: 297-385 | Score report popup (reports) |
| `certificate-preview-modal.css` | `reports.css`: 386-390 | Certificate preview popup (reports) |

### `screens/` - One file per page

| New file | Taken from (original file: lines) | What it holds |
|---|---|---|
| `login.css` | `antd-overrides.css`: 729-877, `antd-overrides.css`: 883-891 | Screen: Sign in (src/features/auth/LoginPage.tsx) |
| `training-feedback.css` | `antd-overrides.css`: 1066-1128, `PillUI.css`: 465-494, `PillUI.css`: 518-531 | Screen: Training Feedback (the learner's form) - card, branded header, drawn radios, answered rows |
| `reports.css` | `PillUI.css`: 67-142, `PillUI.css`: 671-677, `reports.css`: 1-296 | Screens: Reports - stat cards, filters, record listing, pager, report tables and the feedback report |
| `lms-content.css` | `PillUI.css`: 235-413, `PillUI.css`: 450-453 | Screen: LMS Content (course authoring) - tabs, course picker, drop areas, document frame |
| `my-learning.css` | `PillUI.css`: 414-449, `PillUI.css`: 454-464, `PillUI.css`: 607-616 | Screen: My Learning - the Courses tab grid and list, progress, learner actions, completed-course preview |
| `lms-admin.css` | `PillUI.css`: 495-517, `PillUI.css`: 617-652 | Screen: LMS Admin (batches, enrollments, approvals) - stat cards, list head, Create batch popup and the batch side panel |
| `course-player.css` | `PillUI.css`: 532-606 | Screen: Course player page - purple header, outline timeline, final assessment |
| `dashboard.css` | `dashboard.css`: 1-158 | Screen: Dashboard - "Quick access" cards and the pending-items card. Scoped to .lms-dashboard |

### `shared/` - Looks shared by several screens

| New file | Taken from (original file: lines) | What it holds |
|---|---|---|
| `filter-pills.css` | `antd-overrides.css`: 48-68, `PillUI.css`: 176-207 | Shared by list pages: the filter pills (segmented control) tray |
| `pill-list.css` | `PillUI.css`: 1-66, `PillUI.css`: 143-175, `PillUI.css`: 208-234 | Shared by list pages: the rounded "pill" card, search + filter toolbar, date range and calendar popup, list/grid toggle |
| `audit-list.css` | `PillUI.css`: 667-670 | Audit-list pages: compact toolbar controls (36px selects / pickers). Loaded after the LMS Admin rules, which it overrides |

`screens/brand-loading.css` is new: it styles the neutral first-visit loading screen (`src/brand/BrandLoading.tsx`) and comes from no original file.

## By original file

### `antd-overrides.css`

| Lines | New file |
|---|---|
| 1-26 | `base/tokens.css` |
| 27-40 | `base/buttons.css` |
| 41-47 | `base/cards.css` |
| 48-68 | `shared/filter-pills.css` |
| 69-150 | `base/tables.css` |
| 151-227 | `base/dropdowns.css` |
| 228-239 | `base/tooltips.css` |
| 240-277 | `modals/modal.css` |
| 278-310 | `modals/confirm-modal.css` |
| 311-327 | `modals/drawer.css` |
| 328-347 | `base/brand-colors.css` |
| 348-563 | `shell/sidebar.css` |
| 564-728 | `shell/topbar.css` |
| 729-877 | `screens/login.css` |
| 878-882 | `shell/topbar.css` |
| 883-891 | `screens/login.css` |
| 892-953 | `shell/sidebar.css` |
| 954-970 | `shell/topbar.css` |
| 971-979 | `shell/sidebar.css` |
| 980-985 | `shell/topbar.css` |
| 986-1058 | `base/forms.css` |
| 1059-1065 | `base/toasts.css` |
| 1066-1128 | `screens/training-feedback.css` |
| 1129-1154 | `modals/popup-motion.css` |
| 1155-1376 | `modals/course-status-modal.css` |
| 1377-1552 | `modals/course-preview-modal.css` |
| 1553-1588 | `modals/authoring-popups.css` |
| 1589-1601 | `base/tooltips.css` |
| 1602-1611 | `modals/authoring-popups.css` |
| 1612-1620 | `shell/sidebar.css` |
| 1621-1635 | `shell/topbar.css` |
| 1636-1655 | `modals/change-password-modal.css` |
| 1656-1714 | `modals/authoring-popups.css` |
| 1715-1728 | `modals/confirm-modal.css` |
| 1729-1733 | `base/typography.css` |
| 1734-1734 | `modals/confirm-modal.css` |

All 1734 lines are accounted for (every line range above, end to end, with no gaps).

### `PillUI.css`

| Lines | New file |
|---|---|
| 1-66 | `shared/pill-list.css` |
| 67-142 | `screens/reports.css` |
| 143-175 | `shared/pill-list.css` |
| 176-207 | `shared/filter-pills.css` |
| 208-234 | `shared/pill-list.css` |
| 235-413 | `screens/lms-content.css` |
| 414-449 | `screens/my-learning.css` |
| 450-453 | `screens/lms-content.css` |
| 454-464 | `screens/my-learning.css` |
| 465-494 | `screens/training-feedback.css` |
| 495-517 | `screens/lms-admin.css` |
| 518-531 | `screens/training-feedback.css` |
| 532-606 | `screens/course-player.css` |
| 607-616 | `screens/my-learning.css` |
| 617-652 | `screens/lms-admin.css` |
| 653-659 | `shell/sidebar.css` |
| 660-666 | `base/tenant-table.css` |
| 667-670 | `shared/audit-list.css` |
| 671-677 | `screens/reports.css` |

All 677 lines are accounted for (every line range above, end to end, with no gaps).

### `reports.css`

| Lines | New file |
|---|---|
| 1-296 | `screens/reports.css` |
| 297-385 | `modals/score-report-modal.css` |
| 386-390 | `modals/certificate-preview-modal.css` |

All 390 lines are accounted for (every line range above, end to end, with no gaps).

### `dashboard.css`

| Lines | New file |
|---|---|
| 1-158 | `screens/dashboard.css` |

All 158 lines are accounted for (every line range above, end to end, with no gaps).

## Kept as separate files on purpose

Merging these into the file of the same screen would move them earlier in the cascade and let an earlier, equally specific rule override them, so each stays at its original position in `index.css`:

- `base/tenant-table.css`: must load after the `.report-split .tenant-table` rules in `screens/reports.css`.
- `shared/audit-list.css`: must load after the `.admin-page .pill-toolbar` rules in `screens/lms-admin.css`.

