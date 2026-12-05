import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Array as EffectArray, Option } from "effect";
import { TOKEN_NAMES } from "../src/shared/design-tokens.ts";

/**
 * Checks the promises the stylesheets make to themes:
 *
 * 1. A style rule in app.css or editor.css belongs to a cascade layer. Unlayered rules outrank
 *    every layer, so a theme could never override one. The only exceptions are the motion switch,
 *    which must beat utilities and inline transitions alike.
 * 2. A theme only reads tokens that exist. A mistyped `var(--ui-brand-hovr)` is otherwise silent:
 *    the property simply falls back to its initial value.
 *
 * Run by `pnpm run lint`, so a regression fails before it reaches a release.
 */

const APP_CSS = "src/renderer/app.css";
const THEMES = "src/renderer/themes";

function collectStylesheets(entry: string, seen = new Set<string>()): string[] {
  if (seen.has(entry)) return [];
  seen.add(entry);
  const css = stripComments(readFileSync(entry, "utf8"));
  const files = [entry];
  for (const match of css.matchAll(/@import\s+["'](\.[^"']+)["']/g)) {
    const specifier = match[1];
    if (specifier !== undefined) {
      files.push(...collectStylesheets(join(dirname(entry), specifier), seen));
    }
  }
  return files;
}

/** At-rules that are statements rather than style rules, so they may sit outside a layer. */
const TOP_LEVEL_AT_RULES = [
  "@import",
  "@source",
  "@theme",
  "@utility",
  "@property",
  "@layer",
  "@keyframes",
];

/** The motion switch is the one rule that has to outrank every layer, `!important` and all. */
const MOTION_RULES = ["@media (prefers-reduced-motion: reduce)", ':root[data-motion="off"]'];

interface Problem {
  file: string;
  line: number;
  message: string;
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

function stripComments(css: string): string {
  return css.replaceAll(/\/\*[\s\S]*?\*\//g, (comment) => comment.replaceAll(/[^\n]/g, " "));
}

/** The style rules that are not inside a `@layer` block. */
function unlayeredRules(css: string): { selector: string; index: number }[] {
  const source = stripComments(css);
  const found: { selector: string; index: number }[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === "{") {
      if (depth === 0) {
        const selector = source.slice(start, index).trim().replaceAll(/\s+/g, " ");
        const allowed =
          TOP_LEVEL_AT_RULES.some((rule) => selector.startsWith(rule)) ||
          MOTION_RULES.some((rule) => selector.startsWith(rule));
        if (!allowed) found.push({ selector, index });
      }
      depth++;
    } else if (char === "}") {
      depth--;
      if (depth === 0) start = index + 1;
    }
  }
  return found;
}

function definedTokens(css: string): Set<string> {
  const declarations = [...stripComments(css).matchAll(/(--[a-z0-9-]+)\s*:/gi)];
  return new Set(EffectArray.getSomes(declarations.map((match) => Option.fromNullishOr(match[1]))));
}

/** Every token the stylesheet reads through `var()`, with the line it reads it on. */
function usedTokens(css: string): Map<string, number> {
  const source = stripComments(css);
  const used = new Map<string, number>();
  for (const match of source.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
    const token = match[1];
    if (token === undefined) continue;
    used.set(token, lineOf(source, match.index));
  }
  return used;
}

const problems: Problem[] = [];

const appStylesheets = collectStylesheets(APP_CSS);
const known = new Set<string>();
for (const file of appStylesheets) {
  const css = readFileSync(file, "utf8");
  for (const rule of unlayeredRules(css)) {
    problems.push({
      file,
      line: lineOf(css, rule.index),
      message: `\`${rule.selector}\` is outside every layer, so no theme can override it`,
    });
  }
  for (const token of definedTokens(css)) known.add(token);
}

interface ThemeStylesheet {
  file: string;
  name: string;
  css: string;
  tokens: Set<string>;
}

// A folder without an index.css is not a theme: lib/theme.ts finds a theme by that file, and a
// folder being written may not have one yet
const themes: ThemeStylesheet[] = readdirSync(THEMES)
  .filter((name) => existsSync(join(THEMES, name, "index.css")))
  .map((name) => {
    const file = join(THEMES, name, "index.css");
    const css = readFileSync(file, "utf8");
    return { file, name, css, tokens: definedTokens(css) };
  });

/** Tokens a theme provides rather than overrides, so the app has no default to declare. */
const THEME_ONLY_TOKENS = /^--(?:alert-|md-)/;
const PROVIDED_BY_THEME = new Set(["--font-document", "--font-display"]);

function themeProblems(theme: ThemeStylesheet): Problem[] {
  const own = new Set([...known, ...theme.tokens]);
  const undeclared = [...usedTokens(theme.css)]
    .filter(([token]) => !own.has(token))
    .map(([token, line]) => ({
      file: theme.file,
      line,
      message: `\`${token}\` is not defined by the app or by this theme`,
    }));
  // A theme may add tokens of its own, but under its folder name: anything else is a typo of a
  // token the app owns, or of one the theme owns, and would silently do nothing
  const misnamed = [...theme.tokens]
    .filter((token) => !known.has(token))
    .filter((token) => !token.startsWith(`--${theme.name}-`))
    .filter((token) => !THEME_ONLY_TOKENS.test(token) && !PROVIDED_BY_THEME.has(token))
    .map((token) => ({
      file: theme.file,
      line: 1,
      message: `\`${token}\` is neither an app token nor a --${theme.name}- token of this theme`,
    }));
  return [...undeclared, ...misnamed];
}

for (const theme of themes) problems.push(...themeProblems(theme));

// Every token the renderer reads by name is declared, so renaming one in the stylesheets cannot
// leave a silent empty value behind in TypeScript.
const themeKnown = new Set<string>();
for (const theme of themes) for (const token of theme.tokens) themeKnown.add(token);
for (const token of TOKEN_NAMES) {
  if (token.startsWith("pref-")) continue;
  const name = `--${token}`;
  if (!known.has(name) && !themeKnown.has(name)) {
    problems.push({
      file: "src/shared/design-tokens.ts",
      line: 1,
      message: `\`${name}\` is read from TypeScript but no stylesheet declares it`,
    });
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`${problem.file}:${problem.line}: ${problem.message}`);
  }
  process.exit(1);
}

console.log("CSS layers and theme tokens are sound.");
