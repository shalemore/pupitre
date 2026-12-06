// Reports runtime import cycles using TypeScript's module resolver. Only value imports and value
// re-exports count: type-only imports and inline `type` specifiers are erased at runtime.
//
// Usage: bun scripts/cycles.ts [--ignore <pattern>] [tsconfig-glob ...]

import { execFile } from "node:child_process";
import { glob } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Project, type SourceFile } from "ts-morph";

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();

const IGNORED_PATH_PARTS = [
  /(?:^|\/)node_modules\//u,
  /(?:^|\/)\.git\//u,
  /(?:^|\/)dist\//u,
  /(?:^|\/)build\//u,
  /(?:^|\/)out\//u,
  /\.d\.[cm]?ts$/u,
];

function parseArgs(argv: readonly string[]): {
  readonly ignores: readonly string[];
  readonly globs: readonly string[];
} {
  const ignores: string[] = [];
  const globs: string[] = [];

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === undefined) continue;
    if (arg === "--ignore") {
      const next = argv[index + 1];
      if (next !== undefined) {
        ignores.push(next);
        index++;
      }
      continue;
    }
    if (arg.startsWith("--ignore=")) {
      ignores.push(arg.slice("--ignore=".length));
      continue;
    }
    globs.push(arg);
  }

  return { ignores, globs };
}

function isIgnored(filePath: string, extraIgnores: readonly string[]): boolean {
  const normalized = filePath.replaceAll("\\", "/");
  if (IGNORED_PATH_PARTS.some((pattern) => pattern.test(normalized))) return true;
  return extraIgnores.some((ignore) => normalized.includes(ignore));
}

async function listGitFiles(): Promise<Set<string> | undefined> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { maxBuffer: 16 * 1024 * 1024 },
    );
    const resolved = stdout
      .split("\0")
      .filter((entry) => entry.length > 0)
      .map((entry) => path.resolve(ROOT, entry).replaceAll("\\", "/"));
    return new Set(resolved);
  } catch {
    return undefined;
  }
}

async function listConfigs(
  globs: readonly string[],
  extraIgnores: readonly string[],
): Promise<string[]> {
  const patterns = globs.length > 0 ? globs : ["**/tsconfig*.json"];
  const matches = await Promise.all(patterns.map((pattern) => Array.fromAsync(glob(pattern))));
  return [...new Set(matches.flat().map((file) => file.replaceAll("\\", "/")))]
    .filter((file) => !isIgnored(file, extraIgnores))
    .toSorted();
}

function valueImportsOf(source: SourceFile): string[] {
  const targets: string[] = [];

  for (const declaration of source.getImportDeclarations()) {
    if (declaration.isTypeOnly()) continue;
    const target = declaration.getModuleSpecifierSourceFile();
    if (target === undefined) continue;
    const hasValue =
      declaration.getDefaultImport() !== undefined ||
      declaration.getNamespaceImport() !== undefined ||
      declaration.getNamedImports().some((named) => !named.isTypeOnly());
    if (hasValue) targets.push(target.getFilePath());
  }

  for (const declaration of source.getExportDeclarations()) {
    if (declaration.isTypeOnly()) continue;
    const target = declaration.getModuleSpecifierSourceFile();
    if (target === undefined) continue;
    const hasValue =
      declaration.getNamespaceExport() !== undefined ||
      declaration.getNamedExports().some((named) => !named.isTypeOnly());
    if (hasValue) targets.push(target.getFilePath());
  }

  return targets;
}

const { ignores, globs } = parseArgs(process.argv.slice(2));
const [configs, gitFiles] = await Promise.all([listConfigs(globs, ignores), listGitFiles()]);

const sources = new Map<string, SourceFile>();
for (const config of configs) {
  const project = new Project({ tsConfigFilePath: config, skipAddingFilesFromTsConfig: false });
  for (const source of project.getSourceFiles()) {
    const filePath = source.getFilePath();
    const normalized = filePath.replaceAll("\\", "/");
    if (isIgnored(normalized, ignores)) continue;
    if (gitFiles !== undefined && !gitFiles.has(normalized)) continue;
    sources.set(filePath, source);
  }
}

const graph = new Map<string, string[]>();
for (const [filePath, source] of sources) {
  graph.set(
    filePath,
    valueImportsOf(source).filter((target) => sources.has(target)),
  );
}

const visiting = new Set<string>();
const visited = new Set<string>();
const stack: string[] = [];
const cycles: string[][] = [];
const reported = new Set<string>();

function visit(file: string): void {
  if (visited.has(file)) return;
  if (visiting.has(file)) {
    const start = stack.indexOf(file);
    const cycle = [...stack.slice(start), file].map((entry) => path.relative(ROOT, entry));
    const key = cycle.toSorted((left, right) => left.localeCompare(right)).join("\n");
    if (!reported.has(key)) {
      reported.add(key);
      cycles.push(cycle);
    }
    return;
  }

  visiting.add(file);
  stack.push(file);
  for (const target of graph.get(file) ?? []) visit(target);
  stack.pop();
  visiting.delete(file);
  visited.add(file);
}

for (const file of graph.keys()) visit(file);

if (cycles.length === 0) {
  console.log(`No runtime import cycles across ${sources.size} module(s).`);
  process.exit(0);
}

for (const cycle of cycles) console.log(cycle.join("\n  -> "));
console.log(`\n${cycles.length} cycle(s) across ${sources.size} module(s).`);
process.exit(1);
