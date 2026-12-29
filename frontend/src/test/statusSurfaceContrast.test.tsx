/**
 * Status surfaces must pair `bg-*-soft` with the contrast-checked
 * `text-*-content` token, not the mid-tone accent colour.
 *
 * Measured before this guard (light theme): warning badge 3.07:1 and info
 * badge 3.84:1 -- below WCAG AA 4.5:1 for their 9-10px text. The dialog close
 * icon was 2.56:1. The *-content tokens are the pair the status backgrounds
 * were designed around (see tokens.css / base.css).
 *
 * The primary action button is guarded at the token level instead of by
 * class name: the button renders `bg-primary text-primary-foreground`, and
 * `text-primary-foreground` is an alias of `--action-primary-content`, so
 * the pair that actually ships is only visible in tokens.css. The dark theme
 * declared `--action-primary-content: #000000` on `--action-primary`
 * (`--accent-500`, #4f52e3) -- 3.65:1, below WCAG AA. The background was
 * fine; only the content colour was wrong.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import "@/i18n";

import { badgeVariants } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

describe("status surface contrast contract", () => {
  it.each([
    ["warning", "text-warning-content"],
    ["info", "text-info-content"],
    ["danger", "text-danger-content"],
    ["success", "text-success-content"],
  ] as const)("%s badge pairs its background with the content token", (variant, token) => {
    expect(badgeVariants({ variant })).toContain(token);
  });

  it("dialog close button uses theme tokens instead of a fixed low-contrast slate", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>العنوان</DialogTitle>
          <DialogDescription>الوصف</DialogDescription>
          نص
        </DialogContent>
      </Dialog>,
    );

    const close = screen.getByRole("button", { name: /إغلاق|close/i });
    expect(close.className).toContain("text-content-secondary");
    expect(close.className).not.toContain("text-slate-400");
  });
});

/* ---------------------------------------------------------------------------
 * Token-level contrast gate
 *
 * The guards above assert on class names. The primary action needs the
 * measured pair instead, because the colours live behind two custom
 * properties that the button only aliases.
 * ------------------------------------------------------------------------- */

/** The custom properties declared by one block, keyed by property name. */
type Scope = Record<string, string>;

const TOKENS_CSS = readFileSync(join(__dirname, "..", "styles", "tokens.css"), "utf-8");

/** Strips comments so the prose inside a block is not read as a declaration. */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** The `}` that closes the block opened at `open`. */
function blockEnd(source: string, open: number): number {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return source.length - 1;
}

/**
 * The top-level blocks of the stylesheet, in source order.
 *
 * At-rules are skipped: their contents are not part of the token layer.
 */
function parseBlocks(css: string): { selector: string; scope: Scope }[] {
  const source = stripComments(css);
  const blocks: { selector: string; scope: Scope }[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] !== "{") continue;
    const end = blockEnd(source, index);
    const selector = source.slice(start, index).trim();
    if (selector && !selector.startsWith("@")) {
      blocks.push({
        selector,
        scope: parseDeclarations(source.slice(index + 1, end)),
      });
    }
    index = end;
    start = end + 1;
  }
  return blocks;
}

/** The custom properties of a block body. */
function parseDeclarations(body: string): Scope {
  const scope: Scope = {};
  for (const declaration of body.split(";")) {
    const separator = declaration.indexOf(":");
    if (separator === -1) continue;
    const name = declaration.slice(0, separator).trim();
    if (!name.startsWith("--")) continue;
    scope[name] = declaration.slice(separator + 1).trim();
  }
  return scope;
}

/** The selectors of a block, split on the commas of a selector list. */
function selectorList(selector: string): string[] {
  return selector.split(",").map((part) => part.trim());
}

const BLOCKS = parseBlocks(TOKENS_CSS);

/**
 * Every `:root`-scoped declaration, merged in source order: the colour ramps
 * and the default accent (`:root` maps `--accent-*` onto indigo). The
 * swappable accents are their own blocks and are outside this gate.
 */
const ROOT_SCOPE: Scope = {};
for (const block of BLOCKS) {
  if (!selectorList(block.selector).includes(":root")) continue;
  Object.assign(ROOT_SCOPE, block.scope);
}

/**
 * The semantic block of a theme.
 *
 * The stylesheet declares several `[data-theme="dark"]` blocks (semantic
 * tokens, depth, the legacy bridge, the browser chrome). The semantic one
 * owns the action tokens, so it is the block that declares
 * `--action-primary`; if that ever moves, the guard fails loudly instead of
 * reading the wrong block.
 */
function themeScope(theme: "light" | "dark"): Scope {
  const attribute = `[data-theme="${theme}"]`;
  const owners = BLOCKS.filter(
    (block) =>
      selectorList(block.selector).includes(attribute) &&
      block.scope["--action-primary"] !== undefined,
  );
  if (owners.length === 0) {
    throw new Error(`no [data-theme="${theme}"] block declares --action-primary`);
  }
  // The last declaration wins, as it does in the cascade.
  return owners[owners.length - 1].scope;
}

/**
 * Resolves a custom property to its literal value through `var()` chains.
 * The scopes are searched in order, so the theme wins over the ramp.
 */
function resolve(name: string, scopes: Scope[], seen: Set<string> = new Set()): string {
  if (seen.has(name)) throw new Error(`custom property ${name} refers to itself`);
  seen.add(name);
  for (const scope of scopes) {
    const value = scope[name];
    if (value === undefined) continue;
    const reference = value.match(/^var\(\s*(--[a-z0-9-]+)\s*\)$/i);
    if (!reference) return value;
    return resolve(reference[1], scopes, seen);
  }
  throw new Error(`custom property ${name} is not declared`);
}

/** The channels of an opaque #rgb / #rrggbb colour. */
function parseHex(hex: string): { r: number; g: number; b: number } {
  const digits = hex.replace("#", "");
  const full =
    digits.length === 3
      ? digits
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : digits;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`${hex} is not an opaque hex colour`);
  }
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

/**
 * WCAG 2.x relative luminance.
 *
 * L = 0.2126 R + 0.7152 G + 0.0722 B, where each channel c (0..1) is
 * c / 12.92 when c <= 0.03928 and ((c + 0.055) / 1.055) ** 2.4 otherwise.
 */
function luminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * WCAG 2.x contrast ratio between two opaque colours:
 * (L_lighter + 0.05) / (L_darker + 0.05). AA for body text is 4.5:1.
 */
function contrastRatio(foreground: string, background: string): number {
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The action background, its content colour and the ratio between them. */
function actionPair(theme: "light" | "dark") {
  const scopes = [themeScope(theme), ROOT_SCOPE];
  const background = resolve("--action-primary", scopes);
  const content = resolve("--action-primary-content", scopes);
  return { background, content, ratio: contrastRatio(content, background) };
}

/* ---------------------------------------------------------------------------
 * Per-accent gate
 *
 * The accent is swappable: `--accent-500` resolves to indigo, violet, cyan,
 * emerald or gold depending on `data-accent`. A gate that only measures the
 * default accent therefore measures one fifth of the shipped themes, and the
 * other four can regress unnoticed -- which is exactly how white text on the
 * accent slipped through: it reads 5.76:1 on indigo-500 but 2.42:1 on gold-500.
 *
 * Every accent block is therefore measured on its own, in the theme that owns
 * the filled surfaces (the dark theme), on every step a filled accent surface
 * can take.
 * ------------------------------------------------------------------------- */

/** The accent names the repository ships. */
const ACCENTS = ["indigo", "violet", "cyan", "emerald", "gold"] as const;

/**
 * The scope of one accent block.
 *
 * The indigo block doubles as the `:root` default (`:root,
 * [data-accent="indigo"]`), so the same helper serves both the default accent
 * and the four swappable ones.
 */
function accentScope(accent: string): Scope {
  const attribute = `[data-accent="${accent}"]`;
  const owners = BLOCKS.filter((block) => selectorList(block.selector).includes(attribute));
  if (owners.length === 0) {
    throw new Error(`no ${attribute} block declares the accent`);
  }
  return owners[owners.length - 1].scope;
}

/** Resolves a token inside one theme and one accent. */
function resolveIn(theme: "light" | "dark", accent: string, name: string): string {
  return resolve(name, [themeScope(theme), accentScope(accent), ROOT_SCOPE]);
}

/** Resolves a token that does not depend on the accent. */
function resolveTheme(theme: "light" | "dark", name: string): string {
  return resolve(name, [themeScope(theme), ROOT_SCOPE]);
}

/** A measured pair: the two colours and the ratio between them. */
function pair(foreground: string, background: string) {
  return { foreground, background, ratio: contrastRatio(foreground, background) };
}

/** The four pairs a filled accent surface ships with in the dark theme. */
function filledAccentPairs(accent: string) {
  const content = resolveIn("dark", accent, "--action-primary-content");
  const onAccent = resolveIn("dark", accent, "--content-on-accent");
  return {
    "primary action": pair(content, resolveIn("dark", accent, "--action-primary")),
    "primary action hover": pair(content, resolveIn("dark", accent, "--action-primary-hover")),
    "primary action active": pair(content, resolveIn("dark", accent, "--action-primary-active")),
    "content on accent": pair(onAccent, resolveIn("dark", accent, "--accent-500")),
  };
}

describe("primary action contrast contract", () => {
  it("dark theme primary action content meets WCAG AA on its background", () => {
    const { background, content, ratio } = actionPair("dark");
    console.log(
      `dark  --action-primary ${background} / --action-primary-content ${content} -> ${ratio.toFixed(2)}:1`,
    );
    expect(
      ratio,
      `dark --action-primary-content ${content} on --action-primary ${background} measures ${ratio.toFixed(2)}:1, below WCAG AA 4.5:1`,
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("light theme primary action content still meets WCAG AA on its background", () => {
    const { background, content, ratio } = actionPair("light");
    console.log(
      `light --action-primary ${background} / --action-primary-content ${content} -> ${ratio.toFixed(2)}:1`,
    );
    expect(
      ratio,
      `light --action-primary-content ${content} on --action-primary ${background} measures ${ratio.toFixed(2)}:1, below WCAG AA 4.5:1`,
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe("swappable accent contrast contract", () => {
  it.each(ACCENTS)(
    "dark theme %s accent keeps every filled accent surface at WCAG AA",
    (accent) => {
      // The per-accent ink has to live in the accent block itself: the same
      // accent-500 step needs a light label on indigo and a dark one on gold.
      // Without it the dark theme would ship white labels on four of the five
      // accents (2.42:1 on gold-500).
      expect(
        Object.keys(accentScope(accent)),
        `[data-accent="${accent}"] must declare --accent-content`,
      ).toContain("--accent-content");

      const pairs = filledAccentPairs(accent);

      // Logged before the assertions so one run prints the whole table even
      // when the first pair already fails.
      for (const [label, measured] of Object.entries(pairs)) {
        console.log(
          `dark  ${accent.padEnd(7)} ${label.padEnd(21)} ${measured.foreground} on ${measured.background} -> ${measured.ratio.toFixed(2)}:1`,
        );
      }

      for (const [label, measured] of Object.entries(pairs)) {
        expect(
          measured.ratio,
          `dark ${accent} ${label}: ${measured.foreground} on ${measured.background} measures ${measured.ratio.toFixed(2)}:1, below WCAG AA 4.5:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it("dark theme danger action label reads on the danger surface and its hover step", () => {
    const content = resolveTheme("dark", "--action-danger-content");
    const pairs = {
      "danger action": pair(content, resolveTheme("dark", "--action-danger")),
      "danger action hover": pair(content, resolveTheme("dark", "--action-danger-hover")),
    };

    for (const [label, measured] of Object.entries(pairs)) {
      console.log(
        `dark  ${"rose".padEnd(7)} ${label.padEnd(21)} ${measured.foreground} on ${measured.background} -> ${measured.ratio.toFixed(2)}:1`,
      );
    }

    for (const [label, measured] of Object.entries(pairs)) {
      expect(
        measured.ratio,
        `dark ${label}: ${measured.foreground} on ${measured.background} measures ${measured.ratio.toFixed(2)}:1, below WCAG AA 4.5:1`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("dark theme tertiary content reads on the canvas and on the sunken surface", () => {
    const tertiary = resolveTheme("dark", "--content-tertiary");
    const pairs = {
      "--surface-canvas": pair(tertiary, resolveTheme("dark", "--surface-canvas")),
      "--surface-sunken": pair(tertiary, resolveTheme("dark", "--surface-sunken")),
    };

    for (const [label, measured] of Object.entries(pairs)) {
      console.log(
        `dark  ${"tertiary".padEnd(7)} ${label.padEnd(21)} ${measured.foreground} on ${measured.background} -> ${measured.ratio.toFixed(2)}:1`,
      );
    }

    for (const [label, measured] of Object.entries(pairs)) {
      expect(
        measured.ratio,
        `dark --content-tertiary ${tertiary} on ${label} ${measured.background} measures ${measured.ratio.toFixed(2)}:1, below WCAG AA 4.5:1`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/**
 * The SHIPPED filled buttons.
 *
 * The token-level gate above can only see tokens a COMPONENT reads, and the
 * review found two that nothing read: the danger and active action tokens
 * were fixed while the painted button still went `bg-danger text-white` --
 * white on rose-400 in the dark theme, 2.69:1. A gate that measures a dead
 * token reports green next to a broken button, so this gate reads the
 * component's own variant strings and measures the pair they actually paint.
 */
describe("shipped filled button contrast contract", () => {
  const BUTTON_SOURCE = readFileSync(
    join(__dirname, "..", "components", "ui", "button.tsx"),
    "utf-8",
  );

  /** The class string of one cva variant, as it is written in the source. */
  function variantClasses(variant: string): string {
    const marker = new RegExp(`\\b${variant}:\\s*"([^"]*)"`).exec(BUTTON_SOURCE);
    if (!marker) throw new Error(`button.tsx has no "${variant}" variant`);
    return marker[1];
  }

  const FILLED = [
    { variant: "primary", token: "primary" },
    { variant: "danger", token: "danger" },
    { variant: "success", token: "success" },
    { variant: "warning", token: "warning" },
  ] as const;

  it.each(FILLED)(
    "the $variant button paints its own action surface and content tokens",
    ({ variant, token }) => {
      const classes = variantClasses(variant);
      expect(
        classes,
        `the ${variant} button must paint bg-action-${token}, not a status colour`,
      ).toContain(`bg-action-${token}`);
      expect(
        classes,
        `the ${variant} button must paint text-action-${token}-content, not a literal text-white`,
      ).toContain(`text-action-${token}-content`);
      expect(
        classes,
        `the ${variant} button must not paint a literal text-white over a status colour`,
      ).not.toMatch(/\btext-white\b/);
    },
  );

  it.each(FILLED)(
    "the $variant button label reads on its surface and its hover step in both themes",
    ({ token }) => {
      for (const theme of ["light", "dark"] as const) {
        const content = resolveTheme(theme, `--action-${token}-content`);
        const surfaces = {
          [`--action-${token}`]: resolveTheme(theme, `--action-${token}`),
          [`--action-${token}-hover`]: resolveTheme(theme, `--action-${token}-hover`),
        };
        for (const [label, surface] of Object.entries(surfaces)) {
          const measured = pair(content, surface);
          console.log(
            `${theme.padEnd(5)} ${token.padEnd(7)} ${label.padEnd(24)} ${content} on ${surface} -> ${measured.ratio.toFixed(2)}:1`,
          );
          expect(
            measured.ratio,
            `${theme} --action-${token}-content ${content} on ${label} ${surface} measures ${measured.ratio.toFixed(2)}:1, below WCAG AA 4.5:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );
});
