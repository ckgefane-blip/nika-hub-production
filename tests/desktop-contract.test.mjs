/* Gate 1 (rc.117 source of truth s6): A-M, mock stand-ins only, no real providers.
   Cloud qwen3-coder-480b (free, 0/0, 128k), local qwen3-coder-30b (local, 128k).
   Both 400 if a tool message does not directly follow its assistant tool call. */
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os';
import path from 'node:path'; import { spawn } from 'node:child_process';
import { createRequire } from 'node:module'; import assert from 'node:assert';
const require=createRequire(import.meta.url);
let scenario;const ROOT=path.resolve('.');
const {openDb}=require(path.join(ROOT,'src/db.js'));
const C=require(path.join(ROOT,'src/core.js'));
const HUB2=require(path.join(ROOT,'src/hub2.js'));
const results=[];
const step=async(id,fn)=>{try{const note=await fn();results.push([id,'PASS',note||'']);
 console.log(id,'PASS',note||'');}catch(e){results.push([id,'FAIL',String(e.message||e).slice(0,600)]);
 console.log(id,'FAIL',String(e.message||e).slice(0,600));}};

function standin(name){
 const st={calls:0,seq:0};
 const srv=http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{
  let j={};try{j=JSON.parse(b||'{}')}catch{}
  const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));};
  if(req.url.endsWith('/models'))return send(200,{data:[{id:j.model||name}]});
  st.calls++;
  const msgs=j.messages||[];
  for(let i=0;i<msgs.length;i++)if(msgs[i].role==='tool'){
   const prev=msgs[i-1];
   const ok=prev&&prev.role==='assistant'&&(prev.tool_calls||[]).some(t=>t.id===msgs[i].tool_call_id);
   if(!ok)return send(400,{error:{message:'tool message does not directly follow its assistant tool call'}});}
  const last=msgs[msgs.length-1];
  const wantTool=j.tools&&j.tools.length&&last&&last.role==='user'&&/call (the tool|nika_probe)/i.test(String(last.content||''));
  if(wantTool){st.seq++;const id='call_'+name+'_'+st.seq;
   return send(200,{choices:[{message:{content:'',tool_calls:[{id,type:'function',
    function:{name:'nika_probe',arguments:scenario==='bad'?'{"ok":false}':'{"ok":true}'}}]},finish_reason:'tool_calls'}],
    usage:{prompt_tokens:scenario==="short"?100:8000,completion_tokens:10,total_tokens:scenario==="short"?110:8010}});}
  return send(200,{choices:[{message:{content:'answered by '+name},finish_reason:'stop'}],
   usage:{prompt_tokens:100,completion_tokens:5,total_tokens:105}});});});
 return {srv,st};}
const models=['gemini-3.8-flash','gemini-3.1-flash-lite','google/gemma-4-31b-it:free','google/gemma-4-26b-a4b-it:free','openai/gpt-oss-120b:free','small-7b'];
for(scenario of [...models,'strong','small','8k','bad','short']){
const cloud=standin('cloud'),local=standin('local');
await new Promise(r=>cloud.srv.listen(0,'127.0.0.1',r));
await new Promise(r=>local.srv.listen(0,'127.0.0.1',r));
const cloudUrl=`http://127.0.0.1:${cloud.srv.address().port}/v1`;
const localUrl=`http://127.0.0.1:${local.srv.address().port}/v1`;


const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'nika-gate1-'));
const data=path.join(tmp,'data');fs.mkdirSync(data,{recursive:true});
{const db=openDb(path.join(data,'nika.db'));const vkey=C.vaultKey(data);
 const now=new Date().toISOString();
 const prov=db.prepare('INSERT INTO providers VALUES(?,?,?,?,1,0,?)');
 prov.run('gatecloud','gatecloud',cloudUrl,'openai-compat',now);
 prov.run('gatelocal','gatelocal',localUrl,'openai-compat',now);
 const key=db.prepare(`INSERT INTO provider_keys(id,provider_id,label,secret_enc,capacity_class,enabled,created_at,model_scope,last_test_at,last_test_ok,verified_at)
  VALUES(?,?,?, ?,?,1,?,'[]',?,1,?)`);
 key.run('cloud-key','gatecloud','main',C.enc(vkey,'gate-cloud-key-123456'),'free',now,now,now);
 key.run('local-key','gatelocal','main',C.enc(vkey,'gate-local-key-123456'),'local',now,now,now);
 const model=db.prepare(`INSERT INTO models(id,provider_id,upstream_id,display_name,capacity_class,context_limit,capabilities,approved,enabled,quality,speed,reliability,price_in,price_out,source,modality,created_at)
  VALUES(?,?,?,?,?,128000,'{"tools":true,"limits":{"context":128000,"rpm":1000,"rpd":10000,"tpm":1000000,"tpd":10000000}}',1,1,90,50,90,?,?, 'test','chat',?)`);
 model.run('gatecloud/qwen3-coder-480b','gatecloud','qwen3-coder-480b','qwen3-coder-480b','free',0,0,now);
 model.run('gatelocal/qwen3-coder-30b','gatelocal','qwen3-coder-30b','qwen3-coder-30b','local',null,null,now);
 HUB2.ensureSchema(db);HUB2.approveTerms(db,'gatecloud',true,'owner');HUB2.approveTerms(db,'gatelocal',true,'owner');
 const set=db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)');
 for(const [k,v] of [['watch_catalog','0'],['watch_provider_models','0'],['watch_official_pages','0'],
  ['health_probe_interval_min','0'],['paid_ceiling_usd','0'],['confidential_routing','local_only'],
  ['approval_owner_session','0']])set.run(k,v);
 db.prepare(`INSERT OR REPLACE INTO clients(id,name,kind,enabled,budget_usd,profile,created_at)
  VALUES('admin','Admin','cli',1,0,'auto:free-first',?)`).run(now);
 db.prepare(`INSERT INTO client_tokens(id,client_id,token_hash,scopes,revoked,created_at,suffix)
  VALUES('atok','admin',?,'admin',0,?,'live')`).run(C.hash('nika_admin_token_123456'),now);
 db.prepare(`INSERT OR REPLACE INTO clients(id,name,kind,enabled,budget_usd,profile,created_at)
  VALUES('claude-desktop','Claude Desktop','desktop',1,0,'auto:free-first',?)`).run(now);
 db.prepare(`INSERT INTO client_tokens(id,client_id,token_hash,scopes,revoked,created_at,suffix)
  VALUES('ctok','claude-desktop',?,'inference,models',0,?,'live')`).run(C.hash('nika_claude_token_123456'),now);
 db.prepare("UPDATE models SET enabled=0 WHERE provider_id='gatelocal'").run();
if(models.includes(scenario))db.prepare("UPDATE models SET upstream_id=?, display_name=? WHERE provider_id='gatecloud'").run(scenario,scenario);
if(scenario==='small')db.prepare("UPDATE models SET upstream_id='allam-2-7b',display_name='allam-2-7b' WHERE provider_id='gatecloud'").run();
if(scenario==='8k')db.prepare("UPDATE models SET capabilities=json_set(capabilities,'$.limits.tpm',8000) WHERE provider_id='gatecloud'").run();
db.close();}

const port=18539;let hub=null,log='';
async function startHub(){
 hub=spawn(process.execPath,[path.join(ROOT,'src/server.js')],
  {env:{...process.env,NIKA_DATA:data,PORT:String(port)},stdio:['ignore','pipe','pipe']});
 hub.stdout.on('data',d=>log+=d);hub.stderr.on('data',d=>log+=d);
 for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${port}/healthz`);if(r.ok)return;}catch{}
  await new Promise(r=>setTimeout(r,250));}
 throw new Error('hub did not start: '+log.slice(-800));}
async function stopHub(){if(!hub)return;const h=hub;hub=null;h.kill('SIGTERM');
 await new Promise(r=>setTimeout(r,600));try{h.kill('SIGKILL')}catch{}}
const AH={Authorization:'Bearer nika_admin_token_123456'};
const get=async p=>{const r=await fetch(`http://127.0.0.1:${port}${p}`,{headers:AH});
 return {status:r.status,json:await r.json().catch(()=>({}))};};
const post=async(p,b)=>{const r=await fetch(`http://127.0.0.1:${port}${p}`,{method:'POST',
 headers:{'Content-Type':'application/json',...AH},body:JSON.stringify(b)});
 return {status:r.status,json:await r.json().catch(()=>({}))};};
const TOOLS=[{name:'nika_probe',description:'Probe tool',input_schema:{type:'object',properties:{ok:{type:'boolean'}}}}];
async function msg(body){
 const r=await fetch(`http://127.0.0.1:${port}/v1/messages`,{method:'POST',
  headers:{Authorization:'Bearer nika_claude_token_123456','Content-Type':'application/json'},
  body:JSON.stringify({model:'claude-hub-auto',max_tokens:1024,stream:true,tools:TOOLS,...body})});
 const text=await r.text();
 let toolUse=null,txt='';
 for(const line of text.split('\n')){if(!line.startsWith('data:'))continue;
  try{const e=JSON.parse(line.slice(5));
   if(e.type==='content_block_start'&&e.content_block?.type==='tool_use')toolUse=e.content_block;
   if(e.type==='content_block_delta'&&e.delta?.text)txt+=e.delta.text;
   if(e.type==='message_start'&&e.message?.content)for(const c of e.message.content){
     if(c.type==='tool_use')toolUse=c;if(c.type==='text')txt+=c.text;}
  }catch{}}
 if(!toolUse&&r.status===200){try{const j=JSON.parse(text);
   for(const c of j.content||[]){if(c.type==='tool_use')toolUse=c;if(c.type==='text')txt+=c.text;}}catch{}}
 return {status:r.status,text,toolUse,txt};}
const userTool=(id,content)=>({role:'user',content:[{type:'tool_result',tool_use_id:id,content}]});
const asstTool=id=>({role:'assistant',content:[{type:'tool_use',id,name:'nika_probe',input:{ok:true}}]});


await startHub();
try{
if((await get('/api/menu/state')).json.pid!==hub.pid)throw Error('unexpected server');
if(scenario==='strong'){
 const path='/api/client-model-lists';
 const apply=async(client_id,mode,model_ids=[])=>{
  const r=await post(path,{client_id,mode,model_ids});
  assert.equal(r.status,200,JSON.stringify(r.json));return r.json;
 };
 const model='gatecloud/qwen3-coder-480b';
 const both=await apply('claude','custom',[model]);assert.equal(both.applied_to.length,3);
 const desk=await apply('claude-desktop','custom',[]);
 assert.deepEqual(desk.applied_to,['claude-desktop']);
 assert.deepEqual(desk.lists['claude-code'],[model]);
 const code=await apply('claude-code','coding');
 assert.deepEqual(code.lists['claude-desktop'],[]);
 assert.equal(code.picker_count,0);
 assert.equal((await post(path,{client_id:'claude',mode:'invalid'})).status,400);
 await apply('claude','auto');
 assert.equal((await get(path)).json.lists.modes['claude-code'],'auto');
}
const prev=(await get('/api/coding-tool-test/preview')).json;
const ids=(await get('/v1/models')).json.data.map(x=>x.id);
const probe=async()=>{const n=cloud.st.calls;const r=await fetch('http://127.0.0.1:18539/v1/messages',{method:'POST',headers:{'anthropic-version':'2023-06-01',Authorization:'Bearer nika_claude_token_123456','Content-Type':'application/json'},body:JSON.stringify({model:'claude-hub-auto',max_tokens:1,messages:[{role:'user',content:'.'}]})});
const j=await r.json();return [r.status,j.error?.code,j.error?.message?.slice(0,40),cloud.st.calls-n,j.error?.eligibility?.coding_excluded??null,r.headers.get('retry-after')]};
const before=await probe();
await post('/api/coding-tool-test/start',{confirm:true});
let job;for(let i=0;i<80;i++){job=(await get('/api/coding-tool-test/status')).json.job;if(job?.done)break;await new Promise(r=>setTimeout(r,200))}
const after=await probe(),next=(await get('/api/coding-tool-test/preview')).json;
console.log(JSON.stringify({fixture:scenario,ids,planned:prev.models.map(x=>x.plan.tokens_in),before,results:job.results,after,next:next.eligible}));

const listing=(await get('/v1/models?limit=1000')).json;
const ready=listing.data.map(x=>x.id);
const auto=listing.data.find(x=>x.id==='claude-hub-auto');
if(scenario==='strong'||models.includes(scenario)){
 assert.equal(auto.active_model,scenario==='strong'?'qwen3-coder-480b':scenario);
 assert(auto.display_name.includes(auto.active_model));
}else assert.equal(listing.groups.virtual.find(x=>x.id==='claude-hub-auto').available,false);
assert(!ids.includes('claude-hub-auto'));
assert.equal(before[0],400);assert.equal(before[3],0);assert(before[4]?.length);
assert.equal(before[5],null);
const accepted=scenario==='strong'||models.includes(scenario);
assert.equal(ready.includes('claude-hub-auto'),accepted);
assert.equal(after[0],accepted?200:400);
assert.equal(after[3],accepted?1:0);
if(['small','8k'].includes(scenario)){
 assert(!prev.models.some(x=>x.model_id.startsWith('gatecloud/')));
 assert(prev.excluded.some(x=>x.model_id.startsWith('gatecloud/')&&x.reason));
}
if(['bad','short'].includes(scenario))assert(job.results.some(r=>!r.passed&&r.reason===(scenario==='bad'?'incorrect_probe_argument':'unverified_or_short_input')));
const count=cloud.st.calls;
const safe=await fetch('http://127.0.0.1:18539/v1/messages',{method:'POST',headers:{Authorization:'Bearer nika_claude_token_123456','Content-Type':'application/json','anthropic-beta':'dangerous-tool-use-2026-09-03'},body:JSON.stringify({model:'claude-hub-auto',messages:[{role:'user',content:'.'}],max_tokens:1,safeguards:{}})});
assert.equal(safe.status,400);assert.equal((await safe.json()).error.code,'unsupported_safeguards');assert.equal(count,cloud.st.calls);
const review=await fetch('http://127.0.0.1:18539/v1/messages/evaluate_safeguards',{method:'POST',headers:{Authorization:'Bearer nika_claude_token_123456','Content-Type':'application/json'},body:'{}'});
assert.equal(review.status,400);assert.equal((await review.json()).error.code,'unsupported_safeguards');assert.equal(count,cloud.st.calls);
console.log('PASS',scenario,'safety checks rejected explicitly, zero dispatch');
}finally{await stopHub();cloud.srv.close();local.srv.close()}
}
