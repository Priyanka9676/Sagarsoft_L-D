# Frontend structure

Each feature keeps its **API calls**, **behaviour (hooks)**, **validation** and **UI** in separate files. A screen
component only puts the pieces together.

```
src/
  api/
    http.ts            the axios instance + interceptors (token, 401 refresh, errors). Nothing imports it but client.ts.
    errors.ts          ApiError: the one error type every call throws (422 -> fieldErrors)
    client.ts          get / post / put / patch / del / getBlob: GET de-duplication, cache, AbortSignal
    <domain>.ts        the endpoints of one area (admin.ts, learning.ts, platform.ts ...): paths + typed functions
    types.ts           the API's types
  hooks/               reusable hooks for every feature
    useQuery.ts        load data (loading / error / refetch, aborts on unmount)
    useMutation.ts     save / delete / send (busy, success toast, 422 errors onto the form, error toast)
    useListSearch.ts   search box + filter over a loaded list
    useNotify.ts       toasts
  utils/
    formRules.ts       reusable form rules (required, maxLength, email ...), worded the same everywhere
    validation.ts      shared field rules (password, employee code ...)
  components/ui/       reusable display components (BrandModal, ListCard, Toolbar, State ...)
  features/<area>/<feature>/
    index.ts           the feature's one entry point (the route lazy-loads it)
    <Feature>Page.tsx  the screen: puts hooks and components together, no logic of its own
    hooks/             the feature's behaviour: what it loads, what saving does
    components/        the feature's UI pieces: display only, data in through props, clicks out through callbacks
    validation.ts      the form rules, and the limits (equal to the backend's)
    mappers.ts         form values <-> API data (trim, empty -> null ...)
    types.ts           the feature's own types (form values, filters)
```

## The request flow

```
component ──► feature hook ──► api/<domain>.ts ──► client.ts ──► http.ts (axios + interceptors) ──► backend
   ▲               │
   └── data, busy, errors (toasts / form field errors) ◄──────────────────────────────────────────┘
```

**Interceptors** (`api/http.ts`):

- **request**: adds `Authorization: Bearer <token>` to authenticated calls. The token lives in memory only.
- **response**: a 401 triggers one shared refresh (the HttpOnly refresh cookie), then the request is retried once;
  still 401 fires the `unauthorized` event (sign-out). A 403 fires `forbidden`. Any other error becomes an `ApiError`,
  with the backend's 422 details as `fieldErrors`. A network failure is an `ApiError` with status 0.
- With `VITE_USE_MOCK=true` the same instance answers from the mock data, so the interceptors behave the same.

One call bypasses axios on purpose: `sendKeepalive`, the video-position save sent while the player page closes. It
must start the request at once, and axios's interceptors run as promise steps the closing page does not wait for, so it
uses `fetch` with `keepalive` directly (same bearer token).

## Rules

1. **Components never call the API.** They get data and callbacks from a hook.
2. **Pages and hooks never import axios or `api/http.ts`.** They use the functions in `api/<domain>.ts`.
3. **No try/catch around a save.** `useMutation` handles busy, toasts and field errors; `run()` never throws.
4. **Validation lives in `validation.ts`**, built from `utils/formRules.ts`, with limits equal to the backend's
   (`app/lms/schemas`). The backend checks again; its 422 field errors appear on the form automatically.
5. **Turning form values into the API's body** (trimming, empty text -> null) happens in `mappers.ts`, which is plain
   functions and easy to test.
6. Anything a second feature needs moves up: a hook to `src/hooks`, a component to `src/components/ui`, a rule to
   `src/utils`.

## Example: Course Categories

`src/features/administration/course-categories/`, the template for converting other features:

| File | Job |
|---|---|
| `CourseCategoriesPage.tsx` | The screen: toolbar, table and dialog wired together. |
| `hooks/useCourseCategories.ts` | Loads the categories (`useQuery`), search and type filter (`useListSearch`). |
| `hooks/useCategoryForm.ts` | The form: starting values, and saving through `useMutation`. |
| `components/CategoryTable.tsx` | The table. Rows in, edit click out. |
| `components/CategoryModal.tsx` | The dialog's layout. Behaviour from `useCategoryForm`, rules from `validation.ts`. |
| `validation.ts` | `CATEGORY_LIMITS` (equal to the backend's) and `categoryRules`. |
| `mappers.ts` | `toFormValues`, `toCategoryInput`, `toCategoryStatus`. |
| `types.ts` | Form values, the filter list, the "editing" state. |

```tsx
// hook: the behaviour
export function useCategoryForm(category, onSaved) {
  const [form] = Form.useForm<CategoryFormValues>()
  useEffect(() => { form.setFieldsValue(toFormValues(category)) }, [category, form])
  const save = useMutation(
    (values: CategoryFormValues) => category ? updateCategory(category.id, ...) : createCategory(toCategoryInput(values)),
    { form, success: category ? 'Category saved.' : 'Category added.', onSuccess: onSaved },
  )
  return { form, isEdit: category !== null, busy: save.busy, submit: save.run }
}

// component: the layout only
<Form form={form} onFinish={submit}>
  <Form.Item name="name" label="Name" rules={categoryRules.name}><Input maxLength={CATEGORY_LIMITS.name} /></Form.Item>
```

## Converting another feature

Most screens under `src/features` still keep everything in one file. Convert one at a time:

1. Make the folder `features/<area>/<feature>/` with an `index.ts` that exports the page; point the route at it.
2. Move loading and saving into `hooks/` (`useQuery`, `useMutation`); remove the try/catch blocks.
3. Move the form rules and limits into `validation.ts`, the value conversions into `mappers.ts`.
4. Split the JSX into `components/` that take props and call callbacks.
5. Run `npm test`. Existing tests should pass unchanged when they test the screen through its API functions.
