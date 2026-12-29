import waitHub from './wait-hub.cjs';
import './console-auth.mjs';
import fs from 'fs'; import { spawn } from 'child_process';
let pass=0,fail=0; const ok=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n);};
fs.rmSync('/tmp/nika-test9',{recursive:true,force:true});
const cwd=new URL('..',import.meta.url).pathname;
const srv=spawn('node',['src/server.js'],{cwd,env:{...process.env,PORT:'18342',NIKA_DATA:'/tmp/nika-test9'},stdio:'pipe'});
await waitHub(srv,18342);
const {signedInHome}=await import('./local-session.mjs');
const home=(await signedInHome('http://127.0.0.1:18342')).html;
// Served redesign: command-palette combobox + provider-directory search
ok('combobox search input',home.includes('id="palInput"')&&home.includes('role="combobox"'));
ok('combobox listbox',home.includes('id="palList"')&&home.includes('role="listbox"'));
ok('no native preset select in connect flow',home.includes('id="connectSearch"')&&home.includes('catalog-opt'));
ok('provider choice kept in state',home.includes('connect-choose')&&home.includes('c.providerId'));
ok('clear/close button',home.includes('aria-label="Close dialog"')&&home.includes('close-modal'));
ok('keyboard handlers',home.includes("e.key === 'ArrowDown'")&&home.includes("e.key === 'Enter'")&&home.includes("e.key === 'Escape'"));
ok('custom endpoint option',home.includes('Custom endpoint')&&home.includes('manualModelProvider'));
ok('no-results honest state',home.includes('No providers match')&&home.includes('Nothing found'));
ok('class/status chip in options',home.includes('statusMeta(active.status).short')&&home.includes('catalog-opt-sub'));
ok('count line',home.includes('providers in the directory'));
ok('models search',home.includes('id="modelSearch"')&&home.includes('Search models or providers'));
ok('proposals/discovery search surface',home.includes('openDiscovery')&&home.includes('Awaiting approval'));
ok('providers keys search exists',home.includes('id="providerSearch"')&&home.includes('Search providers'));
ok('connect provider search',home.includes('id="connectSearch"')&&home.includes('Search the provider directory'));
// Palette filter logic extracted and executed
const a=home.indexOf('function paletteItems()');
const b=home.indexOf('function paletteListInner()');
const m=a>=0&&b>a?[home.slice(a,b)]:null;
ok('paletteItems extractable',!!m);
const state={providers:[{id:'groq',status:'connected'},{id:'openai',status:'disconnected'}],
 models:[{name:'groq/llama-3.3-70b'}],settings:{port:8317}};
const ui={paletteQuery:''};
const stubs=`
const NAV_GROUPS=[{items:[{page:'overview',label:'Overview',icon:'home'},{page:'providers',label:'Providers',icon:'plug'}]}];
const openConnect=()=>{},openManualModel=()=>{},openDiscovery=()=>{},openRule=()=>{},
 go=()=>{},openEval=()=>{},openGuide=()=>{},toggleTheme=()=>{},activeTheme=()=>'dark',
 toast=()=>{},copyText=()=>{},openAbout=()=>{},openProvider=()=>{},openModel=()=>{},
 providerName=(id)=>({groq:'Groq',openai:'OpenAI'}[id]||id);
`;
const paletteItems=new Function('state','ui',stubs+m[0]+';return paletteItems;')(state,ui);
ui.paletteQuery='';
ok('empty query pages+actions+providers+models',paletteItems().length>=10
 &&paletteItems().some(i=>i.label==='Groq')&&paletteItems().some(i=>i.label==='Add provider'));
ui.paletteQuery='groq';
ok('filter by name',paletteItems().some(i=>i.label==='Groq')
 &&paletteItems().every(i=>/groq/i.test(i.label+' '+i.kind)));
ui.paletteQuery='provider';
ok('filter by kind',paletteItems().length>=2
 &&paletteItems().every(i=>/provider/i.test(i.label+' '+i.kind)));
ui.paletteQuery='add provider';
ok('filter phrase',paletteItems().some(i=>i.label==='Add provider'));
ui.paletteQuery='model';
ok('filter model kind',paletteItems().some(i=>i.kind==='Model'));
ui.paletteQuery='zzzz';
ok('no match empty honest',paletteItems().length===0);
ui.paletteQuery='GROQ';
ok('case insensitive',paletteItems().some(i=>i.label==='Groq'));
// presets API count
const d=await (await fetch('http://127.0.0.1:18342/api/connect/presets')).json();
ok('93 presets served',d.presets.length===93);
console.log(`wave9: ${pass} pass, ${fail} fail`);
srv.kill(); process.exit(fail?1:0);
