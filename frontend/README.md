# SagarSoft L&D Frontend (KANVAS Tenant LMS)

The web front end of the KANVAS tenant LMS, built with React 19, TypeScript, Vite, Ant Design and Bootstrap.

## Getting started

### 1. Prerequisites

- **Node.js 22.12 or newer** (20.19+ also works). `.nvmrc` pins 22.12.0, so with nvm run `nvm use`.
- **npm**, which comes with Node.
- **Git**.
- The **backend API** running somewhere you can reach, unless you use mock mode (see step 3).

Check your versions:

```bash
node -v
npm -v
```

### 2. Install

```bash
git clone https://github.com/Priyanka9676/SagarSoft_l-d_Frontend.git
cd SagarSoft_l-d_Frontend
npm install
```

### 3. Configure the environment

Copy the example file to `.env` (this file is gitignored; never commit it):

```bash
# macOS / Linux / Git Bash
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

| Variable | Default | What it does |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000` | Base URL of the backend API. Change it to point at your backend. |
| `VITE_USE_MOCK` | `false` | Set to `true` to serve fake, contract-shaped data from the browser. Use it to explore the UI with no backend. |

Vite reads these when it starts, so restart the dev server after changing `.env`.

### 4. Run the app

```bash
npm run dev
```

Open **http://localhost:5174**. The port is fixed: if 5174 is busy the server stops with an error instead of picking another port, so free that port first.

### 5. Other commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server with hot reload. |
| `npm run build` | Type-check (`tsc -b`) and build the production bundle into `dist/`. |
| `npm run preview` | Serve the built `dist/` locally to check the production build. |
| `npm test` | Run the test suite once (Vitest). |
| `npm run test:watch` | Run the tests in watch mode. |
| `npm run lint` | Lint the code (oxlint). |

CI runs lint, the tests and a production build on every pull request.

### 6. Run with Docker (optional)

The `Dockerfile` builds the app and serves it with nginx. The API address is baked in at build time:

```bash
docker build -t lms-frontend --build-arg VITE_API_BASE_URL=https://your-api.example.com .
docker run -p 8080:8080 lms-frontend
```

Open **http://localhost:8080**. A health check is available at `/healthz`.

### Troubleshooting

- **"Port 5174 is already in use"**: stop whatever is using it, then run `npm run dev` again.
- **Blank page or failed requests**: check that `VITE_API_BASE_URL` in `.env` points at a running backend, or set `VITE_USE_MOCK=true`. Restart `npm run dev` afterwards.
- **Install or build errors about the Node version**: run `node -v` and upgrade to 22.12 or newer.
- **Styling looks wrong after editing CSS**: the order of the files in `src/styles/index.css` matters (see [Styles](#styles)).

## Project layout

```
src/
  api/        API calls (axios) and the in-browser mock
  auth/       Sign-in and session handling
  brand/      Per-domain branding (colours, logo, name) and light/dark mode
  components/ Shared UI components
  features/   One folder per feature (courses, batches, reports, ...)
  hooks/      Shared React hooks
  layouts/    App shell: sidebar, top bar, menus
  styles/     All app CSS (see Styles below)
  test/       Test setup and shared test helpers
docs/         Architecture notes
specs/        Feature and design specs
deploy/       nginx config used by the Docker image
```

## Code structure

How a feature is split into API calls (axios + interceptors), hooks, validation and UI, with Course Categories as the
worked example: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Styles

App CSS lives in `src/styles/`, split so that the file name says which screen a rule belongs to. `src/main.tsx` imports `theme.scss` (Bootstrap Sass) and then **one** file, `src/styles/index.css`, which `@import`s every other stylesheet.

**Order matters.** Later files override earlier ones when two rules are equally specific, so `index.css` lists the files in a fixed order. Do not reorder or merge files without checking that the result looks the same.

| Folder | What it holds |
|---|---|
| `base/` | Building blocks used everywhere in the app (buttons, tables, form fields, tooltips...) and the brand colour variables. |
| `shell/` | The frame around every logged-in page: the left sidebar and the top bar. |
| `modals/` | Popups and side panels, one file per popup. |
| `screens/` | One file per page (login, dashboard, My Learning, reports...), named after the screen. |
| `shared/` | Looks used by several screens (the list-page card and toolbar, the filter pills). |

### Light and dark mode

Each person picks **Light**, **Dark** or **System** from the sun / moon button in the top bar (`src/layouts/ThemeMenu.tsx`); the choice is kept in the browser (`kanvas.colorMode`) and starts as Light. Dark mode is for the workspace only: the sign-in page always shows the brand as designed. `src/brand/colorMode.tsx` sets `data-theme="light|dark"` on `<html>`, and everything follows from that:

- **Brand colours** (`--shell-*`): `src/brand/palette.ts` works out a light and a dark palette from the brand's two colours. In dark mode `--shell-primary` is a light shade of the brand (ink on a dark card); the sidebar, tooltips and branded headers use `--shell-side`, the brand colour itself in both modes. Cards, the top bar and fields are `--shell-surface`, popups `--shell-raised`; never write `#fff` for a surface.
- **Fixed colours** (status greens, reds, ambers, greys): write `var(--tone-<hex>)`, not the hex. `base/tones.css` gives each its own colour in light mode and a dark one from `darkTone()` (`src/brand/tones.ts`); `src/test/tones.test.ts` lists any tone that is missing or out of date.
- **Shadows** made of the text colour use `var(--shell-shade)` (black in dark mode).
- **Paper**: certificates, authored course content, document previews and the Branding preview carry the class `light-scope` and stay light in dark mode.
- **antd** components take the dark algorithm (`src/styles/antdTheme.ts`, `contentTheme.ts`); Bootstrap's own classes follow `data-bs-theme`.

### Files

**`base/`**

- `brand-colors.css`: Brand colour variables: every brand colour in the app. src/brand/brandTheme.ts sets them on <html> from the domain's brand; these are the defaults (Sagarsoft navy and lotus orange), in light and dark mode
- `buttons.css`: Buttons: the primary (brand colour) and default/danger button look, everywhere in the app
- `cards.css`: Cards (antd Card), everywhere in the app
- `dropdowns.css`: Dropdown panels: select lists, menus and popovers, everywhere in the app
- `forms.css`: Form fields: labels, required star, field style, dropdown arrow and icon sizes, everywhere in the app
- `tables.css`: Tables: the antd table look and pagination, everywhere in the app
- `tenant-table.css`: Tables: the .tenant-table look (heading, cell and pill measures like the platform's Tenants table). Loaded after the report rules, which it overrides
- `toasts.css`: Toast messages (antd notifications), everywhere in the app
- `tones.css`: Fixed colours (status, chart and event colours, greys) as `--tone-<hex>` variables, with their dark-mode values
- `tokens.css`: Design tokens (:root), page defaults, the dark-mode basics (colour scheme, Bootstrap greys) and the light-scope paper. The brand colour variables are in brand-colors.css
- `tooltips.css`: Tooltips: the brand bubble, every antd Tooltip in the app
- `typography.css`: One typeface everywhere, including controls rendered outside the React tree

**`shell/`**

- `sidebar.css`: App shell: the left sidebar (logo, nav links, icon-only rail, mobile drawer, footer)
- `topbar.css`: App shell: the top bar and the main content column (sidebar button, title, company, bell, profile pill, page padding)

**`modals/`**

- `authoring-popups.css`: Authoring popups (BrandModal, .brand-modal): the platform's popup form look - labels, fields, placeholders, close button
- `certificate-preview-modal.css`: Certificate preview popup (reports)
- `change-password-modal.css`: Change Password popup (src/layouts/ChangePasswordModal.tsx)
- `confirm-modal.css`: Confirmation popups (ConfirmModal / confirmDialog / .kv-confirm)
- `course-preview-modal.css`: Course preview popup: a learner-style player with the outline on the left
- `course-status-modal.css`: Deactivate / Re-Activate course popup (CourseStatusModal)
- `drawer.css`: Drawer (batch details side panel): the same chrome as a modal, opens from the right
- `modal.css`: Modals: the one look for every popup, always opened centred
- `popup-motion.css`: Popup open / close motion, as in the admin app
- `score-report-modal.css`: Score report popup (reports)

**`screens/`**

- `brand-loading.css`: Screen: the neutral first-visit loading screen (src/brand/BrandLoading.tsx), shown until the brand lookup answers
- `course-player.css`: Screen: Course player page - purple header, outline timeline, final assessment
- `dashboard.css`: Screen: Dashboard - "Quick access" cards and the pending-items card. Scoped to .lms-dashboard
- `lms-admin.css`: Screen: LMS Admin (batches, enrollments, approvals) - stat cards, list head, Create batch popup and the batch side panel
- `lms-content.css`: Screen: LMS Content (course authoring) - tabs, course picker, drop areas, document frame
- `login.css`: Screen: Sign in (src/features/auth/LoginPage.tsx)
- `my-learning.css`: Screen: My Learning - the Courses tab grid and list, progress, learner actions, completed-course preview
- `reports.css`: Screens: Reports - stat cards, filters, record listing, pager, report tables and the feedback report
- `training-feedback.css`: Screen: Training Feedback (the learner's form) - card, branded header, drawn radios, answered rows

**`shared/`**

- `audit-list.css`: Audit-list pages: compact toolbar controls (36px selects / pickers). Loaded after the LMS Admin rules, which it overrides
- `filter-pills.css`: Shared by list pages: the filter pills (segmented control) tray
- `pill-list.css`: Shared by list pages: the rounded "pill" card, search + filter toolbar, date range and calendar popup, list/grid toggle

### Where do I find the CSS for ...

- a whole page (login, dashboard, My Learning, Training Feedback, course player, LMS Content, LMS Admin, reports): `screens/<page>.css`
- the sidebar or the top bar: `shell/`
- a popup or side panel: `modals/<popup>.css`
- a button, table, dropdown, form field or tooltip that looks the same everywhere: `base/`
- a look shared by several list pages (rounded card, search and filter toolbar, filter pills): `shared/`

### Adding CSS

1. Put the rules in the file for that screen, or create `screens/<page>.css` (or the matching folder) with a one-line comment at the top saying which screen it serves.
2. For a new file, add one `@import` line to `src/styles/index.css`, after any file whose rules it needs to override.

### Not in this folder

- `theme.scss` (Bootstrap Sass variables, the Bootstrap import, and the course player / LMS content / LMS admin styles) and `antdTheme.ts` (antd tokens) stay in `src/styles/`.
- Component-local CSS stays next to its component: `SplashScreen.css`, `TenantLoader.css`, `RichTextEditor.css`, `RolesPrivilegesPage.css`, `contentPage.css`.

### Which old line went where

The four stylesheets this folder used to hold (`antd-overrides.css`, `PillUI.css`, `reports.css`, `dashboard.css`) were split by line range; [`specs/css-split-map.md`](specs/css-split-map.md) lists which lines of which file went into which new file.

### Brand colours

Every screen takes its colours from the domain's brand (`GET /api/brands/by-host`), from two of its fields:

- `primaryColor`: the brand's main colour (normally a dark one): menu, links, headings, the active page, tooltips, and the tint of every text grey and border line.
- `accentColor` (optional): primary buttons and the tints behind selected and hovered items. Without it, buttons use the primary colour.

`src/brand/palette.ts` works out every colour from those two (`brandPalette()`): text greys and border lines in the primary's hue, tints of the accent, and readable text on each fill. `src/brand/brandTheme.ts` sets them on `<html>` as `--shell-*` variables, which every stylesheet reads, and `BrandProvider` gives antd the same colours (`styles/antdTheme.ts`; the LMS Content look uses `useContentTheme()`). `base/brand-colors.css` holds the defaults, Sagarsoft navy `#1b2039` with lavender accent `#eae6ff` and violet secondary `#6f5cff`; a test keeps them equal to `DEFAULT_PALETTE`. For example, primary `#231f20` with accent `#ffc222` gives a black-and-yellow look: yellow buttons with black text, a black active menu item with yellow text, pale-yellow selections and grey text.

Brand surfaces are one solid colour, never a gradient. The brand's `secondaryColor` is still set as `--shell-secondary` but no rule reads it. If the domain is not an active brand (`isUserDomainActive: false`) the defaults stay. The brand's images (logo, icon, login picture) come back from the same call as file names; the page shows each with `GET /api/brands/{brandId}?image=<file name>` (public, no auth; `brandImagePath()` in `src/api/brand.ts`). Write new colours as `var(--shell-...)` (see the list at the top of `base/brand-colors.css`), not as purple hex values. The exceptions are the certificate (it keeps its template's colours) and the editor's colour swatches and file cards, which are saved into course content.

### Brand name, logo and sign-in text

The same brand record also supplies the domain's name and pictures. Any field left empty keeps the Sagarsoft default:

| Brand field | Where it shows |
|---|---|
| `tenantName` (the tenant's own name, not a brand field) | browser tab title; the `displayName` is used when it is empty |
| `displayName` | the line under the sidebar logo |
| `shortName` | first letter in the collapsed sidebar (when there is no `faviconUrl`) |
| `logoUrl` | sidebar logo; on the splash and sign-in panel, on a white plate (the panel is the brand colour) |
| `faviconUrl` | browser tab icon, the collapsed sidebar's mark |
| `loginHeadline`, `loginTagline` | sign-in headline and paragraph |
| `loginFeaturePoints` | list under the paragraph (plain strings, or `{ title, text }`) |
| `loginHeroImageUrl` | picture above the sign-in headline |
| `supportEmail` | "Need help signing in? Contact ..." under the sign-in form |

`src/brand/brandIdentity.ts` sets the tab title and icon and remembers the name, logo and icon (`kanvas.brandIdentity`, next to the colours in `kanvas.brandColors`). Components read them with `useBrandIdentity()`, and the sign-in page reads its text from `useBrand()`. On a repeat visit, the launch splash in `index.html` already opens in the remembered colour, logo, title and icon. Image addresses must be an `http(s)` URL or a path on the API host. "Powered by KANVAS" and "© 2026 KANVAS" stay, because they credit the platform.
