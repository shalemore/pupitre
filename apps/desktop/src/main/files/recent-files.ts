import { join } from "node:path";
import { Result, Schema } from "effect";
import { app } from "electron";
import { broadcast } from "../broadcast";
import { readJsonFile, writeJsonFile } from "../json-file";

const MAX_RECENT_FILES = 10;
const recentFilesSchema = Schema.mutable(Schema.Array(Schema.String));
const decodeRecentFiles = Schema.decodeUnknownResult(recentFilesSchema);
const listeners = new Set<() => void>();
let recentFiles: string[] | undefined;

function storePath(): string {
  return join(app.getPath("userData"), "recent-files.json");
}

export function getRecentFiles(): readonly string[] {
  recentFiles ??= Result.getOrElse(decodeRecentFiles(readJsonFile(storePath())), () => []);
  return recentFiles;
}

function save(next: string[]): void {
  recentFiles = next;
  writeJsonFile(storePath(), next);
  broadcast("recent-files:changed", next);
  for (const listener of listeners) listener();
}

export function addRecentFile(path: string): void {
  save([path, ...getRecentFiles().filter((p) => p !== path)].slice(0, MAX_RECENT_FILES));
  app.addRecentDocument(path);
}

export function removeRecentFile(path: string): void {
  save(getRecentFiles().filter((p) => p !== path));
}

export function clearRecentFiles(): void {
  save([]);
  app.clearRecentDocuments();
}

export function onRecentFilesChange(listener: () => void): void {
  listeners.add(listener);
}
