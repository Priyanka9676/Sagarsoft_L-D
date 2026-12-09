import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./renderApp";
import { ALL_PRIVILEGES, LEARNER_PRIVILEGES, server } from "./server";

// The background removal draws the photo on a canvas (jsdom has none): here it hands the file straight back.
vi.mock("../features/administration/certificate/signatureImage", () => ({ removeSignatureBackground: async (f: File) => f }));

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const SLOW = { timeout: 5000 }; // the admin page is lazy-loaded
const SAVED = { timeout: 15000 }; // creating a template, then opening it (slow when several test files run at once)
const PNG = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "sign.png", { type: "image/png" });

/** The template list's row for a template (its expandable row, with the row's buttons). */
const row = async (name: string) => (await screen.findByRole("button", { name }, SLOW)).closest(".course-row-wrap") as HTMLElement;

/** Fill in a new template (name, one signature) in the open editor. */
async function fillNew(user: ReturnType<typeof userEvent.setup>, container: HTMLElement, name: string) {
  await user.type(screen.getByPlaceholderText("e.g. Leadership Program Certificate"), name);
  await user.click(screen.getByRole("switch", { name: "Show signature 2" })); // both start on: this turns the second off
  const sign = container.querySelector(".ce-sign.is-on input[type=file]") as HTMLInputElement;
  await user.upload(sign, PNG());
  await waitFor(() => expect(container.querySelector(".ce-sign.is-on img")).not.toBeNull());
  await user.type(screen.getByPlaceholderText("e.g. Asha Rao"), "Kavya Nair");
}

// the first test loads the lazy admin page cold, which can take a few seconds when several test files run at once
describe("Admin Panel > Certificate", { timeout: 60000 }, () => {
  it("lists only the templates made in this LMS, grouped by design as on Kanvas's Certificates page", async () => {
    const { restore } = await renderApp("/admin?tab=certificate", ALL_PRIVILEGES);
    const compliance = await row("Compliance Training");
    expect(within(compliance).getByText("1 Course")).toBeInTheDocument(); // the course names are in its tooltip
    expect(within(compliance).getByRole("button", { name: "Edit template Compliance Training" })).toBeInTheDocument();
    expect(within(compliance).getByRole("button", { name: "Deactivate Compliance Training" })).toBeInTheDocument();
    expect(within(compliance).getByRole("button", { name: "Preview Compliance Training" })).toBeInTheDocument();
    // a group per design: the first is open, the others closed until clicked
    expect(screen.getByText("Classic Design")).toBeInTheDocument();
    expect(screen.getByText("Elegant Design")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leadership Excellence" })).not.toBeInTheDocument();
    // nothing from Kanvas: no Kanvas template, no copying one
    expect(screen.queryByText("Kanvas Excellence Award")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Make a copy/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /New Certificate Template/ })).toBeInTheDocument();
    restore();
  });

  it("shows the templates as cards in the grid view, and previews one", async () => {
    const user = userEvent.setup({ delay: null });
    const { restore } = await renderApp("/admin?tab=certificate", ALL_PRIVILEGES);
    await row("Compliance Training");
    await user.click(screen.getByRole("button", { name: "Grid View" }));
    expect(await screen.findByTestId("certificate-card")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Preview Compliance Training" }));
    const popup = await screen.findByRole("dialog");
    expect(within(popup).getByText(/Classic design · used by Fire Safety/)).toBeInTheDocument();
    await user.click(within(popup).getByRole("button", { name: /Edit Template/ }));
    expect(await screen.findByRole("heading", { name: "Compliance Training" }, SLOW)).toBeInTheDocument();
    restore();
  });

  it("creates a template of the tenant's own, then opens it to edit", async () => {
    const user = userEvent.setup({ delay: null });
    const { calls, restore, container } = await renderApp("/admin?tab=certificate", ALL_PRIVILEGES);
    await user.click(await screen.findByRole("button", { name: /New Certificate Template/ }, SLOW));
    expect(await screen.findByText("New Template")).toBeInTheDocument();
    expect(screen.getByText(/Required to create:/)).toBeInTheDocument();

    // the name is checked against the tenant's other templates as it is typed
    await user.type(screen.getByPlaceholderText("e.g. Leadership Program Certificate"), "Compliance Training");
    await user.click(screen.getByRole("button", { name: "Create Template" }));
    expect(await screen.findByText("Another template already has this name")).toBeInTheDocument();
    // the signature image is optional; each signature that is on needs a name
    expect(screen.getByText("Enter the signatory name")).toBeInTheDocument();
    expect(screen.getByText("Enter the signatory name, or turn this signature off")).toBeInTheDocument();
    await user.clear(screen.getByPlaceholderText("e.g. Leadership Program Certificate"));

    await fillNew(user, container, "Safety Award");
    await user.click(screen.getByRole("button", { name: "Create Template" }));
    expect(await screen.findByText("Template Created")).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST" && c.path === "/lms/certificate-templates");
    expect(post).toBeTruthy();

    // now the saved template: its name can be changed (courses follow it by id), and it shows on the list
    expect(await screen.findByRole("heading", { name: "Safety Award" }, SAVED)).toBeInTheDocument();
    expect(screen.queryByText(/cannot be changed after creation/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("e.g. Leadership Program Certificate")).toBeEnabled();
    expect(screen.getByText("All Changes Saved")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Certificate Templates/ }));
    expect(await row("Safety Award")).toBeInTheDocument();
    restore();
  });

  it("refuses a name a Kanvas template has (the server checks every name)", async () => {
    const user = userEvent.setup({ delay: null });
    const { restore, container } = await renderApp("/admin?tab=certificate&template=new", ALL_PRIVILEGES);
    await screen.findByText("New Template", {}, SLOW);
    await fillNew(user, container, "Kanvas Excellence Award");
    await user.click(screen.getByRole("button", { name: "Create Template" }));
    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
    expect(screen.getByText("New Template")).toBeInTheDocument();
    restore();
  });

  it("won't deactivate a template courses issue: the popup lists them", async () => {
    const user = userEvent.setup({ delay: null });
    const { calls, restore } = await renderApp("/admin?tab=certificate", ALL_PRIVILEGES);
    await user.click(within(await row("Compliance Training")).getByRole("button", { name: "Deactivate Compliance Training" }));
    const popup = await screen.findByRole("dialog");
    expect(within(popup).getByText("Can't Deactivate This Template")).toBeInTheDocument();
    expect(within(popup).getByText("Fire Safety")).toBeInTheDocument();
    expect(within(popup).queryByRole("button", { name: /Deactivate Template/ })).not.toBeInTheDocument();
    await user.click(within(popup).getByRole("button", { name: "Got It" }));
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    restore();
  });

  it("deactivates an unused template from the list after asking why", async () => {
    const user = userEvent.setup({ delay: null });
    const { calls, restore } = await renderApp("/admin?tab=certificate", ALL_PRIVILEGES);
    await row("Compliance Training");
    await user.click(screen.getByRole("button", { name: /Elegant Design/ }));
    await user.click(within(await row("Leadership Excellence")).getByRole("button", { name: "Deactivate Leadership Excellence" }));
    const popup = await screen.findByRole("dialog");
    expect(within(popup).getByText("Deactivate Template?")).toBeInTheDocument();
    await user.click(within(popup).getByRole("button", { name: "Deactivate Template" }));
    expect(await within(popup).findByText(/Please enter a reason/)).toBeInTheDocument();
    await user.click(within(popup).getByRole("button", { name: "No longer needed" }));
    await user.click(within(popup).getByRole("button", { name: "Deactivate Template" }));
    expect(await screen.findByText("Template Deactivated")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT" && c.path.startsWith("/lms/certificate-templates/"))).toBe(true);
    // the list is read again: the template now shows as inactive, with Reactivate in place of Deactivate
    const leadership = await row("Leadership Excellence");
    expect(await within(leadership).findByText("Inactive")).toBeInTheDocument();
    expect(within(leadership).getByRole("button", { name: "Reactivate Leadership Excellence" })).toBeInTheDocument();
    restore();
  });

  it("asks why before saving a template as inactive", async () => {
    const user = userEvent.setup({ delay: null });
    const { calls, restore, container } = await renderApp("/admin?tab=certificate&template=new", ALL_PRIVILEGES);
    await screen.findByText("New Template", {}, SLOW);
    await fillNew(user, container, "Induction Award");
    await user.click(screen.getByRole("button", { name: "Create Template" }));
    await screen.findByRole("heading", { name: "Induction Award" }, SAVED);

    const status = container.querySelector("#be-status") as HTMLElement;
    await user.click(within(status).getByRole("switch"));
    await user.click(screen.getByRole("button", { name: "Save Template" }));
    const dialog = await screen.findByRole("dialog", { name: /Deactivate Template\?/ }); // the name includes the subtitle
    // without a reason nothing is saved
    await user.click(within(dialog).getByRole("button", { name: "Deactivate Template" }));
    expect(await within(dialog).findByText(/Please enter a reason/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await user.type(within(dialog).getByPlaceholderText("Select a reason above or enter your own…"), "Replaced by a new design");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate Template" }));
    expect(await screen.findByText("Template Saved")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT" && c.path.startsWith("/lms/certificate-templates/"))).toBe(true);
    await waitFor(() => expect(container.querySelector(".be-hero-status.is-off")).not.toBeNull());
    restore();
  });

  it("shows no Certificate tab without settings.manage", async () => {
    const { restore } = await renderApp("/admin", [...LEARNER_PRIVILEGES, "user.manage"]);
    await waitFor(() => expect(screen.queryByRole("tab", { name: "Users" })).toBeInTheDocument(), SLOW);
    expect(screen.queryByRole("tab", { name: "Certificate" })).not.toBeInTheDocument();
    restore();
  });
});
