import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { brandPaths } from "../api/brand";
import { clearBrandIdentity } from "../brand/brandIdentity";
import { BRAND_COLORS_KEY } from "../brand/brandTheme";
import { renderApp, settle } from "./renderApp";
import { ALL_PRIVILEGES, server, url } from "./server";

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  document.documentElement.removeAttribute("style");
  clearBrandIdentity();
  localStorage.clear();
});
afterAll(() => server.close());

const brandReply = (status: number, body: Record<string, unknown>, ms = 0) =>
  server.use(
    http.get(url(brandPaths.BRAND_BY_HOST), async () => {
      if (ms) await delay(ms);
      return HttpResponse.json(body, { status });
    }),
  );

const brand = { host: "localhost", displayName: "Acme LMS", shortName: "Acme", primaryColor: "#112233", secondaryColor: "#ffffff" };
const prop = (name: string) => document.documentElement.style.getPropertyValue(name);
const saveColours = () => {
  localStorage.setItem(BRAND_COLORS_KEY, JSON.stringify(["#445566", "#778899"]));
  document.documentElement.style.setProperty("--shell-primary", "#445566");
  document.documentElement.style.setProperty("--shell-secondary", "#778899");
};
/** The neutral first-visit loading screen (BrandLoading); other loaders carry other labels. */
const loadingScreen = () => screen.queryByRole("status", { name: "Loading" });

describe("login page asks which brand the domain belongs to", () => {
  it("shows the sign-in when the domain is an active brand, sending the page's host", async () => {
    brandReply(200, brand);
    const { calls, restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    const call = calls.find((c) => c.path === brandPaths.BRAND_BY_HOST);
    expect(call?.method).toBe("GET");
    expect(new URLSearchParams(call?.query).get("host")).toBe(window.location.host);
    restore();
  });

  it("shows Page not found when the domain has no active brand", async () => {
    brandReply(404, { detail: "No brand is configured for this host" });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Page Not Found");
    await settle();
    expect(screen.queryByText("Log in to your account")).not.toBeInTheDocument();
    restore();
  });

  it("shows the brand's own logo, headline, paragraph, feature points and support e-mail, and its tab title", async () => {
    brandReply(200, {
      ...brand,
      logoUrl: "https://cdn.example.com/acme.png",
      loginHeadline: "Build capability that matters.",
      loginTagline: "Courses designed around the real work of Acme.",
      loginFeaturePoints: ["Depth, not just exposure.", { title: "AI tutor", text: "A learning coach in every course." }, 42],
      supportEmail: "learning@acme.example",
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Build capability that matters.");
    expect(screen.getByAltText("Acme LMS")).toHaveAttribute("src", "https://cdn.example.com/acme.png");
    expect(screen.getByText("Courses designed around the real work of Acme.")).toBeInTheDocument();
    expect(screen.getByText("Depth, not just exposure.")).toBeInTheDocument();
    expect(screen.getByText("AI tutor")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "learning@acme.example" })).toHaveAttribute("href", "mailto:learning@acme.example");
    expect(screen.queryByText("Enterprise Capability System")).not.toBeInTheDocument();
    expect(document.title).toBe("Acme LMS");
    restore();
  });

  it("shows Page not found when the API answers 200 with isUserDomainActive false", async () => {
    brandReply(200, { isUserDomainActive: false, brandId: null, host: null, displayName: null, shortName: null });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Page Not Found");
    await settle();
    expect(screen.queryByText("Log in to your account")).not.toBeInTheDocument();
    restore();
  });

  it("shows feature points stored as an object keyed \"1\", \"2\", ... in key order", async () => {
    brandReply(200, { ...brand, isUserDomainActive: true, loginFeaturePoints: { "10": "Tenth point", "2": "Second point", "1": "First point" } });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("First point");
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["First point", "Second point", "Tenth point"]);
    restore();
  });

  it("builds /api/brands/{brandId}?image=<file name> from the file names the API sends, for the logo and the hero picture", async () => {
    brandReply(200, {
      ...brand,
      isUserDomainActive: true,
      brandId: 7,
      logoUrl: "acme-logo.png",
      loginHeroImageUrl: "acme-hero.png",
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(screen.getByAltText("Acme LMS").getAttribute("src")).toMatch(/\/api\/brands\/7\?image=acme-logo\.png$/);
    expect(document.querySelector("img.auth-left-picture")?.getAttribute("src")).toMatch(/\/api\/brands\/7\?image=acme-hero\.png$/);
    restore();
  });

  it("keeps the Sagarsoft logo and text where the brand has none", async () => {
    brandReply(200, brand);
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(screen.getByAltText("Sagarsoft")).toHaveAttribute("src", "/sagarsoft-logo-white.png");
    expect(screen.getByText("Enterprise Capability System")).toBeInTheDocument();
    expect(screen.queryByText(/Need help signing in/)).not.toBeInTheDocument();
    restore();
  });

  it("shows the sign-in in the default colours when the brand carries no colours (a listed host such as localhost)", async () => {
    brandReply(200, { host: "localhost:5174", displayName: "LMS", shortName: "LMS", primaryColor: null, secondaryColor: null });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(screen.queryByText("Page Not Found")).not.toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue("--shell-primary")).toBe("");
    expect(localStorage.getItem(BRAND_COLORS_KEY)).toBeNull();
    restore();
  });

  it("a saved brand sending null keeps the default logo and colours, and leaves its headline empty", async () => {
    brandReply(200, {
      host: "localhost:5174", brandId: 7, displayName: null, shortName: null, logoUrl: null, faviconUrl: null,
      loginHeroImageUrl: null, loginHeadline: null, loginTagline: null, loginFeaturePoints: null, supportEmail: null,
      primaryColor: null, secondaryColor: null, accentColor: null,
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(screen.getByAltText("Sagarsoft")).toHaveAttribute("src", "/sagarsoft-logo-white.png");
    expect(screen.queryByText("Enterprise Capability System")).not.toBeInTheDocument();
    expect(document.querySelector("img.auth-left-picture")).toBeNull();
    expect(screen.queryByText(/Need help signing in/)).not.toBeInTheDocument();
    expect(prop("--shell-primary")).toBe("");
    restore();
  });

  it("keeps the sign-in usable when the lookup itself fails (not a 404)", async () => {
    brandReply(500, { detail: "boom" });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(screen.queryByText("Page Not Found")).not.toBeInTheDocument();
    restore();
  });
});

const loginPage = { template: "bold", eyebrow: "", cardTitle: "", cardSubtitle: "", helpText: "", footerText: "", ruler: false };

describe("login page in the brand's layout (loginPage)", () => {
  it("draws the bold layout: numbered points, the default card title, no ruler or footer unless set", async () => {
    brandReply(200, { ...brand, isUserDomainActive: true, loginPage, loginFeaturePoints: ["Depth", { title: "AI tutor", text: "A coach" }] });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByRole("heading", { level: 1, name: "Sign In" });
    expect(document.querySelector(".authb-shell")).not.toBeNull();
    expect(document.querySelector(".auth-shell")).toBeNull();
    expect(screen.queryByText("Log in to your account")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["01Depth", "02AI tutorA coach"]);
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(document.querySelector(".authb-ruler")).toBeNull();
    expect(document.querySelector(".authb-foot")).toBeNull();
    restore();
  });

  it("shows the bold layout's own wording, ruler and footer, with the help text before the support e-mail", async () => {
    brandReply(200, {
      ...brand,
      isUserDomainActive: true,
      supportEmail: "learning@acme.example",
      loginPage: {
        ...loginPage, eyebrow: "Capability system", cardTitle: "Welcome back", cardSubtitle: "Use your work account",
        helpText: "Trouble signing in?", footerText: "Built for Acme", ruler: true,
      },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByRole("heading", { level: 1, name: "Welcome back" });
    expect(screen.getByText("Capability system")).toBeInTheDocument();
    expect(screen.getByText("Use your work account")).toBeInTheDocument();
    expect(screen.getByText("Built for Acme")).toBeInTheDocument();
    expect(document.querySelector(".authb-ruler")).not.toBeNull();
    expect(document.querySelector(".authb-help")?.textContent).toBe("Trouble signing in? Contact learning@acme.example");
    restore();
  });

  it("puts the classic layout's wording in place of the defaults", async () => {
    brandReply(200, {
      ...brand,
      isUserDomainActive: true,
      loginPage: { ...loginPage, template: "classic", eyebrow: "Capability system", cardTitle: "Welcome back", helpText: "Ask your administrator" },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Welcome back");
    expect(document.querySelector(".auth-shell")).not.toBeNull();
    expect(screen.queryByText("Log in to your account")).not.toBeInTheDocument();
    expect(screen.getByText("Capability system")).toBeInTheDocument();
    expect(screen.getByText("Ask your administrator")).toBeInTheDocument();
    restore();
  });

  it("keeps the classic layout when the brand never saved one", async () => {
    brandReply(200, { ...brand, isUserDomainActive: true, loginPage: null });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(document.querySelector(".authb-shell")).toBeNull();
    // and the default places: the picture behind the panel, the logo on the left, the card on the right
    expect(document.querySelector(".auth-shell")?.className).toBe("auth-shell is-card-right is-logo-left");
    restore();
  });

  it("puts the picture, the logo and the card where the brand says, in either layout", async () => {
    const hero = { brandId: 7, loginHeroImageUrl: "campus.jpg" };
    brandReply(200, {
      ...brand, ...hero, isUserDomainActive: true,
      loginPage: { ...loginPage, template: "classic", pictureFill: "page", logoPosition: "center", cardPosition: "left" },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    const shell = document.querySelector(".auth-shell");
    expect(shell?.classList.contains("is-card-left")).toBe(true);
    expect(shell?.classList.contains("is-logo-center")).toBe(true);
    expect(shell?.classList.contains("is-picture-page")).toBe(true);
    // the picture is behind the whole page, not inside the panel
    expect(document.querySelector(".auth-page-picture")).not.toBeNull();
    expect(document.querySelector(".auth-left-picture")).toBeNull();
    restore();
  });

  it("a centred card keeps the classic headline and paragraph above a white card", async () => {
    brandReply(200, {
      ...brand, brandId: 7, loginHeroImageUrl: "campus.jpg", isUserDomainActive: true, loginHeadline: "Learn and lead",
      loginFeaturePoints: ["Depth"], loginPage: { ...loginPage, template: "classic", cardPosition: "center", logoPosition: "center" },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByRole("heading", { level: 1, name: "Log in to your account" });
    const page = document.querySelector(".authc");
    expect(page?.classList.contains("is-logo-center")).toBe(true);
    expect(page?.querySelector(".authc-picture")).not.toBeNull();
    expect(page?.querySelector(".authc-headline")?.textContent).toBe("Learn and lead");
    expect(page?.querySelector(".authc-card form")).not.toBeNull();
    // a centred page has no room for the feature points: the saved ones are left out, so it never scrolls
    expect(page?.querySelector(".authc-points")).toBeNull();
    expect(document.querySelector(".auth-shell, .authc-glass")).toBeNull();
    restore();
  });

  it("a centred card keeps the bold headline and the cut-corner card, without the feature points", async () => {
    brandReply(200, {
      ...brand, isUserDomainActive: true, loginHeadline: "Learn and lead", loginFeaturePoints: ["Depth", { title: "AI tutor", text: "A coach" }],
      loginPage: { ...loginPage, cardPosition: "center", footerText: "Built for Acme", ruler: true },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByRole("heading", { level: 1, name: "Sign In" });
    const page = document.querySelector(".authbc");
    expect(page?.querySelector(".authbc-headline")?.textContent).toBe("Learn and lead");
    expect(page?.querySelector(".authb-card form")).not.toBeNull();
    expect(document.querySelector(".authbc-points")).toBeNull();
    expect(page?.querySelector(".authbc-ruler")).not.toBeNull();
    expect(screen.getByText("Built for Acme")).toBeInTheDocument();
    expect(document.querySelector(".authb-shell")).toBeNull();
    restore();
  });

  it("a centred bold card stands on the whole picture", async () => {
    brandReply(200, {
      ...brand, brandId: 7, loginHeroImageUrl: "campus.jpg", isUserDomainActive: true,
      loginPage: { ...loginPage, cardPosition: "center", logoPosition: "right" },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByRole("heading", { level: 1, name: "Sign In" });
    const page = document.querySelector(".authbc");
    expect(page?.classList.contains("is-logo-right")).toBe(true);
    expect(page?.classList.contains("has-picture")).toBe(true);
    expect(page?.querySelector(".authbc-picture")).not.toBeNull();
    restore();
  });

  it("reads an unknown place as the default one", async () => {
    brandReply(200, {
      ...brand, isUserDomainActive: true,
      loginPage: { ...loginPage, template: "classic", logoPosition: "top", cardPosition: "middle", pictureFill: "both" },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(document.querySelector(".auth-shell")?.className).toBe("auth-shell is-card-right is-logo-left");
    restore();
  });

  it("draws the glass layout: the headline, the title and the form on one panel over the picture", async () => {
    brandReply(200, {
      ...brand, brandId: 7, loginHeroImageUrl: "campus.jpg", isUserDomainActive: true, supportEmail: "learning@acme.example",
      loginHeadline: "Learn and lead",
      loginFeaturePoints: ["Depth", { title: "AI tutor", text: "A coach" }],
      loginPage: { ...loginPage, template: "centered", logoPosition: "right", eyebrow: "Capability system", helpText: "Ask your administrator" },
    });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    const title = await screen.findByRole("heading", { level: 1, name: "Log in to your account" });
    const shell = document.querySelector(".authc");
    expect(shell?.classList.contains("is-logo-right")).toBe(true);
    expect(shell?.classList.contains("has-picture")).toBe(true);
    expect(document.querySelector(".authc-picture")).not.toBeNull();
    expect(document.querySelector(".auth-shell, .authb-shell")).toBeNull();
    const glass = document.querySelector(".authc-glass");
    expect(glass?.contains(title)).toBe(true);
    expect(glass?.querySelector(".authc-headline")).not.toBeNull();
    expect(glass?.querySelector("form")).not.toBeNull();
    expect(screen.getByText("Capability system")).toBeInTheDocument();
    expect(screen.getByText("Ask your administrator")).toBeInTheDocument();
    expect(document.querySelector(".authc-points")).toBeNull();
    expect(screen.getByRole("link", { name: "learning@acme.example" })).toBeInTheDocument();
    restore();
  });

  it("keeps the glass panel in the middle, whatever card side was saved", async () => {
    brandReply(200, { ...brand, isUserDomainActive: true, loginPage: { ...loginPage, template: "centered", cardPosition: "left" } });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByRole("heading", { level: 1, name: "Log in to your account" });
    const page = document.querySelector(".authc");
    expect(page?.querySelector(".authc-glass")).not.toBeNull();
    expect(page?.className).toBe("authc is-logo-left");
    restore();
  });

  it("shows the brand's logo as it is: no white plate behind it", async () => {
    brandReply(200, { ...brand, brandId: 7, logoUrl: "acme.png", isUserDomainActive: true, loginPage: { ...loginPage, template: "classic" } });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    const logo = document.querySelector<HTMLImageElement>(".auth-left-logo img");
    expect(logo?.classList.contains("auth-brand-logo")).toBe(true);
    expect(document.querySelector(".auth-logo-plate")).toBeNull();
    restore();
  });
});

describe("BrandProvider: one lookup, colours on the page root", () => {
  it("asks exactly once (StrictMode included) and sets the brand's colours on <html>", async () => {
    brandReply(200, brand);
    const { calls, restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false });
    await screen.findByText("Log in to your account");
    expect(calls.filter((c) => c.path === brandPaths.BRAND_BY_HOST)).toHaveLength(1);
    expect(prop("--shell-primary")).toBe("#112233");
    expect(prop("--shell-secondary")).toBe("#ffffff");
    expect(JSON.parse(localStorage.getItem(BRAND_COLORS_KEY)!)).toEqual(["#112233", "#ffffff", null]);
    restore();
  });

  it("a first visit (nothing saved) shows the neutral loading screen, not the app, until the answer", async () => {
    brandReply(200, brand, 300);
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false, hadSavedBrand: false });
    expect(loadingScreen()).toBeInTheDocument();
    expect(screen.queryByText("Log in to your account")).not.toBeInTheDocument();
    await screen.findByText("Log in to your account");
    expect(loadingScreen()).not.toBeInTheDocument();
    expect(prop("--shell-primary")).toBe("#112233");
    restore();
  });

  it("a repeat visit (colours saved) opens the app at once, no loading screen, in the saved colours", async () => {
    saveColours();
    brandReply(200, brand, 300);
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false, hadSavedBrand: true });
    expect(loadingScreen()).not.toBeInTheDocument();
    expect(prop("--shell-primary")).toBe("#445566");
    await screen.findByText("Log in to your account");
    expect(prop("--shell-primary")).toBe("#112233"); // the fresh answer replaced the saved colours
    restore();
  });

  it("a 404 forgets the saved colours and takes the variables off <html> (default purple again)", async () => {
    saveColours();
    brandReply(404, { detail: "No brand is configured for this host" });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false, hadSavedBrand: true });
    await screen.findByText("Page Not Found");
    expect(localStorage.getItem(BRAND_COLORS_KEY)).toBeNull();
    expect(prop("--shell-primary")).toBe("");
    expect(prop("--shell-secondary")).toBe("");
    restore();
  });

  it("any other failure keeps the saved colours", async () => {
    saveColours();
    brandReply(500, { detail: "boom" });
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false, hadSavedBrand: true });
    await screen.findByText("Log in to your account");
    expect(prop("--shell-primary")).toBe("#445566");
    expect(localStorage.getItem(BRAND_COLORS_KEY)).not.toBeNull();
    restore();
  });

  it("a first visit with a lookup that hangs opens the app after the timeout, in the default colours", async () => {
    brandReply(200, brand, 2000);
    const { restore } = await renderApp("/login", ALL_PRIVILEGES, { authenticated: false, hadSavedBrand: false, brandGateTimeoutMs: 100 });
    expect(loadingScreen()).toBeInTheDocument();
    await screen.findByText("Log in to your account");
    expect(loadingScreen()).not.toBeInTheDocument();
    expect(prop("--shell-primary")).toBe("");
    restore();
  });
});
