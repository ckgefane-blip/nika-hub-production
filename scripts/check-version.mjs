/* R6 version + size guard. Build fails unless ALL FOUR version fields agree:
   package.json version, installer APPVERSION, VIProductVersion and
   VIFileVersion (the last was previously unchecked and could drift alone).
   VI* are the numeric form: 1.0.0-rc.121 -> 1.0.0.121.
   Size reconcile: ESTIMATEDSIZE_KB must be a positive integer and, when a
   payload is available (argv[2], $NIKA_PAYLOAD_DIR, or dist/win-unpacked
   when present), must equal its measured KiB (du -sk equivalent: allocated
   512-byte blocks). An explicitly named payload that is missing fails —
   it never silently skips. With no payload the size is reported as
   UNRECONCILED, not claimed measured. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const nsi = fs.readFileSync(path.join(root, 'electron/installer.nsi'), 'utf8');
const grab = re => (nsi.match(re) || [])[1];
const fields = {
  'package.json': pkg.version,
  APPVERSION: grab(/!define APPVERSION "([^"]+)"/),
  VIProductVersion: grab(/VIProductVersion "([^"]+)"/),
  VIFileVersion: grab(/VIFileVersion "([^"]+)"/),
};
const m = String(pkg.version || '').match(/^(\d+\.\d+\.\d+)(?:-rc\.(\d+))?$/);
const errors = [];
if (!m) errors.push(`package.json version "${pkg.version}" is not x.y.z or x.y.z-rc.N`);
const viExpected = m ? `${m[1]}.${m[2] || 0}` : null;
if (fields.APPVERSION !== pkg.version)
  errors.push(`APPVERSION=${fields.APPVERSION} != package.json=${pkg.version}`);
for (const k of ['VIProductVersion', 'VIFileVersion'])
  if (fields[k] !== viExpected) errors.push(`${k}=${fields[k]} != expected ${viExpected}`);
for (const k of ['ProductVersion', 'FileVersion'])
  if (grab(new RegExp(`VIAddVersionKey "${k}" "([^"]+)"`)) !== '${APPVERSION}')
    errors.push(`VIAddVersionKey ${k} must be \${APPVERSION}, not a literal that can drift`);


/* No stale hardcoded app version anywhere in runtime/UI/config files.
   Historical docs/ and tests/ are excluded; every 1.0.0-rc.N string in
   public/, src/, electron/, scripts/ and package.json must be the
   package.json version. */
for (const dir of ['public', 'src', 'electron', 'scripts']) {
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|mjs|html|json|nsi|css|bat)$/.test(e.name)) {
        const text = fs.readFileSync(f, 'utf8');
        for (const hit of text.matchAll(/1\.0\.0-rc\.(\d+)/g))
          if (`1.0.0-rc.${hit[1]}` !== pkg.version)
            errors.push(`stale version 1.0.0-rc.${hit[1]} in ${path.relative(root, f)} (package.json is ${pkg.version})`);
      }
    }
  };
  if (fs.existsSync(path.join(root, dir))) walk(path.join(root, dir));
}

const sizeKb = Number(grab(/!define ESTIMATEDSIZE_KB (\d+)/));
if (!Number.isInteger(sizeKb) || sizeKb <= 0)
  errors.push(`ESTIMATEDSIZE_KB=${grab(/!define ESTIMATEDSIZE_KB (\S+)/)} is not a positive integer KiB`);

function measuredKiB(dir) {
  let bytes = 0; const seen = new Set();
  const walk = p => {
    const st = fs.lstatSync(p);
    if (st.nlink > 1 && !st.isDirectory()) {
      const key = st.dev + ':' + st.ino;
      if (seen.has(key)) return; seen.add(key);
    }
    bytes += Number.isFinite(st.blocks) && st.blocks > 0 ? st.blocks * 512 : st.size;
    if (st.isDirectory())
      for (const e of fs.readdirSync(p)) walk(path.join(p, e));
  };
  walk(dir);
  return Math.round(bytes / 1024);
}
const explicit = process.argv[2] || process.env.NIKA_PAYLOAD_DIR || null;
const payload = explicit || path.join(root, 'dist', 'win-unpacked');
let sizeNote;
if (explicit && !fs.existsSync(payload)) {
  errors.push(`payload dir not found: ${payload} (size cannot be reconciled)`);
} else if (fs.existsSync(payload)) {
  const measured = measuredKiB(payload);
  if (measured !== sizeKb)
    errors.push(`ESTIMATEDSIZE_KB=${sizeKb} != measured payload ${measured} KiB (${payload}); ` +
      `update the define in electron/installer.nsi to the measured value`);
  sizeNote = `size reconciled ${sizeKb} KiB == measured payload`;
} else {
  sizeNote = `ESTIMATEDSIZE_KB=${sizeKb} UNRECONCILED (no payload at dist/win-unpacked; ` +
    `pass the payload dir to reconcile before packaging)`;
}
if (errors.length) {
  console.error('VERSION/SIZE GUARD FAILED:\n - ' + errors.join('\n - ') +
    `\n fields: ${JSON.stringify(fields)}`);
  process.exit(1);
}
console.log(`version ok ${pkg.version} VI ${viExpected} (4 fields agree); ${sizeNote}`);
