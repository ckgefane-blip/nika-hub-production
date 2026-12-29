import fs from 'node:fs';
let pass=0,fail=0;const ok=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const html=fs.readFileSync('public/index.html','utf8');
const main=fs.readFileSync('electron/main.js','utf8');
const nsi=fs.readFileSync('electron/installer.nsi','utf8');
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));
const srv=fs.readFileSync('src/server.js','utf8');
const tpl=fs.readFileSync('public/redesign/template.html','utf8');
const red=fs.readFileSync('src/redesign.js','utf8');
const shell=fs.readFileSync('public/redesign/app/50-shell.js','utf8');
// Extract + run the real pre-paint theme script against seeded storage.
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function run(seed,osDark=false){
 const store={...seed};
 const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v)}};
 const document={documentElement:{dataset:{}}};
 const matchMedia=()=>({matches:osDark});
 new Function('localStorage','document','matchMedia',script)(localStorage,document,matchMedia);
 return {theme:document.documentElement.dataset.theme,choice:document.documentElement.dataset.themeChoice,store,ver:document.documentElement.dataset.appVersion};
}
let r=run({'nika-theme':'dark'}); // upgrade, stale dark, no marker
ok('upgrade seeded dark -> LIGHT',r.theme==='light'&&r.choice==='light'&&r.store['nika-theme']==='light');
r=run({'nika-theme':'system'},true); // upgrade, stale system + OS dark
ok('upgrade seeded system/OS-dark -> LIGHT',r.theme==='light'&&r.choice==='light');
r=run({}); ok('fresh install -> LIGHT',r.theme==='light');
r=run({'nika-theme':'dark','nika-theme-explicit':'rc21'});
ok('explicit rc21 dark retained',r.theme==='dark'&&r.choice==='dark');
r=run({'nika-theme':'system','nika-theme-explicit':'rc21'},true);
ok('explicit rc21 system retained',r.theme==='dark'&&r.choice==='system');
ok('appVersion 1.0.0-rc.118 injected in served shell',pkg.version==='1.0.0-rc.118'&&tpl.includes("window.__HUB_VERSION__ = '__NIKA_VERSION__'")&&red.includes("replaceAll('__NIKA_VERSION__', VERSION"));
ok('setTheme writes explicit marker',html.includes("localStorage.setItem('nika-theme-explicit','rc21')"));
ok('initTheme resets stale + server theme light',html.includes("marker==='rc21'")&&html.includes("JSON.stringify({theme:'light'})"));
ok('version visible footer+settings',shell.includes('window.__HUB_VERSION__')&&fs.readFileSync('public/redesign/app/40-overlays.js','utf8').includes('About NIKA Hub')&&pkg.version==='1.0.0-rc.118');
ok('electron purges cache every launch',main.includes('purge UI cache on EVERY launch')&&main.includes('clearCache()')&&main.includes("'httpcache'")&&!main.includes('if(last!==cur)'));
ok('electron cache-buster + title 1.0.0-rc.118',main.includes("/?v='+APP_VERSION")&&main.includes("title:'NIKA Hub v'+APP_VERSION")&&main.includes("require('../package.json').version")&&pkg.version==='1.0.0-rc.118');
ok('installer closes running Hub',nsi.includes('CloseRunningHub')&&nsi.includes('close-running-hub.ps1')&&nsi.includes('Call CloseHubWithRetry')&&fs.readFileSync('electron/close-running-hub.ps1','utf8').includes('--quit-for-update'));
ok('version 1.0.0-rc.118 pkg+server+nsi',pkg.version==='1.0.0-rc.118'&&srv.includes("require('../package.json').version")&&nsi.includes('!define APPVERSION "1.0.0-rc.118"'));
ok('index no-store + logos no-cache',srv.includes("Cache-Control':'no-store")&&!srv.includes('max-age=86400'));
console.log(`wave26: ${pass} pass, ${fail} fail`);process.exit(fail?1:0);
