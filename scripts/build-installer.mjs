/* One-command production build:  npm run build:installer
   Restores binary assets, runs the version guard, installs the pinned
   toolchain (Electron 45.8.2 + electron-builder 26.18.0, --no-save),
   builds the Windows x64 payload, compiles electron/installer.nsi with
   makensis, and prints the installer's size + SHA-256.
   Prerequisites: Node >= 24 and NSIS 3.x (makensis on PATH).
   This builds only. It never tags, releases or publishes anything. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const run = (cmd, args, opts = {}) => {
  console.log(`\n$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  if (r.error || r.status !== 0) {
    console.error(`FAILED: ${cmd} ${args.join(' ')} (exit ${r.status ?? r.error?.message})`);
    process.exit(1);
  }
};

run(process.execPath, ['scripts/restore-assets.mjs']);
run(process.execPath, ['scripts/check-version.mjs']);
if (spawnSync('makensis', ['-VERSION'], { shell: process.platform === 'win32' }).status !== 0) {
  console.error('makensis not found. Install NSIS 3.x (https://nsis.sourceforge.io/Download) and re-run.');
  process.exit(1);
}
run('npm', ['install', '--no-save', '--no-package-lock', 'electron@45.8.2', 'electron-builder@26.18.0']);
run('npx', ['electron-builder', '--win', 'dir', '--x64', '--publish', 'never',
            '--config', 'electron/electron-builder.json']);
run(process.execPath, ['scripts/check-version.mjs', 'dist/win-unpacked']);

fs.mkdirSync(path.join(root, 'release'), { recursive: true });
const exeRel = `release/NIKA-Hub-Setup-${version}.exe`;
// Yoruba language line is Windows-authored (backslash join); on Linux the
// literal file name must exist for makensis to resolve it.
const link = path.join(root, 'electron', 'lang\\Yoruba.nlf');
if (process.platform !== 'win32' && !fs.existsSync(link)) {
  try { fs.symlinkSync('lang/Yoruba.nlf', link); } catch {}
}
try {
  run('makensis', ['-V2',
    `-DUNPACKED=${path.join(root, 'dist/win-unpacked')}`,
    `-DOUTFILE=${path.join(root, exeRel)}`,
    path.join(root, 'electron/installer.nsi')]);
} finally {
  if (process.platform !== 'win32') try { fs.unlinkSync(link); } catch {}
}
const exe = path.join(root, exeRel);
const data = fs.readFileSync(exe);
console.log(`\nBUILT ${exeRel}\nversion: ${version}\nsize_bytes: ${data.length}\n` +
  `sha256: ${crypto.createHash('sha256').update(data).digest('hex')}\n` +
  'signed: no (unsigned until the owner Authenticode certificate is applied)');
