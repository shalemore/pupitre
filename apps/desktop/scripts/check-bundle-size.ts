import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Option } from "effect";

/**
 * Checks the size of the renderer bundle after `pnpm run build`. Mermaid and MathJax are chunks the
 * app loads when a document needs them, so a change that imports one of them eagerly, or a second
 * copy of a dependency, shows up here as a jump long before a user notices a slow start. The
 * budgets are the 0.7.2 sizes with room for ordinary dependency updates; they are not a target to
 * shrink the bundle to.
 */

const ASSETS = "out/renderer/assets";

const TOTAL_BUDGET_BYTES = 18.0 * 1024 * 1024;

const LARGEST_CHUNK_BUDGET_BYTES = 3.5 * 1024 * 1024;

/** How many of the largest chunks the report lists. */
const LISTED_CHUNKS = 8;

interface Chunk {
  name: string;
  bytes: number;
}

const MIB = 1024 * 1024;

function mib(bytes: number): string {
  return `${(bytes / MIB).toFixed(2)} MiB`;
}

function readChunks(): Chunk[] {
  const names = readAssets();
  return names
    .filter((name) => name.endsWith(".js"))
    .map((name) => ({ name, bytes: statSync(join(ASSETS, name)).size }));
}

function readAssets(): string[] {
  try {
    return readdirSync(ASSETS);
  } catch {
    console.error(`${ASSETS} is missing: run \`pnpm run build\` before \`pnpm run check:bundle\`.`);
    process.exit(1);
  }
}

const chunks = readChunks().toSorted((left, right) => right.bytes - left.bytes);
const total = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0);
const largest = Option.fromNullishOr(chunks.at(0));

console.log(`${chunks.length} renderer chunks, ${mib(total)} in total`);
console.log(`Largest chunks:`);
for (const chunk of chunks.slice(0, LISTED_CHUNKS)) {
  console.log(`  ${mib(chunk.bytes).padStart(9)}  ${chunk.name}`);
}

const overBudget: string[] = [];
if (total > TOTAL_BUDGET_BYTES) {
  overBudget.push(`The renderer is ${mib(total)}, over the ${mib(TOTAL_BUDGET_BYTES)} budget.`);
}
if (Option.isSome(largest) && largest.value.bytes > LARGEST_CHUNK_BUDGET_BYTES) {
  const chunk = largest.value;
  overBudget.push(
    `${chunk.name} is ${mib(chunk.bytes)}, over the ${mib(LARGEST_CHUNK_BUDGET_BYTES)} budget for one chunk.`,
  );
}

if (overBudget.length > 0) {
  for (const problem of overBudget) console.error(problem);
  console.error("A dependency that should load on demand was probably bundled eagerly.");
  process.exit(1);
}

console.log(
  `Within the budgets (${mib(TOTAL_BUDGET_BYTES)} total, ${mib(LARGEST_CHUNK_BUDGET_BYTES)} per chunk).`,
);
