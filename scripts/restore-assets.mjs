/* Restore binary assets (icons, installer bitmaps, logos, fonts).
   They are stored base64-encoded under assets-encoded/ with a SHA-256
   manifest, so the production repository is complete and self-contained
   in text form. Run automatically by `npm run build:installer`;
   run manually with `npm run restore-assets`. Idempotent: a file that
   already matches its manifest hash is left untouched. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, 'assets-encoded/manifest.json'), 'utf8'));
let restored = 0, present = 0;
for (const entry of manifest) {
  const dest = path.join(root, entry.path);
  if (fs.existsSync(dest) &&
      crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex') === entry.sha256) {
    present++; continue;
  }
  const data = Buffer.from(
    fs.readFileSync(path.join(root, 'assets-encoded', entry.path + '.b64'), 'utf8'), 'base64');
  const sha = crypto.createHash('sha256').update(data).digest('hex');
  if (sha !== entry.sha256 || data.length !== entry.bytes) {
    console.error(`asset corrupt: ${entry.path} sha256=${sha} bytes=${data.length}`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, data);
  restored++;
}
console.log(`assets ok: ${present} already present, ${restored} restored, ${manifest.length} total (hashes verified)`);
