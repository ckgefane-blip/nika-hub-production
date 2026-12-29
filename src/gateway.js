'use strict';
// Phase 1 P0: discovered-model pricing/class + tool-calling translation
// between Chat / Responses / Messages. Canonical form is OpenAI chat.
// Prices are USD per 1M tokens everywhere in the Hub DB.
const num=v=>{if(v===null||v===undefined||v==='')return null;
 const n=Number(v);return Number.isFinite(n)&&n>=0?n:null;};
function per1M(v,explicit){const n=num(v);if(n===null)return null;
 if(explicit)return n;return n>0&&n<0.01?n*1e6:n;}
function parsePricing(raw){
 if(!raw||typeof raw!=='object')return{price_in:null,price_out:null,known:false,anyPositive:false,allZero:false};
 const p=(raw.pricing&&typeof raw.pricing==='object')?raw.pricing:{};
 let pin=per1M(p.prompt_per_1m??p.input_per_1m??p.prompt_per_million??p.input_per_million??p.input_tokens_per_1m,true);
 let pout=per1M(p.completion_per_1m??p.output_per_1m??p.completion_per_million??p.output_per_million??p.output_tokens_per_1m,true);
 if(pin===null)pin=per1M(p.prompt??p.input??p.input_tokens??p.in);
 if(pout===null)pout=per1M(p.completion??p.output??p.output_tokens??p.out);
 if(pin===null)pin=num(raw.price_in);
 if(pout===null)pout=num(raw.price_out);
 const known=pin!==null||pout!==null;
 return{price_in:pin,price_out:pout,known,
  anyPositive:(pin||0)>0||(pout||0)>0,
  allZero:known&&(pin||0)===0&&(pout||0)===0};}
const S1=require('./stage1');
const FREE_SUFFIX_PROVIDERS=new Set(['openrouter','kilo']);
const isFreeSuffix=id=>/:free$/i.test(String(id||'').trim());
function classifyDiscovered(providerId,upstreamId,raw,fallbackClass){
 const pricing=parsePricing(raw);
 const model={provider_id:providerId,upstream_id:upstreamId,
  capacity_class:fallbackClass,price_in:pricing.price_in,price_out:pricing.price_out};
 const cls=fallbackClass==='local'?'local':S1.categoryOf(model,pricing);
 return{capacity_class:cls,
  price_in:cls==='free'||cls==='local'?0:pricing.price_in,
  price_out:cls==='free'||cls==='local'?0:pricing.price_out,
  pricing_known:pricing.known};}
function effectiveClass(m){
 if(!m)return'unknown';if(m.capacity_class==='local')return'local';
 return S1.categoryOf(m);}
function costUsd(model,tokensIn,tokensOut){
 const cls=effectiveClass(model);
 if(cls==='free'||cls==='local')return 0;
 if(model.price_in==null&&model.price_out==null)return null;
 if((tokensIn||0)>0&&model.price_in==null)return null;
 if((tokensOut||0)>0&&model.price_out==null)return null;
 return((tokensIn||0)*(model.price_in||0)+(tokensOut||0)*(model.price_out||0))/1e6;}
// Shared provider auth: Anthropic x-api-key (+version), fal Key, Yandex
// Api-Key, everyone else (incl. Cloudflare) Bearer.
function providerAuthHeaders(providerId,secret){
 secret=String(secret||'').trim().replace(/^["']|["']$/g,'').trim();
 if(!secret)return{};
 if(providerId==='anthropic')return{'x-api-key':secret,'anthropic-version':'2023-06-01',Authorization:'Bearer '+secret};
 if(providerId==='fal')return{Authorization:'Key '+secret};
 if(providerId==='yandex')return{Authorization:'Api-Key '+secret};
 return{Authorization:'Bearer '+secret};}
const isPseudoModelId=id=>/__catalog__$|__page_change__/.test(String(id||''));
const parseArgs=a=>{if(a&&typeof a==='object')return a;
 try{return JSON.parse(a||'{}')}catch{return{_raw:String(a??'')}}};
const argsString=a=>typeof a==='string'?a:JSON.stringify(a??{});
function textOf(content){
 if(typeof content==='string')return content;
 if(Array.isArray(content))return content.map(part=>{
  if(typeof part==='string')return part;
  if(!part||typeof part!=='object')return'';
  if(typeof part.text==='string')return part.text;
  /* R2 nested blocks: tool_result / content wrappers nest arbitrarily;
     an image/document block keeps a marker instead of vanishing. */
  if(part.type==='tool_result'||part.type==='content')return textOf(part.content);
  if(part.type==='image'||part.type==='input_image')return'[image]';
  if(part.type==='document')return textOf(part.source?.data&&part.source?.type==='text'?part.source.data:part.content)||'[document]';
  if(Array.isArray(part.content))return textOf(part.content);
  return'';}).join('');
 if(content&&typeof content==='object'){
  if(typeof content.text==='string')return content.text;
  if(Array.isArray(content.content))return textOf(content.content);}
 return content==null?'':String(content);}
/* R2: orphan/duplicate/missing tool ids are explicit 400s, never silently
   forwarded to a provider (which then rejects the whole conversation). */
function toolIdError(code,message){const e=new Error(message);
 e.code=code;e.status=400;e.type='invalid_request_error';return e;}
function checkToolUse(id,seen){
 if(id===undefined||id===null||id==='')
  throw toolIdError('missing_tool_use_id','missing tool_use id: every tool call must carry an id');
 if(seen.has(id))throw toolIdError('duplicate_tool_use','duplicate tool_use id: '+id);
 seen.add(id);}
function checkToolResult(id,seenUses,seenResults){
 if(id===undefined||id===null||id==='')
  throw toolIdError('missing_tool_result_id','missing tool_result tool_use_id');
 if(!seenUses.has(id))
  throw toolIdError('orphan_tool_result','orphan tool_result for unknown tool_use id: '+id);
 if(seenResults.has(id))
  throw toolIdError('duplicate_tool_result','duplicate tool_result for tool_use id: '+id);
 seenResults.add(id);}
function canonTools(tools,functions){
 const out=[];
 for(const t of tools||[]){
  if(!t||typeof t!=='object')continue;
  if(t.type==='function'&&t.function)out.push({type:'function',function:{
   name:t.function.name,description:t.function.description||'',
   parameters:t.function.parameters||{type:'object',properties:{}}}});
  else if(t.name)out.push({type:'function',function:{name:t.name,
   description:t.description||'',
   parameters:t.parameters||t.input_schema||{type:'object',properties:{}}}});}
 for(const f of functions||[])if(f&&f.name)out.push({type:'function',
  function:{name:f.name,description:f.description||'',
   parameters:f.parameters||{type:'object',properties:{}}}});
 return out.filter(t=>t.function.name);}
function canonToolChoice(tc,legacy){
 const v=tc??legacy;
 if(v===undefined||v===null)return undefined;
 if(typeof v==='string'){
  if(v==='any')return'required';
  return['auto','none','required'].includes(v)?v:undefined;}
 if(typeof v==='object'){
  const name=v.function?.name||v.name;
  if(name&&(v.type==='function'||v.type==='tool'))return{type:'function',function:{name}};
  if(v.type==='any')return'required';
  if(['auto','none'].includes(v.type))return v.type;}
 return undefined;}
function messagesToCanon(b){
 const msgs=[];const sys=textOf(b.system);
 if(sys)msgs.push({role:'system',content:sys});
 const seenUses=new Set(),seenResults=new Set();
 /* R2: a run of user messages carrying parallel tool_results (Claude
    splits them, with <system-reminder> text before/between/after) must
    emit every tool result adjacent to the assistant tool_calls, in the
    order received, with the reminder/accompanying text AFTER all of
    them. Interleaving a user message between tool results makes strict
    providers reject the conversation. */
 let pendingResults=[],pendingTexts=[];
 const flushPending=()=>{msgs.push(...pendingResults);
  if(pendingTexts.length)msgs.push({role:'user',content:pendingTexts.join('')});
  pendingResults=[];pendingTexts=[];};
 for(const m of b.messages||[]){
  if(!m)continue;
  if(typeof m.content==='string'||!Array.isArray(m.content)){
   if(m.role==='assistant')flushPending();
   else if(pendingResults.length){pendingTexts.push(textOf(m.content));continue;}
   msgs.push({role:m.role||'user',content:textOf(m.content)});continue;}
  const texts=[],toolCalls=[],toolResults=[];
  const walk=(parts)=>{for(const part of parts||[]){
   if(!part||typeof part!=='object')continue;
   if(part.type==='text')texts.push(part.text||'');
   else if(part.type==='tool_use'){checkToolUse(part.id,seenUses);
    toolCalls.push({id:part.id,type:'function',
     function:{name:part.name,arguments:argsString(part.input)}});}
   else if(part.type==='tool_result'){checkToolResult(part.tool_use_id,seenUses,seenResults);
    toolResults.push({role:'tool',tool_call_id:part.tool_use_id,
     content:textOf(part.content)});}
   else if(part.type==='image'&&part.source?.data)texts.push('[image]');
   else if(part.type==='content'&&Array.isArray(part.content))walk(part.content);}};
  walk(m.content);
  if(m.role==='assistant'){flushPending();
   if(texts.length||toolCalls.length)
    msgs.push({role:'assistant',content:texts.join('')||null,
     ...(toolCalls.length?{tool_calls:toolCalls}:{})});
   msgs.push(...toolResults);continue;}
  if(toolResults.length){pendingResults.push(...toolResults);
   pendingTexts.push(...texts);continue;}
  if(pendingResults.length){pendingTexts.push(...texts);continue;}
  if(texts.length)msgs.push({role:m.role||'user',content:texts.join('')});}
 flushPending();
 return msgs;}
function responsesToCanon(b){
 const msgs=[];
 if(b.instructions)msgs.push({role:'system',content:String(b.instructions)});
 const input=b.input;
 if(typeof input==='string'){msgs.push({role:'user',content:input});return msgs;}
 const seenUses=new Set(),seenResults=new Set();
 /* R2: parallel function_calls merge into ONE assistant message and
    their outputs stay adjacent; intervening user/reminder text moves
    after all outputs of the batch. */
 let pendingCalls=null,pendingResults=[],pendingTexts=[];
 const flushResults=()=>{msgs.push(...pendingResults);
  if(pendingTexts.length)msgs.push({role:'user',content:pendingTexts.join('')});
  pendingResults=[];pendingTexts=[];};
 const flushCalls=()=>{if(pendingCalls){msgs.push(pendingCalls);pendingCalls=null;}};
 for(const item of Array.isArray(input)?input:[]){
  if(!item)continue;
  if(typeof item==='string'){
   if(pendingResults.length){pendingTexts.push(item);continue;}
   flushCalls();msgs.push({role:'user',content:item});continue;}
  if(item.type==='function_call'){const id=item.call_id||item.id;
   checkToolUse(id,seenUses);flushResults();
   const call={id,type:'function',
    function:{name:item.name,arguments:argsString(item.arguments)}};
   if(pendingCalls)pendingCalls.tool_calls.push(call);
   else pendingCalls={role:'assistant',content:null,tool_calls:[call]};}
  else if(item.type==='function_call_output'){
   checkToolResult(item.call_id,seenUses,seenResults);flushCalls();
   pendingResults.push({role:'tool',tool_call_id:item.call_id,
    content:textOf(item.output)});}
  else if(item.role){
   const content=Array.isArray(item.content)?textOf(item.content):item.content;
   if(item.role!=='assistant'&&pendingResults.length&&!item.tool_calls){
    pendingTexts.push(textOf(content));continue;}
   flushCalls();flushResults();
   if(item.tool_calls)for(const tc of item.tool_calls)checkToolUse(tc.id,seenUses);
   msgs.push({role:item.role,content,
    ...(item.tool_calls?{tool_calls:item.tool_calls}:{})});}}
 flushCalls();flushResults();
 if(!msgs.some(m=>m.role!=='system'))msgs.push({role:'user',content:''});
 return msgs;}
function canonRequest(b,format){
 let messages;
 if(format==='messages')messages=messagesToCanon(b);
 else if(format==='responses')messages=responsesToCanon(b);
 else{messages=(b.messages||[]).map(m=>{
   if(m.role==='function')return{role:'tool',tool_call_id:m.name,name:m.name,content:textOf(m.content)};
   const out={role:m.role||'user',content:m.content??null};
   if(m.tool_calls)out.tool_calls=m.tool_calls;
   if(m.function_call)out.tool_calls=[{id:'call_'+m.function_call.name,type:'function',
    function:{name:m.function_call.name,arguments:argsString(m.function_call.arguments)}}];
   if(m.tool_call_id)out.tool_call_id=m.tool_call_id;
   if(m.name)out.name=m.name;
   return out;});
  if(b.system)messages.unshift({role:'system',content:textOf(b.system)});}
 return{messages,tools:canonTools(b.tools,b.functions),
  tool_choice:canonToolChoice(b.tool_choice,b.function_call)};}
function canonToAnthropic(model,messages,tools,toolChoice,opts={}){
 const system=messages.filter(m=>m.role==='system')
  .map(m=>textOf(m.content)).filter(Boolean).join('\n\n');
 const msgs=[];const seenUses=new Set(),seenResults=new Set();
 /* R2: all parallel tool_results go in ONE user message directly after
    the assistant tool_use message; reminder/user text that arrived
    between results is emitted after the whole batch. */
 let pendingResults=[],pendingTexts=[];
 const flushPending=()=>{if(pendingResults.length)
   msgs.push({role:'user',content:pendingResults});
  if(pendingTexts.length)msgs.push({role:'user',content:pendingTexts.join('')});
  pendingResults=[];pendingTexts=[];};
 for(const m of messages){
  if(m.role==='system')continue;
  if(m.role==='tool'){
   checkToolResult(m.tool_call_id,seenUses,seenResults);
   pendingResults.push({type:'tool_result',tool_use_id:m.tool_call_id,
    content:textOf(m.content)});continue;}
  if(m.role==='assistant'&&m.tool_calls?.length){flushPending();
   const content=[];
   if(textOf(m.content))content.push({type:'text',text:textOf(m.content)});
   for(const tc of m.tool_calls){checkToolUse(tc.id,seenUses);
    content.push({type:'tool_use',id:tc.id,
     name:tc.function.name,input:parseArgs(tc.function.arguments)});}
   msgs.push({role:'assistant',content});continue;}
  if(m.role!=='assistant'&&pendingResults.length){
   pendingTexts.push(textOf(m.content));continue;}
  flushPending();
  msgs.push({role:m.role==='assistant'?'assistant':'user',
   content:typeof m.content==='string'?m.content:textOf(m.content)});}
 flushPending();
 const body={model,messages:msgs,max_tokens:opts.max_tokens||1024};
 if(system)body.system=system;
 if(opts.temperature!==undefined)body.temperature=opts.temperature;
 if(tools?.length){body.tools=tools.map(t=>({name:t.function.name,
   description:t.function.description||'',
   input_schema:t.function.parameters||{type:'object',properties:{}}}));
  if(toolChoice==='required')body.tool_choice={type:'any'};
  else if(toolChoice==='auto')body.tool_choice={type:'auto'};
  else if(toolChoice&&typeof toolChoice==='object')
   body.tool_choice={type:'tool',name:toolChoice.function.name};}
 return body;}
function normalizeResult(j){
 j=j||{};const choice=j.choices?.[0]||{};const msg=choice.message||{};
 let content=typeof msg.content==='string'?msg.content:'';
 if(!content&&Array.isArray(msg.content))content=textOf(msg.content);
 const toolCalls=[];
 for(const tc of msg.tool_calls||[])toolCalls.push({
  id:tc.id||('call_'+(tc.function?.name||'tool')),type:'function',
  function:{name:tc.function?.name||tc.name||'',
   arguments:argsString(tc.function?.arguments??tc.arguments)}});
 if(msg.function_call)toolCalls.push({id:'call_'+msg.function_call.name,
  type:'function',function:{name:msg.function_call.name,
   arguments:argsString(msg.function_call.arguments)}});
 if(Array.isArray(j.content))for(const part of j.content){
  if(part.type==='text'&&!content)content=part.text||'';
  else if(part.type==='tool_use')toolCalls.push({id:part.id,type:'function',
   function:{name:part.name,arguments:argsString(part.input)}});}
 if(Array.isArray(j.output))for(const item of j.output){
  if(item.type==='function_call')toolCalls.push({id:item.call_id||item.id,
   type:'function',function:{name:item.name,arguments:argsString(item.arguments)}});
  else if(item.type==='message'&&!content)content=textOf(item.content);}
 let finish=choice.finish_reason||null;
 if(!finish&&j.stop_reason)finish=j.stop_reason==='tool_use'?'tool_calls'
  :j.stop_reason==='max_tokens'?'length':'stop';
 if(toolCalls.length&&(!finish||finish==='stop'))finish='tool_calls';
 if(!finish)finish='stop';
 const u=j.usage||{};
 const tokensIn=u.prompt_tokens??u.input_tokens??0;
 const tokensOut=u.completion_tokens??u.output_tokens??0;
 return{content,tool_calls:toolCalls,finish_reason:finish,
  reasoning:msg.reasoning_content||msg.reasoning||j.reasoning_content||j.reasoning||null,
  usage:{prompt_tokens:tokensIn,completion_tokens:tokensOut,
   input_tokens:tokensIn,output_tokens:tokensOut,
   total_tokens:u.total_tokens??(tokensIn+tokensOut)}};}
module.exports={parsePricing,classifyDiscovered,effectiveClass,costUsd,providerAuthHeaders,isPseudoModelId,
 isFreeSuffix,textOf,canonTools,canonToolChoice,canonRequest,
 canonToAnthropic,normalizeResult,parseArgs};
