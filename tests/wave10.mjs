import waitHub from './wait-hub.cjs';
import './console-auth.mjs';
import fs from 'fs'; import { spawn } from 'child_process';
let pass=0,fail=0; const ok=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n);};
fs.rmSync('/tmp/nika-test10',{recursive:true,force:true});
const cwd=new URL('..',import.meta.url).pathname;
const srv=spawn('node',['src/server.js'],{cwd,env:{...process.env,PORT:'18343',NIKA_DATA:'/tmp/nika-test10'},stdio:'pipe'});
await waitHub(srv,18343);
const B='http://127.0.0.1:18343';
const {signedInHome}=await import('./local-session.mjs');
const home=(await signedInHome(B)).html;

// Redesign is dark-first; :root carries light tokens, [data-theme='dark'] dark tokens.
ok('light palette on :root',/:root\s*\{\s*color-scheme: light;/.test(home)&&home.includes('--bg: #F5F8FA'));
ok('dark palette gated on data-theme',home.includes("[data-theme='dark']")&&home.includes('--bg: #0B0F14'));
ok('dark-first default state',home.includes("theme: 'dark'"));
ok('system resolves via prefers-color-scheme',home.includes("state.theme === 'system'")&&home.includes("(prefers-color-scheme: dark)"));
ok('header theme popover present',home.includes('aria-label="Theme:')&&home.includes('themePopoverHtml'));
ok('settings theme Light/Dark/System',home.includes("value: 'light', label: 'Light'")&&home.includes("value: 'dark', label: 'Dark'")&&home.includes("value: 'system', label: 'System'")&&home.includes('System follows your operating system setting.'));
ok('brand mark theme-independent teal',home.includes('brandMark')&&home.includes('#17C3AE'));
ok('persist localStorage themeVersion 2',home.includes('themeVersion: 2')&&home.includes('window.localStorage.setItem(STORAGE_KEY'));
ok('init reconciles pre-dark-first preference',home.includes('saved.themeVersion === 2')&&home.includes('dark-first'));
ok('scrollbars themed',home.includes('::-webkit-scrollbar-thumb')&&home.includes('background: var(--line-strong)'));

// CSS body after token blocks: colours should overwhelmingly be variables.
// Count hex outside :root/[data-theme] blocks and require it stays a small
// minority of declarations (brand/status literals in charts/avatars aside).
const css=fs.readFileSync('public/redesign/hub.css','utf8');
const darkStart=css.indexOf("[data-theme='dark']");
const afterTokens=css.slice(css.indexOf('}',darkStart)+1);
const hexCount=(afterTokens.match(/#[0-9a-fA-F]{3,8}\b/g)||[]).length;
const varCount=(afterTokens.match(/var\(--/g)||[]).length;
ok('CSS body mostly variables',varCount>500&&hexCount<varCount/10);
const jsBody=home.slice(home.indexOf('</style>'));
const jsHex=[...jsBody.matchAll(/#[0-9a-fA-F]{6}/g)].map(m=>m[0]);
ok('JS hex only brand/chart literals',jsHex.length<=12);

// Contrast with current token names, both themes.
function vars(block){const o={};for(const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g))o[m[1]]=m[2];return o}
const light=vars(css.slice(css.indexOf(':root {'),darkStart));
const dark=vars(css.slice(darkStart,css.indexOf('}',darkStart)));
function lum(h){const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*c[0]+.7152*c[1]+.0722*c[2]}
const ratio=(a,b)=>{const[x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)};
for(const[name,v]of[['light',light],['dark',dark]]){
 ok(name+' ink/bg contrast >=7',ratio(v.ink,v.bg)>=7);
 ok(name+' ink/surface contrast >=7',ratio(v.ink,v.surface)>=7);
 ok(name+' muted/surface contrast >=4.5',ratio(v.muted,v.surface)>=4.5);
 ok(name+' muted-2/surface contrast >=3.5',ratio(v['muted-2'],v.surface)>=3.5);
 ok(name+' link/surface contrast >=4.5',ratio(v.link,v.surface)>=4.5);
 ok(name+' on-accent/accent contrast >=3',ratio(v['on-accent'],v.accent)>=3);
}
ok('dark defines semantic tokens', ['bg','surface','ink','muted','line','accent','link'].every(k=>k in dark&&k in light));

// Persistence through settings API still works for theme value.
let r=await fetch(B+'/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({theme:'dark'})});
ok('settings POST theme',r.ok);
let st=await (await fetch(B+'/api/settings')).json();
ok('settings GET theme persisted',st.settings.theme==='dark');
await fetch(B+'/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({theme:'light'})});
st=await (await fetch(B+'/api/settings')).json();
ok('settings theme switch back light',st.settings.theme==='light');
ok('logo-light served',(await fetch(B+'/logo-light.png')).ok);
ok('logo-dark served',(await fetch(B+'/logo-dark.png')).ok);

console.log(`wave10: ${pass} pass, ${fail} fail`);
srv.kill(); process.exit(fail?1:0);
