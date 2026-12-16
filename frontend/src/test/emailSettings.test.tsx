import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./renderApp";
import { ALL_PRIVILEGES, server } from "./server";

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const SLOW = { timeout: 20000 }; // the admin page is lazy-loaded (slow on a cold run)

describe("Admin Panel > Email Settings", { timeout: 90000 }, () => {
  it("validates the fields, saves Brevo, keeps the key hidden and sends a test", async () => {
    const user = userEvent.setup();
    const { restore } = await renderApp("/admin?tab=email", ALL_PRIVILEGES);
    expect(await screen.findByPlaceholderText("smtp.office365.com", {}, SLOW)).toBeInTheDocument();
    expect(screen.getByText("Email is not set up yet")).toBeInTheDocument();

    // every required field says what is missing
    await user.click(screen.getByRole("button", { name: "Save Email Settings" }));
    expect(await screen.findByText("Enter the SMTP host")).toBeInTheDocument();
    expect(screen.getByText("Enter the from address")).toBeInTheDocument();
    // a preset fills the server
    await user.click(screen.getByRole("button", { name: "Office 365" }));
    expect(screen.getByPlaceholderText("smtp.office365.com")).toHaveValue("smtp.office365.com");

    await user.click(screen.getByText("Brevo API"));
    await user.type(screen.getByPlaceholderText("xkeysib-…"), "xsmtpsib-abc");
    expect(await screen.findByText(/This is a Brevo SMTP key/)).toBeInTheDocument();
    await user.clear(screen.getByPlaceholderText("xkeysib-…"));
    await user.type(screen.getByPlaceholderText("xkeysib-…"), "xkeysib-abc");
    await user.type(screen.getByPlaceholderText("no-reply@sagarsoft.in"), "hub@acme.org");
    await user.click(screen.getByRole("button", { name: "Save Email Settings" }));
    expect(await screen.findByText("An API key is currently configured.", {}, SLOW)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Saved. Leave blank to keep it")).toHaveValue("");
    expect(screen.getByText("Email is on")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("name@sagarsoft.in"), "you@acme.org");
    await user.click(screen.getByRole("button", { name: /Send Test Email/ }));
    expect(await screen.findByText("Test email sent to you@acme.org", {}, SLOW)).toBeInTheDocument();
    restore();
  });
});
