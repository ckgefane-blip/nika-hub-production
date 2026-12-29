# NIKA Hub Production — building the production App

This repository is the single production home of NIKA Hub. All final work
lives here; any developer compiles the production App from this repo.
`main` is production truth. Work on a branch, merge by pull request.
Nothing here publishes a release or touches the in-app update (bell) feed
unless the owner approves that exact version in writing.

Current production version: **1.0.0-rc.119** (see `package.json` — the one
version source of truth; `npm run check-version` fails the build if the
installer fields or any hardcoded UI version disagree with it).

## Compile the Windows installer (one command)

Prerequisites: Node.js 24+ and NSIS 3.x (`makensis` on PATH).

```text
git clone https://github.com/ckgefane-blip/nika-hub-production.git
cd nika-hub-production
npm run build:installer
```

That restores the binary assets (icons/bitmaps/logos/fonts, stored
base64-encoded in `assets-encoded/` with a SHA-256 manifest), runs the
version guard, installs the pinned toolchain (Electron 45.8.2,
electron-builder 26.18.0), builds the Windows x64 payload, compiles
`electron/installer.nsi`, and prints the result:

```text
release/NIKA-Hub-Setup-<version>.exe   (+ size and SHA-256)
```

The installer is unsigned until the owner's Authenticode certificate is
applied, so Windows SmartScreen will warn — expected, not damage.

## Run / test

```text
npm start          # gateway + console at http://127.0.0.1:8317
npm test           # smoke suite; full suites live in tests/
npm run check-version
```

## Rules

- Bump the version in `package.json`, `electron/installer.nsi`
  (APPVERSION, VIProductVersion, VIFileVersion) together — the guard
  enforces it, including stale hardcoded versions in the UI.
- Never edit a compiled Setup exe; rebuild from source.
- A build is not a release: no tag, release, bell update or publish
  without the owner's written approval for that exact version.
