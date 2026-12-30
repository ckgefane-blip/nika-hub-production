import assert from 'node:assert/strict';
import S from '../src/stage1.js';
import C from '../src/stage2.js';
import F from '../src/fit.js';
for(const upstream_id of ['gemini-3.8-flash','gemini-3.1-flash-lite','google/gemma-4-31b-it:free','google/gemma-4-26b-a4b-it:free','openai/gpt-oss-120b:free']){
 const m={provider_id:upstream_id.endsWith(':free')?'openrouter':'google',upstream_id,context_limit:128000,capabilities:{tools:true}};
 assert(S.freeEvidence(m).proven);assert(C.codingFit(m,{needTokens:9024}).ok);
 assert(!F.toolTested(m,8000).ok);
 assert(!S.freeEvidence({...m,price_out:1}).proven);
 assert(!C.codingFit({...m,capabilities:{tools:false}}).ok);
 assert(!C.codingFit({...m,context_limit:8192}).ok);
 console.log('PASS',upstream_id);
}
assert.equal(S.typeOf({}, {architecture:{input_modalities:['text','image'],output_modalities:['text'],modality:'text+image->text'},supported_parameters:['tools']}),'chat');
assert.equal(S.typeOf({}, {architecture:{modality:'text->image'}}),'image');
assert(!S.freeEvidence({provider_id:'unknown',price_in:0}).proven);
