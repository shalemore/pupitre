// Counts the known problem patterns so a cleanup pass can see how much is left. This only reports:
// the fixes belong to `pnpm run codemod`, a lint rule or a hand edit.
//
// `pnpm run audit:patterns`

import { glob, readFile } from "node:fs/promises";

interface Pattern {
  id: string;
  description: string;
  regex: RegExp;
}

const PATTERNS: readonly Pattern[] = [
  { id: "empty-string-fallback", description: '?? ""', regex: /\?\?\s*""/u },
  { id: "empty-array-fallback", description: "?? []", regex: /\?\?\s*\[\]/u },
  { id: "empty-object-fallback", description: "?? {}", regex: /\?\?\s*\{\}/u },
  {
    id: "as-const-satisfies",
    description: "as const satisfies",
    regex: /\bas\s+const\s+satisfies\b/u,
  },
  { id: "non-null-assertion", description: "value!.field", regex: /\b[A-Za-z_$][\w$]*!\./u },
  { id: "type-assertion", description: "value as Type", regex: /\bas\s+[A-Z][\w.<>]*/u },
  { id: "broad-record", description: "Record<string, …>", regex: /\bRecord<\s*string\s*,/u },
  { id: "double-boolean", description: "!!value", regex: /!![A-Za-z_(]/u },
  { id: "boolean-call", description: "Boolean(value)", regex: /\bBoolean\(/u },
  { id: "filter-boolean", description: ".filter(Boolean)", regex: /\.filter\(\s*Boolean\s*\)/u },
  {
    id: "optional-chain-candidate",
    description: "x !== undefined && x.y",
    regex: /!==\s*undefined\s*&&/u,
  },
  {
    id: "manual-clamp",
    description: "Math.min(Math.max(…))",
    regex: /Math\.(?:min\(Math\.max|max\(Math\.min)\(/u,
  },
  {
    id: "array-from-set",
    description: "Array.from(new Set(…))",
    regex: /Array\.from\(\s*new Set\(/u,
  },
  {
    id: "sequential-replace",
    description: 'a.replace(/…/g, "")',
    regex: /\.replace\(\s*\/[^/\n]+\/g,/u,
  },
  { id: "index-key", description: "key={index}", regex: /\bkey=\{(?:index|i|idx)\}/u },
  { id: "try-catch", description: "try {", regex: /\btry\s*\{/u },
];

const IGNORED_PATHS = [
  /^node_modules\//u,
  /^apps\/desktop\/e2e\//u,
  /\/src\/locales\//u,
  /^apps\/desktop\/out\//u,
  /^apps\/desktop\/release\//u,
  /\/styled-system\//u,
  /^packages\/[^/]+\/dist\//u,
  /^plugins\/[^/]+\/dist\//u,
  /^scripts\/audit-patterns\.ts$/u,
  /^apps\/desktop\/src\/renderer\/themes\//u,
];

const SOURCES = [
  "apps/desktop/{src,scripts}/**/*.{ts,tsx}",
  "packages/*/src/**/*.{ts,tsx}",
  "plugins/*/src/**/*.{ts,tsx}",
];

function isComment(line: string): boolean {
  const trimmed = line.trimStart();
  return trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*");
}

function isIgnored(file: string): boolean {
  return IGNORED_PATHS.some((pattern) => pattern.test(file));
}

async function listSources(): Promise<string[]> {
  const matches = await Promise.all(SOURCES.map((pattern) => Array.fromAsync(glob(pattern))));
  return matches
    .flat()
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => !isIgnored(file))
    .toSorted();
}

interface Tally {
  count: number;
  locations: string[];
}

const counts = new Map<string, Tally>();

function tally(id: string, location: string, matches: number): void {
  const entry = counts.get(id) ?? { count: 0, locations: [] };
  entry.count += matches;
  if (entry.locations.length < 5) entry.locations.push(location);
  counts.set(id, entry);
}

const files = await listSources();
const texts = await Promise.all(files.map((file) => readFile(file, "utf8")));

texts.forEach((text, fileIndex) => {
  text.split("\n").forEach((line, lineIndex) => {
    if (isComment(line)) return;
    for (const pattern of PATTERNS) {
      const found = line.match(new RegExp(pattern.regex, "gu"));
      if (found === null) continue;
      tally(pattern.id, `${files[fileIndex]}:${lineIndex + 1}`, found.length);
    }
  });
});

const rows = PATTERNS.map((pattern) => {
  const entry = counts.get(pattern.id) ?? { count: 0, locations: [] };
  return {
    id: pattern.id,
    description: pattern.description,
    count: entry.count,
    locations: entry.locations,
  };
}).toSorted((left, right) => right.count - left.count);

for (const row of rows) {
  if (row.count === 0) continue;
  console.log(`${String(row.count).padStart(4)}  ${row.id}  (${row.description})`);
  for (const location of row.locations) console.log(`        ${location}`);
}

const total = rows.reduce((sum, row) => sum + row.count, 0);
const touched = rows.filter((row) => row.count > 0).length;
console.log(
  total === 0
    ? "No pattern candidates found."
    : `\n${total} candidate(s) across ${touched} pattern(s).`,
);
