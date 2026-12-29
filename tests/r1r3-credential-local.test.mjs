import { fileURLToPath } from 'node:url';
/* R1 credential-bound coding verification + R3 local-only loopback truth.
   Mock/loopback stand-ins only, no real providers.
   R1: runtime success never writes tool_test; Auto coding requires the
   probe pass to be bound to a currently usable key (id + generation
   fingerprint + endpoint hash); legacy cloud pass without key_id needs
   retest; keyless local identity is 'local-keyless'; dispatch uses only
   the bound key.
   R3: a 'local'-labelled model is local-only eligible only when its
   provider base_url is loopback; non-loopback local label is rejected. */
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os';
import path from 'node:path'; import { spawn } from 'node:child_process';
import { createRequire } from 'node:module'; import assert from 'node:assert';
const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { openDb } = require(path.join(ROOT, 'src/db.js'));
const C = require(path.join(ROOT, 'src/core.js'));
const HUB2 = require(path.join(ROOT, 'src/hub2.js'));
const FIT = require(path.join(ROOT, 'src/fit.js'));
const PIN = require(path.join(ROOT, 'src/pinned.js'));
let pass = 0; const t = async (n, f) => { await f(); pass++; console.log('PASS', n); };

/* ---------- unit: loopback truth (pinned) ---------- */
await t('isLoopbackUrl accepts only literal loopback endpoints', async () => {
  for (const u of ['http://127.0.0.1:11434/v1', 'http://127.5.0.9/v1',
    'http://localhost:1234/v1', 'http://foo.localhost:1234/v1',
    'http://[::1]:8080/v1', 'http://[::ffff:127.0.0.1]/v1',
    'http://2130706433:11434/v1', 'http://0x7f000001/v1'])
    assert.equal(PIN.isLoopbackUrl(u), true, u);
  for (const u of ['https://api.example.com/v1', 'http://127.0.0.1.evil.com/v1',
    'http://localhost.evil.invalid/v1', 'http://192.168.1.5:11434/v1',
    'http://10.0.0.5/v1', 'http://172.16.0.5/v1',
    'http://127.0.0.1@evil.com/v1', 'https://evil.com/127.0.0.1',
    'http://host.docker.internal:11434/v1', 'not a url', ''])
    assert.equal(PIN.isLoopbackUrl(u), false, u);
});

/* ---------- unit: credential-bound tool test (fit) ---------- */
await t('toolTested bound identity: key+generation+endpoint must match', async () => {
  const bind = { key_id: 'k1', key_generation: 'gen1', endpoint_hash: 'ep1' };
  const m = tt => ({ capabilities: { tool_test: tt } });
  const good = { passed: true, tokens: 9000, key_id: 'k1', key_generation: 'gen1', endpoint_hash: 'ep1' };
  assert.equal(FIT.toolTested(m(good), 8000, bind).ok, true);
  assert.equal(FIT.toolTested(m({ ...good, key_id: 'k2' }), 8000, bind).ok, false, 'other key');
  assert.equal(FIT.toolTested(m({ ...good, key_generation: 'gen0' }), 8000, bind).reason,
    'tool_test_key_generation_changed');
  assert.equal(FIT.toolTested(m({ ...good, endpoint_hash: 'ep0' }), 8000, bind).reason,
    'tool_test_endpoint_changed');
  /* legacy cloud pass with no key_id: retest required, never trusted */
  const legacy = FIT.toolTested(m({ passed: true, tokens: 9000 }), 8000, bind);
  assert.equal(legacy.ok, false); assert.equal(legacy.reason, 'tool_test_retest_required');
  /* legacy pass naming the key but predating generation/endpoint fields:
     accepted only while that exact key is the bound usable key */
  assert.equal(FIT.toolTested(m({ passed: true, tokens: 9000, key_id: 'k1' }), 8000, bind).ok, true);
  assert.equal(FIT.toolTested(m({ passed: true, tokens: 9000, key_id: 'k2' }), 8000, bind).ok, false);
  /* keyless local: distinct identity; legacy keyless-local pass (key_id
     null, written by the old probe) stays valid only for that identity */
  const localBind = { key_id: 'local-keyless', key_generation: 'local-keyless', endpoint_hash: 'epL' };
  assert.equal(FIT.toolTested(m({ passed: true, tokens: 9000, key_id: 'local-keyless',
    key_generation: 'local-keyless', endpoint_hash: 'epL' }), 8000, localBind).ok, true);
  assert.equal(FIT.toolTested(m({ passed: true, tokens: 9000, key_id: null }), 8000, localBind).ok, true);
  assert.equal(FIT.toolTested(m({ passed: true, tokens: 9000, key_id: null }), 8000, bind).ok, false);
  /* hashes are deterministic, non-secret, and change with the input */
  assert.equal(FIT.endpointHash('http://127.0.0.1:1/v1'), FIT.endpointHash('http://127.0.0.1:1/v1/'));
  assert.notEqual(FIT.endpointHash('http://127.0.0.1:1/v1'), FIT.endpointHash('http://127.0.0.1:2/v1'));
  const k = { id: 'k1', created_at: '2026-01-01', secret_enc: 'cipher-a' };
  assert.equal(FIT.keyGeneration(k), FIT.keyGeneration({ ...k }));
  assert.notEqual(FIT.keyGeneration(k), FIT.keyGeneration({ ...k, secret_enc: 'cipher-b' }),
    'secret rotation changes generation even under the same key id');
  assert.ok(!FIT.keyGeneration(k).includes('cipher-a'));
});

/* ---------- live hub ---------- */
function standin(name) {
  const st = { calls: 0, auths: [] };
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    let j = {}; try { j = JSON.parse(b || '{}'); } catch {}
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url.endsWith('/models')) return send(200, { data: [{ id: name }] });
    st.calls++; st.auths.push(req.headers.authorization || null);
    const msgs = j.messages || []; const last = msgs[msgs.length - 1];
    const wantTool = j.tools && j.tools.length && last && last.role === 'user'
      && /call the tool|nika_probe/i.test(String(last.content || ''));
    if (wantTool) return send(200, { choices: [{ message: { content: '',
      tool_calls: [{ id: 'call_' + name + '_' + st.calls, type: 'function',
        function: { name: 'nika_probe', arguments: '{"ok":true}' } }] },
      finish_reason: 'tool_calls' }], usage: { prompt_tokens: 8000, completion_tokens: 10, total_tokens: 8010 } });
    return send(200, { choices: [{ message: { content: 'answered by ' + name }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 5, total_tokens: 105 } }); }); });
  return { srv, st };
}
const cloud = standin('cloud'), cloud2 = standin('cloud2'), local = standin('local');
for (const s of [cloud, cloud2, local]) await new Promise(r => s.srv.listen(0, '127.0.0.1', r));
const cloudUrl = `http://127.0.0.1:${cloud.srv.address().port}/v1`;
const cloud2Url = `http://127.0.0.1:${cloud2.srv.address().port}/v1`;
const localUrl = `http://127.0.0.1:${local.srv.address().port}/v1`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nika-r1r3-'));
const data = path.join(tmp, 'data'); fs.mkdirSync(data, { recursive: true });
const SECRETS = { ck1: 'cloud-secret-one-111', ck2: 'cloud-secret-two-222' };
{ const db = openDb(path.join(data, 'nika.db')); const vkey = C.vaultKey(data);
  const now = new Date().toISOString();
  const prov = db.prepare('INSERT INTO providers VALUES(?,?,?,?,1,0,?)');
  prov.run('cloudp', 'cloudp', cloudUrl, 'openai-compat', now);
  prov.run('localp', 'localp', localUrl, 'local', now);
  prov.run('fakelocal', 'fakelocal', 'http://localhost.evil.invalid:9/v1', 'local', now);
  const key = db.prepare(`INSERT INTO provider_keys(id,provider_id,label,secret_enc,capacity_class,enabled,created_at,model_scope,last_test_at,last_test_ok,verified_at)
    VALUES(?,?,?, ?,?,1,?,'[]',?,1,?)`);
  key.run('ck1', 'cloudp', 'main', C.enc(vkey, SECRETS.ck1), 'free', now, now, now);
  key.run('ck2', 'cloudp', 'second', C.enc(vkey, SECRETS.ck2), 'free', now, now, now);
  const proof = db.prepare('INSERT INTO provider_verifications VALUES(?,?)');
  proof.run('localp', now); proof.run('fakelocal', now);
  const caps = '{"tools":true,"limits":{"context":128000,"rpm":1000,"rpd":10000,"tpm":1000000,"tpd":10000000}}';
  const model = db.prepare(`INSERT INTO models(id,provider_id,upstream_id,display_name,capacity_class,context_limit,capabilities,approved,enabled,quality,speed,reliability,price_in,price_out,source,modality,created_at)
    VALUES(?,?,?,?,?,128000,?,1,1,90,50,90,?,?, 'test','chat',?)`);
  model.run('cloudp/qwen3-coder-480b', 'cloudp', 'qwen3-coder-480b', 'qwen3-coder-480b', 'free', caps, 0, 0, now);
  model.run('localp/qwen3-coder-30b', 'localp', 'qwen3-coder-30b', 'qwen3-coder-30b', 'local', caps, null, null, now);
  model.run('fakelocal/qwen3-coder-30b', 'fakelocal', 'qwen3-coder-30b', 'qwen3-coder-30b', 'local', caps, null, null, now);
  HUB2.ensureSchema(db); HUB2.approveTerms(db, 'cloudp', true, 'owner');
  HUB2.approveTerms(db, 'localp', true, 'owner'); /* fakelocal: NOT approved */
  const set = db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)');
  for (const [k, v] of [['watch_catalog', '0'], ['watch_provider_models', '0'],
    ['watch_official_pages', '0'], ['health_probe_interval_min', '0'],
    ['paid_ceiling_usd', '0'], ['confidential_routing', 'local_only'],
    ['router_mode', 'new'], ['approval_owner_session', '0']]) set.run(k, v);
  db.prepare(`INSERT OR REPLACE INTO clients(id,name,kind,enabled,budget_usd,profile,created_at)
    VALUES('admin','Admin','cli',1,0,'auto:free-first',?)`).run(now);
  db.prepare(`INSERT INTO client_tokens(id,client_id,token_hash,scopes,revoked,created_at,suffix)
    VALUES('atok','admin',?,'admin',0,?,'live')`).run(C.hash('nika_admin_token_123456'), now);
  db.prepare(`INSERT OR REPLACE INTO clients(id,name,kind,enabled,budget_usd,profile,created_at)
    VALUES('claude-desktop','Claude Desktop','desktop',1,0,'auto:free-first',?)`).run(now);
  db.prepare(`INSERT INTO client_tokens(id,client_id,token_hash,scopes,revoked,created_at,suffix)
    VALUES('ctok','claude-desktop',?,'inference,models',0,?,'live')`).run(C.hash('nika_claude_token_123456'), now);
  db.close(); }

const port = 18547; let hub = null, log = '';
hub = spawn(process.execPath, [path.join(ROOT, 'src/server.js')],
  { env: { ...process.env, NIKA_DATA: data, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
hub.stdout.on('data', d => log += d); hub.stderr.on('data', d => log += d);
const AH = { Authorization: 'Bearer nika_admin_token_123456' };
const get = async p => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { headers: AH });
  return { status: r.status, json: await r.json().catch(() => ({})) }; };
const post = async (p, b) => { const r = await fetch(`http://127.0.0.1:${port}${p}`,
  { method: 'POST', headers: { 'Content-Type': 'application/json', ...AH }, body: JSON.stringify(b) });
  return { status: r.status, json: await r.json().catch(() => ({})) }; };
const TOOLS = [{ name: 'nika_probe', description: 'Probe tool', input_schema: { type: 'object', properties: { ok: { type: 'boolean' } } } }];
async function msg(model, content) {
  const r = await fetch(`http://127.0.0.1:${port}/v1/messages`, { method: 'POST',
    headers: { Authorization: 'Bearer nika_claude_token_123456', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 1024, stream: false, tools: TOOLS,
      messages: [{ role: 'user', content }] }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  return { status: r.status, text, json: j }; }
const dbExec = fn => { const db = openDb(path.join(data, 'nika.db'));
  try { return fn(db); } finally { db.close(); } };
const toolTestOf = id => dbExec(db => JSON.parse(
  db.prepare('SELECT capabilities FROM models WHERE id=?').get(id).capabilities || '{}').tool_test || null);

try {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/healthz`);
    if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 250)); }

  await t('R1 runtime tool success never writes/downgrades tool_test', async () => {
    const r = await msg('cloudp/qwen3-coder-480b', 'please call the tool');
    assert.equal(r.status, 200, r.text.slice(0, 400));
    assert.equal(toolTestOf('cloudp/qwen3-coder-480b'), null,
      'manual runtime success must not create a coding pass');
  });

  let boundKey = null, savedTT = null;
  await t('R1+R3 probe binds key/generation/endpoint, local-keyless, skips fake local', async () => {
    const prev = await get('/api/coding-tool-test/preview');
    assert.ok(!JSON.stringify(prev.json).includes('secret_enc')
      && !JSON.stringify(prev.json).includes(SECRETS.ck1),
      'preview must not leak credential material');
    const ids = (prev.json.models || []).map(m => m.model_id);
    assert.ok(ids.includes('cloudp/qwen3-coder-480b') && ids.includes('localp/qwen3-coder-30b'),
      'preview: ' + JSON.stringify(ids));
    assert.ok(!ids.some(id => id.startsWith('fakelocal/')),
      'non-loopback local-labelled model must not consume a probe slot: ' + JSON.stringify(ids));
    const started = await post('/api/coding-tool-test/start', { confirm: true });
    assert.equal(started.status, 202, JSON.stringify(started.json));
    let job = null;
    for (let i = 0; i < 80; i++) { const s = await get('/api/coding-tool-test/status');
      if (s.json.job?.done) { job = s.json.job; break; } await new Promise(r => setTimeout(r, 250)); }
    assert.ok(job && job.results.length === 2 && job.results.every(r => r.passed),
      'probe job: ' + JSON.stringify(job && job.results));
    savedTT = toolTestOf('cloudp/qwen3-coder-480b');
    assert.ok(savedTT && savedTT.passed && savedTT.tokens >= 8000, JSON.stringify(savedTT));
    boundKey = savedTT.key_id;
    assert.ok(['ck1', 'ck2'].includes(boundKey), 'bound to a real key: ' + boundKey);
    assert.ok(savedTT.key_generation && savedTT.endpoint_hash,
      'generation+endpoint stored: ' + JSON.stringify(savedTT));
    const ltt = toolTestOf('localp/qwen3-coder-30b');
    assert.equal(ltt.key_id, 'local-keyless', 'keyless local identity: ' + JSON.stringify(ltt));
    assert.ok(ltt.endpoint_hash);
  });

  await t('R1 Auto coding dispatches only with the bound key', async () => {
    const other = boundKey === 'ck1' ? 'ck2' : 'ck1';
    /* make the unbound key sort first for ordinary key selection */
    dbExec(db => { db.prepare('UPDATE provider_keys SET last_used_at=? WHERE id=?')
      .run('2020-01-01T00:00:00.000Z', other);
      db.prepare('UPDATE provider_keys SET last_used_at=? WHERE id=?')
        .run(new Date().toISOString(), boundKey); });
    const before = cloud.st.calls;
    const r = await msg('claude-hub-auto', 'please call the tool');
    assert.equal(r.status, 200, r.text.slice(0, 400));
    assert.equal(cloud.st.calls, before + 1);
    assert.equal(cloud.st.auths[cloud.st.auths.length - 1], 'Bearer ' + SECRETS[boundKey],
      'dispatch must use the credential the pass was bound to');
  });

  await t('R1 bound key unusable => Auto coding refuses, no fallback to other key', async () => {
    dbExec(db => db.prepare('UPDATE provider_keys SET enabled=0 WHERE id=?').run(boundKey));
    const before = cloud.st.calls;
    const r = await msg('claude-hub-auto', 'please call the tool');
    assert.ok(r.status >= 400, 'expected refusal, got ' + r.status + ' ' + r.text.slice(0, 300));
    assert.equal(cloud.st.calls, before, 'unbound key must not be dispatched');
    dbExec(db => db.prepare('UPDATE provider_keys SET enabled=1 WHERE id=?').run(boundKey));
  });

  await t('R1 endpoint change invalidates the pass', async () => {
    dbExec(db => db.prepare('UPDATE providers SET base_url=? WHERE id=?').run(cloud2Url, 'cloudp'));
    const r = await msg('claude-hub-auto', 'please call the tool');
    assert.ok(r.status >= 400, 'expected refusal after endpoint change, got ' + r.status);
    assert.equal(cloud2.st.calls, 0, 'new endpoint must not receive coding traffic on old pass');
    dbExec(db => db.prepare('UPDATE providers SET base_url=? WHERE id=?').run(cloudUrl, 'cloudp'));
  });

  await t('R1 secret rotation under same key id invalidates (generation)', async () => {
    const orig = dbExec(db => db.prepare('SELECT secret_enc FROM provider_keys WHERE id=?').get(boundKey).secret_enc);
    const vkey = C.vaultKey(data);
    dbExec(db => db.prepare('UPDATE provider_keys SET secret_enc=? WHERE id=?')
      .run(C.enc(vkey, 'rotated-secret-999'), boundKey));
    const before = cloud.st.calls;
    const r = await msg('claude-hub-auto', 'please call the tool');
    assert.ok(r.status >= 400, 'expected refusal after rotation, got ' + r.status);
    assert.equal(cloud.st.calls, before);
    dbExec(db => db.prepare('UPDATE provider_keys SET secret_enc=? WHERE id=?').run(orig, boundKey));
  });

  await t('R1 legacy cloud pass without key_id requires retest', async () => {
    dbExec(db => { const row = db.prepare('SELECT capabilities FROM models WHERE id=?')
        .get('cloudp/qwen3-coder-480b');
      const caps = JSON.parse(row.capabilities); caps.tool_test = { passed: true, tokens: 9000 };
      db.prepare('UPDATE models SET capabilities=? WHERE id=?')
        .run(JSON.stringify(caps), 'cloudp/qwen3-coder-480b'); });
    const before = cloud.st.calls;
    const r = await msg('claude-hub-auto', 'please call the tool');
    assert.ok(r.status >= 400, 'legacy unbound pass must not serve Auto coding, got ' + r.status);
    assert.equal(cloud.st.calls, before);
    dbExec(db => { const row = db.prepare('SELECT capabilities FROM models WHERE id=?')
        .get('cloudp/qwen3-coder-480b');
      const caps = JSON.parse(row.capabilities); caps.tool_test = savedTT;
      db.prepare('UPDATE models SET capabilities=? WHERE id=?')
        .run(JSON.stringify(caps), 'cloudp/qwen3-coder-480b'); });
    const ok = await msg('claude-hub-auto', 'please call the tool');
    assert.equal(ok.status, 200, 'restored bound pass serves again: ' + ok.text.slice(0, 300));
  });

  await t('R3 restricted stays on loopback local; fake local rejected', async () => {
    const secret = '-----BEGIN PRIVATE KEY-----\nFAKEFAKEFAKE\n-----END PRIVATE KEY-----';
    const localBefore = local.st.calls, cloudBefore = cloud.st.calls;
    const r = await msg('claude-hub-auto', 'please call the tool ' + secret);
    assert.equal(r.status, 200, r.text.slice(0, 400));
    assert.equal(local.st.calls, localBefore + 1, 'loopback local answers restricted');
    assert.equal(cloud.st.calls, cloudBefore, 'cloud receives nothing');
    dbExec(db => db.prepare('UPDATE models SET enabled=0 WHERE id=?').run('localp/qwen3-coder-30b'));
    const r2 = await msg('claude-hub-auto', 'please call the tool ' + secret);
    assert.equal(r2.status, 403, 'fake local must not satisfy local-only: ' + r2.status + ' ' + r2.text.slice(0, 300));
    assert.match(r2.text, /classification_blocked/);
    dbExec(db => db.prepare('UPDATE models SET enabled=1 WHERE id=?').run('localp/qwen3-coder-30b'));
  });

  await t('R3 non-loopback local label gets no terms bypass (manual exact)', async () => {
    const r = await msg('fakelocal/qwen3-coder-30b', 'hello there');
    assert.equal(r.status, 403, r.status + ' ' + r.text.slice(0, 300));
    assert.match(r.text, /provider_terms_not_approved/);
  });
} finally {
  if (hub) { hub.kill('SIGTERM'); await new Promise(r => setTimeout(r, 600));
    try { hub.kill('SIGKILL'); } catch {} }
  cloud.srv.close(); cloud2.srv.close(); local.srv.close();
}
console.log('R1R3 ALL PASS (' + pass + ')');
