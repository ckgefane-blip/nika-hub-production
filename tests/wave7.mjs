import waitHub from './wait-hub.cjs';
import './console-auth.mjs';
import fs from 'fs'; import http from 'http'; import { spawn } from 'child_process';
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
fs.rmSync('/tmp/nika-test7', { recursive: true, force: true });
const cwd = new URL('..', import.meta.url).pathname;
const srv = spawn('node', ['src/server.js'], { cwd,
  env: { ...process.env, PORT: '18321', NIKA_DATA: '/tmp/nika-test7' }, stdio: 'pipe' });
await waitHub(srv,18321);
const B = 'http://127.0.0.1:18321';
const j = async (p, o = {}) => { const r = await fetch(B + p, o);
  return { r, j: await r.json().catch(() => ({})) }; };
const post = (p, b, h = {}) => j(p, { method: 'POST',
  headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b || {}) });

// Served redesign shell: nav groups, pages, logo, search, status
const { signedInHome } = await import('./local-session.mjs');
const home = (await signedInHome(B)).html;
for (const g of ['Gateway', 'Observe', 'Improve', 'Govern'])
  ok('nav group ' + g, home.includes("label: '" + g + "'"));
for (const p of ['Overview', 'Providers', 'Models', 'Playground', 'Routing',
  'Live traffic', 'Insights', 'Usage & costs', 'Activity log', 'Reliability',
  'Model Studio', 'Quality Lab', 'Access & budgets', 'Client connections',
  'Security & audit', 'Settings'])
  ok('page reachable ' + p, home.includes("title: '" + p + "'"));
ok('logo asset in shell', home.includes('brandMark') && home.includes('#17C3AE'));
ok('global search', home.includes('palInput') && home.includes('Command palette'));
ok('status pills', home.includes('Needs attention') && home.includes('Paid ceiling'));
ok('decision inbox + evidence drawer', home.includes('Needs attention')
  && home.includes('How it was routed'));
ok('discovery inbox tabs + filters', home.includes('openDiscovery')
  && home.includes('Discover models'));
ok('route explainer dry run UI', home.includes('Route tester')
  && home.includes('See where an alias or model name would be sent'));
ok('request trace drawer', home.includes('click a row for the full trace')
  && home.includes('How it was routed'));
ok('external paused banner', home.includes('toggle-pause')
  && home.includes('state.paused'));
ok('ledger L1-L8 UI', home.includes('Capacity ledger')
  && home.includes('Delivered tokens and paid spend'));
ok('no illustrative figures', !/412\.6|1,284|99\.2%|96\.4M|21,906|Design preview/.test(home));
ok('existing functions preserved', ['viewOverview', 'viewProviders', 'viewModels',
  'viewPlayground', 'viewRouting', 'viewTraffic', 'viewQuality', 'viewClients',
  'viewSettings'].every(f => home.includes('function ' + f)));
for (const logo of ['/logo-dark.png', '/logo-light.png']) {
  const r = await fetch(B + logo);
  ok('serves ' + logo, r.status === 200
    && (r.headers.get('content-type') || '').includes('image/png'));
}
// real APIs behind the new UI
let ov = await j('/api/overview');
ok('overview paused state real', ov.j.external_routing_paused === false
  && ov.j.ledger.lines.length === 8 && ov.j.jael?.id === 'jael-ai');
let presets = await j('/api/connect/presets');
ok('connect flow 93 cards data', presets.j.presets.length === 93);
// approved free model, then pause external routing: inference must fail closed
const mock = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(req.url.endsWith('/models')
    ? { data: [{ id: 'm1', pricing: { prompt: '0', completion: '0' } }] }
    : { choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })); });
await new Promise(r => mock.listen(0, '127.0.0.1', r));
await post('/api/providers', { id: 'w7prov', name: 'W7',
  base_url: `http://127.0.0.1:${mock.address().port}/v1`, api_key: 'test' });
await post('/api/providers/w7prov/connect', {});
await post('/api/providers/w7prov/terms', { approved_internal: true });
await post('/api/models', { id: 'w7prov/m1', provider_id: 'w7prov', upstream_id: 'm1',
  display_name: 'W7 Free', capacity_class: 'free', price_in: 0, price_out: 0, context_limit: 128000,
  capabilities: { tools: true, limits: { rpm: 1000, rpd: 100000, tpm: 1000000, tpd: 100000000 } } });
let rx = await j('/api/route-explain?model=auto:free-first&classification=public');
ok('route explain ranks free model', rx.j.ranked.some(x => x.id === 'w7prov/m1')
  && rx.j.dry_run === true);
await post('/api/settings', { external_routing_paused: 1 });
ov = await j('/api/overview');
ok('pause persisted in overview', ov.j.external_routing_paused === true);
rx = await j('/api/route-explain?model=auto:free-first&classification=public');
ok('route explain excludes external when paused',
  !rx.j.ranked.some(x => x.id === 'w7prov/m1')
  && rx.j.excluded.some(x => x.id === 'w7prov/m1' && /paused/.test(x.reason)));
const token = fs.readFileSync('/tmp/nika-test7/jael-ai-token.txt', 'utf8').trim();
let chat = await post('/v1/chat/completions',
  { model: 'auto:free-first', messages: [{ role: 'user', content: 'hi' }],
    nika: { classification: 'public' } }, { Authorization: 'Bearer ' + token });
ok('paused inference blocked 403', chat.r.status === 403
  && chat.j.error?.code === 'classification_blocked');
await post('/api/settings', { external_routing_paused: 0 });
rx = await j('/api/route-explain?model=auto:free-first&classification=confidential');
ok('confidential excludes free (local-only)',
  rx.j.excluded.some(x => x.id === 'w7prov/m1' && /local-only/.test(x.reason)));
console.log(`\nWave7: ${pass} passed, ${fail} failed`);
srv.kill(); mock.close();
process.exit(fail ? 1 : 0);
