# Pupitre — Agent Guide

Pupitre is a desktop Markdown editor built with Electron, SolidJS, Tailwind CSS v4 and TypeScript.
This file is the single source of project conventions for humans and coding agents.

## Commands

| Command                       | Purpose                                                       |
| :---------------------------- | :------------------------------------------------------------ |
| `pnpm run dev`                | Start Electron with the Vite dev server (HMR)                 |
| `pnpm run build`              | Bundle main, preload and renderer into `apps/desktop/out/`    |
| `pnpm run check:bundle`       | Fail when a renderer chunk passes its size budget             |
| `pnpm run dev:web`            | Serve the web demo (renderer on the browser host)             |
| `pnpm run build:web`          | Build the web demo into `apps/desktop/out/web`                |
| `pnpm run dist`               | Build and package installers into `apps/desktop/release/`     |
| `pnpm test`                   | Run the unit tests (Vitest)                                   |
| `pnpm run test:coverage`      | Run the unit tests with coverage and check its floor          |
| `pnpm run test:e2e`           | Drive the built app with Playwright (`build` first)           |
| `pnpm run test:perf`          | Time the built app by hand, minutes long (`build`)            |
| `pnpm run bench`              | Benchmark the parser by hand, a minute long                   |
| `pnpm run typecheck`          | Type-check every project (`tsrs -b`)                          |
| `pnpm run lint`               | Check formatting, lint, CSS layers and layer boundaries       |
| `pnpm run check:css`          | Check that app.css rules sit in layers and theme tokens exist |
| `pnpm run check:architecture` | Check that no import crosses a layer boundary                 |
| `pnpm run knip`               | Find dead files, unused exports and dependencies              |
| `pnpm run audit`              | The whole gate: lint, typecheck, knip, jscpd, cycles, tests   |
| `pnpm run audit:patterns`     | Count the known problem shapes; changes nothing               |
| `pnpm run audit:cycles`       | Find runtime import cycles                                    |
| `pnpm run codemod`            | Run the type-aware ts-morph rewrites in `scripts/codemod.ts`  |
| `pnpm run fix`                | Apply formatting and safe lint fixes                          |

Before considering a change done, `pnpm run audit` (which runs `lint`, `typecheck`, `knip`,
`jscpd`, `audit:cycles` and `test`), `build` and `check:bundle` must all pass. Run
`pnpm run test:e2e` as well once the change touches the main process, the IPC contract or a flow
it covers. Keep the coverage floor: it only catches a suite that shrank, and goes up as more of
the app is covered. `bench` and `test:perf` report numbers that belong to the machine they ran on:
run them for a change that could move them, not on every pull request. `test:perf` wraps itself in
`offstage-windows`, so its windows stay off the screen on Windows.

## Effect

`effect` is the workspace's standard library: `Option`, `Result`, `Schema`, `Match` and the
collection modules replace the helpers this project used to write by hand. Import the modules you
use (`import { Option, Result, Schema } from "effect"`); reach for plain TypeScript where nothing
is gained. Pure mapping, formatting and names stay ordinary functions.

- **Lookups answer with `Option`.** A function that may find nothing — `findX`, `getX`, `parseX`,
  `detectX`, `firstX` — returns `Option<A>`, never `A | undefined`. Build with `Option.some` /
  `Option.none()` / `Option.fromNullishOr`, transform with `Option.map` / `Option.flatMap` /
  `Option.filter` / `Option.match`, combine with `Option.firstSomeOf` / `Option.all`, and test
  with `Option.isSome` / `Option.isNone`. In JSX use `Option.isSome(value) ? <X /> : null`, or
  `Option.toArray(value)` for a list. Unwrap once, at the edge, with `Option.getOrElse` /
  `Option.getOrUndefined` / `Option.getOrNull`.
- `Option` is the only way to keep "absent" apart from "present and empty" when `A` itself can be
  `null` or `undefined`; anywhere else, it is still what says "this lookup can fail" at the call
  site, where `| undefined` says nothing.
- Use the provided tests before composing your own: `Option.contains`, `Option.exists`,
  `Option.filter`, `Option.getOrElse(option, () => false)` becomes `Option.exists` rather than a
  comparison.
- **`Result<A, E>` when a synchronous step can fail.** Parse external input with
  `Schema.decodeUnknownResult` / `Schema.decodeUnknownOption` instead of `try { … } catch`. A pure
  computation that can fail returns `Result`; the caller decides whether a failure is an error, a
  default or a message. Do not use `Result` as an error channel inside async orchestration: there,
  a rejection or a thrown error is the channel, and `Result` appears only when the outcome is data.
- **`Match` for unions.** A discriminated union is consumed with
  `Match.value(x).pipe(Match.discriminator("kind")("a", …), …, Match.exhaustive)`; a plain literal
  union (`stage`, `mode`) uses `Match.when` / `Match.whenOr`. A new member then fails the build
  instead of falling through a `switch` default. `switch` is still right for a plain string or a
  two-case branch that reads better; it must be exhaustive when the subject is a union.
- **Effect's collections before your own.** `Array.findFirst` / `findLast` / `getSomes` /
  `dedupeWith` / `groupBy` / `sort` with `Order`, `Record.get` / `Record.getSomes`,
  `String.isNonEmpty`, `Number.clamp` / `Number.round` / `Number.between`, `Predicate`,
  `Equivalence`, `HashMap` / `HashSet` (and their `Mutable*` form), `Duration`, `Data.taggedEnum`
  for tagged unions, `Redacted` for secrets. Note that importing `Array` from `effect` shadows the
  global: use `Array.fromIterable`, `Array.makeBy` and `Array.isArray` (itself a type predicate).
- **Schema for validation.** New and migrated validation uses `Schema`: `Schema.Struct`,
  `Schema.Literals`, `Schema.Union`, `Schema.optional`, `Schema.optionalKey`. Decode at the
  boundary with `Schema.decodeUnknownSync` (a bad value throws) or `Schema.decodeUnknownResult`
  (a bad value is data); infer the type with `typeof schema.Type`. Encode before writing to disk
  when the encoded shape differs. There is no second validation library: `schema.json` files that
  describe a format to its authors stay JSON Schema, and the loader states the same shape in
  `Schema`.
- The whole `Effect` runtime (`Effect.gen`, `Layer`, `ManagedRuntime`, `Fiber`, `PubSub`,
  `Schedule`) is not part of the renderer. In the main process it is allowed where orchestration
  genuinely has concurrency, retry or cancel semantics; a `Semaphore` or a `Ref` beats a promise
  queue or a mutable module variable, and one `runPromise` boundary per entry point is enough.
  Anything simpler — sequential file IO, a single await — stays plain async.
- Keep the awkward shapes that `Effect` does not improve: `undefined` for an optional serialized
  field, an event callback's argument, a `src` / `url` prop, a value that is only ever used as a
  `??` fallback. Converting those to `Option` costs the reader more than it gives.

## Finding and changing code

- **Search, do not read everything.** `rg -n` for a symbol and its call sites answers most
  questions faster than a full read. Read a file whole when its structure is the question — an
  ordering, a state machine, a large component — not to find one occurrence.
- **Batch rewrites go through `scripts/codemod.ts`.** A change that touches the same shape in
  many files is written once as a `ts-morph` transformation, run with `pnpm run codemod`, and
  reviewed as one diff. Hand-editing twenty files, or rewriting them with `sed`, is how a codebase
  drifts; the script keeps the change honest and repeatable. Delete a rewrite once it has landed.
- **A rule that lint can state belongs in lint.** The structural ones live in `scripts/ast-grep/rules`
  (`sgconfig.yml` points at them) and run inside `pnpm run lint`; a check that needs a whole-program
  view — the layers, the CSS layers, the bundle, the cycles — lives in `apps/desktop/scripts/`.
- **`pnpm run audit:patterns` is a text tally, not a verdict.** It counts the shapes above
  (`?? ""`, `Record<string, …>`, `x !== undefined && x.y`, `try {`). Confirm with a type before
  acting on a hit: `x !== undefined && isRecord(x)` is a narrowing, not a missed `?.`.
- **Check call sites before narrowing a signature.** `rg` for the name, read the call context, and
  change the callers in the same commit. A signature narrowed halfway leaves the next reader
  guessing.
- **Run the cheap checks while working.** `pnpm run typecheck` and `pnpm run lint` catch almost
  everything in seconds; `pnpm run audit` and a `build` belong at the end of a change, not after
  every edit.

## Tests

- Unit tests sit next to what they test (`*.test.ts`). `vitest.config.ts` runs the main process and
  the shared code in Node, and the renderer in jsdom; the renderer project loads `apps/desktop/src/web/host.ts`
  as `window.desktop`, so modules that reach for the host still import. Pure functions are the first
  thing to cover; a test that needs layout or a native dialog belongs in the E2E suite.
- `@pupitre/markdown`'s `testing.ts` builds the editor's state and tree for tests. A document
  is written with `|` marking the cursor and with two of them around a selection, so the test reads
  the way the text looks in the editor.
- `apps/desktop/e2e/` drives the built app (`apps/desktop/out/main/index.js`) over Playwright, after `pnpm run build`. Each
  launch gets its own `--user-data-dir`, so a run does not touch the settings, drafts or lock of a
  dev instance. Send commands through `window.desktop.invoke("app:dispatch", …)`: native menu
  shortcuts do not fire from CDP key events. Native message boxes are stubbed in the main process
  (`answerDialogs`), because a real one would block the run.
- On Linux the E2E suite needs a display: CI runs it under `xvfb-run -a`. On Windows, run it with
  `pnpm --filter pupitre exec offstage-windows playwright test` to keep the windows off the screen.
- `patches/@lezer__markdown@1.8.1.patch` fixes an upstream incremental-parse bug: a block that a
  table ended (a paragraph, a footnote definition, a math block) is reused with its old end when
  the table stops parsing, which splits it in two. Upstream fixed it after 1.8.1 — `050c69d`,
  "Require a full blank line at the end of a fragment", closing
  [issue #72](https://code.haverbeke.berlin/lezer/markdown/issues/72) — so the patch goes as soon
  as a release carries that commit, which 1.8.1 does not. `pnpm.patchedDependencies` applies the
  patch on install; the dependency is pinned to 1.8.1 so the patch and the package cannot drift
  apart. The property test includes tables and `reads a paragraph back together…` fails if the
  patch stops applying.
- `patches/lucide-solid@1.77.0.patch` lets the icons run on Solid 2: 1.77.0 still imports
  `solid-js/web` and splits props with `splitProps`, where Solid 2 renamed the entry point to
  `@solidjs/web` and replaced the split with `omit`. Its `peerDependencies` still name `solid-js
  ^1.4.7`, so the patch goes when a release supports Solid 2.

## Testing the running app

Check UI changes in the real app instead of reasoning about them. `playwright-core` is a dev
dependency (it downloads no browsers) and drives Electron over the Chrome DevTools Protocol, so
nothing touches the system mouse or keyboard. Write throwaway scripts outside the repository, in
the scratchpad, and import `playwright-core` by absolute path or run them from the repository root.

A window takes the focus when it opens, so a plain launch keeps popping up over whatever the user
is doing. Run the launcher on a hidden Windows desktop instead: `pnpm exec offstage-windows node
script.mjs`. The script itself does not change, the app renders and screenshots as usual, and its
windows never reach the screen. `OFFSTAGE=0` puts them back on screen for a run you want to watch,
and on macOS or Linux the wrapper only passes the command through. It builds a small helper with
the C# compiler that ships with Windows on first use, so endpoint protection may comment on it.

A full `pnpm run build` for every tweak is slow and rarely needed. For renderer work, `pnpm run
dev:web` serves the same renderer with HMR, and the installed Chrome can be driven against it with
`chromium.launch({ channel: "chrome" })`; `pnpm run typecheck` and `pnpm run lint` are the quick
checks in between. Build when the main process, the IPC contract or the packaged app is what
changed, and once at the end.

```js
import { _electron as electron } from "playwright-core";

// Run `pnpm run build` first. A separate user data dir avoids the single-instance lock, so this
// works while the user's own `pnpm run dev` is open; the last argument is the file to open.
const app = await electron.launch({
  args: [
    "apps/desktop/out/main/index.js",
    "--user-data-dir=<temp dir>",
    // A window Chromium believes is covered stops its timers and animations
    "--disable-features=CalculateNativeWinOcclusion",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--disable-background-timer-throttling",
    "README.md",
  ],
});
const page = await app.firstWindow();
await page.locator(".cm-content").waitFor();
await page.screenshot({ path: "<temp dir>/shot.png" }); // then look at the image
await app.close();
```

- To attach to a running dev server with HMR instead, start `pnpm exec offstage-windows pnpm run
  dev:debug` (port 9222) and use `chromium.connectOverCDP("http://127.0.0.1:9222")`; it needs the
  user's own dev app closed.
- Main-process state is reachable with `app.evaluate`, the page with `page.evaluate`/locators.
- Native menu shortcuts (`Ctrl+S`, `Ctrl+,`) do not fire from CDP key events. Send the command the
  menu would: `page.evaluate(() => window.desktop.invoke("app:dispatch", { id: "file.save" }))`
  (the ids are `AppCommand` in `@pupitre/desktop-api`).
- Native message boxes block the app and cannot be clicked, so a test would hang. Replace
  `dialog.showMessageBox` in the main process before the step that opens one: record the call and
  return the button to press. File pickers (`showOpenDialog`, `showSaveDialog`) can be stubbed the
  same way.

```js
await app.evaluate(({ dialog }) => {
  globalThis.__dialogs = [];
  dialog.showMessageBox = async (...args) => {
    globalThis.__dialogs.push(args.at(-1).message);
    return { response: 1, checkboxChecked: false }; // index of the button to press
  };
});
// ...later: await app.evaluate(() => globalThis.__dialogs)
```

## Process Layout

The repository is a pnpm workspace: `apps/desktop/` is the Electron app, `packages/` holds what it
shares and `plugins/` holds the built-in plugins, so another app or a published package can use the
same code. The folder map lives in [docs/architecture.md](docs/architecture.md#the-folder-layout),
so the two cannot drift apart. What matters for a change is the direction of imports:

- A package and a plugin are the bottom of the tree: neither imports `apps/desktop`, its processes
  or its renderer, and a plugin never imports another plugin. Inside a package, a sibling is
  imported relatively and a module in another folder through the package's own `#` subpath
  (`"imports"` in its `package.json`), never the app's `@/` or `@shared/`. The `imports` array lists
  the source path first for Vite and the `.ts`/`.tsx` fallbacks after it for TypeScript.
- `apps/desktop/src/shared/` is the code both processes can use; it never imports the renderer, the
  main process or the preload.
- `renderer/lib/` and `renderer/components/` are shared by features. A feature may use them, never
  the other way around.
- Two features are independent: `features/a` never imports `features/b`. What several features need
  goes to `components/` (the component) or `lib/` (the state and helpers).
- `renderer/windows/` composes features; a feature never imports a window.
- The renderer never imports the main process or the preload, and the main process never imports the
  UI.

`pnpm run check:architecture` enforces these edges, so a misplaced import fails the build rather
than waiting for a review to notice it.

- `@pupitre/desktop-api` is the IPC contract. Every channel is declared there once and both
  `ipcMain.handle` and `window.desktop.invoke` are typed from it. Never call `ipcRenderer` or
  Node APIs from the renderer.
- The renderer only talks to its host through `window.desktop`, so another host can run it. The web
  demo (`apps/desktop/src/web/host.ts`) keeps files in memory and settings in localStorage; a new channel in
  `InvokeChannels` has to be given a handler there too, which the compiler enforces.
- `lib/document/session.ts` owns the open tabs and the life cycle of the document in each: the
  `savedMarkdown` decides whether a tab is dirty, `diskContent` what the file held when it was last
  read, so a save can tell the file changed elsewhere. The editor only holds the text of the tab on
  show.
- The renderer builds write `THIRD-PARTY-NOTICES.txt` with the license of every package that was
  bundled (`apps/desktop/scripts/third-party-notices.ts`); electron-builder ships it in `resources/` and the web
  demo serves it. A license that asks for more than its text gets a note in `NOTES` there.
- The main process owns all privileged work: file system access, native dialogs, menus, the
  settings file and auto updates. The renderer asks for it through IPC.
- `main/document/history.ts` keeps the version a save overwrites, in a folder of its own under `userData`,
  so that File › Version History can bring one back.
- Windows run with `sandbox: true` and `contextIsolation: true`. External URLs open in the system
  browser through `setWindowOpenHandler`; never load remote content into an app window.
- Settings live in the main process (`settings.json` in `userData`) and are validated with the
  Effect `Schema` in `packages/settings/src/settings.ts`; a value the file gets wrong falls back to
  the setting's own default. Every window receives the same snapshot through the
  `settings:changed` broadcast, including the window that made the change. Every window receives the same snapshot through the
  `settings:changed` broadcast, including the window that made the change.
- A folder can have its own settings in `.pupitre/settings.json` (`WORKSPACE_FILE`), in the format
  of the global file. Its values are laid over the global ones key by key, and resetting one in a
  folder gives it back to the global value. Every setting can be given one except `APP_KEYS`,
  which are read before a folder is open or have nothing to do with one. The file is created by the
  first change made while it is in use, never by switching to it. Whatever else a folder gets later,
  such as its own themes, belongs under `.pupitre/` too.

## Plugins

- A built-in plugin is a workspace package under `plugins/<name>/` that exports a `TrustedPlugin`
  from `@pupitre/plugin-sdk/trusted`. It is compiled into the app and may return CodeMirror
  extensions, but it never imports the app.
- `apps/desktop/src/renderer/plugins/registry.ts` is the composition root: it lists the built-in
  plugins and implements the host interfaces they ask for. What a plugin needs from the app's
  chrome, dialogs or animation settings is one small interface (`plugins/source-mode/src/host.ts`),
  never an app import.
- A plugin types its settings as the slice of `Settings` it reads, so it never sees or changes a
  setting it does not use.
- A plugin package's `index.ts` exports only what the host uses; everything else stays internal.
- The app's `app.css` scans `packages/ui/src`, `plugins/*/src` and `apps/desktop/src/web` via
  `@source`, and plugin code imports `cn` / `cva` or Tailwind utility classes; the app's
  stylesheet remains the only generated one.
- An installed plugin lives under `userData/plugins/<id>/`. `main/plugins/plugin-files.ts` reads
  and copies it, `registry.ts` owns its enabled/granted state, and `host.ts` runs each enabled
  plugin in a hidden window with `sandbox: true`, its own in-memory session and no Node. The
  window loads the app-owned page under `pupitre-plugin://<id>/__host__/`; the plugin supplies only
  a classic IIFE bundle named by its manifest, never its own HTML.
- The plugin page gets one API, `window.__pupitre.invoke`, from `preload/plugin.ts`. The main
  process accepts a call only from a host window it created, only while the plugin is enabled,
  only for a method its manifest and `state.json` granted, and only after validating the
  parameters. Nothing from `window.desktop` reaches it.
- The plugin protocol handler is registered on each plugin's session as well as the default one;
  `protocol.handle` does not cross sessions. Every path is resolved through `realpath` and kept
  inside the plugin folder.
- Text a plugin shows — its manifest name and description, setting titles, command titles — lives
  in the plugin's own `LocalizedText` and is resolved with `localize`. Only app chrome (the Plugins
  page, permission names) belongs in the app's dictionaries.
- A plugin's settings and commands are its own: the Effect `Schema`, its defaults, the titles and
  the command text all come from the plugin. The host stores settings and draws the form; the palette groups commands
  under the plugin's localized name and runs them in its host window.
- The app owns the visual surfaces. A stylesheet goes into the `plugin` layer scoped to
  `.md-document`; the background and pointer modules draw on sandboxed canvas iframes, one enabled
  plugin per layer. The Plugins page's **Plugin Effects** switch (`pluginEffects`) removes all of
  them without stopping the plugins. The rules for a plugin author are in `docs/plugins.md`.
- `@pupitre/plugin-sdk` is publishable: `pnpm --filter @pupitre/plugin-sdk build` writes `dist`,
  `publishConfig` points the exports there, and the workspace imports `src` in development.

## Code Style

Write code a person can read and navigate in an IDE. Do not trade readability for shortcuts that
only make code generation easier.

- **Style with Tailwind CSS v4.** Write component classes directly on elements (with `cn()` from
  `@pupitre/ui` when merging classes) and define multi-variant recipes locally with `cva` from
  `class-variance-authority`. Semantic classes the app's stylesheets define (`md-*`, `pressable`,
  `floating-panel`) stay class names.
- **Prefer declarative UI.** Build DOM with JSX components rather than `document.createElement`
  chains or HTML strings, except inside third-party extension points that require raw DOM.
- **Avoid indirection that hides intent:** no generic factories, registries or config-driven
  renderers for something that is used once, no stringly-typed dispatch where a typed function
  call works, no deeply nested ternaries for branching UI.
- **Write prose, not puzzles.** A function reads top to bottom in the order the work happens: name
  each step for what it does in the domain (`isEntryFresh`, `applyFavorite`, `settleLoaded`) and
  call it, rather than stacking conditions inside callbacks. When a branch needs two or more
  conditions, a comment or a name should say why they hold together. Names say what the value is
  (`output`, `job`, `snapshot`, `pendingSave`), never `item`, `value`, `data`, `res` or `temp`;
  loop indices are the one exception. If you cannot name it, the function is doing two things.
- **A boolean is not a state.** Mutually exclusive states are one discriminated union
  (`{ status: "ready"; … } | { status: "pending"; … }`), not a set of loose flags and nullable
  fields that can disagree. Read it with `Match` (see Effect), so a new member fails the build.
- **Say which condition you mean.** No `Boolean(value)`, no `!!value`, no `.filter(Boolean)`, no
  mixing a value and a boolean in one return: compare explicitly (`value !== undefined`,
  `text.length > 0`). The same goes for a fallback used twice — put it in a constant.
- **Do not reinvent the wheel.** Before writing a utility, check (in order) the platform
  (Electron, DOM, `Intl`, CSS), the existing dependencies, and then mature, maintained libraries.
  Write custom code only when nothing fits, and explain the trade-off in the commit message.
- **Keep it simple (KISS) and do not repeat yourself (DRY).** Extract shared pure functions and
  components once there is a second real use; do not abstract for hypothetical ones.
- **Minimise side effects.** Derive values with plain functions or `createMemo` instead of
  syncing state with `createEffect`. Use effects only to talk to the outside world (DOM APIs,
  IPC, timers) and always clean up listeners.
- **Solid 2 & `@ui-sdk/solid`.** The app uses Solid 2.0's strict reactivity model and
  `@ui-sdk/solid`. Read [docs/solid-2.md](docs/solid-2.md) before touching reactive primitives,
  UI primitives or Solid-backed CodeMirror widgets.
- **Use the design scales.** Sizes, radii, durations and curves come from the `@theme inline`
  tokens in `app.css` (they alias the custom properties in `:root`, so a theme can still change
  them), and colors from the semantic tokens; no arbitrary values such as `2.875rem`,
  `200ms` or hex colors in components. Build on the `@pupitre/ui` primitives (`Button`, `Input`,
  `ListItem`, `SegmentedControl`, `Callout`, `Kbd`, `ScrollView`, …) before styling a raw
  element, and keep one closed border per surface: controls inside a bordered panel use fills.

## TypeScript

- The project extends `@tsconfig/strictest`. Do not weaken it.
- Never use type assertions (`as`) or non-null assertions (`!`) to silence an error. Narrow with
  `typeof`, `in`, discriminated unions or a type predicate instead. A minimal assertion is only
  acceptable when the structure guarantees the type but TypeScript cannot express it; never use
  double assertions.
- Treat external data (files, IPC payloads from other processes, user settings, network) as
  `unknown` and validate it with an Effect `Schema` or a type guard.
- Use `import type` for type-only imports and inline `type` for mixed imports.
- **Derive, do not restate.** A type that a library, a schema or another type already describes
  comes from it: `typeof Schema.Type`, `ComponentProps<"button">`, `Pick`, `ReturnType`, a query
  result's element type. Do not redeclare its fields, and do not widen a precise literal union
  into `string` or `Record<string, …>`: keep the union so a rename fails the build.
- **One source of truth.** A domain object's metadata (icon, label, route, emphasis) lives on the
  record that creates it or in the one registry that owns it; a second table keyed by the same
  names is a bug waiting for one side to change. When a lookup by key is unavoidable, derive the
  key type from the source type.
- **Narrow at the boundary, then stay narrow.** A function that takes `| undefined` cleans it up
  once, at its top, and what flows inward has a settled shape. Do not pass `| undefined` down
  through three helpers because the outermost caller might have it, and do not re-check a
  narrowing the caller already made.
- **Compare with the value you have.** Modern platform APIs are already there: `toSorted` /
  `toReversed` / `toSpliced` / `at` / `findLast`, `Map.groupBy` / `Object.groupBy`,
  `replaceAll`, `Object.hasOwn`, `structuredClone`, `Promise.withResolvers`,
  `AbortSignal.timeout` / `AbortSignal.any`, `crypto.randomUUID`, `URL` / `URLSearchParams`,
  `Intl.*`, `Temporal` (keep `Date` for external timestamps). Hand-rolling one of these is a
  finding, not a preference.
- **No `?.` / `??` chains over domain data.** Model "may be absent" once — with an `Option`, a
  discriminated union or a default — instead of threading `undefined` through every layer. A
  `??` is right where the value is already optional by nature: a serialized field, a `<img>`
  `src`, a default argument.

## Naming and Files

- File and folder names use `kebab-case` (`find-bar.tsx`, `settings-store.ts`). Components are
  `PascalCase`, hooks/primitives are `useXxx`/`createXxx`, constants are `UPPER_SNAKE_CASE`.
- Organise the renderer by feature: `features/<feature>` holds the components, state and helpers
  that only that feature uses. Generic UI primitives live in `packages/ui`, cross-feature
  helpers in `lib`. Do not create folders just to group a single file.
- Import internal modules directly. Barrel files (`index.ts`) are only for deliberate public
  boundaries such as `components/ui`.
- Imports are ordered by oxfmt's `sortImports`, which `pnpm run lint` checks and `pnpm run fix`
  applies: `node:` builtins, packages, `@shared/*`, `@/*`, then relative paths, alphabetically
  inside each group. Imports for their side effects come first, in the order they run.
- Remove dead code instead of leaving it around "for later".

## Comments and Language

- User-facing text never appears as a literal in components. Add it to every dictionary in
  `packages/i18n/src/locales/` (all locales, typed by `TranslationSchema`). The app is called
  `Pupitre` in every language: the name is never translated, transliterated or spelled in another
  script, whatever grammar does around it. How a dictionary is written, which sources settle a
  term and what not to invent follow the `agentic-localization` skill (`shalemore/skills`).
- The project uses English for code, comments, documentation and commit messages.
- Comments explain _why_ the code is the way it is (constraints, platform quirks, non-obvious
  decisions). Do not write changelog-style comments such as "added X" or "changed Y to Z";
  that belongs in commit messages.
- Commits follow Conventional Commits and are atomic: one logical change per commit. Never
  rewrite commits that have already been pushed.

## Window Chrome

- An immersive window folds its title bar and its sidebars away once the user types or scrolls, and
  unfolds them while the pointer is near the top or near the edge they belong to
  (`lib/immersive-chrome.ts`). Besides the pointer, only a push up at the top of the document
  brings it back, and only once that push covers `PULL_DISTANCE`: scrolling up to the top folds it
  and leaves it there. A window too narrow to leave the document room folds the sidebars as
  well, the outline before the folder, and gives them back when it widens; a pinned sidebar keeps
  its place. Only that module decides this, from the pointer position, the window width and what is
  pinned; a control does not measure the pointer for it.
- The title bar drops its parts as the window narrows rather than letting them wrap: the word
  counts, then the app name, then the menu bar's own items clip. `GIVE_WAY` in
  `components/title-bar.tsx` sets the order and the windows mark those parts with `data-bar-part`;
  a part added to the bar without a mark never gives way.
- A window with one document keeps the menu bar and names the document in the title bar. With
  several, the tabs move into the title bar and the menus fold into one button beside them, so the
  tabs unfold with the bar instead of sitting below it, where reaching for them would unfold it.
- A control that hangs below the title bar and is used with the pointer below the top — the menu
  bar today, a dropdown or a popover on the bar later — has to keep the bar out through
  `titleBarPinned`, and anything hanging out of a sidebar through that sidebar's pin. Such a panel
  sits past the 48 px that count as being near the top, so without the pin the bar folds away under
  the pointer and leaves the panel floating, detached from the button it belongs to.

## Editor

- The editor is [CodeMirror 6](https://codemirror.net) with `@codemirror/lang-markdown`. The
  document is the Markdown text itself: every marker is a real character, copying copies
  Markdown, and files are saved exactly as they were edited. Never add a serializer.
- All syntax comes from one Lezer tree (`@lezer/markdown` with GFM, subscript, superscript and
  emoji, plus the extensions in `@pupitre/markdown`, such as `front-matter.ts`, `highlight.ts`,
  `math.ts` and `footnotes.ts`). Support a new syntax by adding a Lezer `MarkdownConfig`, then
  render it with the one rule every construct follows: its markers (or, for a rendered block, its
  source) are hidden unless a selection touches it. Inline syntax and line styles live in
  `plugins/source-mode/src/preview/`; blocks that replace whole lines (tables, math, diagrams, HTML,
  `<details>`) in its `rendered-blocks.ts`, because CodeMirror only takes block decorations from a
  state field. The model both the editor and the
  export read — the syntax, the text a reader sees, tables, pictures and the page renderers — is
  `@pupitre/markdown`, so exporting needs no editor. Do not hand-roll Markdown parsing.
- `features/editor/markdown-editor.tsx` owns the `EditorView` and exposes a small imperative
  handle (`getMarkdown`, `replaceDocument`, search, scrolling, formatting, `persistImages`,
  `prepareForPrint`, `toHtml`, `toHtmlFragment`). Formatting commands edit the source text
  (`format-commands.ts`); the Markdown style settings only decide the syntax they insert.
- Styles use cascade layers declared at the top of `app.css`:
  `editor` (editor defaults, `editor.css`) < `document-theme` (the active theme) < `preferences`
  (user font, size, line height and width). CodeMirror's own styles are injected outside any
  layer, so properties the layers must control are handed back with `revert-layer`
  (`layeredStyles` in `markdown-editor.tsx`). Never fight specificity with `!important`; put the rule in the
  right layer instead. The only exception is the global motion switch in `app.css`, which must
  beat utilities, library styles and inline transitions alike.

## Themes

- A theme is a folder `apps/desktop/src/renderer/themes/<name>/` with an `index.css`; the folder name is the
  name shown in settings. `themes/pupitre` is the default.
- `lib/theme.ts` discovers themes with `import.meta.glob` and injects the active one into the
  `document-theme` layer at runtime. Every window (main and settings) loads the same theme.
- The app also reads `userData/themes` and the open project's `.pupitre/themes`, watches both,
  and merges what it finds with the built-in list. An imported theme's setting value is
  `global:<folder>` or `project:<folder>`, so folders with the same name stay apart; its relative
  `url()`s are inlined before the CSS reaches the renderer.
- How to write or change a theme, and what its CSS may touch, is the `theming-pupitre` skill
  (`agents/skills/theming-pupitre/SKILL.md`); `.claude/skills` only points Claude at it.
