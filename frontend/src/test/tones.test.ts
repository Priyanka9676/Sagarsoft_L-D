import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { darkTone } from "../brand/tones";

const css = readFileSync("src/styles/base/tones.css", "utf8");
const darkStart = css.indexOf(":root[data-theme='dark'] {");
const declared = (part: string) => Object.fromEntries([...part.matchAll(/--tone-([0-9a-f]{6}):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
const light = declared(css.slice(0, darkStart));
const dark = declared(css.slice(darkStart));

/** Every --tone-<hex> the app's stylesheets and components use. */
function used(): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(css|scss|tsx?)$/.test(name) && !path.endsWith("tones.css") && !path.includes(`${join("src", "test")}`))
        for (const m of readFileSync(path, "utf8").matchAll(/--tone-([0-9a-f]{6})\b/g)) found.add(m[1]);
    }
  };
  walk("src");
  return found;
}

describe("fixed colours as variables (tones.css, for dark mode)", () => {
  it("defines every tone the app uses, in both modes", () => {
    for (const hex of used()) {
      expect(light[hex], `--tone-${hex}`).toBeDefined();
      expect(dark[hex], `--tone-${hex} (dark)`).toBeDefined();
    }
  });

  it("keeps light mode exactly as it was: a tone's light value is its own colour", () => {
    for (const [hex, value] of Object.entries(light)) expect(value, `--tone-${hex}`).toBe(`#${hex}`);
  });

  it("works every dark value out with darkTone", () => {
    for (const [hex, value] of Object.entries(dark)) expect(value, `--tone-${hex}`).toBe(darkTone(`#${hex}`));
  });

  it("darkTone: a grey follows the palette, a pale tint becomes a dark fill of its hue, a dark text shade a light one", () => {
    expect(darkTone("#727587")).toBe("var(--shell-text-500)");
    expect(darkTone("#f1f5f9")).toBe("var(--shell-line-100)");
    expect(darkTone("#fafbfc")).toBe("var(--shell-surface)");
    const fill = darkTone("#fef2f2"); // red-50: a dark red
    expect(fill).toMatch(/^#[0-9a-f]{6}$/);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g);
    expect(r + g + b).toBeLessThan(150);
    expect(darkTone("#16a34a")).toBe("#16a34a"); // a mid green reads as it is
    expect(darkTone("#d9374a")).toBe("#d9374a"); // the danger button's red keeps its white text
  });
});
