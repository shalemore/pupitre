import type { ImportedTheme } from "@pupitre/desktop-api";
import { desktop } from "@pupitre/desktop-api/client";
import { DEFAULT_LOCALE, type SupportedLocale } from "@pupitre/i18n";
import { DEFAULT_SETTINGS, type Settings } from "@pupitre/settings";
import { toHex } from "@pupitre/utils";
import { Result, Schema } from "effect";
import { createMemo, createRoot, createSignal } from "solid-js";
import { readToken } from "@/lib/tokens";

/** The schemes a theme can provide; following the system is a choice of the app, not of a theme. */
type ColorScheme = Exclude<Settings["colorScheme"], "system">;

/**
 * A theme's text: one string for every language, or text keyed by the app's locale codes. A
 * language the theme leaves out falls back to the app's default locale, then to the first text
 * it gives.
 */
export type LocalizedText = string | Partial<Record<SupportedLocale, string>>;

/** Where a theme comes from: the app bundle, the global themes folder, or the open project's. */
type ThemeSource = "builtin" | ImportedTheme["source"];

export interface ThemeInfo {
  /** Value stored in settings: the folder name for a built-in theme, `source:folder` otherwise. */
  id: string;
  /** Folder name under src/renderer/themes, or in an imported theme root. */
  name: string;
  /** Where the theme was found. */
  source: ThemeSource;
  /** The name shown in settings, in the language of the window. */
  names: LocalizedText;
  /** What the theme is, for later use; the settings do not show it yet. */
  descriptions: LocalizedText | undefined;
  /** Color schemes the theme provides, read from its `color-scheme` declaration. */
  schemes: readonly ColorScheme[];
}

const localizedTextSchema = Schema.Union([
  Schema.NonEmptyString,
  Schema.Record(Schema.String, Schema.NonEmptyString),
]);

/** The fields of a theme's optional `theme.json`, next to its `index.css`. */
export const themeMetaFields = {
  name: localizedTextSchema,
  description: Schema.optional(localizedTextSchema),
} as const;

export const themeMetaSchema = Schema.Struct(themeMetaFields);

const decodeThemeMeta = Schema.decodeUnknownResult(themeMetaSchema);

/** The text in the window's language: exact, then the default locale, then the first it gives. */
export function localizedText(
  text: LocalizedText | undefined,
  locale: SupportedLocale,
): string | undefined {
  if (text === undefined) return undefined;
  if (typeof text === "string") return text;
  return text[locale] ?? text[DEFAULT_LOCALE] ?? Object.values(text).at(0);
}

/** The theme's name for the window's language, or its folder name when it gives none. */
export function themeDisplayName(theme: ThemeInfo, locale: SupportedLocale): string {
  return localizedText(theme.names, locale) ?? theme.name;
}

/** The theme's localized description, if its `theme.json` provides one. */
export function themeDescription(theme: ThemeInfo, locale: SupportedLocale): string | undefined {
  return theme.descriptions === undefined ? undefined : localizedText(theme.descriptions, locale);
}

/**
 * Every theme is src/renderer/themes/<name>/index.css. Vite inlines the processed CSS (relative
 * url()s to fonts or images next to the theme keep working), and the active one is injected into
 * the `document-theme` cascade layer: above the app defaults, below the user's preferences.
 */
const themeStyles = import.meta.glob<string>("../themes/*/index.css", {
  query: "?inline",
  import: "default",
  eager: true,
});

/**
 * A theme's optional metadata, next to its stylesheet. It carries the name shown in settings and
 * the description kept for later use; a theme without one is named after its folder. The themes
 * under src/renderer/themes ship with the app, and the tests require each of them to name and
 * describe every locale; a theme installed from outside may leave languages out and falls back.
 */
const themeMeta = import.meta.glob<unknown>("../themes/*/theme.json", {
  import: "default",
  eager: true,
});

/** The built-in folder the default settings point at. */
export const DEFAULT_THEME = DEFAULT_SETTINGS.theme;

function themeName(path: string): string {
  return path.split("/").at(-2) ?? "";
}

interface ThemeMetadata {
  names: LocalizedText;
  descriptions: LocalizedText | undefined;
}

function themeMetadata(name: string): ThemeMetadata {
  const meta = themeMeta[`../themes/${name}/theme.json`];
  const parsed = meta === undefined ? undefined : decodeThemeMeta(meta);
  if (parsed === undefined || Result.isFailure(parsed)) {
    return { names: name, descriptions: undefined };
  }
  return { names: parsed.success.name, descriptions: parsed.success.description };
}

/**
 * Reads the schemes a theme declares with the standard `color-scheme` property on :root, e.g.
 * `color-scheme: light dark`. Comments are removed first, because theme guides quote
 * `@media (prefers-color-scheme: dark)` in prose and a comment must not count as a declaration.
 * Values are kept in the order declared; a theme without one is treated as light only.
 */
export function readColorScheme(css: string): ColorScheme[] {
  const source = css.replaceAll(/\/\*[\s\S]*?\*\//g, "");
  for (const [, body = ""] of source.matchAll(/(?:^|[\s,}])(?::root|html)[^{}]*\{([^{}]*)\}/gi)) {
    const declared = /(?:^|[^-a-z])color-scheme\s*:\s*([^;]+)/i.exec(body)?.[1];
    if (declared === undefined) continue;
    const schemes = declared
      .trim()
      .split(/\s+/)
      .filter((scheme): scheme is ColorScheme => scheme === "light" || scheme === "dark");
    if (schemes.length > 0) return schemes;
  }
  return ["light"];
}

const builtInCss: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(themeStyles).map(([path, css]) => [themeName(path), css]),
);

const builtInThemes: readonly ThemeInfo[] = Object.entries(themeStyles).map(
  ([path, css]): ThemeInfo => {
    const name = themeName(path);
    const meta = themeMetadata(name);
    return {
      id: name,
      name,
      source: "builtin",
      names: meta.names,
      descriptions: meta.descriptions,
      schemes: readColorScheme(css),
    };
  },
);

/** The folders the main process found in the global and project theme folders, and their CSS. */
const [imported, setImported] = createSignal<readonly ImportedTheme[]>(desktop.initialState.themes);

void desktop.invoke("themes:list").then(setImported);
desktop.on("themes:changed", (list) => setImported(list));

function importedThemeInfo(theme: ImportedTheme): ThemeInfo {
  const parsed = decodeThemeMeta(theme.meta);
  return {
    id: `${theme.source}:${theme.folder}`,
    name: theme.folder,
    source: theme.source,
    names: Result.isSuccess(parsed) ? parsed.success.name : theme.folder,
    descriptions: Result.isSuccess(parsed) ? parsed.success.description : undefined,
    schemes: readColorScheme(theme.css),
  };
}

/**
 * The built-in themes and the folders in the global and project theme folders, merged once per
 * change: settings read the list several times while they render, and each imported theme's CSS
 * is scanned for its color scheme.
 */
const allThemes = createRoot(() =>
  createMemo(() => {
    const all = [...builtInThemes, ...imported().map(importedThemeInfo)];
    return [
      ...all.filter((theme) => theme.id === DEFAULT_THEME),
      ...all
        .filter((theme) => theme.id !== DEFAULT_THEME)
        .toSorted((a, b) => a.id.localeCompare(b.id)),
    ];
  }),
);

export function themes(): readonly ThemeInfo[] {
  return allThemes();
}

/**
 * The element that carries the active theme, found in the document rather than kept in a module
 * variable: a second instance of this module, such as one a hot update leaves behind, must still
 * find the CSS the window is showing.
 */
function themeStyleElement(): HTMLStyleElement {
  const found = document.querySelector("style[data-theme-style]");
  if (found instanceof HTMLStyleElement) return found;
  const element = document.createElement("style");
  element.dataset["themeStyle"] = "";
  document.head.append(element);
  return element;
}

function cssFor(id: string): string | undefined {
  const found = imported().find((theme) => `${theme.source}:${theme.folder}` === id);
  return found?.css ?? builtInCss[id];
}

/**
 * The stylesheet of a theme: the folder the main process found, or the one built in. Read it where
 * a change is tracked, such as the compute function of an effect; a theme folder that changes while
 * the app runs replaces the CSS of the theme that uses it.
 */
export function themeCss(id: string): string {
  return cssFor(id) ?? cssFor(DEFAULT_THEME) ?? "";
}

function hasBalancedCss(css: string): boolean {
  let depth = 0;
  let quote: '"' | "'" | undefined;
  let inComment = false;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i++;
      }
      continue;
    }
    if (quote !== undefined) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === "/" && next === "*") {
      inComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth < 0) return false;
    }
  }
  return !inComment && quote === undefined && depth === 0;
}

/** Puts a theme's stylesheet in the document. */
export function applyThemeCss(css: string): void {
  const safeCss = hasBalancedCss(css) ? css : (cssFor(DEFAULT_THEME) ?? "");
  if (safeCss !== css) console.warn("Ignored malformed theme CSS and fell back to default theme");
  themeStyleElement().textContent = `@layer document-theme {\n${safeCss}\n}`;
}

/**
 * The stylesheet of the theme in use, in the cascade layer it is applied in. A page built outside
 * this window, such as an exported HTML file, has its own stylesheets; this gives it the theme
 * without reading back through the document's CSSOM.
 */
export function activeThemeCss(): string {
  const element = document.querySelector("style[data-theme-style]");
  return element instanceof HTMLStyleElement ? (element.textContent ?? "") : "";
}

function safeHex(value: string, fallback: string): string {
  if (value === "") return fallback;
  try {
    return toHex(value);
  } catch {
    return fallback;
  }
}

/** The active theme's canvas and secondary text colors, for the window background and caption buttons. */
export function readWindowColors(): { background: string; symbol: string } {
  const style = getComputedStyle(document.documentElement);
  return {
    background: safeHex(readToken(style, "ui-surface-1"), "#ffffff"),
    symbol: safeHex(readToken(style, "ui-text-secondary"), "#000000"),
  };
}
