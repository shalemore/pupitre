---
name: typescript-engineering
description: Strict TypeScript coding, Effect-first data modeling, static checking (oxfmt, oxlint, ast-grep, tsgo), and AST-driven refactoring standards. Use when writing, reviewing, auditing, or refactoring TypeScript/TSX codebases.
---

# TypeScript Engineering

Write TypeScript that the compiler can prove, a human can read top to bottom, and automated checks
can enforce without manual policing.

## Type Safety and Boundaries

- **Extend the installed skill's base config.** Every `tsconfig.json` extends
  `./.agents/skills/typescript-engineering/tsconfig.base.json`, which pins `@tsconfig/strictest`
  (`noUncheckedIndexedAccess`, `noUnusedLocals`, `noImplicitReturns`, etc.) and turns
  `exactOptionalPropertyTypes` off. Keep the remaining flags on; enable
  `exactOptionalPropertyTypes` only in code that genuinely distinguishes an absent key from an
  explicit `undefined` (serialized PATCH payloads, persisted state). React props and object spreads
  always carry explicit `undefined`, so leaving it on forces `?: T | undefined` noise into every
  component. The base extends `@tsconfig/strictest`, so keep it in the project's devDependencies.
- **No assertions as escape hatches.** Never use `as` or `!` (`no-non-null-assertion`) to silence
  the compiler. Narrow with `typeof`, `in`, `Array.isArray`, discriminated unions, or type
  predicates. Double assertions (`as unknown as T` / `as any as T`) are strictly forbidden (enforced
  by `ast-grep`). A minimal single assertion is acceptable only when program structure guarantees
  the type and TypeScript cannot express it.
- **Validate untrusted input at the boundary.** Treat files, network payloads, IPC messages, user
  settings, and route/query params as `unknown`, and decode them at entry with Effect `Schema` or a
  type guard. For user-editable inputs that may be corrupted (such as URL query parameters), fall
  back to safe defaults instead of crashing the view.
- **Derive types; never restate or widen.** Derive types from schemas (`typeof schema.Type`),
  generated definitions, `ComponentProps`, `Pick`, `ReturnType`, or query element types instead of
  redeclaring fields. Keep exact literal unions intact—never widen them to `string`,
  `Record<string, ...>`, or loose `as const satisfies` (flagged by `ast-grep`). Lock exhaustive
  tables at compile time with `Record<StrictUnion, ...>`, conditional types, `Extract`/`Exclude`, or
  helpers like `completeRecord<Union>()` / `exactLiterals<Union>()`. Derive computed constants
  (units, scales, ratios) from base constants rather than repeating magic numbers.
- **One source of truth.** Attach a domain object's metadata (icon, label, route, emphasis) to the
  record or single registry that defines it. Do not maintain parallel lookup tables or
  `key === "..."` special-case branches in other files; when cross-module dispatch by key is
  unavoidable, derive the key type directly from the source union so renames or additions fail at
  compile time.
- **Narrow once at the boundary, then stay narrow.** Clean up `| undefined` and validate shapes at
  the entry point so inner functions and child components receive settled, concrete types. Never
  thread `| undefined` or defensive null checks through inner layers, do not re-check what the
  caller already narrowed, and do not widen non-null subset fields to nullable just because a parent
  object may be null. On public component/hook boundaries, accept minimal inputs and forward
  unconsumed props to the underlying element rather than bundling unrelated options together.
- **A boolean is not a state.** Model mutually exclusive business or UI states as a single
  discriminated union (`{ status: "pending" } | { status: "ready"; data: ... }`), never as loose
  boolean flags and nullable fields that can disagree.
- **No `?.` / `??` chains over domain data.** Model absence once—with Effect `Option`, a
  discriminated union, or a default—rather than chaining optional lookups across layers. Reserve
  `??` for values that are inherently optional at an external boundary (serialized fields, `<img src>`,
  default arguments). Extract any fallback repeated more than once into a named constant.
- **Explicit type imports.** Merge imports from the same module, use `import type` for type-only
  imports, and use inline `type` specifiers for mixed imports.

## Effect as Standard Library

Use `effect` (`Option`, `Result`, `Match`, `Schema`, and its collection modules) as the project's
standard library instead of hand-rolling helpers. Keep plain TypeScript wherever Effect adds no
value—pure mappings, string formatting, error messages, and filenames stay ordinary functions. Do
not introduce wrappers just for uniformity.

- **Lookups return `Option<A>`.** Functions that may find nothing (`findX`, `getX`, `parseX`,
  `detectX`, `firstX`) return `Option<A>`, never `A | undefined`. `Option` is the only way to
  distinguish "absent" from "present and null/undefined" when `A` itself is nullable, and it makes
  fallible lookups explicit at every call site.
  - Build and transform with `Option.some`, `Option.none()`, `Option.fromNullishOr`, `Option.map`,
    `Option.flatMap`, `Option.filter`, `Option.match`, `Option.firstSomeOf`, and `Option.all`.
  - Prefer built-in predicates—`Option.contains`, `Option.exists`, `Option.isSome`, `Option.isNone`,
    `Option.toArray`—instead of `Option.getOrElse(opt, () => false)` or manual ternary unwrapping
    (both enforced by `ast-grep`).
  - Unwrap once at the boundary with `Option.getOrElse`, `Option.getOrUndefined`, or
    `Option.getOrNull`; never wrap and unwrap across intermediate layers.
  - In JSX, render conditionally with `Option.isSome(x) ? <View /> : null` or as a list with
    `Option.toArray(x)`.
  - **Keep `| undefined` where `Option` adds noise:** values used solely with `??` or passed
    directly as DOM props (`src`, `url`, `alt`), serialization boundaries (`Schema.optional` fields,
    RPC/loader optional outputs), event callback arguments, and local discriminated unions.
- **`Result<A, E>` for synchronous failure.** Pure synchronous computations that can fail return
  `Result<A, E>` instead of throwing or returning `undefined`. Parse external input with
  `Schema.decodeUnknownResult` / `Schema.decodeUnknownOption` rather than wrapping
  `Schema.decodeUnknownSync` in `try/catch` (enforced by `ast-grep`). Do not use `Result` as an
  error channel inside async or Effect orchestration—there, the Effect error channel `E` (or
  rejection/throw in plain async) is the channel, and `Result` only appears at data boundaries
  (`Effect.result`).
- **Exhaustive unions with `Match`.** Consume unions with `Match.value(x).pipe(..., Match.exhaustive)`
  so adding a union member fails compilation instead of silently falling through a `default` branch:
  - For object unions (`{ kind: "a"; ... } | { kind: "b"; ... }`), pass the whole object and match
    with `Match.discriminator("kind")` (or `Match.tag` for `_tag`) so each branch receives the
    narrowed member.
  - For plain literal unions or a single struct's literal field, pass the field value and match with
    `Match.when` / `Match.whenOr`. Never apply `Match.discriminator` to a single struct with a
    literal field—`Extract` returns the whole struct on the first branch and collapses the remainder
    to `never`.
  - For JSX component dispatch inside `Match`, call module-level `renderXxx` helpers rather than
    returning inline JSX from callbacks, avoiding unstable nested components and preserving compiler
    optimizations.
  - Plain `switch` remains acceptable for plain strings or simple two-way branches; when switching
    over a union it must be exhaustive (`typescript/switch-exhaustiveness-check`).
- **`Schema` as the single validation layer.** Use Effect `Schema` for all runtime validation—never
  introduce `zod` (enforced by `oxlint`). Decode at boundaries with `Schema.decodeUnknownSync`,
  `Schema.decodeUnknownResult`, or `Schema.decodeUnknownOption`, and infer static types with
  `typeof schema.Type`.
  - Always encode persisted objects with `Schema.encodeSync` / `Schema.fromJsonString` rather than
    raw `JSON.stringify` (which leaks internal `Option` shapes).
  - Use `Schema.OptionFromNullishOr(schema, { onNoneEncoding: null })` when persisted state must
    distinguish "no value yet" from an omitted field. Mark intentionally mutable persisted fields
    with `Schema.mutableKey` / `Schema.mutable`; keep everything else readonly.
- **Effect collections and primitives first.** Before writing collection, math, or comparison
  helpers, check Effect: `Array.findFirst`, `findLast`, `getSomes` (replaces `compact`), `dedupe` /
  `dedupeWith` (replaces `uniqBy` and `Array.from(new Set(...))`), `groupBy`, `sort` + `Order`,
  `Record.get` / `Record.getSomes`, `String.isNonEmpty`, `Number.clamp` / `Number.round` /
  `Number.between`, `Predicate`, `Equivalence`, `Data.TaggedEnum` / `Data.taggedEnum`, `HashMap` /
  `HashSet` / `MutableHashMap`, `Redacted` (keep secrets out of logs), `Config`, and `Duration`.
  - **Shadowing caveat:** importing `Array` from `effect` shadows the global `Array`. Use
    `Array.fromIterable`, `Array.makeBy`, and `Array.isArray` (a built-in type predicate) instead of
    `Array.from(...)` or `Array(n)`.
- **Keep the Effect runtime at orchestration boundaries.** Pure data modules (`Option`, `Result`,
  `Match`, `Schema`, collections) are shared across client and server. Reserve the full runtime
  (`Effect.gen`, `Layer`, `ManagedRuntime`, `Semaphore`, `Ref`, `PubSub`, `Schedule`, `Fiber`) for
  server or main-process orchestration that genuinely needs concurrency, retries, cancellation, or
  scoped resources—with a single `runPromise` boundary per entry point. Client async stays in the
  UI data layer (e.g., TanStack Query), and simple single-step I/O stays plain `async/await`.

## Code Style, Platform APIs, and Structure

Write code a person can read and navigate in an IDE. Do not trade readability for shortcuts that
only make code generation easier.

- **Write prose, not puzzles.** Structure functions to read top to bottom in the order the work
  happens. When nesting exceeds two levels or mixes multiple conditions, extract a single-purpose
  helper or predicate (`isEntryFresh`, `applyFavorite`, `settleLoaded`) in the same file rather than
  stacking conditions inside callbacks. Name values for what they mean in the domain (`output`,
  `job`, `snapshot`, `pendingSave`)—avoid generic names like `item`, `data`, `res`, or `temp`
  (except in tiny generic utilities or loop indices). If a function is hard to name, it is doing two
  things.
- **Say which condition you mean.** Compare explicitly (`value !== undefined`, `text.length > 0`).
  Never use `Boolean(value)`, `!!value`, `.filter(Boolean)`, or `cond && <View />` (all enforced by
  `ast-grep`), and never mix a boolean with domain data in one return type.
- **Prefer modern platform APIs and existing dependencies.** Before writing a utility, check in
  order:
  1. Modern platform APIs: `Temporal` for date/time math and time zones (keep `Date` only for
     external timestamps), `Intl.*` (`NumberFormat`, `ListFormat`, `RelativeTimeFormat`,
     `DurationFormat`), `toSorted` / `toReversed` / `toSpliced` / `at` / `findLast`,
     `Map.groupBy` / `Object.groupBy`, `replaceAll`, `Object.hasOwn`, `structuredClone`,
     `Promise.withResolvers`, `AbortSignal.timeout` / `AbortSignal.any`, `crypto.randomUUID`, and
     `URL` / `URLSearchParams`. Fall back only if the target runtime truly lacks them.
  2. Installed dependencies (`effect`, query/router libraries, `usehooks-ts`, etc.).
  3. Mature, maintained libraries. Write custom code only when nothing fits, and note the trade-off
     in the commit message.
- **KISS, DRY, and minimal side effects.** Extract shared pure functions or components once there is
  a second real use—never build generic factories, registries, config-driven renderers, or wrapper
  hooks for one-off needs or hypothetical reuse. Avoid deeply nested ternaries and stringly-typed
  dispatch. Derive values during render or with fine-grained memos instead of syncing state through
  effects (`useEffect` / `createEffect`); reserve effects for external I/O (DOM APIs, IPC, timers)
  and always clean up listeners. Only ban manual `useMemo`, `useCallback`, and `memo` when the
  project actually enables React Compiler (in which case run `scripts/audit-react-compiler.ts`); in
  plain React without the compiler, keep them where reference stability or expensive computation
  requires them.
- **Modern UI frameworks, declarative JSX, and Tailwind + `cn`.** For greenfield UI projects where
  constraints allow, prefer **SolidJS 2**—its fine-grained reactivity eliminates virtual DOM diffing,
  hook dependency arrays, and manual memoization workarounds. Build DOM declaratively with JSX rather
  than `document.createElement` chains or HTML strings (except inside third-party extension points
  that require raw DOM). Style with **Tailwind CSS** directly in JSX `className` to preserve editor
  completion—never extract Tailwind classes into helper functions or plain string variables/maps.
  Merge conditional or overridable classes with shadcn's standalone **`cn`** package
  (`import { cn } from "cn"`, or `npx shadcn@latest migrate cn`) instead of `clsx` +
  `tailwind-merge`, and express multi-branch or multi-variant recipes with **`cva`**
  (`class-variance-authority`) so Tailwind IntelliSense, `oxfmt`, and `oxlint-tailwindcss` still
  inspect and complete every class.
- **Naming, imports, and module layout.** Use `kebab-case` for files and folders, `PascalCase` for
  components, `useXxx` / `createXxx` for hooks and reactive primitives, and `UPPER_SNAKE_CASE` for
  constants. Organize application code by feature (`features/<feature>`), shared helpers in `lib`,
  and generic UI primitives in `components/ui` or `packages/ui`; never create a folder to hold a
  single file. Import internal modules directly (using path aliases like `@/` across directories
  instead of `../`), reserving barrel `index.ts` files for explicit public boundaries. Let `oxfmt`
  maintain import order (`sortImports`).
- **No dead code and no legacy compatibility branches.** Delete unused code instead of leaving it
  for later. Never hand-edit framework-generated files. Treat the new behavior as the single
  standard: do not keep fallback branches for old formats, legacy values, or historical switches in
  runtime code. Put one-off data migrations in standalone scripts and clean up paths, idioms, and
  redundant tests whenever moving or importing code.
- **Comments explain _why_, never changelog history.** Document non-obvious constraints, platform
  quirks, or why a defensive branch exists directly above it so the code makes sense without `git
  blame`. Never write changelog comments ("added X", "changed Y to Z")—those belong in commit
  messages.
- **Atomic Conventional Commits.** Use the `git-commit` skill when creating commits, following
  Conventional Commits (English, imperative mood) with one logical change per commit. While a
  feature commit is still unpushed, amend follow-up adjustments into it rather than piling on `fix:`
  or `perf:` commits; never rewrite commits that have already been pushed.

## Static Checks, AST Rules, and Refactoring Workflow

Put every rule a machine can state into automated checks so reviews focus on architecture and
domain logic.

### Toolchain Layers

- **Formatting (`oxfmt`):** Formats `.ts`, `.tsx`, `.md`, `.json`, and `.yml`, and maintains import
  ordering (`sortImports`).
- **Linting & Type Checking (`oxlint` + `tsgo`):** Run `oxlint --type-aware --type-check` alongside
  `tsgo --noEmit` (with the installed skill's `tsconfig.base.json`). Prefer `oxlint` over custom AST
  rules whenever
  `oxlint` can check and `--fix` a rule natively. The bundled `oxlint.config.mjs` enforces strict
  TypeScript (`consistent-type-imports`, `consistent-type-exports`, `no-explicit-any`,
  `no-import-type-side-effects`, `no-non-null-assertion`, `no-unnecessary-condition`,
  `no-unnecessary-type-assertion`, `no-unnecessary-type-arguments`, `prefer-nullish-coalescing`,
  `prefer-optional-chain`, `prefer-string-starts-ends-with`, `switch-exhaustiveness-check`),
  restricted imports (`zod`), readability (`no-nested-ternary`, `no-else-return`, `no-lonely-if`,
  `no-useless-assignment`), and modern platform APIs (`prefer-object-has-own`, `unicorn/prefer-at`,
  `unicorn/prefer-date-now`, `unicorn/prefer-negative-index`, `unicorn/prefer-node-protocol`,
  `unicorn/prefer-string-replace-all`, `unicorn/prefer-structured-clone`, `unicorn/prefer-set-has`,
  `unicorn/prefer-modern-dom-apis`, `unicorn/prefer-modern-math-apis`).
- **Structural AST Rules (`ast-grep`):** Consolidated in `ast-grep/` at the root of this skill only
  for low-false-positive Effect and TypeScript boundaries that `oxlint` does not cover:
  - Truthiness & JSX: `no-boolean-call`, `no-double-not`, `no-filter-boolean`, `no-jsx-and-render`
  - Effect idioms: `no-manual-clamp`, `no-array-from-set`, `no-number-tofixed`,
    `no-option-getorelse-bool`, `no-manual-option-unwrap` (auto-fixable with
    `ast-grep scan --update-all`), `no-schema-decode-try-catch`
  - Type safety: `no-double-assertion`, `no-as-const-satisfies`
- **Whole-Program Audits:** Wire `knip` (dead files, unused exports/deps), `jscpd` (duplication),
  and runtime import-cycle detection (`cycles.ts`) into a single blocking `audit` gate before
  merging.
- **SFC & Template Frameworks (Vue / Svelte / Angular):** The bundled `oxlint`, `tsgo`,
  `ast-grep`, and `scripts/` target `.ts` / `.tsx` files. In Vue, Svelte, or Angular projects,
  apply them to the `.ts` logic layer, and additionally run framework checkers (`vue-tsc --noEmit`
  with `eslint-plugin-vue`, `svelte-check`, or `ngc` / `angular-eslint`) so SFC scripts and
  templates are not left unchecked.

### Consuming Configs From the Skill Directory

Consuming repositories install this skill once with the skills CLI
(`npx skills add shalemore/skills`), commit the resulting `.agents/skills/typescript-engineering/`
directory, and reference it directly instead of installing an npm package. The skill directory is
the single source for configs, rules, and scripts:

- `tsconfig.json`: `"extends": "./.agents/skills/typescript-engineering/tsconfig.base.json"`; the
  base carries the strict flags, so projects only add their own target, JSX, paths, and
  `include`/`exclude`. Keep `@tsconfig/strictest` in the project's devDependencies.
- `oxlint.config.ts`: `import base from "./.agents/skills/typescript-engineering/oxlint.config.mjs"`
  and `defineConfig({ extends: [base], ...projectOverrides })`.
- `sgconfig.yml`: `ruleDirs: [.agents/skills/typescript-engineering/ast-grep]` (plus any
  project-local rules directory).
- `package.json` scripts: run `.agents/skills/typescript-engineering/scripts/*.ts` directly.

CI must have the `.agents` copy available: commit it (the default) or run the skills CLI before
linting, otherwise the configs and scripts referenced above are missing.

### Finding, Refactoring, and Verifying Code

- **Search and AST before reading whole files.** Use `rg -n` to locate symbols and call sites. For
  codebase-wide pattern scans or repetitive cross-file edits, write a type-aware `ts-morph`
  transformation in `scripts/codemod.ts`, run it, review the single diff, and delete the one-off
  rewrite once landed. Never hand-edit twenty files or rewrite TypeScript with `sed`. Read whole
  files only when understanding control flow, state machines, or large module structure.
- **Check callers before narrowing a signature.** Find every call site with `rg`, inspect its call
  context, and update callers in the same commit so signatures never stay half-narrowed.
- **Treat `audit:patterns` as a tally, not a verdict.** Regex pattern counters (`?? ""`,
  `Record<string, ...>`, `!== undefined &&`) only measure remaining candidates. Confirm with type
  information (`ts-morph`) before changing a hit—never rewrite valid type narrowing just to satisfy
  a regex. For projects using React with React Compiler enabled, run
  `scripts/audit-react-compiler.ts` to catch manual `useMemo` / `useCallback` / `memo` and
  `Math.min/max(...spread)` patterns automatically.
- **Auto-fix first, reason second.** After edits, run automated fixers (`oxfmt`,
  `oxlint --type-aware --fix`, and `ast-grep scan --update-all`) before diagnosing remaining errors
  manually—never spend agent turns hand-fixing mechanical issues a tool already repairs.
- **Verify in tiers.** During iteration, run fast local checks (`oxfmt`, `oxlint --type-aware
  --type-check` / `tsgo`, `ast-grep scan`, and targeted unit tests). Reserve the full `audit` gate
  (including `knip`, `jscpd`, cycle checks, production builds, and E2E/oracle suites) for baseline
  confirmation and final sign-off.
- **Focus tests and preserve documented defenses.** Test concurrency timing, cross-module state
  machines, and non-obvious business boundaries rather than duplicating assertions for pure mappings
  or compiler-locked branches. Never simplify away a defensive branch documented with a "why"
  comment without verifying the underlying constraint.
- **Quote brace paths in PowerShell.** Wrap paths containing braces (e.g., `src/routes/{id}/...`)
  in single quotes `'...'` when passing them to `git` or CLI tools in PowerShell.

## Bundled Assets

- `tsconfig.base.json` — shared TypeScript base: pins `@tsconfig/strictest` and turns
  `exactOptionalPropertyTypes` off.
- `oxlint.config.mjs` — shared base `oxlint` configuration.
- `sgconfig.yml` & `ast-grep/` — consolidated `ast-grep` rule set (`.ts` and `.tsx`).
- `scripts/` — reusable `audit-patterns.ts`, `audit-react-compiler.ts`, `codemod.ts`, and
  `cycles.ts` utilities.
