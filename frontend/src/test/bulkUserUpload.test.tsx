import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { groupProblems } from "../features/administration/bulkUserUpload";
import { renderApp } from "./renderApp";
import { ALL_PRIVILEGES, server, url } from "./server";

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const T = { timeout: 5000 };
const IMPORT = url("/lms/users/import");
const refused = (errors: string[]) =>
  http.post(IMPORT, () =>
    HttpResponse.json(
      { detail: "The file has errors, so nothing was imported", errors },
      { status: 422 },
    ),
  );
const xlsx = (name: string) =>
  new File(["PK"], name, {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });

describe("groupProblems", () => {
  it("groups the messages of a row together, in row order, with file-level problems first", () => {
    expect(
      groupProblems([
        "Row 7: Location is required for a new employee",
        "Row 3: Department must be letters only",
        "The file has no rows to import.",
        "Row 3: EmailID is not a valid email address",
      ]),
    ).toEqual([
      { row: null, messages: ["The file has no rows to import."] },
      {
        row: 3,
        messages: [
          "Department must be letters only",
          "EmailID is not a valid email address",
        ],
      },
      { row: 7, messages: ["Location is required for a new employee"] },
    ]);
  });
});

describe("Admin Panel: Bulk upload tab", () => {
  const HEADERS = [
    "Emp Type",
    "Group",
    "Emp ID",
    "Emp Name",
    "DOJ",
    "Band",
    "Grade",
    "Designation",
    "L1 Manager",
    "L2 Manager",
    "Client",
    "Total Experience",
    "Corporate Mail ID",
    "Department",
    "Location",
    "Gender",
    "Status",
  ];
  const open = async (privileges = ALL_PRIVILEGES) => {
    const app = await renderApp("/admin?tab=bulk", privileges);
    await screen.findByRole("button", { name: "Choose File" }, T);
    return { ...app, tab: within(document.body) };
  };

  it("is one single view: the template headers as pills in template order, a few short rules, and no sub-tabs", async () => {
    const { restore, tab } = await open();
    const pills = within(
      tab.getByRole("list", { name: "Template Columns" }),
    ).getAllByRole("listitem");
    expect(pills.map((p) => p.textContent)).toEqual(HEADERS); // the same names, in the same order, as the server's template
    expect(
      tab.getByText(/first row must contain exactly these column headers/),
    ).toBeInTheDocument();
    expect(tab.getByText(/every row needs at least one/)).toBeInTheDocument();
    expect(tab.getByText(/default password/)).toHaveTextContent(
      "kanvas-employee",
    ); // new employees start with it; it can be reset in Users
    // what each optional column accepts, one line per column
    const optional = within(
      tab.getByRole("list", { name: "Optional Columns" }),
    ).getAllByRole("listitem");
    expect(optional.map((li) => li.firstElementChild?.textContent)).toEqual([
      "Emp Type",
      "Designation",
      "Department",
      "L1 / L2 Manager",
      "DOJ",
      "Total Experience",
      "Client / Location",
      "Gender",
    ]);
    expect(within(optional[0]).getByText("Intern")).toBeInTheDocument();
    expect(within(optional[7]).getByText("Female")).toBeInTheDocument();
    expect(tab.getAllByRole("tab").map((t) => t.textContent)).not.toContain(
      "Instructions",
    ); // only the Admin Panel's own tabs
    expect(tab.queryByRole("tab", { name: "Upload" })).not.toBeInTheDocument();
    restore();
  }, 30000);

  it("has Download template and Choose file, and Submit only once a file is chosen", async () => {
    let hits = 0;
    server.use(
      http.get(url("/lms/users/export"), () => {
        hits += 1;
        return new HttpResponse("x", {
          headers: {
            "Content-Disposition": 'attachment; filename="users_acme.xlsx"',
          },
        });
      }),
    );
    const { restore, tab } = await open();
    expect(
      await tab.findByRole("button", { name: "Choose File" }, T),
    ).toBeInTheDocument();
    expect(tab.getByText("No file chosen")).toBeInTheDocument();
    expect(tab.getByRole("button", { name: /submit/i })).toBeDisabled();
    await userEvent.click(
      tab.getByRole("button", { name: /download template/i }),
    );
    await waitFor(() => expect(hits).toBe(1), T);
    await userEvent.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      xlsx("users.xlsx"),
    );
    expect(await tab.findByText("users.xlsx")).toBeInTheDocument();
    expect(tab.getByRole("button", { name: /submit/i })).toBeEnabled();
    expect(
      tab.getByRole("button", { name: /download template/i }),
    ).toBeDisabled(); // the chosen file is in memory
    restore();
  }, 30000);

  it("lists the errors by row in the tab and clears the chosen file", async () => {
    server.use(
      refused([
        "Row 4: Gender must be one of: male, female, other",
        "Row 4: Status must be Active or Inactive",
        "Row 9: Employee Code or email is already registered to another tenant; they cannot be changed from Excel",
      ]),
    );
    const { restore, tab } = await open();
    await userEvent.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      xlsx("users.xlsx"),
    );
    await userEvent.click(tab.getByRole("button", { name: /submit/i }));
    const alert = within(await tab.findByRole("alert", {}, T));
    expect(alert.getByText(/3 errors in 2 rows/)).toBeInTheDocument();
    expect(alert.getByText("Row 4")).toBeInTheDocument();
    expect(alert.getByText("Row 9")).toBeInTheDocument();
    expect(tab.getByText("No file chosen")).toBeInTheDocument(); // the corrected file is chosen again
    restore();
  }, 30000);

  it("opens a success popup with the counts from the response after a saved import, and stays on the tab", async () => {
    server.use(
      http.post(IMPORT, () =>
        HttpResponse.json({
          created: 3,
          updated: 2,
          skipped: 1,
          corrections: ["Row 2: Department 'Admin' was changed to 'Admin & Facilities'"],
        }),
      ),
    );
    const { restore, tab } = await open();
    await userEvent.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      xlsx("users.xlsx"),
    );
    await userEvent.click(tab.getByRole("button", { name: /submit/i }));
    const popup = within(await screen.findByRole("dialog", {}, T));
    expect(popup.getByText("Bulk Upload Complete")).toBeInTheDocument();
    // The result is the filename, row count, and the three server counts, without narrative copy.
    expect(popup.getByText("users.xlsx · 6 rows")).toBeInTheDocument();
    const cards = within(
      popup.getByLabelText("Bulk Upload Result"),
    ).getAllByRole("listitem");
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent("Created3");
    expect(cards[1]).toHaveTextContent("Updated2");
    expect(cards[2]).toHaveTextContent("Skipped1");
    expect(popup.getByText("1 value was corrected to match the lists")).toBeInTheDocument();
    expect(popup.getByRole("list", { name: "Corrected Values" })).toHaveTextContent("Admin & Facilities");
    expect(
      popup.queryByText(/already up to date|Changes are live/),
    ).not.toBeInTheDocument();
    expect(
      popup.getByRole("button", { name: "Go to Users" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Users uploaded successfully/),
    ).not.toBeInTheDocument(); // no toast any more
    await waitFor(
      () => expect(tab.getByRole("button", { name: /submit/i })).toBeDisabled(),
      T,
    );
    restore();
  }, 30000);

  it("shows only the file and counts when every employee was already up to date", async () => {
    server.use(
      http.post(IMPORT, () =>
        HttpResponse.json({ created: 0, updated: 0, skipped: 2 }),
      ),
    );
    const { restore, tab } = await open();
    await userEvent.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      xlsx("users.xlsx"),
    );
    await userEvent.click(tab.getByRole("button", { name: /submit/i }));
    const popup = within(await screen.findByRole("dialog", {}, T));
    expect(popup.getByText("Bulk Upload Complete")).toBeInTheDocument();
    expect(popup.getByText("users.xlsx · 2 rows")).toBeInTheDocument();
    const cards = within(
      popup.getByLabelText("Bulk Upload Result"),
    ).getAllByRole("listitem");
    expect(cards.map((card) => card.textContent)).toEqual([
      "Created0",
      "Updated0",
      "Skipped2",
    ]);
    expect(popup.queryByText(/already up to date/)).not.toBeInTheDocument();
    restore();
  }, 30000);

  it('shows an "Importing users.xlsx..." loader while the file is being sent, then takes it away', async () => {
    server.use(
      http.post(IMPORT, async () => {
        await delay(400);
        return HttpResponse.json({ created: 1, updated: 0, skipped: 0 });
      }),
    );
    const { restore, tab } = await open();
    await userEvent.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      xlsx("users.xlsx"),
    );
    await userEvent.click(tab.getByRole("button", { name: /submit/i }));
    expect(await tab.findByRole("status")).toHaveTextContent(
      "Importing users.xlsx",
    );
    expect(tab.getByRole("button", { name: /importing/i })).toBeInTheDocument();
    expect(tab.getByRole("button", { name: "Choose File" })).toBeDisabled();
    await screen.findByRole("dialog", {}, T);
    await waitFor(
      () =>
        expect(
          tab.queryByText(/Importing users\.xlsx/),
        ).not.toBeInTheDocument(),
      T,
    );
    restore();
  }, 30000);

  it("Go to Users closes the popup and shows the Users tab", async () => {
    server.use(
      http.post(IMPORT, () =>
        HttpResponse.json({ created: 1, updated: 0, skipped: 0 }),
      ),
    );
    const { restore, tab } = await open();
    await userEvent.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      xlsx("users.xlsx"),
    );
    await userEvent.click(tab.getByRole("button", { name: /submit/i }));
    const popup = within(await screen.findByRole("dialog", {}, T));
    expect(popup.getByText("users.xlsx · 1 row")).toBeInTheDocument();
    expect(
      within(popup.getByLabelText("Bulk Upload Result")).getAllByRole(
        "listitem",
      )[0],
    ).toHaveTextContent("Created1");
    await userEvent.click(popup.getByRole("button", { name: "Go to Users" }));
    await waitFor(
      () =>
        expect(
          screen.getByRole("tab", { name: "Users", selected: true }),
        ).toBeInTheDocument(),
      T,
    );
    await waitFor(
      () =>
        expect(
          screen.queryByText("Bulk Upload Complete"),
        ).not.toBeInTheDocument(),
      T,
    );
    restore();
  }, 30000);

  it('lists a problem with the file as a whole under "File", not under a row', async () => {
    server.use(refused(["The file has no rows to import."]));
    const { restore, tab } = await open();
    await userEvent.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      xlsx("empty.xlsx"),
    );
    await userEvent.click(tab.getByRole("button", { name: /submit/i }));
    const alert = within(await tab.findByRole("alert", {}, T));
    expect(
      alert.getByText(/^1 error — nothing was imported/),
    ).toBeInTheDocument();
    expect(alert.getByText("File")).toBeInTheDocument();
    restore();
  }, 30000);
});

describe("Users: Bulk upload button", () => {
  // The button is commented out in UsersTab for now; re-enable this test with it.
  it.skip("goes to the Bulk upload tab instead of opening a popup", async () => {
    const { restore } = await renderApp("/admin", ALL_PRIVILEGES);
    await userEvent.click(
      await screen.findByRole("button", { name: /bulk upload/i }, T),
    );
    expect(
      await screen.findByRole("button", { name: "Choose File" }, T),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Bulk Upload", selected: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    restore();
  }, 30000);
});
