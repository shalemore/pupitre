// Writes the Scoop manifest and the sha256 file of a released Windows installer.
// Usage: node scripts/scoop-manifest.ts <installer> <out-dir>
// Scoop does not run the NSIS installer: the "#/dl.7z" fragment makes it unpack the installer, which
// holds the app as app-64.7z, and pre_install unpacks that into the app folder. The manifest is
// built from package.json and the installer itself, so nothing is written down twice.
// It reads package.json without the app's dependencies, so a release can run it with plain Node.
import { hash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { Schema } from "effect";

/** The fields of package.json the manifest is built from; a missing one fails with its path. */
const PackageInfo = Schema.Struct({
  name: Schema.NonEmptyString,
  version: Schema.NonEmptyString,
  description: Schema.NonEmptyString,
  homepage: Schema.NonEmptyString,
  license: Schema.NonEmptyString,
  productName: Schema.NonEmptyString,
  repository: Schema.Struct({ url: Schema.NonEmptyString }),
});

const readPackage = Schema.decodeUnknownSync(PackageInfo);

const [installerPath, outDir] = process.argv.slice(2);
if (installerPath === undefined || outDir === undefined) {
  console.error("usage: scoop-manifest.ts <installer> <out-dir>");
  process.exit(1);
}

// The script reads its own package.json, not the one in the working directory: a release runs it
// from the repository root, where package.json describes the workspace instead of the app.
const manifestSource = new URL("../package.json", import.meta.url);

const pkg = readPackage(JSON.parse(await readFile(manifestSource, "utf8")));
const { name, version, description, homepage, license } = pkg;
const repo = pkg.repository.url.replace(/^git\+/, "").replace(/\.git$/, "");

const asset = basename(installerPath);
const sha256 = hash("sha256", await readFile(installerPath));

const url = (v: string) => `${repo}/releases/download/v${v}/${asset.replaceAll(version, v)}#/dl.7z`;
const executable = `${pkg.productName}.exe`;
const unpackApp = 'Expand-7zipArchive "$dir\\`$PLUGINSDIR\\app-64.7z" "$dir"';

const manifest = {
  version,
  description,
  homepage,
  license,
  architecture: { "64bit": { url: url(version), hash: sha256, pre_install: unpackApp } },
  // What the installer unpacks besides the app: its own files and the uninstaller
  post_install: 'Remove-Item "$dir\\`$PLUGINSDIR", "$dir\\`$R0" -Force -Recurse',
  bin: executable,
  shortcuts: [[executable, pkg.productName]],
  checkver: "github",
  autoupdate: {
    architecture: { "64bit": { url: url("$version"), hash: { url: "$baseurl.sha256" } } },
  },
};

await writeFile(join(outDir, `${asset}.sha256`), `${sha256}  ${asset}\n`);
await writeFile(join(outDir, `${name}.scoop.json`), `${JSON.stringify(manifest, null, 4)}\n`);
console.log(`Wrote the Scoop manifest of ${name} ${version} to ${outDir}`);
