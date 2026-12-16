import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { brandPaths } from "../api/brand";
import { ROUTES } from "../api/paths";
import { env } from "../config/env";
import { mockTransport } from "../api/mock";

export const url = (path: string) => `${env.apiBaseUrl}${path}`;

export const ALL_PRIVILEGES = [
  "dashboard.view",
  "user.manage",
  "role.manage",
  "settings.manage",
  "course_category.manage",
  "audit_log.view",
  "course.approve",
  "report.organization.view",
  "notification_template.manage",
  "notification_log.view",
  "announcement.manage",
  "calendar.manage",
  "report.completion.view",
  "report.group_training.view",
  "report.category.view",
  "report.feedback.view",
  "report.employee_history.view",
  "report.export",
  "report.reminder.send",
  "batch.manage",
  "batch.approve",
  "enrollment.manage",
  "content.view",
  "learning.view",
  "training_history.view",
  "calendar.view",
  "course_catalog.view",
  "enrollment.request",
  "enrollment.request.approve",
  "learning.launch",
  "progress.write_own",
  "certificate.view_own",
  "feedback.submit",
];
export const LEARNER_PRIVILEGES = [
  "dashboard.view",
  "learning.view",
  "training_history.view",
  "calendar.view",
  "course_catalog.view",
  "enrollment.request",
  "learning.launch",
  "progress.write_own",
  "certificate.view_own",
  "feedback.submit",
];

export const session = {
  privileges: ALL_PRIVILEGES,
  refreshOk: true,
  refreshCalls: 0,
};

export const me = () => ({
  id: 1,
  employeeCode: "E1",
  name: "Test User",
  role: "admin",
  tenant: { id: 1, code: "acme", name: "Acme" },
  privileges: session.privileges,
});

/** Auth endpoints are explicit; every other endpoint is answered by the contract-shaped mock layer. */
export const server = setupServer(
  http.post(url(ROUTES.AUTH_REFRESH), () => {
    session.refreshCalls += 1;
    return session.refreshOk
      ? HttpResponse.json({
          accessToken: "tok-" + session.refreshCalls,
          expiresIn: 900,
        })
      : HttpResponse.json({ detail: "no session" }, { status: 401 });
  }),
  http.get(url(ROUTES.AUTH_ME), () => HttpResponse.json(me())),
  // The shell and the login page both ask which brand the domain belongs to; tests that care override this.
  http.get(url(brandPaths.BRAND_BY_HOST), ({ request }) =>
    HttpResponse.json({
      host: new URL(request.url).searchParams.get("host"),
      displayName: "Acme LMS",
      shortName: "Acme",
      primaryColor: "#2563EB",
      secondaryColor: "#1E40AF",
    }),
  ),
  http.all(/.*\/lms\/.*/, async ({ request }) => {
    const u = new URL(request.url);
    let body: unknown;
    let form: FormData | undefined;
    if (request.method !== "GET") {
      if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
        form = await request.formData();
      } else {
        try {
          body = await request.json();
        } catch {
          body = undefined;
        }
      }
    }
    const r = await mockTransport({
      method: request.method,
      path: u.pathname,
      query: Object.fromEntries(u.searchParams),
      body,
      form,
    });
    if (r.blob)
      return new HttpResponse(await r.blob.text(), {
        status: r.status,
        headers: { "Content-Disposition": 'attachment; filename="export.csv"' },
      });
    return r.status === 204
      ? new HttpResponse(null, { status: 204 })
      : HttpResponse.json(r.data as object, { status: r.status });
  }),
);

/** Log the mock layer in once so it answers instead of returning 401. */
export async function primeMock() {
  await mockTransport({
    method: "POST",
    path: ROUTES.AUTH_LOGIN,
    body: { identifier: "admin", password: "x" },
  });
}
