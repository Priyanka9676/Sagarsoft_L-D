import { afterEach, describe, expect, it } from "vitest";
import { BRAND_COLORS_KEY, applyBrandColors, clearBrandColors, paintedBrandColors, restoreBrandColors } from "../brand/brandTheme";

afterEach(() => {
  document.documentElement.removeAttribute("style");
  localStorage.clear();
});

const prop = (name: string) => document.documentElement.style.getPropertyValue(name);

describe("brand colours for the whole page (splash, sign-in, sidebar, header, every screen)", () => {
  it("sets the primary and secondary colour and every colour worked out from them on the page root, and remembers them", () => {
    applyBrandColors({ primaryColor: "#FFC107", secondaryColor: "#37474F" });
    expect(prop("--shell-primary")).toBe("#ffc107");
    expect(prop("--shell-secondary")).toBe("#37474F");
    expect(prop("--shell-accent")).toBe("#ffc107"); // no accent: buttons take the primary colour
    expect(prop("--shell-text-900")).toMatch(/^#[0-9a-f]{6}$/);
    expect(prop("--shell-tint-200")).toMatch(/^#[0-9a-f]{6}$/);
    expect(prop("--bs-link-color-rgb")).toBe("255, 193, 7");
    expect(JSON.parse(localStorage.getItem(BRAND_COLORS_KEY)!)).toEqual(["#FFC107", "#37474F", null]);
    expect(paintedBrandColors()).toEqual({ primaryColor: "#ffc107", secondaryColor: "#37474F", accentColor: "#ffc107" });
  });

  it("gives primary buttons the accent colour, with readable text on it", () => {
    applyBrandColors({ primaryColor: "#231f20", secondaryColor: "#37474F", accentColor: "#ffc222" });
    expect(prop("--shell-accent")).toBe("#ffc222");
    expect(prop("--shell-on-accent")).toBe("#231f20");
    expect(prop("--shell-accent-hover")).toBe("#231f20");
    expect(prop("--shell-on-accent-hover")).toBe("#ffc222");
    expect(JSON.parse(localStorage.getItem(BRAND_COLORS_KEY)!)).toEqual(["#231f20", "#37474F", "#ffc222"]);
  });

  it("drops an accent that is not a hex colour", () => {
    applyBrandColors({ primaryColor: "#231f20", secondaryColor: "#37474F", accentColor: "yellow; x: y" });
    expect(prop("--shell-accent")).toBe("#231f20");
    expect(JSON.parse(localStorage.getItem(BRAND_COLORS_KEY)!)).toEqual(["#231f20", "#37474F", null]);
  });

  it("still paints the primary colour when the secondary one is null, and leaves the secondary default alone", () => {
    applyBrandColors({ primaryColor: "#FFC107", secondaryColor: null });
    expect(prop("--shell-primary")).toBe("#ffc107");
    expect(prop("--shell-secondary")).toBe("");
    expect(JSON.parse(localStorage.getItem(BRAND_COLORS_KEY)!)).toEqual(["#FFC107", null, null]);
    expect(restoreBrandColors()).toBe(true);
  });

  it("ignores anything that is not a hex colour", () => {
    applyBrandColors({ primaryColor: "red; background: url(x)", secondaryColor: "#37474F" });
    expect(prop("--shell-primary")).toBe("");
    expect(localStorage.getItem(BRAND_COLORS_KEY)).toBeNull();
  });

  it("restores the remembered colours straight away and says so", () => {
    localStorage.setItem(BRAND_COLORS_KEY, JSON.stringify(["#112233", "#445566", "#ffc222"]));
    expect(restoreBrandColors()).toBe(true);
    expect(prop("--shell-primary")).toBe("#112233");
    expect(prop("--shell-secondary")).toBe("#445566");
    expect(prop("--shell-accent")).toBe("#ffc222");
  });

  it("restores colours remembered before there was an accent", () => {
    localStorage.setItem(BRAND_COLORS_KEY, JSON.stringify(["#112233", "#445566"]));
    expect(restoreBrandColors()).toBe(true);
    expect(prop("--shell-accent")).toBe("#112233");
  });

  it("restores nothing, and says so, when nothing (or junk) is remembered", () => {
    expect(restoreBrandColors()).toBe(false);
    localStorage.setItem(BRAND_COLORS_KEY, "not json");
    expect(restoreBrandColors()).toBe(false);
    localStorage.setItem(BRAND_COLORS_KEY, JSON.stringify(["nope", "#445566"]));
    expect(restoreBrandColors()).toBe(false);
    expect(prop("--shell-primary")).toBe("");
  });

  it("clearing forgets the remembered colours and takes every variable off the page root", () => {
    applyBrandColors({ primaryColor: "#FFC107", secondaryColor: "#37474F", accentColor: "#123456" });
    clearBrandColors();
    expect(localStorage.getItem(BRAND_COLORS_KEY)).toBeNull();
    expect(document.documentElement.getAttribute("style") ?? "").toBe("");
    expect(paintedBrandColors()).toBeNull();
  });

  it("sets the tab colour from the brand and puts the shipped one back when cleared", () => {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("content", "#shipped");
    document.head.appendChild(meta);
    applyBrandColors({ primaryColor: "#FFC107", secondaryColor: "#37474F" });
    expect(meta.getAttribute("content")).toBe("#ffc107"); // the palette lower-cases the primary colour
    clearBrandColors();
    expect(meta.getAttribute("content")).toBe("#shipped");
    meta.remove();
  });
});
