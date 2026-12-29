// Wave 54 — Phase1 live wiring: Add popup, clients toggle, routing, labels.
import fs from 'fs'; import path from 'path'; import {fileURLToPath} from 'url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
let pass=0,fail=0; const ok=(n,c)=>{c?pass++:fail++;console.log((c?'PASS':'FAIL')+' '+n)};
const live=fs.readFileSync(path.join(root,'public/base44/gateway-api-live.js'),'utf8');
const b44=fs.readFileSync(path.join(root,'src/base44.js'),'utf8');
for(const a of ['connect-continue','connect-add','disc-add','client-connect','client-disconnect','rt-agent-check','rt-agents-all','save-model','remove-all-confirm','rt-ceiling'])
  ok('live wires '+a,live.includes("'"+a+"'"));
ok('apply selected user choice',live.includes('applyClientSelection'));
ok('claude desktop manual truthful',fs.readFileSync(path.join(root,'src/autoclients.js'),'utf8').includes('Claude Desktop manual setup — Third-Party Inference')&&live.includes('manual clients: open the actual setup steps'));
ok('no Sample->Live relabel; seed carries real ids',!live.includes("replace('Sample data','Live data')")&&!live.includes('Sample data')&&b44.includes('id: c.id')&&b44.includes('id: p.id'));
ok('proposals schema real id/provider/modelId',b44.includes('id: p.id, provider: p.provider, modelId: p.model_id'));
ok('catalog models from proposals',b44.includes('CATALOG_MODELS[p.provider]'));
ok('10 languages live',["'ru'","'ar'","'hi'"].every(l=>b44.includes(l)));
ok('clients truthful state (connected only current traffic-verified)',b44.includes('const connected = !!(c.enabled && lastOk && auto.status !== \'disconnected\');')&&b44.includes("state: connected ? 'connected' : 'detected'")&&b44.includes('id: c.id'));
console.log(`wave54: ${pass} PASS, ${fail} FAIL`); process.exit(fail?1:0);
