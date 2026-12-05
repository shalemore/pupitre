import { stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { PinnedEntry } from "@pupitre/desktop-api";
import { Array as EffectArray, Effect, Option, Schema } from "effect";
import { pinKeyOf } from "@shared/pins";
import { isInside } from "../is-inside";
import { readJsonFile, writeJsonFile } from "../json-file";

/** Where a folder keeps the entries pinned to the top of its sidebar. */
export const PINS_FILE = ".pupitre/pins.json";

const pinsFileFields = Schema.Struct({
  version: Schema.Literal(1),
  paths: Schema.mutable(Schema.Array(Schema.String)),
});

/** A file that is not a pins file at all: an older version, or a write that was cut short. */
const EMPTY_PINS: typeof pinsFileFields.Type = { version: 1, paths: [] };

const pinsFileSchema = Schema.catchDecoding<typeof pinsFileFields>(() =>
  Effect.succeed(Option.some(EMPTY_PINS)),
)(pinsFileFields);

/** The keys of the paths a file holds: normalized, unique and inside `root`. */
function keysIn(root: string, paths: readonly string[]): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const raw of paths) {
    const key = Option.getOrUndefined(pinKeyOf(raw));
    if (key === undefined || seen.has(key)) continue;
    if (!isInside(root, resolve(root, key))) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * The entries pinned at the top of a folder, in the order they were pinned. A pin whose file or
 * folder is gone is left out until it comes back; the file keeps it so a rename or a temporary
 * absence does not erase the user's choice.
 */
export async function readPins(root: string): Promise<PinnedEntry[]> {
  const file = Schema.decodeUnknownSync(pinsFileSchema)(readJsonFile(join(root, PINS_FILE)));
  const keys = keysIn(root, file.paths);
  const pins = await Promise.all(
    keys.map(async (key): Promise<Option.Option<PinnedEntry>> => {
      const path = resolve(root, key);
      try {
        const info = await stat(path);
        return Option.some({
          name: basename(path),
          path,
          kind: info.isDirectory() ? "directory" : "file",
          relative: key,
        });
      } catch {
        // The entry was moved or deleted elsewhere; its pin waits for it to return.
        return Option.none();
      }
    }),
  );
  return EffectArray.getSomes(pins);
}

/** Replaces the pins of a folder; paths outside the folder are ignored. */
export function writePins(root: string, paths: readonly string[]): void {
  writeJsonFile(join(root, PINS_FILE), { version: 1, paths: keysIn(root, paths) });
}
