import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { renderApp } from "./renderApp";
import { ALL_PRIVILEGES, LEARNER_PRIVILEGES, server, url } from "./server";

beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
  // jsdom has no blob: URLs; a picked picture is only shown through one
  URL.createObjectURL = vi.fn(() => "blob:picked");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const SLOW = { timeout: 5000 }; // the admin page is lazy-loaded

/** The preview's --shell-primary: the colour the login page and workspace are drawn in. */
const previewPrimary = (container: HTMLElement) => (container.querySelector(".bp-root") as HTMLElement | null)?.style.getPropertyValue("--shell-primary");
/** The editor (Admin Panel > Branding > Edit Brand), opened straight from its address. */
const EDITOR = "/admin?tab=branding&brand=edit";

// the first test loads the lazy admin page cold, which can take a few seconds when several test files run at once
describe("Admin Panel > Branding", { timeout: 20000 }, () => {
  it("shows only the group of the brand's login page template, with the brand as a card (or a row)", async () => {
    const user = userEvent.setup();
    const { calls, restore, container } = await renderApp("/admin?tab=branding", ALL_PRIVILEGES);
    const classic = (await screen.findByText("Classic login page", {}, SLOW)).closest("section") as HTMLElement;
    expect(within(classic).getByText("1 brand")).toBeInTheDocument();
    expect(screen.queryByText("Bold login page")).not.toBeInTheDocument();
    expect(screen.queryByText("Glass login page")).not.toBeInTheDocument();
    // grid first
    expect(screen.getByRole("button", { name: "Grid View" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".course-grid-name")?.textContent).toBe("Acme LMS");
    expect(container.querySelector(".course-grid-code")?.textContent).toBe("Acme"); // the short name
    await user.click(screen.getByRole("button", { name: "List View" }));
    expect(within(classic).getByRole("button", { name: "Acme LMS" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path === "/lms/branding")).toHaveLength(0);
    restore();
  });

  it("Preview brand opens a popup; Edit Brand there opens the editor, with every section", async () => {
    const user = userEvent.setup();
    const { restore, container } = await renderApp("/admin?tab=branding", ALL_PRIVILEGES);
    await user.click(await screen.findByRole("button", { name: "Preview Brand" }, SLOW));
    const popup = await screen.findByRole("dialog");
    expect(within(popup).getByText(/Brand preview · Classic login page/)).toBeInTheDocument();
    expect(popup.querySelector(".bp-root")).not.toBeNull();
    await user.click(within(popup).getByRole("button", { name: /Edit Brand/ }));
    expect(await screen.findByText("General Information")).toBeInTheDocument();
    for (const title of ["Brand Assets", "Brand Colors", "Login Page Template", "Login Page Content"]) expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Support" })).toBeInTheDocument();
    expect(container.querySelector(".be-title")?.textContent).toBe("Acme LMS");
    expect(screen.getByPlaceholderText("e.g. Brand One")).toHaveValue("Acme");
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reset/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Save/ })).toBeDisabled();
    await waitFor(() => expect(previewPrimary(container)).toBe("#2563eb"));
    await user.click(screen.getByRole("button", { name: "Branding" }));
    expect(await screen.findByText("Classic login page")).toBeInTheDocument();
    restore();
  });

  it("shows a palette in the preview, and Reset brings the brand back: nothing is saved until Save", async () => {
    const user = userEvent.setup();
    const { calls, restore, container } = await renderApp(EDITOR, ALL_PRIVILEGES);
    await user.click(await screen.findByRole("button", { name: "Tech Green palette" }, SLOW));
    expect(screen.getByText("3 unsaved changes")).toBeInTheDocument();
    expect(previewPrimary(container)).toBe("#27ae60");
    await user.click(screen.getByRole("button", { name: /Reset/ }));
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    expect(previewPrimary(container)).toBe("#2563eb");
    // no request saves anything: only reads (and the sign-in refresh)
    expect(calls.filter((c) => c.method !== "GET" && !c.path.includes("/auth/"))).toHaveLength(0);
    restore();
  });

  it("shows a picked logo in the preview without uploading it before Save", async () => {
    const user = userEvent.setup();
    const { calls, restore, container } = await renderApp(EDITOR, ALL_PRIVILEGES);
    await screen.findByText("Brand Assets", {}, SLOW);
    const logoInput = container.querySelector('input[type="file"]') as HTMLInputElement; // the first picker is the logo's
    await user.upload(logoInput, new File([new Uint8Array([137, 80, 78, 71])], "new-logo.png", { type: "image/png" }));
    await screen.findByText("new-logo.png", {}, SLOW);
    expect(screen.getByText("1 unsaved change")).toBeInTheDocument();
    // nothing is sent anywhere but the sign-in refresh: the picture stays in the browser until Save
    expect(calls.filter((c) => c.method !== "GET" && !c.path.includes("/auth/"))).toHaveLength(0);
    restore();
  });

  it("Save sends the changed brand, then goes back to the list", async () => {
    const user = userEvent.setup();
    let body: Record<string, unknown> | undefined;
    server.use(
      http.get(url("/lms/brand"), () => HttpResponse.json(null)),
      http.put(url("/lms/brand"), async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...body, id: 1 });
      }),
    );
    const { restore } = await renderApp(EDITOR, ALL_PRIVILEGES);
    await user.click(await screen.findByRole("button", { name: "Tech Green palette" }, SLOW));
    await user.click(screen.getByRole("button", { name: /Save/ }));
    expect(await screen.findByText("Branding saved.", {}, SLOW)).toBeInTheDocument();
    expect(body).toMatchObject({ displayName: "Acme LMS", shortName: "Acme", primaryColor: "#27ae60" });
    expect(await screen.findByText("Classic login page")).toBeInTheDocument();
    restore();
  });

  it("refuses a logo that is not PNG, SVG or WebP", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { restore, container } = await renderApp(EDITOR, ALL_PRIVILEGES);
    await screen.findByText("Brand Assets", {}, SLOW);
    const logoInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(logoInput, new File(["x"], "logo.gif", { type: "image/gif" }));
    await screen.findByText("The logo must be a PNG, SVG or WebP image.", {}, SLOW);
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    restore();
  });

  it("has the Certificate tab right after Branding", async () => {
    const { restore } = await renderApp("/admin?tab=branding", ALL_PRIVILEGES);
    await screen.findByText("Classic login page", {}, SLOW);
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names.slice(names.indexOf("Branding"), names.indexOf("Branding") + 2)).toEqual(["Branding", "Certificate"]);
    restore();
  });

  it("shows no Branding tab without settings.manage", async () => {
    const { restore } = await renderApp("/admin", [...LEARNER_PRIVILEGES, "user.manage"]);
    await waitFor(() => expect(screen.queryByRole("tab", { name: "Branding" })).not.toBeInTheDocument());
    restore();
  });
});
