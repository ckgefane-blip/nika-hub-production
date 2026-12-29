'use strict';
/* Binary assets (icons, installer bitmaps, logos, fonts) travel base64-encoded
   under assets-encoded/ in the production repo and are restored at build time.
   A fresh checkout therefore starts without them; restore any missing asset
   on boot (hash-verified against the manifest) so the console never serves
   broken branding and never crashes on a missing image. In the packaged app
   every asset is already present, so this is a no-op. Never fatal: a
   read-only install dir or a corrupt entry leaves the app running. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');

function restoreAssets(root) {
  try {
    const manifestPath = path.join(root, 'assets-encoded', 'manifest.json');
    if (!fs.existsSync(manifestPath)) return { restored: 0, present: 0 };
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    let restored = 0, present = 0;
    for (const entry of manifest) {
      const dest = path.join(root, entry.path);
      try {
        if (fs.existsSync(dest) &&
            crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex') === entry.sha256) {
          present++; continue;
        }
        const data = Buffer.from(
          fs.readFileSync(path.join(root, 'assets-encoded', entry.path + '.b64'), 'utf8'), 'base64');
        if (crypto.createHash('sha256').update(data).digest('hex') !== entry.sha256 ||
            data.length !== entry.bytes) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data);
        restored++;
      } catch { /* one bad asset must not stop the Hub */ }
    }
    if (restored) console.log(`assets restored on boot: ${restored} (${present} already present)`);
    return { restored, present };
  } catch { return { restored: 0, present: 0 }; }
}

module.exports = { restoreAssets };
