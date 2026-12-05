// Reports runtime import cycles. Only imports that survive to runtime count: a type-only import or
// a `type` specifier is erased by the bundler and cannot form a cycle.
//
// `pnpm run audit:cycles` (needs ts-morph, which `pnpm run codemod` already uses)

import { glob } from "node:fs/promises";
import path from "node:path";
import { Project, type SourceFile } from "ts-morph";

const ROOT = path.resolve(import.meta.dirname, "..");

const IGNORED = [/\/dist\//u, /\/node_modules\//u, /\/styled-system\//u, /\.d\.ts$/u, /\/e2e\//u];

const CONFIGS = ["apps/*/tsconfig*.json", "packages/*/tsconfig.json", "plugins/*/tsconfig.json"];

async function listConfigs(): Promise<string[]> {
  const matches = await Promise.all(CONFIGS.map((pattern) => Array.fromAsync(glob(pattern))));
  return matches.flat().filter((file) => !IGNORED.some((ignored) => ignored.test(file)));
}

const sources = new Map<string, SourceFile>();

for (const config of await listConfigs()) {
  const project = new Project({ tsConfigFilePath: config, skipAddingFilesFromTsConfig: false });
  for (const source of project.getSourceFiles()) {
    const filePath = source.getFilePath();
    if (!IGNORED.some((ignored) => ignored.test(filePath))) sources.set(filePath, source);
  }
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

for (const cycle of cycles) console.log(cycle.join("\n  → "));

console.log(
  cycles.length === 0
    ? "No runtime import cycles."
    : `\n${cycles.length} cycle(s) across ${sources.size} module(s).`,
);
