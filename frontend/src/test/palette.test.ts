import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_DARK_PALETTE, DEFAULT_PALETTE, DEFAULT_PRIMARY, PALETTE_VARS, brandPalette, contrast, type Palette } from "../brand/palette";

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe("brand palette (every brand colour worked out from the primary and accent colour)", () => {
  it("brand-colors.css holds exactly the default palette, in light and in dark mode", () => {
    const css = readFileSync("src/styles/base/brand-colors.css", "utf8");
    const darkStart = css.indexOf(":root[data-theme='dark'] {");
    const [light, dark] = [css.slice(0, darkStart), css.slice(darkStart)];
    for (const [key, name] of Object.entries(PALETTE_VARS)) {
      expect(light.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1], name).toBe(DEFAULT_PALETTE[key as keyof Palette]);
      expect(dark.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1], `${name} (dark)`).toBe(DEFAULT_DARK_PALETTE[key as keyof Palette]);
    }
  });

  it("the default is the Sagarsoft logo's look: navy, with lotus-orange buttons and white text on them", () => {
    expect(DEFAULT_PALETTE).toMatchObject({
      primary: "#1b2039", accent: "#cc4a1c", onSide: "#ffffff", onPrimary: "#ffffff", onAccent: "#ffffff",
      accentHover: "#1b2039", onAccentHover: "#ffffff",
      text900: "#15171d", text500: "#707380", text400: "#8e919f", tint200: "#f9ebe7", page: "#f3f0f1",
    });
  });

  it("black with a yellow accent gives the NTE look: yellow buttons with black text, yellow-tinted selections, grey text", () => {
    const p = brandPalette("#231f20", "#ffc222");
    expect(p).toMatchObject({ primary: "#231f20", accent: "#ffc222", onAccent: "#231f20", onPrimary: "#ffc222", accentHover: "#231f20", onAccentHover: "#ffc222" });
    const [r, g, b] = channels(p.tint200);
    expect(r).toBe(255);
    expect(b).toBeLessThan(g - 20); // pale yellow, not grey
    const [tr, tg, tb] = channels(p.text500);
    expect(Math.max(tr, tg, tb) - Math.min(tr, tg, tb)).toBeLessThan(6); // neutral grey, not lilac
  });

  it("without an accent, buttons take the primary colour and the greys take its hue", () => {
    const p = brandPalette("#1b5e20");
    expect(p.accent).toBe("#1b5e20");
    expect(p.onAccent).toBe("#ffffff");
    const [r, g, b] = channels(p.text500);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
  });

  it("a light primary gets dark text on it", () => {
    expect(brandPalette("#ffc222").onPrimary).not.toBe("#ffffff");
    expect(brandPalette("#ffc222").onAccent).not.toBe("#ffffff");
  });

  it("the sidebar and top bar text is white or dark, whichever reads on the primary colour, never the accent", () => {
    expect(brandPalette("#231f20", "#ffc222").onSide).toBe("#ffffff");
    expect(brandPalette(DEFAULT_PRIMARY).onSide).toBe("#ffffff");
    const light = brandPalette("#ffc222");
    expect(light.onSide).toBe(light.text900);
  });

  it("the sidebar's quieter text and its current page read on it, whatever the brand", () => {
    for (const [primary, accent] of BRANDS) {
      const p = brandPalette(primary, accent);
      expect(contrast(p.onSideMuted, p.primary), primary).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.onSide, p.sideActive), primary).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("a primary that is not a hex colour gives the default look; an accent that is not, no accent", () => {
    expect(brandPalette("red")).toEqual(DEFAULT_PALETTE);
    expect(brandPalette("red", null, "dark")).toEqual(DEFAULT_DARK_PALETTE);
    expect(brandPalette(DEFAULT_PRIMARY, "nope")).toEqual(brandPalette(DEFAULT_PRIMARY));
  });
});

/** Brands of every kind: navy with orange and with lavender, mid orange, black with yellow, dark green, light yellow. */
const BRANDS: [string, string?][] = [[DEFAULT_PRIMARY, "#cc4a1c"], [DEFAULT_PRIMARY, "#eae6ff"], ["#ba4718"], ["#231f20", "#ffc222"], ["#1b5e20"], ["#ffc222"]];

describe("dark mode palette", () => {
  it("the default dark look: near-black cards, light text, the navy sidebar and orange buttons with white text", () => {
    expect(DEFAULT_DARK_PALETTE).toMatchObject({
      side: "#1b2039", onSide: "#ffffff", sideActive: DEFAULT_PALETTE.sideActive,
      accent: "#cc4a1c", onAccent: "#ffffff", onAccentHover: "#ffffff",
      page: "#0d0f17", surface: "#171921", raised: "#1f212a", text900: "#e9ebf2",
    });
  });

  it("the sidebar is the same in both modes, whatever the brand", () => {
    const side = (p: Palette) => [p.side, p.sideDark, p.sideAccent, p.onSide, p.onSideMuted, p.sideActive];
    for (const [primary, accent] of BRANDS) expect(side(brandPalette(primary, accent, "dark")), primary).toEqual(side(brandPalette(primary, accent)));
  });

  it("text, links, buttons and selected rows read on a dark card, whatever the brand", () => {
    for (const [primary, accent] of BRANDS) {
      const p = brandPalette(primary, accent, "dark");
      expect(contrast(p.text900, p.surface), primary).toBeGreaterThanOrEqual(12);
      expect(contrast(p.text500, p.surface), primary).toBeGreaterThanOrEqual(4.5); // secondary text
      expect(contrast(p.text400, p.surface), primary).toBeGreaterThanOrEqual(4.5); // placeholders
      expect(contrast(p.primary, p.surface), primary).toBeGreaterThanOrEqual(4.5); // the brand as ink
      expect(contrast(p.onPrimary, p.primary), primary).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accent, p.surface), primary).toBeGreaterThanOrEqual(3); // a button stands out from the card
      expect(contrast(p.onAccent, p.accent), primary).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.onAccentHover, p.accentHover), primary).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.text900, p.tint200), primary).toBeGreaterThanOrEqual(7); // a selected row
    }
  });

  it("the page is darker than a card, and a popup a step lighter", () => {
    const p = DEFAULT_DARK_PALETTE;
    expect(contrast(p.page, "#000000")).toBeLessThan(contrast(p.surface, "#000000"));
    expect(contrast(p.surface, "#000000")).toBeLessThan(contrast(p.raised, "#000000"));
  });
});
