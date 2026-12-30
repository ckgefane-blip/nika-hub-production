import waitHub from './wait-hub.cjs';
import './console-auth.mjs';
import http from 'node:http'; import fs from 'node:fs';
import { spawn } from 'node:child_process';
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? 'PASS' : 'FAIL') + ' ' + n); };

// Mock upstream: returns reasoning + usage, echoes temperature/max_tokens seen
let seen = null;
const mock = http.createServer((req, res) => { let d = ''; req.on('data', c => d += c); req.on('end', () => {
  let b = {}; try { b = JSON.parse(d || '{}') } catch {}
  seen = b; res.setHeader('Content-Type', 'application/json');
  if (req.url.endsWith('/models')) { res.end(JSON.stringify({ data: [{ id: 'good-1' }] })); return; }
  res.end(JSON.stringify({ choices: [{ message: { content: 'Hello from ' + b.model,
    reasoning_content: 'thinking about it' } }],
    usage: { prompt_tokens: 5, completion_tokens: 7, total_tokens: 12 } })); }); });
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mp = mock.address().port;
fs.rmSync('/tmp/nika-test19', { recursive: true, force: true });
fs.rmSync('/tmp/nika-test19-home', { recursive: true, force: true });
const cwd = new URL('..', import.meta.url).pathname;
const srv = spawn('node', ['src/server.js'], { cwd,
  env: { ...process.env, PORT: '18349', NIKA_DATA: '/tmp/nika-test19', HOME: '/tmp/nika-test19-home' },
  stdio: 'pipe' });
await waitHub(srv,18349);
const B = 'http://127.0.0.1:18349';
const j = async (p, o = {}) => { const r = await fetch(B + p, o);
  return { r, j: await r.json().catch(() => ({})) }; };
const post = (p, b) => j(p, { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

// ---- Empty state honest ----
let pm = (await j('/api/playground/models')).j;
ok('playground empty approved=0 + message', pm.approved === 0 && /No models approved/.test(pm.empty_message));
ok('playground virtual group present', pm.groups.virtual.some(m => m.id === 'auto:free-first')
  && pm.groups.virtual.some(m => m.id === 'auto:private'));
let bad = await post('/api/playground/chat', { model: 'auto:free-first', classification: 'public',
  messages: [{ role: 'user', content: 'hi ' + Date.now() }] });
ok('playground no models -> truthful 400', bad.r.status === 400
  && bad.j.error.code === 'no_eligible_model');
ok('playground empty messages -> 400', (await post('/api/playground/chat', { messages: [] })).r.status === 400);

// ---- Add provider + model, stream through Hub ----
await post('/api/providers', { id: 'prov-pg', name: 'pgprov', base_url: `http://127.0.0.1:${mp}/v1`, api_key: 'test' });
await post('/api/providers/prov-pg/connect', {});
await post('/api/providers/prov-pg/terms', { approved_internal: true });
await post('/api/models', { id: 'pg/m', provider_id: 'prov-pg', upstream_id: 'good-1',
  display_name: 'PG Model', capacity_class: 'free', price_in: 0, price_out: 0, context_limit: 128000,
  capabilities: { tools: true, limits: { rpm: 1000, rpd: 100000, tpm: 1000000, tpd: 100000000 } } });
pm = (await j('/api/playground/models')).j;
ok('playground approved model grouped free', pm.approved === 1
  && pm.groups.free.some(m => m.id === 'pg/m') && pm.empty_message === null);

const sr = await fetch(B + '/api/playground/chat', { method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ model: 'auto:free-first', classification: 'internal',
    temperature: 0.3, max_tokens: 256,
    messages: [{ role: 'system', content: 'be brief' },
      { role: 'user', content: 'hello playground ' + Date.now() }] }) });
const sse = await sr.text();
ok('playground stream 200 SSE', sr.status === 200
  && (sr.headers.get('content-type') || '').includes('text/event-stream'));
ok('stream metadata attribution', sse.includes('event: nika.attribution')
  && sse.includes('"provider":"prov-pg"') && sse.includes('"upstream_model":"good-1"')
  && sse.includes('"fallback":false'));
ok('stream content chunks', sse.includes('Hello from good-1') || sse.includes('Hello from'));
ok('stream reasoning event', sse.includes('event: nika.reasoning') && sse.includes('thinking about it'));
ok('stream usage event', sse.includes('event: nika.usage') && sse.includes('"total_tokens":12'));
ok('stream DONE', sse.includes('data: [DONE]'));
ok('params forwarded upstream', seen.temperature === 0.3 && seen.max_tokens === 256
  && seen.messages[0].role === 'system');

// Non-stream + reasoning in message
let ns = await post('/api/playground/chat', { model: 'pg/m', classification: 'public', stream: false,
  messages: [{ role: 'user', content: 'again ' + Date.now() }] });
ok('playground non-stream attribution+reasoning', ns.r.status === 200
  && ns.j.nika.provider === 'prov-pg'
  && ns.j.choices[0].message.reasoning_content === 'thinking about it'
  && ns.j.usage.total_tokens === 12);

// Classification law: confidential external blocked fail-closed
let conf = await post('/api/playground/chat', { model: 'auto:free-first', classification: 'confidential',
  messages: [{ role: 'user', content: 'secret ' + Date.now() }] });
ok('confidential local-only blocked', conf.r.status === 403
  && conf.j.error.code === 'classification_blocked');

// Attribution recorded as playground client
let traffic = (await j('/api/traffic')).j;
ok('traffic attributed nika-playground', traffic.requests.some(r =>
  r.client_id === 'nika-playground' && r.status === 'ok' && r.provider === 'prov-pg'));

// ---- Command palette ----
let pal = (await j('/api/palette?q=')).j;
ok('palette actions present', ['add-model', 'connect-provider', 'run-discovery', 'open-playground']
  .every(id => pal.items.some(i => i.kind === 'action' && i.id === id)));
ok('palette model item', pal.items.some(i => i.kind === 'model' && i.id === 'pg/m'
  && i.action.type === 'model'));
pal = (await j('/api/palette?q=groq')).j;
ok('palette provider search', pal.items.some(i => i.kind === 'provider' && /groq/i.test(i.label)));
pal = (await j('/api/palette?q=jael')).j;
ok('palette client search', pal.items.some(i => i.kind === 'client' && i.id === 'jael-ai'));
pal = (await j('/api/palette?q=zzzznope')).j;
ok('palette no matches empty', pal.items.length === 0);

// ---- Frontend: served redesign page, palette, playground honesty ----
const { signedInHome } = await import('./local-session.mjs');
const html = (await signedInHome(B)).html;
ok('playground in nav+subtitle', html.includes("label: 'Playground'")
  && html.includes('Send a real chat through Hub routing'));
ok('palette ctrl+k + keyboard', html.includes('paletteOpen')
  && html.includes("(e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'")
  && html.includes('ArrowDown') && html.includes('palInput'));
ok('playground eligible-only + send wiring', html.includes('playgroundEligible')
  && html.includes('playground-send') && html.includes('/api/playground/chat')
  && html.includes('No recommended model is eligible right now'));
ok('playground refusal shown honestly', html.includes('Request refused / failed')
  && html.includes('terms unapproved, paid over ceiling'));
ok('playground css neat grid', html.includes('aria-label="Playground chat"')
  && html.includes('.pal-item.sel'));
const ru = JSON.parse(fs.readFileSync('public/redesign/i18n-ru.json', 'utf8'));
ok('i18n languages listed, russian dictionary large',
  ['English', 'Русский', 'Español', 'Français', 'Deutsch', 'Português (Brasil)', '中文（简体）', 'Yorùbá']
    .every(l => html.includes(l)) && Object.keys(ru.exact || ru).length >= 500);
ok('i18n playground keys ru', html.includes("label: 'Playground'")
  && !!(ru.exact || ru)['Command palette']
  && (ru.exact || ru)['Command palette'] !== 'Command palette');

// ---- Version rc.14 ----
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const srvSrc = fs.readFileSync('src/server.js', 'utf8');
const nsi = fs.readFileSync('electron/installer.nsi', 'utf8');
ok('version 1.0.0-rc.121 pkg+server+nsi', pkg.version === '1.0.0-rc.121'
  && srvSrc.includes("require('../package.json').version")
  && nsi.includes('1.0.0-rc.121'));
ok('wave19 test file present', fs.existsSync('tests/wave19.mjs'));

console.log(`wave19: ${pass} pass, ${fail} fail`);
srv.kill(); mock.close();
process.exit(fail ? 1 : 0);
