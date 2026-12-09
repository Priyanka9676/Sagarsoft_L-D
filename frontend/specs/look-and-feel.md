# LMS look and feel, menu order and API-path rules

Reference: the source LMS (`sagar_lms_source_20261006`, a Flask + Jinja + Bootstrap 5 app).
Scanned: `templates/layout.html`, `templates/layout_bare.html`, `templates/login*.html`, `templates/dashboard.html`,
`templates/lms/*`, `templates/reports/*`, `static/css/theme-green.css`, `static/css/auth.css`, `app.py`, `auth_core.py`.

This file is the contract for the frontend restyle. The product is called **LMS** (not "Kanvas"); the word
"Kanvas" must not appear anywhere in the code, assets, package metadata or UI.

> **Sagarsoft note:** the default brand is now the Sagarsoft logo's colours: navy `#1b2039` with lotus-orange buttons `#cc4a1c` (white text) and a soft peach secondary `#fdf0e7`, replacing the purple `#5c2d91` below,
> and the sidebar is filled with the brand's primary colour (Admin Panel > Branding). Each person can switch the workspace to a dark mode (top bar, Light / Dark / System; README "Light and dark mode");
> the sign-in page always stays light. Where this file and
> `src/brand/palette.ts` or `src/styles/shell/` differ, the code is right.

> **Restyle note:** colours, font, radii and shell below sections 1-2 follow the current brand-purple design. In the
> later sections (login, dashboard, reports, components) every mention of "green" / "brand green" now means the brand
> purple `#5c2d91` (`--brand-primary`), and the old green tints map to the purple tints in section 1. Layout, structure
> and behaviour in those sections are unchanged. Real success states (completed, passed) stay green `#16a34a`.

> **Cleaner-UI pass (2026-12-04):** the page canvas is a cool light grey (`--shell-page`, `#f4f5f8` by default) so white
> cards stand out on their own: cards are flat (1px border, 12px radius, a hairline `--card-elevation` shadow, no glow,
> no hover lift unless the card is a link). Primary buttons and the current pager page have no glow. Every page tab bar
> is an underline bar (the `line` variant only adds an icon). Table headers are 11.5px/600 uppercase in `--shell-text-600`
> on `--shell-tint-50`. Placeholders use `--shell-text-400` (antd `colorTextPlaceholder`). Top bar and sidebar logo block
> are 64px; page padding is 20px 24px. Backup of the earlier look: `backups/before-ui-refresh-frontend.zip` (backend repo).
>
> Popups (`styles/modals/modal.css`): 16px corners, white header and footer set off by hairlines, a soft deep shadow,
> the page behind dimmed and blurred 2px. A plain popup's title can be a `ModalTitle` (components/ui): an icon chip in a
> tone (the event colour, red for a cancel), the title and a quieter line under it. Segmented controls (antd and
> `.pill-filters`): a light neutral track with the chosen item as a white pill. The calendar header is two rows: Today,
> arrows and the period (time zone under it) | view and New Event; then the filters | the colour legend.

---

## 1. Design tokens

The visual language follows the internal admin frontend (brand purple, Inter, light shell). The single source of truth is
`src/styles/antdTheme.ts` (antd tokens), `src/styles/theme.scss` (Bootstrap Sass variables) and the `:root` variables
in `src/styles/base/tokens.css` and `src/styles/base/brand-colors.css` (the brand colours, see README.md "Styles").

| Token | Value | Use |
|---|---|---|
| `--brand-primary` | `#5c2d91` | primary buttons, links, active tab, avatar, card titles |
| `--brand-primary-d` | `#4a2375` | hover / pressed |
| `--shell-primary` | `#5c2d91` (or the brand's `primaryColor`) | solid fill (no gradients) for the active page and active nav item, links, headings; the hue of every `--shell-text-*` grey and `--shell-line-*` border |
| `--shell-accent` | the primary colour (or the brand's `accentColor`) | primary buttons (text `--shell-on-accent`, hover `--shell-accent-hover`) and the `--shell-tint-*` selected / hover backgrounds |
| body background | `#f7f6fc` | page canvas |
| card background | `#ffffff` | cards, topbar |
| `--card-border` | `#ede8f5` | card, topbar, sidebar borders |
| `--border-soft` | `#e8e5ef` | table rows, modal footer divider |
| input border | `#e2d9f0` (hover `#b79ae0`, focus `#5c2d91` + `0 0 0 3px rgba(92,45,145,.14)`) | inputs, selects |
| `--card-shadow` | `rgba(92,45,145,0.06)` | `0 2px 8px` on cards; hover lift `0 8px 20px rgba(92,45,145,.1)` |
| `--tb-title` / body text | `#1a1228` | titles, stat numbers, body text |
| secondary / muted / faint | `#7b6b94` / `#9b87b5` / `#a99bc0` | captions, subtitles, nav group labels |
| tints | `#faf9fc`, `#f6f2fc`, `#f1ebfa` | table header, hover, selected |
| status colours | success `#16a34a`, warning `#d97706`, danger `#dc2626`, info `#2563eb`, grey `#64748b` | soft pills, stat icons |

- Font: **Inter** (400-800), fallback `ui-sans-serif, system-ui, Segoe UI, sans-serif`. Base size 14px; table cells
  13-14px; captions 11-12px.
- Radius: inputs/buttons `10px`, cards/modals/dropdowns `14px`, section cards `16px`, confirm dialogs `20px`, pills `999px`.
- Control heights: form controls and buttons `40px`, small `32px`.
- Icons: `lucide-react` (table in section 3).

## 2. Application shell

```
+-----------+--------------------------------------------------------------+
| sidebar   | topbar (56px, full width): title / subtitle  [bell] [user]   |
| 224px     +--------------------------------------------------------------+
| light     | page content (padding 16px 20px, scrolls)                    |
|           |                                                              |
+-----------+--------------------------------------------------------------+
```

### Sidebar
- Fixed left, `224px` wide, full height, background `#fdfcfe` with a faint dot texture, right border
  `1px solid #ede8f5`, 3px brand crown line on top.
- **Brand block**: min-height `56px`, bottom divider `#ede8f5`, colour logo (the Branding logo, else `sagarsoft-logo.png`) `30px` high.
- **Nav** (scrolls, thin lilac scrollbar), padding `12px 10px`.
  - Group label (`nav-label`): `10px / 700`, uppercase, letter-spacing `.12em`, colour `#a99bc0`.
  - Link: height `42px`, radius `12px`, `14px / 500`, colour `#5b4d75`, icon column `18px`.
  - Hover: background `#f6f2fc`, text `#5c2d91`.
  - **Active**: background `#5c2d91` (solid brand colour), white text, glow `0 6px 16px rgba(92,45,145,.35)`.
  - The most specific matching link (longest path prefix) is the active one.
- **Footer**: `© 2026 LMS`, `11px`, `#8f82a8`, top divider.
- Below `860px` the sidebar collapses to `64px`: icons only, labels, group labels and footer hidden.

### Topbar
- Full width of the content column, `56px`, background `rgba(255,255,255,.92)`, bottom border
  `#ede8f5`, 3px brand crown line on top.
- Left: **title** `15px / 700 / #1a1228`, **subtitle** `12px / #9b87b5`.
- Right: notifications icon button (`36x36`, radius `10px`, bg `#faf8fd`, border `#e6ddf5`), then the **user pill**:
  border `#e6ddf5`, circular avatar `32px` (initial, bg `#5c2d91`, white bold), name `12px/600`, role `11px/#9b87b5`.
- User dropdown uses the shared dropdown panel (radius `14px`). Items: **Change Password**, **Sign out**.

### Popups
- Every antd `Modal` is opened with `centered`. Shared chrome (in `src/styles/modals/modal.css`): radius `14px`, header
  `16px 24px` with a `#ede8f5` divider, body `24px`, footer strip `#faf9fc` with a `#e8e5ef` top border, overlay
  `rgba(26,18,40,.45)`.
- `ConfirmModal` (class `lms-confirm`): width `480px`, radius `20px`, danger button `#d9374a`.
- The batch detail `Drawer` keeps its right-side placement and uses the same header/body spacing and overlay.

## 3. Menu bar - order and grouping

Source order (`layout.html`), with the visibility rule in brackets. Groups are separated by a `nav-label`.

| # | Group label | Item | Source icon | Visible to |
|---|---|---|---|---|
| 1 | _(none)_ | Dashboard | speedometer2 | everyone |
| 2 | Self-Service | My Learning | mortarboard | everyone |
| 3 | | HR Policies | file-earmark-check | everyone |
| 4 | | Helpdesk | life-preserver | everyone |
| 5 | | Feedback Forms | clipboard-check | everyone |
| 6 | Learning Management | LMS Admin | collection-play | admin, hr |
| 7 | | LMS Content | file-earmark-richtext | admin, hr |
| 8 | | Feedback Forms Admin | ui-checks-grid | admin |
| 9 | HR Policy | HR Policy Admin | folder-check | admin, hr, manager |
| 10 | Company | Org Chart | diagram-3 | admin |
| 11 | Reports | LMS Completion Report | clipboard-check | report access |
| 12 | | Group-wise Training Data | table | report access |
| 13 | | Category-wise Participation | bar-chart-steps | report access |
| 14 | | Training Feedback | clipboard-heart | report access |
| 15 | | Feedback Forms (report) | clipboard-data | admin |
| 16 | | HR Policy Dashboard | file-earmark-bar-graph | report access |
| 17 | | Helpdesk Dashboard | headset | report access |
| 18 | Administration | Admin Panel | sliders | admin |
| 19 | | Notification Templates | envelope-paper | admin |
| 20 | | Notification Log | list-check | admin |
| 21 | | Ticket Queue | inboxes | admin |
| 22 | | Audit Log | journal-text | report access |
| 23 | | Error Log | bug | report access |

### Menu implemented in this frontend

Only pages that exist in this app are listed; the order and group labels follow the source. Items are shown when the
user holds the privilege (privileges, not role names, still drive visibility).

| Group | Item | Route | Lucide icon |
|---|---|---|---|
| _(none)_ | Dashboard | `/` | `LayoutDashboard` |
| Self-Service | My Learning | `/my-learning` | `GraduationCap` |
| Learning Management | LMS Admin | `/lms-admin` | `LibraryBig` (collection-play) |
| | LMS Content | `/lms-content` | `FileText` |
| Reports | LMS Completion Report | `/reports/completion` | `ClipboardCheck` |
| | Group-wise Training Data | `/reports/group-training` | `Table2` |
| | Category-wise Participation | `/reports/category-participation` | `ChartNoAxesGantt` |
| | Training Feedback | `/reports/feedback` | `ClipboardList` |
| Administration | Admin Panel | `/admin` | `SlidersHorizontal` |
| | Roles & Privileges | `/admin/roles-privileges` | `ShieldCheck` |
| | Notification Templates | `/admin/notification-templates` | `MailOpen` |
| | Notification Log | `/admin/notification-log` | `ListChecks` |

Not in this app (no page/API yet): HR Policies, Feedback Forms, Feedback Forms Admin, HR Policy Admin, Org Chart, HR
Policy and Helpdesk dashboards, Audit Log, Error Log. They slot into the positions in the table above when added.

## 4. Sign-in page

Split screen, `min-height: 100vh`, two equal halves; below `860px` the left half is hidden.

- **Left**: same green gradient as the sidebar, padding `56px 64px`, a faint hexagon pattern overlay (opacity `.35`).
  Top: logo `225px` wide (the Branding logo, else `sagarsoft-logo-white.png`). Middle: headline `3rem/700/white` ("Redefining Learning") and a paragraph
  `1.05rem` at `rgba(255,255,255,.85)`. Bottom: translucent pill badge (`rgba(255,255,255,.14)`, border
  `rgba(255,255,255,.3)`, uppercase `0.8rem`, letter-spacing `.06em`).
- **Right**: white, content centred, max-width `380px`. Small logo (the Branding logo, else `sagarsoft-logo.png`, `48px` high), heading
  `1.2rem/800/#1a1a1a`, then a bordered card (`radius 14px`, border `#ccc`, shadow `0 6px 24px rgba(15,60,30,.10)`,
  padding `26px 24px`) with the form. Labels `0.85rem/600`. **Sign In** button: full width, padding `12px 14px`,
  radius `8px`, bg `#1b9c4a`, white `0.95rem/700`; hover dark teal gradient `#17322e -> #26584d`.
- Footer text `© 2026 LMS`, `0.75rem`, `#9aa39e`, pinned `16px` from the bottom.
- Fields: Employee code (placeholder "e.g.1234") and Password. No tenant field.

## 5. Page content patterns

- **Section title** (`section-title-mini`): `0.95rem/700`, brand green, margin `4px 0 12px`.
- **Cards**: white, border `1px solid #dcefe1`, radius `12px`, padding `18px`, shadow `0 2px 8px rgba(15,60,30,.06)`.
- **Quick-access tiles** (dashboard): card with a `44px` rounded-square icon chip (`rgba(31,138,60,.10)` bg, green
  icon), bold title `0.85rem/#0d3d24`, caption `0.85rem/#7fa08c`; six per row on desktop.
- **Stat tiles** (`stat-tile-v2`): card with number (`1.7rem/800/#0d3d24`, coloured for status), label
  (`0.85rem/#7fa08c`) on the left and a `40px` circular icon chip on the right. Grid of 6 columns (3 below `1100px`,
  2 below `620px`), gap `14px`. Icon chip tints: assigned grey, completed green, in-progress blue `#2563eb`, expired
  red `#b3261e`, hours violet `#7c3aed`, warn amber `#b45309`.
- **Banner** (My Learning): brand green background, white text, radius `12px`, padding `18px 22px`, title
  `1.2rem/700`, sub `0.85rem`.
- **Underline tabs**: container bottom border `#dcefe1`; tab padding `8px 2px 10px`, gap `22px`, text `0.9rem` in
  `#7fa08c`; active tab is brand green, bold, with a `2px` green bottom border.
- **Filter bar**: a card; labels `0.85rem`, controls small (`sm`); actions on the right: outline **Reset**, green
  **Filter**.
- **Tables** (`admin-table`): header bg `#f1f2f3`, black `0.85rem` header text, body `0.85rem`, even rows `#f5f6f7`.
- **List card header**: green title `0.95rem/700`, count in `#7fa08c`, action button right.
- **Course cards**: white card radius `12px`, media area on top (tinted `#eaf6ee` with a large green icon when no
  cover), category pill (coloured background, white text), title `0.95rem/700`, meta row `0.75rem`, progress bar `8px`
  (amber), full-width outline-green action button (`1.5px` green border, white bg, green text; filled on hover).
- **Buttons**: primary = solid brand green (`btn-brand`), hover `#145c28`; secondary = `outline-secondary`;
  outline-brand as above. Danger stays red.
- **Soft status pills**: `0.72rem/600`, radius `999px`, padding `3px 10px`; green / amber / red / grey / blue tints.
- **Pager**: `30x30` rounded buttons (`#eef8f0`), current page filled green.
- **Modals**: header with title `1.1rem/600` and close icon button, body scrolls, footer with Cancel (outline-secondary)
  and Confirm (danger or green). Always fit the viewport (`max-height: calc(100vh - 3.5rem)`).
- **Toasts**: top right, `380px`, left border `5px`, radius `10px`, circular icon, title + message, auto-dismiss in
  5 s. Success `#e6f4ea/#2e8b45`, error `#fbe9e9/#d0362c`, warning `#fdf6de/#e6ac00`, info `#e8edfb/#2f5fdb`.
- **Mandatory badge**: amber pill with a dot, uppercase `0.68rem`.

## 6. API path rules

- `.env` holds **only** `VITE_API_BASE_URL` (plus the `VITE_USE_MOCK` switch). No `VITE_ROUTE_*` variables.
- Every endpoint path is declared in the `src/api/*.ts` module that calls it (`authPaths` in `auth.ts`, `adminPaths`
  in `admin.ts`, `learningPaths` in `learning.ts`, `reportPaths` in `reports.ts`, `selfPaths` in `self.ts`) and is
  not repeated elsewhere. Pages never build URLs; they call functions from the api modules.
- `{param}` placeholders are filled with `buildPath()` from `src/api/client.ts` (URL-encoded).
- `src/api/paths.ts` only merges the per-module path objects for the mock transport and tests.
