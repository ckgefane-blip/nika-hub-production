'use strict';
const {ipcRenderer,contextBridge}=require('electron');
if(process.isMainFrame&&location.hostname==='localhost'&&location.pathname==='/'){
 const invoke=(op,...args)=>ipcRenderer.invoke('nika-owner-secret',
  document.querySelector('meta[name="hub-login"]')?.content,op,...args);
 contextBridge.exposeInMainWorld('nikaLogin',{
  status:()=>invoke('status'),save:(u,p)=>invoke('save',u,p),clear:()=>invoke('clear'),
  fill:u=>invoke('fill',u)
 });
}
