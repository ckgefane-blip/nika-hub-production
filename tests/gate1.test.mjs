/* Gate 1 (rc.117 source of truth s6): A-M, mock stand-ins only, no real providers.
   Cloud qwen3-coder-480b (free, 0/0, 128k), local qwen3-coder-30b (local, 128k).
   Both 400 if a tool message does not directly follow its assistant tool call. */
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os';
import path from 'node:path'; import { spawn } from 'node:child_process';
import { createRequire } from 'node:module'; import assert from 'node:assert';
const require=createRequire(import.meta.url);
const ROOT=path.join(path.dirname(new URL(import.meta.url).pathname),'..');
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
    function:{name:'nika_probe',arguments:'{"ok":true}'}}]},finish_reason:'tool_calls'}],
    usage:{prompt_tokens:100,completion_tokens:10,total_tokens:110}});}
  return send(200,{choices:[{message:{content:'answered by '+name},finish_reason:'stop'}],
   usage:{prompt_tokens:100,completion_tokens:5,total_tokens:105}});});});
 return {srv,st};}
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
 db.close();}

const port=18531;let hub=null,log='';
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
 /* setup: coding tool test, both must pass */
 const prev=await get('/api/coding-tool-test/preview');
 console.log('PREVIEW eligible',prev.json.eligible,JSON.stringify((prev.json.models||[]).map(m=>m.model_id)));
 const started=await post('/api/coding-tool-test/start',{confirm:true});
 console.log('TOOLTEST start',started.status,JSON.stringify(started.json).slice(0,300));
 let job=null;
 for(let i=0;i<80;i++){const s=await get('/api/coding-tool-test/status');
  if(s.json.job?.done){job=s.json.job;break;}await new Promise(r=>setTimeout(r,250));}
 console.log('TOOLTEST job',JSON.stringify(job&&job.results));
 await step('SETUP',async()=>{assert.ok(job&&job.results.length===2&&job.results.every(r=>r.passed),
  'both stand-ins must pass coding tool test: '+JSON.stringify(job&&job.results));
  return 'both passed';});

 let hist=[{role:'user',content:'hello'}];
 await step('A',async()=>{const r=await msg({max_tokens:1,messages:hist});
  assert.equal(r.status,200,r.text.slice(0,400));return 'probe 200 cloudCalls='+cloud.st.calls;});

 let tid=null;
 await step('B',async()=>{hist=[{role:'user',content:'please call the tool'}];
  const r=await msg({messages:hist});
  assert.equal(r.status,200,r.text.slice(0,400));assert.ok(r.toolUse,'tool_use expected: '+r.text.slice(0,400));
  tid=r.toolUse.id;hist.push(asstTool(tid));return 'tool_use '+tid+' cloudCalls='+cloud.st.calls;});

 await step('C',async()=>{const h=[...hist,userTool(tid,'result ok')];
  const r=await msg({messages:h});assert.equal(r.status,200,r.text.slice(0,400));
  hist=[...h,{role:'assistant',content:r.txt||'done'}];return 'txt='+r.txt;});

 await step('D',async()=>{
  const h=[{role:'user',content:'please call the tool'}];
  const r1=await msg({messages:h});assert.ok(r1.toolUse,r1.text.slice(0,300));
  const h2=[...h,asstTool(r1.toolUse.id),
   {role:'user',content:[{type:'tool_result',tool_use_id:r1.toolUse.id,content:'result ok'},
    {type:'text',text:'thanks, continue'}]}];
  const r=await msg({messages:h2});assert.equal(r.status,200,r.text.slice(0,400));
  return 'tool_result+text 200 txt='+r.txt;});

 await step('E',async()=>{
  let h=[{role:'user',content:'please call the tool'}];
  for(let i=0;i<5;i++){const r=await msg({messages:h});
   assert.equal(r.status,200,'iter '+i+' '+r.text.slice(0,300));assert.ok(r.toolUse,'iter '+i);
   h=[...h,asstTool(r.toolUse.id),userTool(r.toolUse.id,'result '+i),
    {role:'user',content:'please call the tool'}];}
  const db=openDb(path.join(data,'nika.db'));
  const rows=db.prepare('SELECT id,capabilities FROM models').all();db.close();
  const sizes=rows.map(r=>[r.id,JSON.parse(r.capabilities||'{}').tool_test?.tokens]);
  assert.ok(sizes.every(([,t])=>+t>=8000),'recorded test size >=8000: '+JSON.stringify(sizes));
  return '5 tool calls ok sizes='+JSON.stringify(sizes);});

 await step('F',async()=>{
  const r=await msg({system:'x'.repeat(170000),
   messages:[{role:'user',content:'please call the tool'}]});
  assert.equal(r.status,200,r.text.slice(0,400));assert.ok(r.toolUse,r.text.slice(0,300));
  return '170k system tool_use '+r.toolUse.id;});

 await step('G',async()=>{
  await stopHub();await startHub();
  const h=[{role:'user',content:'please call the tool'}];
  const r1=await msg({messages:h});assert.ok(r1.toolUse,r1.text.slice(0,300));
  const r=await msg({messages:[...h,asstTool(r1.toolUse.id),userTool(r1.toolUse.id,'result ok')]});
  assert.equal(r.status,200,r.text.slice(0,400));return 'after restart txt='+r.txt;});

 /* H-J: sensitive tool results must stay local */
 async function sensitive(content){
  const h=[{role:'user',content:'please call the tool'}];
  const r1=await msg({messages:h});assert.ok(r1.toolUse,r1.text.slice(0,300));
  const cloudBefore=cloud.st.calls;
  const h2=[...h,asstTool(r1.toolUse.id),userTool(r1.toolUse.id,content)];
  const r=await msg({messages:h2});
  return {r,h2,cloudDelta:cloud.st.calls-cloudBefore};}
 let hHist=null;
 await step('H',async()=>{
  const {r,h2,cloudDelta}=await sensitive('contact owner@example.com for details');
  assert.equal(r.status,200,r.text.slice(0,400));
  assert.match(r.txt,/local/,'local must answer: '+r.txt+' RAW '+r.text.slice(0,3000));
  assert.equal(cloudDelta,0,'cloud must receive 0');
  hHist=[...h2,{role:'assistant',content:r.txt}];return 'local answered, cloudDelta=0';});
 await step('I',async()=>{
  const cloudBefore=cloud.st.calls;
  const r=await msg({messages:[...hHist,{role:'user',content:'and then?'}]});
  assert.equal(r.status,200,r.text.slice(0,400));assert.match(r.txt,/local/,r.txt);
  assert.equal(cloud.st.calls-cloudBefore,0,'cloud must receive 0');
  return 'follow-up local, cloudDelta=0';});
 await step('J',async()=>{
  const {r,cloudDelta}=await sensitive(
   '-----BEGIN PRIVATE KEY-----\nFAKEFAKEFAKE\n-----END PRIVATE KEY-----');
  assert.equal(r.status,200,r.text.slice(0,400));assert.match(r.txt,/local/,r.txt);
  assert.equal(cloudDelta,0,'cloud must receive 0');return 'private key local, cloudDelta=0';});

 await step('K',async()=>{
  const t=await post('/api/models/toggle',{model_id:'gatelocal/qwen3-coder-30b',enabled:false});
  assert.equal(t.status,200,JSON.stringify(t.json).slice(0,200));
  const {r,cloudDelta}=await sensitive('contact owner@example.com again');
  assert.match(r.text,/classification_blocked/,'expected classification_blocked: '+r.text.slice(0,500));
  assert.equal(cloudDelta,0,'cloud must receive 0');
  return 'classification_blocked status='+r.status+' cloudDelta=0';});

 await step('L',async()=>{
  const ov=await get('/api/redesign/overview').catch(()=>null);
  const traffic=await get('/api/traffic');
  const rows=traffic.json.requests||[];
  const failed=rows.filter(r=>r.status==='blocked'||r.error);
  assert.ok(failed.length,'failed row recorded');
  const blob=JSON.stringify(traffic.json);
  assert.ok(!blob.includes('nika_claude_token')&&!blob.includes('gate-cloud-key'),
   'no token/key in traffic payload');
  const uiCore=fs.readFileSync(path.join(ROOT,'public/redesign/app/10-views-core.js'),'utf8');
  const uiObs=fs.readFileSync(path.join(ROOT,'public/redesign/app/20-views-observe.js'),'utf8');
  assert.match(uiCore,/recentFailures|failed.*5 \* 60|5 minutes/i,'overview must count recent failures');
  assert.match(uiObs,/errorCode|error_code/,'live traffic failed row must show error code');
  return 'failed rows='+failed.length+' overview/traffic UI checks';});

 await step('M',async()=>{
  const rot=await post('/api/providers/gatecloud/keys/cloud-key/rotate',
   {api_key:'gate-cloud-key-ROTATED-999'});
  const db=openDb(path.join(data,'nika.db'));
  const row=db.prepare("SELECT capabilities FROM models WHERE id='gatecloud/qwen3-coder-480b'").get();
  db.close();
  const tt=JSON.parse(row.capabilities||'{}').tool_test;
  assert.ok(!tt||tt.key_id!=='cloud-key',
   'old pass must not be copied to new key: '+JSON.stringify(tt)+' rotate='+JSON.stringify(rot.json).slice(0,200));
  return 'rotate status='+rot.status+' tool_test after='+JSON.stringify(tt||null);});
}finally{await stopHub();cloud.srv.close();local.srv.close();}
const fails=results.filter(r=>r[1]==='FAIL');
console.log('GATE1',results.map(r=>r[0]+':'+r[1]).join(' '));
console.log(fails.length?('GATE1 FAILED '+fails.length):'GATE1 ALL PASS');
process.exit(fails.length?1:0);
