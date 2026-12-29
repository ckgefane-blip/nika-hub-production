import { fileURLToPath } from 'node:url';
import assert from 'node:assert'; import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const GW=require(path.join(ROOT,'src/gateway.js'));
const C=require(path.join(ROOT,'src/core.js'));
let pass=0,fail=0;
const t=(n,fn)=>{try{fn();pass++;console.log('PASS',n)}catch(e){fail++;console.log('FAIL',n,'-',e.message)}};
const A=(id,name='probe')=>({type:'tool_use',id,name,input:{id}});
const R=(id,content='ok-'+id)=>({type:'tool_result',tool_use_id:id,content});
const REM='<system-reminder>ctx</system-reminder>';

t('parallel ids/results adjacent, reminders after all results',()=>{
 const {messages}=GW.canonRequest({messages:[
  {role:'user',content:'go'},
  {role:'assistant',content:[{type:'text',text:'calling'},{...A('toolu_A')},{...A('toolu_B')}]},
  {role:'user',content:[{type:'text',text:REM},R('toolu_B')]},
  {role:'user',content:[R('toolu_A'),{type:'text',text:'after'}]},
 ]},'messages');
 assert.deepEqual(messages.map(m=>m.role),['user','assistant','tool','tool','user']);
 assert.deepEqual(messages[1].tool_calls.map(x=>x.id),['toolu_A','toolu_B']);
 assert.deepEqual(messages.slice(2,4).map(m=>m.tool_call_id),['toolu_B','toolu_A']);
 assert.equal(messages[2].content,'ok-toolu_B');
 assert.ok(messages[4].content.includes(REM)&&messages[4].content.includes('after'));
});
t('orphan tool_result explicit error',()=>{
 assert.throws(()=>GW.canonRequest({messages:[{role:'user',content:[R('toolu_X')]}]},'messages'),
  e=>e.code==='orphan_tool_result'&&e.status===400&&/orphan tool_result.*toolu_X/.test(e.message));
});
t('duplicate tool_result explicit error',()=>{
 assert.throws(()=>GW.canonRequest({messages:[
  {role:'assistant',content:[A('toolu_A')]},
  {role:'user',content:[R('toolu_A'),R('toolu_A')]}]},'messages'),
  e=>e.code==='duplicate_tool_result'&&/duplicate tool_result.*toolu_A/.test(e.message));
});
t('duplicate/missing tool_use id explicit error',()=>{
 assert.throws(()=>GW.canonRequest({messages:[{role:'assistant',content:[A('toolu_A'),A('toolu_A')]}]},'messages'),
  e=>e.code==='duplicate_tool_use'&&/toolu_A/.test(e.message));
 assert.throws(()=>GW.canonRequest({messages:[{role:'assistant',content:[{type:'tool_use',name:'x',input:{}}]}]},'messages'),
  e=>e.code==='missing_tool_use_id');
 assert.throws(()=>GW.canonRequest({messages:[
  {role:'assistant',content:[A('toolu_A')]},
  {role:'user',content:[{type:'tool_result',content:'x'}]}]},'messages'),
  e=>e.code==='missing_tool_result_id'||e.code==='orphan_tool_result');
});
t('nested tool_result blocks flattened, image kept as marker',()=>{
 const {messages}=GW.canonRequest({messages:[
  {role:'assistant',content:[A('toolu_A')]},
  {role:'user',content:[R('toolu_A',[
    {type:'text',text:'outer '},
    {type:'tool_result',tool_use_id:'inner',content:[{type:'text',text:'inner '},
      {type:'content',content:[{type:'text',text:'deep'}]}]},
    {type:'image',source:{type:'base64',media_type:'image/png',data:'AAAA'}},
  ])]}]},'messages');
 assert.equal(messages[1].role,'tool');
 assert.ok(messages[1].content.includes('outer'));assert.ok(messages[1].content.includes('inner'));
 assert.ok(messages[1].content.includes('deep'));assert.ok(messages[1].content.includes('[image]'));
});
t('core requestParts: nested tool_result is tool_outputs',()=>{
 const parts=C.requestParts({messages:[{role:'user',content:[
   {type:'content',content:[{type:'tool_result',tool_use_id:'a',content:[
     {type:'text',text:'mail me at nested@example.com'}]}]}]}],tools:[]});
 assert.ok(parts.tool_outputs.some(s=>s.text.includes('nested@example.com')),
  JSON.stringify(parts));
 assert.equal(C.classifyRequest('internal',parts).classification,'confidential');
});
t('canonToAnthropic parallel results grouped, reminder after',()=>{
 const body=GW.canonToAnthropic('m',[
  {role:'assistant',content:null,tool_calls:[
    {id:'toolu_A',type:'function',function:{name:'a',arguments:'{}'}},
    {id:'toolu_B',type:'function',function:{name:'b',arguments:'{}'}}]},
  {role:'tool',tool_call_id:'toolu_A',content:'ra'},
  {role:'user',content:REM},
  {role:'tool',tool_call_id:'toolu_B',content:'rb'},
 ],[],undefined);
 assert.deepEqual(body.messages.map(m=>m.role),['assistant','user','user']);
 assert.deepEqual(body.messages[1].content.map(x=>x.tool_use_id),['toolu_A','toolu_B']);
 assert.ok(String(body.messages[2].content).includes('system-reminder'));
});
t('canonToAnthropic orphan/duplicate explicit error',()=>{
 assert.throws(()=>GW.canonToAnthropic('m',[{role:'tool',tool_call_id:'x',content:'r'}],[],undefined),
  e=>e.code==='orphan_tool_result');
 assert.throws(()=>GW.canonToAnthropic('m',[
  {role:'assistant',content:null,tool_calls:[{id:'a',type:'function',function:{name:'a',arguments:'{}'}}]},
  {role:'tool',tool_call_id:'a',content:'1'},{role:'tool',tool_call_id:'a',content:'2'}],[],undefined),
  e=>e.code==='duplicate_tool_result');
});
t('responses parallel calls merged, outputs adjacent, reminder after',()=>{
 const {messages}=GW.canonRequest({input:[
  {type:'function_call',call_id:'call_A',name:'a',arguments:'{}'},
  {type:'function_call',call_id:'call_B',name:'b',arguments:'{}'},
  {type:'function_call_output',call_id:'call_A',output:'ra'},
  {role:'user',content:REM},
  {type:'function_call_output',call_id:'call_B',output:'rb'},
 ]},'responses');
 assert.deepEqual(messages.map(m=>m.role),['assistant','tool','tool','user']);
 assert.deepEqual(messages[0].tool_calls.map(x=>x.id),['call_A','call_B']);
 assert.deepEqual(messages.slice(1,3).map(m=>m.tool_call_id),['call_A','call_B']);
});
t('responses orphan/duplicate explicit error',()=>{
 assert.throws(()=>GW.canonRequest({input:[{type:'function_call_output',call_id:'x',output:'r'}]},'responses'),
  e=>e.code==='orphan_tool_result');
});
console.log(`r2r5-tool-parallel: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
