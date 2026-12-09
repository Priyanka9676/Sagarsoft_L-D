import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Brand } from "../api/types";
import { BRAND_IDENTITY_KEY, applyBrandIdentity, clearBrandIdentity, restoreBrandIdentity, shownBrandIdentity } from "../brand/brandIdentity";
import { absoluteUrl } from "../config/env";

const brand: Brand = {
  host: "nte.localhost",
  displayName: "NTE KANVAS Capability System",
  shortName: "NTE",
  loginHeadline: "Build capability that matters.",
  logoUrl: "/api/brands/nte/logo.png",
  faviconUrl: "https://cdn.example.com/nte-mark.png",
  primaryColor: "#231f20",
  secondaryColor: "#2e2f31",
};

const icon = () => document.querySelector<HTMLLinkElement>('link[rel="icon"]')!;

beforeEach(() => {
  document.head.innerHTML = '<link rel="icon" type="image/png" href="/favicon.png" />';
});
afterEach(() => {
  clearBrandIdentity();
  localStorage.clear();
});

describe("brand name, logo and tab icon", () => {
  it("shows the brand's tab title and icon and remembers its identity", () => {
    applyBrandIdentity(brand);
    expect(document.title).toBe("NTE KANVAS Capability System");
    expect(icon().getAttribute("href")).toBe("https://cdn.example.com/nte-mark.png");
    expect(icon().hasAttribute("type")).toBe(false);
    expect(shownBrandIdentity()).toEqual({
      tenantName: null,
      name: "NTE KANVAS Capability System",
      shortName: "NTE",
      headline: "Build capability that matters.",
      logoUrl: absoluteUrl("/api/brands/nte/logo.png"),
      faviconUrl: "https://cdn.example.com/nte-mark.png",
    });
    expect(JSON.parse(localStorage.getItem(BRAND_IDENTITY_KEY)!)).toEqual(shownBrandIdentity());
  });

  it("the tab title is the tenant's name when the API sends one, and it is remembered for the next visit", () => {
    applyBrandIdentity({ ...brand, tenantName: "Acme Corp" });
    expect(document.title).toBe("Acme Corp");
    document.title = "";
    restoreBrandIdentity();
    expect(document.title).toBe("Acme Corp");
    expect(shownBrandIdentity()?.name).toBe("NTE KANVAS Capability System"); // the sidebar line is still the display name
  });

  it("shows an uploaded ICO tab icon", () => {
    applyBrandIdentity({ ...brand, brandId: 5, faviconUrl: "icon.ico" });
    expect(icon().getAttribute("href")).toBe(absoluteUrl("/api/brands/5?image=icon.ico"));
  });

  it("keeps the Sagarsoft title and icon for what the brand leaves empty, and ignores addresses that are not images", () => {
    applyBrandIdentity({ ...brand, displayName: "  ", logoUrl: "javascript:alert(1)", faviconUrl: null });
    expect(document.title).toBe("Sagarsoft - Enterprise Capability System");
    expect(icon().getAttribute("href")).toBe("/favicon.png");
    expect(icon().getAttribute("type")).toBe("image/png");
    expect(shownBrandIdentity()?.logoUrl).toBeNull();
  });

  it("a repeat visit shows the remembered identity straight away", () => {
    applyBrandIdentity(brand);
    document.title = "";
    restoreBrandIdentity();
    expect(document.title).toBe("NTE KANVAS Capability System");
    expect(shownBrandIdentity()?.shortName).toBe("NTE");
  });

  it("clearing goes back to the Sagarsoft title and icon and forgets the identity", () => {
    applyBrandIdentity(brand);
    clearBrandIdentity();
    expect(document.title).toBe("Sagarsoft - Enterprise Capability System");
    expect(icon().getAttribute("href")).toBe("/favicon.png");
    expect(localStorage.getItem(BRAND_IDENTITY_KEY)).toBeNull();
    expect(shownBrandIdentity()).toBeNull();
  });
});
