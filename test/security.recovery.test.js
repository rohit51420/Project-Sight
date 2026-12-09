
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import {makeApp} from '../server/index.js';
import {authentication} from '../server/auth.js';

async function listen(server){
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(0,'127.0.0.1',resolve);
 });

 return 'http://127.0.0.1:'+server.address().port;
}

async function stop(server){
 if(!server?.listening)return;

 await new Promise((resolve,reject)=>{
  server.close(error=>error?reject(error):resolve());
 });
}

test('SEC-AUTH-008 failed recovery delivery returns a generic response',async()=>{
 const folder=await mkdtemp(
  join(tmpdir(),'projectsight-recovery-')
 );

 let webhook,server,runtime;
 let deliveries=0;

 const previousToken=process.env.RESET_MAIL_TOKEN;

 try{
  // Never forward an existing real webhook credential.
  process.env.RESET_MAIL_TOKEN='synthetic-test-token';

  webhook=createServer((req,res)=>{
   deliveries++;

   req.resume();

   req.on('end',()=>{
    res.writeHead(500);
    res.end('Synthetic delivery failure');
   });
  });

  const webhookUrl=await listen(webhook);

  runtime=await makeApp({
   databaseUrl:'',
   file:join(folder,'store.json'),
   production:false,
   demoEnabled:false,
   secret:'synthetic-recovery-test-secret',
   origin:'http://localhost:5173',
   resetMailWebhook:webhookUrl
  });

  server=createServer(runtime.app);

  const base=await listen(server);

  const csrfResponse=await fetch(
   base+'/api/auth/csrf'
  );

  assert.equal(csrfResponse.status,200);

  const csrf=(await csrfResponse.json()).data;

  const cookie=csrfResponse.headers.getSetCookie()
   .find(value=>value.startsWith('projectsight_csrf='))
   ?.split(';')[0];

  assert.ok(cookie);

  async function post(path,body){
   const response=await fetch(
    base+'/api/auth'+path,
    {
     method:'POST',
     headers:{
      Cookie:cookie,
      'X-CSRF-Token':csrf,
      'Content-Type':'application/json'
     },
     body:JSON.stringify(body)
    }
   );

   return {
    status:response.status,
    body:await response.json()
   };
  }

  const email='recovery-'+randomUUID()+'@example.test';

  const registered=await post('/register',{
   name:'Synthetic Recovery User',
   email,
   password:'synthetic-password-882'
  });

  assert.equal(registered.status,201);

  const known=await post('/forgot',{email});

  assert.equal(deliveries,1);

  const unknown=await post('/forgot',{
   email:'unknown-'+randomUUID()+'@example.test'
  });

  assert.equal(deliveries,1);

  assert.equal(known.status,200);
  assert.equal(unknown.status,200);
  assert.deepEqual(known.body,unknown.body);
  assert.equal(known.body.success,true);
  assert.equal(known.body.data,null);

  assert.equal(
   JSON.stringify(known.body).includes(
    'Synthetic delivery failure'
   ),
   false
  );

 }finally{
  if(previousToken===undefined){
   delete process.env.RESET_MAIL_TOKEN;
  }else{
   process.env.RESET_MAIL_TOKEN=previousToken;
  }

  await stop(server);
  await runtime?.close();
  await stop(webhook);

  await rm(folder,{
   recursive:true,
   force:true
  });
 }
});

test('SEC-AUTH-009 logout fails closed when session revocation fails',async()=>{
 const secret='synthetic-logout-test-secret';
 const userId=randomUUID();
 const sessionId=randomUUID();

 let attempts=0;
 let failWrite=true;
 let revoked=false;

 const repo={
  async write(fn){
   attempts++;

   if(failWrite){
    throw new Error('Synthetic database failure');
   }

   return fn({
    async list(table,parentId){
     assert.equal(table,'sessions');
     assert.equal(parentId,userId);

     return revoked?[]:[{id:sessionId}];
    },

    async remove(table,id){
     assert.equal(table,'sessions');
     assert.equal(id,sessionId);
     revoked=true;
    }
   });
  }
 };

 const auth=authentication(repo,{
  secret,
  secure:false,
  demoEnabled:false,
  localReset:false,
  sendReset:null
 });

 const app=express();

 app.use('/auth',auth.router);

 const server=createServer(app);

 try{
  const base=await listen(server);

  const token=jwt.sign({
   sid:sessionId,
   version:0
  },secret,{
   subject:userId,
   algorithm:'HS256',
   expiresIn:'1h'
  });

  function logout(){
   return fetch(base+'/auth/logout',{
    method:'POST',
    headers:{
     Cookie:'projectsight_session='+token
    }
   });
  }

  const failed=await logout();

  assert.equal(failed.status,503);
  assert.equal((await failed.json()).success,false);
  assert.equal(failed.headers.get('set-cookie'),null);
  assert.equal(attempts,1);
  assert.equal(revoked,false);

  failWrite=false;

  const recovered=await logout();

  assert.equal(recovered.status,200);
  assert.equal((await recovered.json()).success,true);
  assert.equal(attempts,2);
  assert.equal(revoked,true);

  assert.match(
   recovered.headers.get('set-cookie'),
   /projectsight_session=;/
  );

 }finally{
  await stop(server);
 }
});
