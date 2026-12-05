import { LOCALE_CODES } from "@pupitre/i18n";
import { Effect, Option, Schema } from "effect";

/** A setting the file may leave out or get wrong falls back to the value it would have without one. */
const withDefault = <S extends Schema.Constraint>(schema: S, fallback: S["Type"]) => {
  const defaulted = Schema.withDecodingDefault(Effect.succeed(fallback))(schema);
  return Schema.catchDecoding<typeof defaulted>(() => Effect.succeed(Option.some(fallback)))(
    defaulted,
  );
};

/**
 * The range and step of every setting that is a number on a slider, shared with the settings
 * window so that what the window offers is what the settings file may hold.
 */
export const SETTING_RANGES = {
  fontSize: { min: 10, max: 32, step: 1 },
  lineHeight: { min: 1, max: 3, step: 0.05 },
  zoom: { min: 50, max: 300, step: 10 },
  immersiveGap: { min: 0, max: 24, step: 1 },
} as const;

/** What Ctrl+plus, Ctrl+minus and Ctrl+wheel step through, the way a browser does. */
export const ZOOM_STEPS = [
  SETTING_RANGES.zoom.min,
  60,
  70,
  80,
  90,
  100,
  110,
  125,
  150,
  175,
  200,
  250,
  SETTING_RANGES.zoom.max,
] as const;

/** The zoom setting is a percentage; hosts want the factor it means. */
export function zoomFactor(percent: number): number {
  return percent / 100;
}

/**
 * The single definition of every setting and its default. The settings file only stores values
 * the user changed; a missing or invalid value falls back to its own default through `.catch`, so
 * one bad entry never discards the rest of the file. Unknown keys are ignored.
 */
const SETTINGS_FIELDS = {
  // General
  locale: withDefault(Schema.Literals(["auto", ...LOCALE_CODES]), "auto"),
  startup: withDefault(Schema.Literals(["welcome", "last-file", "new-file"]), "welcome"),
  autoSave: withDefault(Schema.Boolean, false),
  autoCheckUpdates: withDefault(Schema.Boolean, true),

  // Appearance
  colorScheme: withDefault(Schema.Literals(["system", "light", "dark"]), "light"),
  /** Theme folder name, see src/renderer/themes. */
  theme: withDefault(Schema.NonEmptyString, "pupitre"),
  /** Theme used while the dark color scheme is active; empty means the same as `theme`. */
  darkTheme: withDefault(Schema.String, ""),
  /** Font of menus, sidebar and dialogs; empty means the platform's interface font. */
  uiFont: withDefault(Schema.String, ""),
  animations: withDefault(Schema.Literals(["system", "on", "off"]), "system"),
  /** Whether plugin styles and canvases draw; the way out when one of them misbehaves. */
  pluginEffects: withDefault(Schema.Boolean, true),
  /** Zoom of the main window in percent; Ctrl+plus, Ctrl+minus and Ctrl+wheel step it. */
  zoom: withDefault(
    Schema.Number.check(
      Schema.isBetween({ minimum: SETTING_RANGES.zoom.min, maximum: SETTING_RANGES.zoom.max }),
    ),
    100,
  ),
  /** Read when a window is created, so a change applies to windows opened afterwards. */
  windowStyle: withDefault(Schema.Literals(["classic", "immersive"]), "classic"),
  /**
   * Whether each document opens in a tab of its own; off, opening a document replaces the one on
   * show, after the prompt its unsaved changes ask for.
   */
  tabs: withDefault(Schema.Boolean, false),
  /** Whether a window with tabs keeps the tab bar hidden while only one document is open. */
  hideSingleTab: withDefault(Schema.Boolean, true),
  /** Gap the document card keeps to the window edges, its title bar and its sidebars, in px. */
  immersiveGap: withDefault(
    Schema.Number.check(
      Schema.isBetween({
        minimum: SETTING_RANGES.immersiveGap.min,
        maximum: SETTING_RANGES.immersiveGap.max,
      }),
    ),
    8,
  ),
  sidebarVisible: withDefault(Schema.Boolean, true),
  /** Whether the folder shows the first lines of each file under its name. */
  sidebarPreview: withDefault(Schema.Boolean, false),
  /** Whether the folder also shows the entries the system or another tool hides. */
  showHidden: withDefault(Schema.Boolean, false),
  /** How the folder orders the entries of the open folder. */
  folderSort: withDefault(Schema.Literals(["name", "modified", "created"]), "name"),
  /** Folder and outline in two sidebars, one at each edge, or as tabs of one sidebar. */
  sidebarLayout: withDefault(Schema.Literals(["split", "combined"]), "split"),
  /**
   * An immersive window folds its sidebars away while the user writes, unless they are pinned. Each
   * edge has its own pin, so in the split layout the folder and the outline fold independently; a
   * combined layout only has the start one.
   */
  sidebarPinnedStart: withDefault(Schema.Boolean, false),
  sidebarPinnedEnd: withDefault(Schema.Boolean, false),
  /**
   * A classic window keeps its sidebars open unless they are collapsed. The state is kept apart
   * from the immersive pin, which means the opposite and has its own default, so that changing the
   * window style leaves each style's sidebars as the user left them.
   */
  sidebarCollapsedStart: withDefault(Schema.Boolean, false),
  sidebarCollapsedEnd: withDefault(Schema.Boolean, false),
  showWordCount: withDefault(Schema.Boolean, true),
  focusMode: withDefault(Schema.Boolean, false),
  /** Whether focus mode keeps the line being written sharp, or the whole block around it. */
  focusModeGrain: withDefault(Schema.Literals(["line", "block"]), "line"),
  typewriterMode: withDefault(Schema.Boolean, false),
  /** Where typewriter mode holds the line being written. */
  typewriterPosition: withDefault(Schema.Literals(["center", "top", "bottom"]), "center"),
  /** Whether it holds that place for the first and the last line too, which takes room above and below. */
  typewriterFixed: withDefault(Schema.Boolean, true),
  /** Shows the Markdown source instead of the rendered document while typing. */
  sourceMode: withDefault(Schema.Boolean, false),

  // Editor; an empty font name means "use the theme's font"
  bodyFont: withDefault(Schema.String, ""),
  fallbackFont: withDefault(Schema.String, ""),
  codeFont: withDefault(Schema.String, ""),
  fontSize: withDefault(
    Schema.Number.check(
      Schema.isBetween({
        minimum: SETTING_RANGES.fontSize.min,
        maximum: SETTING_RANGES.fontSize.max,
      }),
    ),
    14,
  ),
  lineHeight: withDefault(
    Schema.Number.check(
      Schema.isBetween({
        minimum: SETTING_RANGES.lineHeight.min,
        maximum: SETTING_RANGES.lineHeight.max,
      }),
    ),
    1.75,
  ),
  contentWidth: withDefault(Schema.Literals(["compact", "normal", "wide", "full"]), "normal"),
  spellcheck: withDefault(Schema.Boolean, false),
  cursorShape: withDefault(Schema.Literals(["bar", "block", "underline"]), "bar"),
  /** `system` keeps the platform's own caret blinking. */
  cursorBlink: withDefault(Schema.Literals(["system", "smooth", "off"]), "system"),
  scrollbar: withDefault(Schema.Literals(["auto", "always", "never"]), "auto"),
  scrollFade: withDefault(Schema.Boolean, false),
  /** Types curly quotes instead of straight ones, except in code, math and front matter. */
  smartQuotes: withDefault(Schema.Boolean, false),
  /** Types en and em dashes and an ellipsis for `--`, `---` and `...`, except in code, math and front matter. */
  smartDashes: withDefault(Schema.Boolean, false),
  /** Pairs Markdown markers such as `*` and `$` as well as brackets and quotes. */
  autoPairMarkdown: withDefault(Schema.Boolean, false),
  /** Whether an exported PDF numbers its pages at the foot. */
  pdfPageNumbers: withDefault(Schema.Boolean, false),
  pdfPageSize: withDefault(Schema.Literals(["a4", "letter", "legal"]), "a4"),
  pdfMargin: withDefault(Schema.Literals(["none", "narrow", "normal", "wide"]), "normal"),

  // How Markdown is written, matching the remark-stringify options of the same meaning
  bulletMarker: withDefault(Schema.Literals(["-", "*", "+"]), "-"),
  emphasisMarker: withDefault(Schema.Literals(["*", "_"]), "*"),
  strongMarker: withDefault(Schema.Literals(["*", "_"]), "*"),
  fenceMarker: withDefault(Schema.Literals(["`", "~"]), "`"),
  ruleMarker: withDefault(Schema.Literals(["-", "*", "_"]), "-"),
  incrementListMarker: withDefault(Schema.Boolean, true),
  lineEnding: withDefault(Schema.Literals(["auto", "lf", "crlf"]), "auto"),
  imageFolder: withDefault(Schema.NonEmptyString, "assets"),
} as const;

export const settingsSchema = Schema.Struct(SETTINGS_FIELDS);

export type Settings = typeof settingsSchema.Type;
export type SettingKey = keyof Settings;
export type ContentWidth = Settings["contentWidth"];

/** The width of the reading column each `contentWidth` choice asks for. */
export const CONTENT_WIDTHS: Record<ContentWidth, string> = {
  compact: "42rem",
  normal: "52rem",
  wide: "64rem",
  full: "none",
};

export const SETTING_KEYS: readonly SettingKey[] = Object.keys(SETTINGS_FIELDS).filter(
  (key): key is SettingKey => typeof key === "string" && Object.hasOwn(SETTINGS_FIELDS, key),
);

/** Where a folder keeps its own settings, relative to the folder; the format is that of the global file. */
export const WORKSPACE_FILE = ".pupitre/settings.json";

/**
 * What belongs to the app and not to a folder: both are read before any folder is open, or have
 * nothing to do with one. Every other setting can be given a value of its own for a folder.
 */
const APP_KEYS: readonly SettingKey[] = [
  "startup",
  "autoCheckUpdates",
  "sourceMode",
  "tabs",
  "hideSingleTab",
];

export function isWorkspaceKey(key: string): boolean {
  return !APP_KEYS.some((appKey) => appKey === key);
}
export const DEFAULT_SETTINGS: Settings = Schema.decodeUnknownSync(settingsSchema)({});

/** The settings a check box can stand for, which are the ones a menu shows as checked or not. */
export type BooleanSettingKey = {
  [K in SettingKey]: Settings[K] extends boolean ? K : never;
}[SettingKey];

const BOOLEAN_SETTING_KEYS = new Set<string>(
  SETTING_KEYS.filter((key) => typeof DEFAULT_SETTINGS[key] === "boolean"),
);

export function isBooleanSettingKey(value: unknown): value is BooleanSettingKey {
  return typeof value === "string" && BOOLEAN_SETTING_KEYS.has(value);
}

/** Reads a parsed settings file; anything that is not an object counts as "nothing changed". */
export function resolveSettings(file: unknown): Settings {
  // A file that is not an object at all (a truncated write, an older format) reads as no changes
  return Option.getOrElse(Schema.decodeUnknownOption(settingsSchema)(file), () => DEFAULT_SETTINGS);
}

/** A settings file: an object that holds the settings that differ from what they would be without it. */
export const settingsFileSchema = withDefault(Schema.Record(Schema.String, Schema.Unknown), {});

/** A settings file as the app edits it: the decoded record, copied so its keys may come and go. */
export function parseSettingsFile(value: unknown): Record<string, unknown> {
  return { ...Schema.decodeUnknownSync(settingsFileSchema)(value) };
}

/**
 * A classic window used to keep its collapsed sidebars in the keys the immersive pin reads, where
 * the same value means the opposite. Moves that state into the classic keys, so that what the
 * window shows now survives, and drops it from the pin, which then starts from its own default.
 * Says whether the file changed.
 */
export function splitSidebarState(file: Record<string, unknown>, classic: boolean): boolean {
  if (!classic) return false;
  let changed = false;
  for (const side of ["Start", "End"] as const) {
    const pinned = `sidebarPinned${side}`;
    if (!(pinned in file)) continue;
    const collapsed = `sidebarCollapsed${side}`;
    // An open sidebar needs no entry; it is what a classic window shows without one
    if (!(collapsed in file) && file[pinned] !== false) file[collapsed] = file[pinned];
    delete file[pinned];
    changed = true;
  }
  return changed;
}

/**
 * The file after a patch. A value equal to `unset`, what the setting is without an entry in the
 * file, is removed instead of written. `applies` limits the patch to the keys that belong in it.
 */
export function patchSettingsFile(
  file: Record<string, unknown>,
  patch: Partial<Settings>,
  unset: Settings,
  applies: (key: SettingKey) => boolean = () => true,
): Record<string, unknown> {
  const next = { ...file };
  for (const key of SETTING_KEYS) {
    if (!(key in patch) || !applies(key)) continue;
    const value = patch[key];
    if (value === undefined || Object.is(value, unset[key])) delete next[key];
    else next[key] = value;
  }
  return next;
}

export function withoutSetting(
  file: Record<string, unknown>,
  key: SettingKey,
): Record<string, unknown> {
  const { [key]: _removed, ...rest } = file;
  return rest;
}

export function isModified(settings: Settings, key: SettingKey): boolean {
  return !Object.is(settings[key], DEFAULT_SETTINGS[key]);
}
