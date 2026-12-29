import { fileURLToPath } from 'node:url';
/* R4: actual client HTTP status persisted nullable; mappers never invent
   200/403/499/500 or scrape a status/reason out of free-text errors.
   R6: numeric rc ordering; 4-field version guard; EstimatedSize reconcile. */
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os';
import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('PASS', m); n++; };

/* ---- R4 db: fresh + legacy migration, nullable, range-checked ---- */
const { openDb } = require(path.join(ROOT, 'src/db.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nika-r4r6-'));
{
  const { DatabaseSync } = require('node:sqlite');
  const f = path.join(tmp, 'legacy.db');
  const old = new DatabaseSync(f);
  old.exec(`CREATE TABLE requests(id TEXT PRIMARY KEY,client_id TEXT,requested_model TEXT,
    classification TEXT,status TEXT,provider TEXT,upstream_model TEXT,fallback INTEGER DEFAULT 0,
    cost_usd REAL DEFAULT 0,tokens_in INTEGER DEFAULT 0,tokens_out INTEGER DEFAULT 0,
    latency_ms INTEGER,error TEXT,created_at TEXT);
    INSERT INTO requests(id,status,error,created_at) VALUES('old1','blocked','blocked: 403 secret','2026-01-01T00:00:00Z')`);
  old.close();
  const db = openDb(f);
  const col = db.prepare("PRAGMA table_info(requests)").all().find(c => c.name === 'client_http_status');
  ok(col && col.notnull === 0 && col.dflt_value === null, 'legacy DB gains nullable client_http_status, no default');
  ok(db.prepare("SELECT client_http_status s FROM requests WHERE id='old1'").get().s === null,
     'legacy row stays NULL (unknown), never backfilled from error text');
  db.prepare("INSERT INTO requests(id,status,client_http_status,created_at) VALUES('new1','error',503,?)")
    .run(new Date().toISOString());
  ok(db.prepare("SELECT client_http_status s FROM requests WHERE id='new1'").get().s === 503,
     'actual client status persists');
  assert.throws(() => db.prepare(
    "INSERT INTO requests(id,status,client_http_status) VALUES('bad','error',99)").run());
  ok(true, 'out-of-range client status rejected');
  db.close();
}

/* ---- R4 base44 mapper ---- */
{
  const db = openDb(path.join(tmp, 'fresh.db'));
  const ins = db.prepare(`INSERT INTO requests(id,client_id,requested_model,status,provider,
    upstream_model,error,client_http_status,created_at,modality)
    VALUES(?,?,?,?,?,?,?,?,?,'chat')`);
  const now = new Date().toISOString();
  ins.run('a1','claude-desktop','claude-hub-auto','blocked','groq','m1',
    'classification_blocked: prompt said 403 and key sk-SECRETVALUE', 400, now);
  ins.run('a2','claude-desktop','claude-hub-auto','error','groq','m1',
    'upstream exploded 429 with Bearer SECRETVALUE', null, now);
  ins.run('a3','claude-desktop','claude-hub-auto','ok','groq','m1', null, null, now);
  ins.run('a4','claude-desktop','claude-hub-auto','ok','groq','m1', null, 200, now);
  ins.run('a5','claude-desktop','claude-hub-auto','error','groq','m1',
    'no_eligible_model', 503, now);
  ins.run('a6','claude-desktop','claude-hub-auto','running',null,null,null,null,now);
  const B44 = require(path.join(ROOT, 'src/base44.js'));
  const L = B44.liveData(db, 8317, () => null);
  const byId = Object.fromEntries(L.activity.map(a => [a.id, a]));
  ok(byId.a1.status === 400, 'mapper uses persisted 400, not 403 scraped/defaulted for blocked');
  ok(byId.a1.errorCode === 'classification_blocked' && !JSON.stringify(byId.a1).includes('SECRETVALUE')
     && !JSON.stringify(byId.a1).includes('prompt said'), 'safe reason: code only, no prompt/secret free text');
  ok(byId.a2.status === null, 'unknown failure status is null, not regex 429 / default 500');
  ok(!JSON.stringify(byId.a2).includes('SECRETVALUE') && !JSON.stringify(byId.a2).includes('upstream exploded'),
     'free-text error never reaches activity');
  ok(byId.a3.status === null, 'legacy ok row is null, not invented 200');
  ok(byId.a4.status === 200 && byId.a5.status === 503 && byId.a5.errorCode === 'no_eligible_model',
     'persisted 200/503 pass through');
  ok(byId.a6.status === null && byId.a6.errorCode === null, 'running row: status unknown, no invented error');
  const blob = JSON.stringify(L.clients);
  ok(!blob.includes('SECRETVALUE') && !blob.includes('prompt said'),
     'client last-request/note reasons are secret-free too');
  db.close();
}

/* ---- R4 observe mapper/view (static: browser file, no DOM here) ---- */
{
  const src = read('public/redesign/app/20-views-observe.js');
  ok(!/match\(\/\\b\(4\\d\\d\|5\\d\\d\)/.test(src) && !src.includes("?403:500") && !src.includes('? 403 : 500'),
     'observe: no status regex, no 403/500 defaults');
  ok(src.includes('client_http_status'), 'observe mapper reads persisted client_http_status');
  ok(!/error:x\.error\|\|null/.test(src), 'observe mapper does not pass raw error text through');
  ok(/status == null|r\.status == null|a\.status == null/.test(src),
     'observe renders/filters null status as unknown, not ok');
}

/* ---- R6 numeric rc ordering ---- */
{
  const W = require(path.join(ROOT, 'src/wave4.js'));
  ok(W.semverCmp('1.0.0-rc.9', '1.0.0-rc.118') < 0, 'rc.9 < rc.118 numerically');
  ok(W.semverCmp('1.0.0-rc.118', '1.0.0-rc.99') > 0, 'rc.118 > rc.99 numerically');
  ok(W.semverCmp('v1.0.0-rc.118', '1.0.0-rc.118') === 0, 'v-prefix equal');
  ok(W.semverCmp('1.0.0', '1.0.0-rc.999') > 0, 'release > any rc');
  ok(W.semverCmp('1.0.1-rc.1', '1.0.0') > 0, 'higher core wins over prerelease');
  ok(W.semverCmp('1.0.0-beta.2', '1.0.0-beta.10') < 0, 'numeric prerelease ids compare numerically');
  ok(W.semverCmp('1.0.0-alpha', '1.0.0-alpha.1') < 0, 'shorter prerelease < longer with same prefix');
  const r = await W.checkUpdate('1.0.0-rc.99', 'https://example.invalid/m.json',
    async () => ({ ok: true, status: 200, json: async () => ({ version: '1.0.0-rc.118' }) }));
  ok(r.status === 'update_available', 'checkUpdate offers rc.118 over rc.99');
}

/* ---- R6 version guard: 4 fields + size reconcile ---- */
{
  const tree = path.join(tmp, 'tree');
  fs.mkdirSync(path.join(tree, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(tree, 'electron'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts/check-version.mjs'), path.join(tree, 'scripts/check-version.mjs'));
  const pkg0 = read('package.json'), nsi0 = read('electron/installer.nsi');
  const run = (pkg, nsi, args = []) => {
    fs.writeFileSync(path.join(tree, 'package.json'), pkg);
    fs.writeFileSync(path.join(tree, 'electron/installer.nsi'), nsi);
    return spawnSync(process.execPath, [path.join(tree, 'scripts/check-version.mjs'), ...args],
      { encoding: 'utf8' });
  };
  ok(run(pkg0, nsi0).status === 0, 'guard passes on shipped 4 fields');
  const mutations = [
    ['package.json', pkg0.replace(/"version": "[^"]+"/, '"version": "1.0.0-rc.999"'), nsi0],
    ['APPVERSION', pkg0, nsi0.replace(/!define APPVERSION "[^"]+"/, '!define APPVERSION "1.0.0-rc.999"')],
    ['VIProductVersion', pkg0, nsi0.replace(/VIProductVersion "[^"]+"/, 'VIProductVersion "1.0.0.999"')],
    ['VIFileVersion', pkg0, nsi0.replace(/VIFileVersion "[^"]+"/, 'VIFileVersion "1.0.0.999"')],
  ];
  for (const [name, p, s] of mutations)
    ok(run(p, s).status !== 0, 'guard fails when ' + name + ' alone drifts');
  ok(run(pkg0, nsi0.replace(/!define ESTIMATEDSIZE_KB \d+/, '!define ESTIMATEDSIZE_KB 0')).status !== 0,
     'guard fails on non-positive ESTIMATEDSIZE_KB');
  const payload = path.join(tmp, 'win-unpacked');
  fs.mkdirSync(payload, { recursive: true });
  fs.writeFileSync(path.join(payload, 'app.bin'), Buffer.alloc(300000, 7));
  const measured = process.platform === 'win32'
    ? Math.round([payload,path.join(payload,'app.bin')].reduce((sum,f)=>{
        const s=fs.statSync(f);return sum+(s.blocks>0?s.blocks*512:s.size)
      },0)/1024)
    : +execFileSync('du', ['-sk', payload], { encoding: 'utf8' }).split(/\s+/)[0];
  const sized = kb => nsi0.replace(/!define ESTIMATEDSIZE_KB \d+/, '!define ESTIMATEDSIZE_KB ' + kb);
  ok(run(pkg0, sized(measured), [payload]).status === 0,
     'size reconciles when ESTIMATEDSIZE_KB == measured payload KiB (' + measured + ')');
  const bad = run(pkg0, sized(measured + 5000), [payload]);
  ok(bad.status !== 0 && /size/i.test(bad.stderr + bad.stdout),
     'size mismatch vs measured payload fails the guard');
  ok(run(pkg0, nsi0, [path.join(tmp, 'does-not-exist')]).status !== 0,
     'explicit missing payload dir fails, never silently skips');
}
console.log(n + ' PASS');
