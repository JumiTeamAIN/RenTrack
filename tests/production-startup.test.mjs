import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';

test('production npm start serves health and frontend using native Node TypeScript', {timeout:30000}, async()=>{
 const socket=createServer();
 socket.listen(0,'127.0.0.1');
 await once(socket,'listening');
 const port=socket.address().port;
 await new Promise((resolve,reject)=>socket.close(err=>err?reject(err):resolve()));
 // No inherited application credentials, cloud identity or enabled billing flags.
 const env={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'production',PORT:String(port)};
 const child=spawn(process.execPath,['server.ts'],{env,stdio:['ignore','pipe','pipe']});
 let output='';
 for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{output=(output+String(b)).slice(-12000);});
 try{
  const deadline=Date.now()+20000;
  let response;
  while(Date.now()<deadline){
   if(child.exitCode!==null||child.signalCode!==null)throw Error('Production server exited before health check: '+output);
   try{response=await fetch('http://127.0.0.1:'+port+'/api/health',{signal:AbortSignal.timeout(1000)});if(response.ok)break;}catch{}
   await new Promise(resolve=>setTimeout(resolve,200));
  }
  assert.ok(response?.ok,'Production server health unavailable: '+output);
  const health=await response.json();
  assert.equal(health.status,'ok');
  assert.equal(health.service,'RenTrack by Team AIN');
  const frontend=await fetch('http://127.0.0.1:'+port+'/',{signal:AbortSignal.timeout(3000)});
  assert.equal(frontend.status,200);
  assert.match(frontend.headers.get('content-type')||'',/text\/html/);
 }finally{
  if(child.exitCode===null&&child.signalCode===null){
   const closed=once(child,'exit');
   child.kill('SIGKILL');
   await closed;
  }
 }
});
