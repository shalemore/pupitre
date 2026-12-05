# Contributing

Needs Node.js 24 or later and pnpm 12; `packageManager` in `package.json` pins the version, and
`corepack enable` or `npm install -g pnpm@12` provides it.

```sh
pnpm install
pnpm run dev
```

Run `pnpm run audit` before sending a change: it runs the lint, the type check, the dead-code and
duplication checks, the import-cycle check and the unit tests. `pnpm run build` and
`pnpm run check:bundle` follow it, and `pnpm run test:e2e` drives the built app. Commits follow
[Conventional Commits](https://www.conventionalcommits.org). Project conventions are in
[AGENTS.md](AGENTS.md).

The parser benchmark, the end-to-end timings and the bundle size check have their own commands,
described in [docs/performance.md](docs/performance.md). What a release attests about the files it
publishes, and the code scanning and dependency updates around it, are described in
[docs/supply-chain.md](docs/supply-chain.md). Where the log and the crash dumps live, and what
Help › Report an Issue prefills, are described in [docs/diagnostics.md](docs/diagnostics.md).

## Releasing

Change `version` in `package.json` on `main` and commit it as `chore(release): x.y.z`. When the version has no tag yet, `release.yml` builds the installers, publishes the release and sends a Scoop manifest to the `scoop-bucket` repository of the same owner (the repository variable `SCOOP_BUCKET` names another). That needs the secret `SCOOP_BUCKET_TOKEN`: a fine-grained token for the bucket with _Actions: Read and write_. Without it the release is still published; import one later with:

```sh
gh workflow run import-manifest.yml --repo <owner>/scoop-bucket -f repo=<owner>/pupitre -f tag=vX.Y.Z
```

Signing the installers and notarizing the macOS build take their own secrets, described in
[docs/signing.md](docs/signing.md).
