import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {makeApp} from '../server/index.js';
import {safeTestDatabaseUrl} from './mysqlSafety.js';

let base,stop,folder;


function client(){
 let sessionCookie='',csrfCookie='',csrf='';

 const api=async(method,path,body,expected=200,extraHeaders={})=>{
  if(!['GET','HEAD','OPTIONS'].includes(method)&&!csrf){
   const csrfResponse=await fetch(base+'/api/auth/csrf',{
    headers:{
     ...(sessionCookie?{Cookie:sessionCookie}:{})
    }
   });

   assert.equal(csrfResponse.status,200);

   const set=csrfResponse.headers.get('set-cookie');
   if(set)csrfCookie=set.split(';')[0];

   csrf=(await csrfResponse.json()).data;
  }

  const response=await fetch(base+'/api'+path,{
   method,
   headers:{
    ...(sessionCookie||csrfCookie?{
     Cookie:[sessionCookie,csrfCookie].filter(Boolean).join('; ')
    }:{}),
    ...(csrf&&method!=='GET'?{'X-CSRF-Token':csrf}:{}),
    ...(body?{'Content-Type':'application/json'}:{}),
    ...extraHeaders
   },
   body:body===undefined?undefined:JSON.stringify(body)
  });

  for(const set of response.headers.getSetCookie()){
   if(set.startsWith('projectsight_session=')){
    sessionCookie=set.split(';')[0];
   }
  }

  const payload=await response.json();

  assert.equal(response.status,expected,JSON.stringify(payload));

  return payload;
 };

 api.getSessionCookie=()=>sessionCookie;

 return api;
}


before(async()=>{
 folder=await mkdtemp(join(tmpdir(),'projectsight-security-'));
const {app,close}=await makeApp({
 databaseUrl:safeTestDatabaseUrl(
 process.env.TEST_DATABASE_URL??''
),
 file:join(folder,'store.json'),
 secret:'0123456789abcdef0123456789abcdef',
 production:false,
 origin:'http://localhost:5173',
 resetMailWebhook:'',
 demoEnabled:true
});
 const server=await new Promise((resolve,reject)=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));listener.on('error',reject);});
 base='http://127.0.0.1:'+server.address().port;
 stop=async()=>{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await close();};
});
after(async()=>{await stop?.();if(folder)await rm(folder,{recursive:true,force:true});});


test('SEC-AUTH-001 logout replay and password reset invalidate server-side sessions',async()=>{
 const api=client();
 const secondClient=client();

 const email='security-'+randomUUID()+'@example.test';
 const password='valid-password-882';
 const newPassword='new-valid-password-882';

 // Register and verify the authenticated session.
 await api('POST','/auth/register',{
  name:'Security User',
  email,
  password
 },201);

 await api('GET','/auth/me');

 // Capture the original session before logout.
 const originalCookie=api.getSessionCookie();

 assert.ok(originalCookie);
 assert.notEqual(originalCookie,'projectsight_session=');

 // Confirm the captured cookie is valid before revocation.
 await api('GET','/auth/me',undefined,200,{
  Cookie:originalCookie
 });

 // Logout and verify normal access is rejected.
 await api('POST','/auth/logout',undefined);
 await api('GET','/auth/me',undefined,401);

 // Replay the original cookie after logout.
 await api('GET','/auth/me',undefined,401,{
  Cookie:originalCookie
 });

 // Create two independent authenticated sessions.
 await api('POST','/auth/login',{email,password});
 await secondClient('POST','/auth/login',{email,password});

 const firstSession=api.getSessionCookie();
 const secondSession=secondClient.getSessionCookie();

 assert.ok(firstSession);
 assert.ok(secondSession);
 assert.notEqual(firstSession,secondSession);

 await api('GET','/auth/me');
 await secondClient('GET','/auth/me');

 // Request a password reset.
 const forgot=await api('POST','/auth/forgot',{email});
 const resetToken=forgot.data?.resetToken;

 assert.ok(resetToken);

 // Reset the password.
 await api('POST','/auth/reset',{
  token:resetToken,
  password:newPassword
 });

 // Verify both original sessions are invalidated.
 await api('GET','/auth/me',undefined,401,{
  Cookie:firstSession
 });

 await secondClient('GET','/auth/me',undefined,401,{
  Cookie:secondSession
 });

 // Verify the previous password no longer works.
 await api('POST','/auth/login',{
  email,
  password
 },401);

 // Verify the new password works.
 await api('POST','/auth/login',{
  email,
  password:newPassword
 });

 await api('GET','/auth/me');
});


test('SEC-AUTH-002 missing CSRF and untrusted Origin are rejected independently',async()=>{
 const api=client();

 const withoutCsrf=await fetch(
  base+'/api/auth/register',
  {
   method:'POST',
   headers:{
    'Content-Type':'application/json'
   },
   body:JSON.stringify({
    name:'No CSRF',
    email:'csrf-'+randomUUID()+'@example.test',
    password:'valid-password-882'
   })
  }
 );

 assert.equal(withoutCsrf.status,403);

 await api('POST','/auth/register',{
  name:'Origin User',
  email:'origin-'+randomUUID()+'@example.test',
  password:'valid-password-882'
 },201);

 const rejected=await api(
  'POST',
  '/auth/logout',
  undefined,
  403,
  {
   Origin:'https://attacker.example.test'
  }
 );

 assert.match(rejected.message,/origin/i);

 // Rejected requests must not revoke the session.
 await api('GET','/auth/me');

 await api(
  'POST',
  '/auth/logout',
  undefined,
  403,
  {
   Origin:'http://localhost:5173',
   'Sec-Fetch-Site':'cross-site'
  }
 );

 await api('GET','/auth/me');

 // Trusted Origin with valid CSRF must succeed.
 await api(
  'POST',
  '/auth/logout',
  undefined,
  200,
  {
   Origin:'http://localhost:5173',
   'Sec-Fetch-Site':'same-origin'
  }
 );

 await api('GET','/auth/me',undefined,401);
});


test('SEC-AUTH-003 password byte boundaries and generic login failures',async()=>{
 const api=client();
 await api('POST','/auth/register',{name:'Boundary',email:'byte-'+randomUUID()+'@example.test',password:'x'.repeat(72)},201);
 await api('POST','/auth/login',{email:'unknown-'+randomUUID()+'@example.test',password:'wrong-password'},401);
 await api('POST','/auth/register',{name:'Too Long',email:'long-'+randomUUID()+'@example.test',password:'x'.repeat(73)},400);
});


test('SEC-AUTH-004 malformed and duplicate CSRF cookies are rejected safely',async()=>{
 const token='a'.repeat(64);

 for(const cookie of [
  'projectsight_csrf=%ZZ',
  'projectsight_csrf='+token+'; projectsight_csrf='+token,
  'projectsight_csrf=invalid'
 ]){
  const response=await fetch(base+'/api/auth/logout',{
   method:'POST',
   headers:{
    Cookie:cookie,
    'X-CSRF-Token':token
   }
  });

  assert.equal(response.status,403);
  assert.equal((await response.json()).success,false);
 }

 const malformedSession=await fetch(base+'/api/auth/me',{
  headers:{
   Cookie:'projectsight_session=%ZZ'
  }
 });

 assert.equal(malformedSession.status,401);
});

test('SEC-AUTH-005 repeated CSRF initialization preserves a valid token',async()=>{
 const first=await fetch(base+'/api/auth/csrf');

 assert.equal(first.status,200);

 const token=(await first.json()).data;
 const cookie=first.headers.getSetCookie()
  .find(value=>value.startsWith('projectsight_csrf='))
  ?.split(';')[0];

 assert.match(token,/^[a-f0-9]{64}$/);
 assert.ok(cookie);

 const second=await fetch(base+'/api/auth/csrf',{
  headers:{Cookie:cookie}
 });

 assert.equal(second.status,200);
 assert.equal((await second.json()).data,token);

 const third=await fetch(base+'/api/auth/csrf',{
  headers:{Cookie:'projectsight_csrf=%ZZ'}
 });

 assert.equal(third.status,200);

 const replacement=(await third.json()).data;

 assert.match(replacement,/^[a-f0-9]{64}$/);
 assert.notEqual(replacement,token);
});


test('SEC-AUTH-006 superseded password reset tokens cannot be reused',async()=>{
 const api=client();

 const email='superseded-'+randomUUID()+'@example.test';
 const password='original-password-882';
 const newPassword='replacement-password-882';

 await api('POST','/auth/register',{
  name:'Reset Security User',
  email,
  password
 },201);

 const first=await api('POST','/auth/forgot',{email});
 const second=await api('POST','/auth/forgot',{email});

 const firstToken=first.data?.resetToken;
 const secondToken=second.data?.resetToken;

 assert.match(firstToken,/^[a-f0-9]{64}$/);
 assert.match(secondToken,/^[a-f0-9]{64}$/);
 assert.notEqual(firstToken,secondToken);

 await api('POST','/auth/reset',{
  token:firstToken,
  password:newPassword
 },400);

 // Rejected token must not invalidate the session.
 await api('GET','/auth/me');

 await api('POST','/auth/reset',{
  token:secondToken,
  password:newPassword
 });

 await api('POST','/auth/reset',{
  token:secondToken,
  password:newPassword
 },400);

 await api('GET','/auth/me',undefined,401);

 await api('POST','/auth/login',{
  email,
  password:newPassword
 });
});

test('SEC-AUTH-007 concurrent reset requests consume a token only once',async()=>{
 const api=client();

 const email='concurrent-'+randomUUID()+'@example.test';
 const password='original-password-882';
 const newPassword='replacement-password-882';

 await api('POST','/auth/register',{
  name:'Concurrent Reset User',
  email,
  password
 },201);

 const forgot=await api('POST','/auth/forgot',{email});
 const token=forgot.data?.resetToken;

 assert.match(token,/^[a-f0-9]{64}$/);

 const csrfResponse=await fetch(base+'/api/auth/csrf');

 assert.equal(csrfResponse.status,200);

 const csrf=(await csrfResponse.json()).data;
 const cookie=csrfResponse.headers.getSetCookie()
  .find(value=>value.startsWith('projectsight_csrf='))
  ?.split(';')[0];

 assert.ok(cookie);

 function reset(){
  return fetch(base+'/api/auth/reset',{
   method:'POST',
   headers:{
    Cookie:cookie,
    'X-CSRF-Token':csrf,
    'Content-Type':'application/json'
   },
   body:JSON.stringify({
    token,
    password:newPassword
   })
  });
 }

 const responses=await Promise.all([
  reset(),
  reset()
 ]);

 assert.deepEqual(
  responses.map(response=>response.status).sort(),
  [200,400]
 );

 await Promise.all(
  responses.map(response=>response.json())
 );

 await api('GET','/auth/me',undefined,401);

 await api('POST','/auth/login',{
  email,
  password:newPassword
 });
});
