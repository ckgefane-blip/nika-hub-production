import { fileURLToPath } from 'node:url';
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os';
import path from 'node:path'; import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const {openDb}=require(path.join(ROOT,'src/db.js'));
const {buildHubData}=require(path.join(ROOT,'src/redesign-data.js'));
let pass=0,fail=0;
const t=(n,fn)=>{try{fn();pass++;console.log('PASS',n)}catch(e){fail++;console.log('FAIL',n,'-',e.message)}};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'nika-r5-'));
const db=openDb(path.join(tmp,'nika.db'));
const now=Date.now(), iso=ms=>new Date(ms).toISOString();
const ins=db.prepare(`INSERT INTO requests(id,client_id,requested_model,classification,status,provider,upstream_model,fallback,cost_usd,tokens_in,tokens_out,latency_ms,error,created_at)
 VALUES(?,?,?,?,?,?,?,?,0,0,0,1,?,?)`);
// 150 failures inside 5 min, then 150 newer successes: activity LIMIT 100
// contains only successes, count must be independent of that limit.
for(let i=0;i<150;i++)ins.run('f'+i,'claude','claude-hub-auto','internal','error','p','m',0,'no_eligible_model 503 boom',iso(now-240000+i*100));
for(let i=0;i<150;i++)ins.run('s'+i,'claude','claude-hub-auto','internal','ok','p','m',0,null,iso(now-60000+i*100));
ins.run('old','claude','x','internal','error','p','m',0,'old 500',iso(now-6*60000));
ins.run('blocked1','claude','x','internal','blocked','p','m',0,'classification_blocked 403',iso(now-30000));
let data;
t('rolling 5min failure count independent of activity limit',()=>{
 data=buildHubData(db,8317,()=>null);
 assert.ok(data.recentFailures,'recentFailures present');
 assert.equal(data.recentFailures.count,151);
 assert.equal(data.recentFailures.windowMinutes,5);
 assert.ok(Array.isArray(data.recentFailures.rows));
 assert.equal(data.recentFailures.rows.length,151);
 assert.ok(data.recentFailures.latestAt);
 assert.ok(String(data.recentFailures.latestError).includes('classification_blocked'));
});
t('activity carries at+error for refresh/fallback',()=>{
 assert.ok(data.activity[0].at,'at present');
 assert.ok('error' in data.activity[0]);
});
t('overview suppresses nominal and refreshes rolling window',()=>{
 const src=fs.readFileSync(path.join(ROOT,'public/redesign/app/10-views-core.js'),'utf8');
 assert.ok(src.includes('D.recentFailures'),'uses independent count');
 assert.ok(/recentFailureCount/.test(src));
 // failure branch precedes nominal / healthWarn in status strip
 const strip=src.slice(src.indexOf('status-strip'));
 assert.ok(strip.indexOf('recentFailureCount')<strip.indexOf('All systems nominal'));
 assert.ok(!/healthWarn\s*\n?\s*\?/.test(strip.slice(0,strip.indexOf('All systems nominal')))||
   strip.indexOf('recentFailureCount')<strip.indexOf('healthWarn'),
   'failures not masked by rate-limit branch');
 assert.ok(src.includes('refreshOverviewFailures'),'refresh hook');
 assert.ok(src.includes('/api/traffic'),'refresh refetches');
 assert.ok(/setInterval/.test(src),'periodic refresh');
});
db.close();
console.log(`r2r5-overview-failures: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
