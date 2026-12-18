import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ROUTES } from "../api/paths";
import { renderApp, settle } from "./renderApp";
import { ALL_PRIVILEGES, LEARNER_PRIVILEGES, server } from "./server";

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
// the Course Content page is a lazy chunk: compile it once up front so the route guard test waits on the page, not the build
beforeAll(async () => { await import("../features/learning-management/LmsContentPage"); }, 60000);
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const menuLink = (name: string) => screen.queryByRole("link", { name });

describe("menu visibility per privilege", () => {
  it("a learner sees Dashboard and My Learning only", async () => {
    const { restore } = await renderApp("/", LEARNER_PRIVILEGES);
    await screen.findByRole("link", { name: "My Learning" });
    expect(menuLink("Dashboard")).toBeInTheDocument();
    for (const hidden of [
      "Admin Panel",
      "Roles & Privileges",
      "Notification Settings",
      "Notification Log",
      "Learning Progress Report",
      "Location-Wise Training",
      "Category-Wise Participation",
      "Training Feedback",
      "Course Schedule",
      "Course Content",
    ]) {
      expect(menuLink(hidden), hidden).not.toBeInTheDocument();
    }
    restore();
  });

  it("an administrator sees every menu item", async () => {
    const { restore } = await renderApp("/", ALL_PRIVILEGES);
    await screen.findByRole("link", { name: "Roles & Privileges" });
    for (const shown of [
      "Dashboard",
      "Admin Panel",
      "Notification Settings",
      "Notification Log",
      "Learning Progress Report",
      "Location-Wise Training",
      "Category-Wise Participation",
      "Training Feedback",
      "Course Schedule",
      "Course Content",
      "Announcements",
      "My Learning",
    ]) {
      expect(menuLink(shown), shown).toBeInTheDocument();
    }
    restore();
  });

  it("shows only the items whose single privilege is held", async () => {
    const { restore } = await renderApp("/", ["dashboard.view", "role.manage"]);
    await screen.findByRole("link", { name: "Roles & Privileges" });
    expect(menuLink("Admin Panel")).not.toBeInTheDocument();
    expect(menuLink("My Learning")).not.toBeInTheDocument();
    restore();
  });
});

describe("route guard", () => {
  it("sends a user without the privilege to the friendly 403 page and fetches nothing for it", async () => {
    const { calls, restore } = await renderApp(
      "/admin/roles-privileges",
      LEARNER_PRIVILEGES,
    );
    expect(
      await screen.findByText("You do not have access to this page"),
    ).toBeInTheDocument();
    await settle(200);
    expect(
      calls.some(
        (c) => c.path === ROUTES.ROLES || c.path === ROUTES.PRIVILEGES,
      ),
    ).toBe(false);
    restore();
  });

  it("lets a user with the privilege in", async () => {
    const { restore } = await renderApp("/lms-content", ["content.view"]);
    await waitFor(() =>
      expect(
        screen.queryByText("You do not have access to this page"),
      ).not.toBeInTheDocument(),
    );
    expect(await screen.findByText("Active Courses", {}, { timeout: 8000 })).toBeInTheDocument(); // the Course Content page (a lazy chunk), not the 403
    restore();
  }, 20000);
});

describe("launch splash", () => {
  const splash = () => screen.queryByRole("status", { name: "Preparing your workspace…" });

  it("stays for its time when a signed-in user opens the app, then the workspace shows", async () => {
    const until = performance.now() + 2500;
    const { calls, restore } = await renderApp("/", ALL_PRIVILEGES, { splashMs: until });
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.AUTH_ME)).toBe(true));
    await settle(400); // the session is back well before the splash is due to go
    expect(performance.now()).toBeLessThan(until);
    expect(splash()).toBeInTheDocument();
    expect(menuLink("Admin Panel")).not.toBeInTheDocument();
    await screen.findByRole("link", { name: "Admin Panel" }, { timeout: 8000 });
    expect(performance.now()).toBeGreaterThanOrEqual(until - 20);
    expect(splash()).not.toBeInTheDocument();
    restore();
  }, 20000);

  it("does not hold a visitor who has to sign in", async () => {
    const until = performance.now() + 60000;
    const { restore } = await renderApp("/", ALL_PRIVILEGES, { authenticated: false, splashMs: until });
    expect(await screen.findByLabelText("Password", {}, { timeout: 8000 })).toBeInTheDocument();
    expect(splash()).not.toBeInTheDocument();
    restore();
  }, 20000);
});

describe("login", () => {
  it("redirects an unauthenticated visitor to the login form without a tenant field", async () => {
    const { restore } = await renderApp("/my-learning", LEARNER_PRIVILEGES, {
      authenticated: false,
    });
    expect(screen.queryByLabelText("Tenant code")).not.toBeInTheDocument();
    expect(
      await screen.findByLabelText("Employee ID or Email", {}, { timeout: 8000 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    restore();
  });

  it("goes on to the page an e-mail linked to after signing in", async () => {
    const { restore } = await renderApp("/my-learning?ref=email", ALL_PRIVILEGES, {
      authenticated: false,
    });
    await userEvent.type(await screen.findByLabelText("Employee ID or Email"), "admin");
    await userEvent.type(screen.getByLabelText("Password"), "secret");
    await userEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByRole("heading", { name: /My Learning/ }, { timeout: 15000 })).toBeInTheDocument();
    restore();
  }, 30000);

  it("signs in with employee ID or email and password and lands on the dashboard", async () => {
    const { restore, calls } = await renderApp("/my-learning", ALL_PRIVILEGES, {
      authenticated: false,
    });
    await userEvent.type(
      await screen.findByLabelText("Employee ID or Email"),
      "admin",
    );
    await userEvent.type(screen.getByLabelText("Password"), "secret");
    await userEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await screen.findByRole("status", { name: "Preparing your workspace…" }); // the launch splash comes first
    await screen.findByText("Quick Access", {}, { timeout: 5000 });
    await screen.findByRole("link", { name: "Admin Panel" });
    expect(
      calls.filter((c) => c.path === ROUTES.AUTH_LOGIN && c.method === "POST"),
    ).toHaveLength(1);
    restore();
  }, 20000);
});
