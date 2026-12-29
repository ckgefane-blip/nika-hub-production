import fs from 'node:fs';import {createRequire} from 'node:module';import {spawn} from 'node:child_process';import os from 'node:os';import path from 'node:path';
let pass=0,fail=0;const ok=(n,c)=>{if(c){pass++;console.log('PASS',n)}else{fail++;console.log('FAIL',n)}};
const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const root=new URL('..',import.meta.url).pathname;
ok('rc23 text-fit law present',html.includes('rc.23 text-fit law')&&html.includes('word-break:normal!important'));
ok('tables wrapped with col widths',html.includes('tblwrap')&&html.includes('<colgroup>'));
ok('audit detail humanized',html.includes("k.replaceAll('_',' ')"));
ok('logo helpers present',html.includes('function providerLogo')&&html.includes('function clientLogo')&&html.includes('function monogram'));
ok('combo dropdown logos',html.includes('providerLogo(x.id,x.name,true)'));
ok('agents logos',html.includes('clientLogo(c.id,c.name,true)'));
ok('version 1.0.0-rc.119 visible',JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version==='1.0.0-rc.119'&&fs.readFileSync(new URL('../public/redesign/template.html',import.meta.url),'utf8').includes("window.__HUB_VERSION__ = '__NIKA_VERSION__'")&&fs.readFileSync(new URL('../src/redesign.js',import.meta.url),'utf8').includes("replaceAll('__NIKA_VERSION__', VERSION"));
const {PRESETS}=createRequire(import.meta.url)('../src/catalog.js');
const ids=PRESETS.map(p=>p[0]);
const logoDir=path.join(root,'public/redesign/logos');
const logoFiles=fs.readdirSync(logoDir).filter(f=>f.endsWith('.svg'));
const core=fs.readFileSync(path.join(root,'public/redesign/app/00-core.js'),'utf8');
const mapped=[...core.matchAll(/PROVIDER_LOGOS = \{([^}]+)\}/g)][0][1];
const mappedIds=[...mapped.matchAll(/(\w+):/g)].map(m=>m[1]);
const noLogo=ids.filter(id=>!mappedIds.includes(id));
ok('provider logos 22 valid real svg files, mapped providers covered, rest monogram',logoFiles.length===22&&logoFiles.every(f=>{const s=fs.readFileSync(path.join(logoDir,f),'utf8');return s.includes('<svg')&&s.length>200})&&mappedIds.length===12&&mappedIds.every(id=>logoFiles.includes(id+'.svg'))&&core.includes('esc(catalogOf(id).short)'));
console.log('monogram providers:',noLogo.join(','));
const clients=['claude','codex','cursor','cline','windsurf','zed','google','n8n'];
ok('all mapped client logos present, rest monogram initials',clients.every(id=>fs.existsSync(path.join(logoDir,id+'.svg')))&&core.includes('CLIENT_LOGOS')&&core.includes('clientMarkHtml'));
ok('Jael monogram placeholder, no studio icon',!fs.existsSync(path.join(root,'public/studio-icon.png'))&&!logoFiles.includes('jael.svg'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nika28-'));const port=18928;
const child=spawn('node',['src/server.js'],{cwd:root,env:{...process.env,PORT:String(port),NIKA_DATA:dir},stdio:'pipe'});
try{
 for(let i=0;i<50;i++){try{const r=await fetch(`http://127.0.0.1:${port}/healthz`);if(r.ok)break}catch(e){}await new Promise(r=>setTimeout(r,200))}
 for(const u of ['/favicon.ico','/favicon.png','/app-icon.png','/logo-dark.png','/logo-light.png']){
  const r=await fetch(`http://127.0.0.1:${port}${u}`);ok('serves '+u,r.status===200);}
 const rt=await (await fetch(`http://127.0.0.1:${port}/nika/v1/runtime`)).json();
 ok('runtime version 1.0.0-rc.119',rt.version==='1.0.0-rc.119');
}finally{child.kill()}
console.log(`wave28 ${pass} PASS ${fail} FAIL`);process.exit(fail?1:0);
