// Wait for this test's child, never another listener on the same port.
module.exports=async function waitHub(child,port){
 for(let i=0;i<150;i++){
  if(child.exitCode!==null||child.signalCode!==null)break;
  try {
   const r=await fetch('http://127.0.0.1:'+port+'/healthz',{signal:AbortSignal.timeout(500)});
   if(r.ok&&(await r.json()).pid===child.pid)return;
  }catch{}
  await new Promise(r=>setTimeout(r,100));
 }
 child.kill();
 throw Error('Test Hub did not become ready on '+port);
};
