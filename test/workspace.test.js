import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {makeApp} from '../server/index.js';
import {relativeDay} from '../server/seed.js';
import {defaultRates,money,totals} from '../shared/domain.js';
import {analyzeTenderDocument} from '../server/aiService.js';
import {safeTestDatabaseUrl} from './mysqlSafety.js';
let base,stop,folder;
const address=randomUUID()+'@example.test';
let pass='demonstration-882';
function client(){
 let cookie='',csrfCookie='',csrf='';
 return async(method,path,body,expected=200)=>{
  if(!['GET','HEAD','OPTIONS'].includes(method)&&!csrf){
   const csrfResponse=await fetch(base+'/api/auth/csrf',{headers:{...(cookie?{Cookie:cookie}:{})}});
   const csrfHeader=csrfResponse.headers.get('set-cookie');
   if(csrfHeader)csrfCookie=csrfHeader.split(';')[0];
   const csrfPayload=await csrfResponse.json();csrf=csrfPayload.data;
  }
  const response=await fetch(base+'/api'+path,{method,headers:{...(cookie||csrfCookie?{Cookie:[cookie,csrfCookie].filter(Boolean).join('; ')}:{}),...(csrf&&method!=='GET'?{'X-CSRF-Token':csrf}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body)});
  const header=response.headers.get('set-cookie');
  if(header)cookie=header.split(';')[0];
  const payload=await response.json();
  assert.equal(response.status,expected,JSON.stringify(payload));
  assert.equal(payload.success,expected<400);
  return payload.data;
 };
}
before(async()=>{
 folder=await mkdtemp(join(tmpdir(),'projectsight-'));
 const {app,close}=await makeApp({databaseUrl:safeTestDatabaseUrl(
 process.env.TEST_DATABASE_URL??''
),production:false,
resetMailWebhook:'',
origin:'http://localhost:5173',
secret:'synthetic-workspace-test-secret',file:join(folder,'store.json'),demoEnabled:true});
 const server=await new Promise((resolve,reject)=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));listener.on('error',reject);});
 base='http://127.0.0.1:'+server.address().port;
 stop=async()=>{await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));await close();};
});
after(async()=>{await stop?.();if(folder)await rm(folder,{recursive:true,force:true});});

test('authentication, validation, tender lifecycle and ownership isolation',async()=>{
 const first=client(),other=client();
 await first('GET','/workspace',undefined,401);
 await first('POST','/auth/register',{name:'Test contractor',email:address,password:pass},201);
 await first('POST','/auth/register',{name:'Test contractor',email:address,password:pass},409);
 await first('POST','/auth/logout');
 await first('POST','/auth/login',{email:address,password:'wrong'},401);
 await first('POST','/auth/login',{email:address,password:pass});
 await first('POST','/tenders',{title:'Incomplete'},400);
 await first('POST','/tenders',{title:'Invalid enum',reference:'BAD-001',authority:'Test authority',location:'Test location',value:-1,deadline:'2026-02-30',type:'Unknown',status:'Unknown'},400);
 const payload={title:'Fixture replacement',reference:'TEST-'+randomUUID(),authority:'Example Campus',location:'New Delhi',value:275000,deadline:relativeDay(5),openingDate:relativeDay(7),type:'Private',status:'Draft'};
 const tender=await first('POST','/tenders',payload,201);
 const url='/tenders/'+tender.id;
 await first('POST','/tenders',payload,409);
 assert.equal((await first('GET',url)).tender.title,payload.title);
 await other('POST','/auth/demo');
 await other('GET',url,undefined,404);
 await other('DELETE',url,undefined,404);
 await first('PUT',url,{...payload,title:'Lighting replacement',status:'Under Review'});
 assert.equal((await first('GET',url)).tender.title,'Lighting replacement');
 await first('DELETE',url);
 const detail=await first('GET',url);
 assert.equal(detail.tender.status,'Archived');
 assert.ok(detail.activity.some(row=>row.message==='Tender archived'));
});

test('uploads, calculations, compliance, bid review, quotation, project and alert workflows',async()=>{
 const api=client();
 await api('POST','/auth/demo');
 const workspace=await api('GET','/workspace');
 assert.equal(workspace.tenders.length,8);
 const tender=workspace.tenders.find(row=>row.reference.endsWith('018'));
 const url='/tenders/'+tender.id;
 const bad=new FormData();bad.append('file',new Blob(['fake pdf']),'fake.pdf');
 await api('POST',url+'/documents',bad,415);
 const file=new FormData();file.append('file',new Blob(['Tender title: Training fit-out\nAuthority: Example Works Cell\nSubmission deadline: 25 Nov 2026\nEstimated value: ₹1,00,000\nScope: Ceiling replacement\nGST registration certificate required.\nRetention is 5%.']),'notice.txt');
 const doc=await api('POST',url+'/documents',file,201);
 const analyzed=await api('POST',url+'/documents/'+doc.id+'/analyze');
 assert.equal(analyzed.status,'Analyzed');
 assert.equal(analyzed.analysis.summary.Title,'Training fit-out');
 assert.ok(analyzed.analysis.requirements['Contract conditions'].length);
 assert.equal('content' in analyzed,false);
 const item={name:'Conduit',category:'Electrical',unit:'m',quantity:20,rate:60};
 const before=await api('GET',url);
 const added=await api('POST',url+'/boq',item,201);
 await api('PUT',url+'/boq/'+added.id,{...item,quantity:30});
 const detail=await api('GET',url);
 assert.equal(detail.estimate.subtotal,before.estimate.subtotal+1800);
 await api('DELETE',url+'/boq/'+added.id);
 const requirement={name:'Award history',category:'Experience',status:'Missing',document:'Award letter',priority:'High'};
 const check=await api('POST',url+'/compliance',requirement,201);
 await api('PUT',url+'/compliance/'+check.id,{...requirement,status:'Complete'});
 assert.ok((await api('POST',url+'/risks',undefined,201)).risks.length);
 await api('PUT',url+'/decision',{experience:85,complexity:15,financial:90});
 assert.equal((await api('GET',url)).decision.factors.find(f=>f.name==='Previous experience').value,85);
 const quote={client:'Example client',project:'Example work',status:'Approved',terms:'Valid for 30 days',items:[item],rates:defaultRates};
 await api('PUT',url+'/quotation',quote);
 assert.equal((await api('GET',url)).quote.items.length,1);
 const project={name:tender.title,client:tender.authority,manager:'Aarav',start:relativeDay(),end:relativeDay(45),budget:500000,estimated:420000,actual:50000,progress:10,status:'In Progress'};
 await api('POST',url+'/project',project,409);
 await api('PUT',url,{...tender,status:'Won'});
 const saved=await api('POST',url+'/project',project,201);
 const projectUrl='/projects/'+saved.id;
 await api('POST',projectUrl+'/tasks',{name:'Check site levels',assignee:'Sana',start:relativeDay(-6),due:relativeDay(-1),status:'Pending',priority:'High'},201);
 await api('POST',projectUrl+'/milestones',{name:'Site handover',due:relativeDay(4),status:'Pending'},201);
 const tracked=await api('GET',projectUrl);
 assert.equal(tracked.tasks.length,1);
 assert.equal(tracked.milestones.length,1);
 const alert=(await api('GET','/notifications')).find(row=>row.title==='Overdue project task'&&row.description==='Check site levels');
 await api('PUT','/notifications',{id:alert.id,read:true});
 assert.ok((await api('GET','/notifications')).find(row=>row.id===alert.id).read);
});

test('local password reset invalidates existing sessions and tokens are single use',async()=>{
 const api=client(),reset=client();
 await api('POST','/auth/login',{email:address,password:pass});
 const {resetToken}=await reset('POST','/auth/forgot',{email:address});
 pass='new-demonstration-414';
 await reset('POST','/auth/reset',{token:resetToken,password:pass});
 await api('GET','/auth/me',undefined,401);
 await reset('POST','/auth/reset',{token:resetToken,password:pass},400);
 await api('POST','/auth/login',{email:address,password:pass});
});

test('INR formatting, estimate tax order and insufficient-text analysis',()=>{
 assert.match(money(4850000),/48,50,000/);
 assert.deepEqual(totals([{quantity:10,rate:100}]),{subtotal:1000,overhead:80,contingency:50,profit:113,tax:223.74,total:1466.74});
 assert.throws(()=>analyzeTenderDocument(''),/Insufficient/);
});


test('SEC-AUTHZ-001 cross-account and nested-resource isolation',async()=>{
 const owner=client();
 const attacker=client();

 await owner('POST','/auth/register',{
  name:'Authorization Owner',
  email:randomUUID()+'@example.test',
  password:'synthetic-owner-882'
 },201);

 await attacker('POST','/auth/register',{
  name:'Authorization Peer',
  email:randomUUID()+'@example.test',
  password:'synthetic-peer-882'
 },201);

 const tenderPayload={
  title:'Authorization fixture',
  reference:'AUTHZ-'+randomUUID(),
  authority:'Synthetic authority',
  location:'New Delhi',
  value:275000,
  deadline:relativeDay(5),
  openingDate:relativeDay(7),
  type:'Private',
  status:'Draft'
 };

 const tender=await owner(
  'POST','/tenders',tenderPayload,201
 );

 const sibling=await owner('POST','/tenders',{
  ...tenderPayload,
  reference:'AUTHZ-'+randomUUID()
 },201);

 const peer=await attacker('POST','/tenders',{
  ...tenderPayload,
  reference:'AUTHZ-'+randomUUID()
 },201);

 const url='/tenders/'+tender.id;
 const siblingUrl='/tenders/'+sibling.id;
 const peerUrl='/tenders/'+peer.id;

 const item={
  name:'Synthetic BOQ item',
  category:'Electrical',
  unit:'m',
  quantity:20,
  rate:60
 };

 const requirement={
  name:'Synthetic compliance requirement',
  category:'Experience',
  status:'Missing',
  document:'Award letter',
  priority:'High'
 };

 const quote={
  client:'Synthetic client',
  project:'Synthetic work',
  status:'Approved',
  terms:'Valid for 30 days',
  items:[item],
  rates:defaultRates
 };

 const project={
  name:'Synthetic project',
  client:'Synthetic client',
  manager:'Synthetic manager',
  start:relativeDay(),
  end:relativeDay(45),
  budget:500000,
  estimated:420000,
  actual:50000,
  progress:10,
  status:'In Progress'
 };

 const task={
  name:'Synthetic task',
  assignee:'Synthetic assignee',
  start:relativeDay(-6),
  due:relativeDay(-1),
  status:'Pending',
  priority:'High'
 };

 const milestone={
  name:'Synthetic milestone',
  due:relativeDay(4),
  status:'Pending'
 };

 function uploadFixture(){
  const form=new FormData();

  form.append('file',new Blob([
   'Tender title: Synthetic authorization fixture\n'+
   'Authority: Example Works Cell\n'+
   'Scope: Electrical replacement\n'+
   'GST registration certificate required.'
  ]),'authorization.txt');

  return form;
 }

 const doc=await owner(
  'POST',url+'/documents',uploadFixture(),201
 );

 const boq=await owner(
  'POST',url+'/boq',item,201
 );

 const compliance=await owner(
  'POST',url+'/compliance',requirement,201
 );

 await owner('PUT',url+'/quotation',quote);

 // Cross-account tender access.
 await attacker('GET',url,undefined,404);
 await attacker('PUT',url,tenderPayload,404);
 await attacker('DELETE',url,undefined,404);

 // Document ownership and parent mismatch.
 await attacker(
  'POST',url+'/documents',uploadFixture(),404
 );

 for(const [api,parent] of [
  [attacker,url],
  [attacker,peerUrl],
  [owner,siblingUrl]
 ]){
  await api(
   'GET',parent+'/documents/'+doc.id+'/file',
   undefined,404
  );

  await api(
   'POST',parent+'/documents/'+doc.id+'/analyze',
   undefined,404
  );
 }

 // BOQ and compliance isolation.
 for(const [resource,record,payload] of [
  ['boq',boq,item],
  ['compliance',compliance,requirement]
 ]){
  await attacker(
   'GET',url+'/'+resource,undefined,404
  );

  await attacker(
   'POST',url+'/'+resource,payload,404
  );

  for(const [api,parent] of [
   [attacker,url],
   [attacker,peerUrl],
   [owner,siblingUrl]
  ]){
   const path=parent+'/'+resource+'/'+record.id;

   await api('PUT',path,payload,404);
   await api('DELETE',path,undefined,404);
  }
 }

 // Other tender mutations.
 await attacker('PUT',url+'/quotation',quote,404);

 await attacker(
  'PUT',url+'/rates',defaultRates,404
 );

 await attacker('PUT',url+'/decision',{
  experience:85,
  complexity:15,
  financial:90
 },404);

 await attacker('POST',url+'/risks',undefined,404);

 // Verify rejected operations preserved owner data.
 const preserved=await owner('GET',url);

 assert.equal(preserved.tender.status,'Draft');
 assert.equal(preserved.documents.length,1);
 assert.equal(preserved.documents[0].id,doc.id);
 assert.equal(preserved.documents[0].status,doc.status);
 assert.equal(preserved.boq.length,1);
 assert.equal(preserved.boq[0].quantity,item.quantity);
 assert.equal(preserved.requirements.length,1);
 assert.equal(preserved.requirements[0].status,'Missing');
 assert.equal(preserved.quote.items.length,1);
 assert.equal(preserved.quote.status,'Approved');

 // Positive control: owner can analyze the document.
 const analyzed=await owner(
  'POST',url+'/documents/'+doc.id+'/analyze'
 );

 assert.equal(analyzed.status,'Analyzed');
 assert.equal('content' in analyzed,false);

 // Create two projects owned by the same account.
 await owner('PUT',url,{
  ...tenderPayload,status:'Won'
 });

 await owner('PUT',siblingUrl,{
  ...tenderPayload,
  reference:sibling.reference,
  status:'Won'
 });

 await attacker('POST',url+'/project',project,404);

 const savedProject=await owner(
  'POST',url+'/project',project,201
 );

 const siblingProject=await owner(
  'POST',siblingUrl+'/project',project,201
 );

 const projectUrl='/projects/'+savedProject.id;
 const siblingProjectUrl='/projects/'+siblingProject.id;

 const savedTask=await owner(
  'POST',projectUrl+'/tasks',task,201
 );

 const savedMilestone=await owner(
  'POST',projectUrl+'/milestones',milestone,201
 );

 await attacker('GET',projectUrl,undefined,404);
 await attacker('PUT',projectUrl,project,404);

 // Project child-resource isolation.
 for(const [resource,record,payload] of [
  ['tasks',savedTask,task],
  ['milestones',savedMilestone,milestone]
 ]){
  await attacker(
   'GET',projectUrl+'/'+resource,undefined,404
  );

  await attacker(
   'POST',projectUrl+'/'+resource,payload,404
  );

  for(const [api,parent] of [
   [attacker,projectUrl],
   [owner,siblingProjectUrl]
  ]){
   const path=parent+'/'+resource+'/'+record.id;

   await api('PUT',path,payload,404);
   await api('DELETE',path,undefined,404);
  }
 }

 const tracked=await owner('GET',projectUrl);

 assert.equal(tracked.tasks.length,1);
 assert.equal(tracked.tasks[0].id,savedTask.id);
 assert.equal(tracked.milestones.length,1);
 assert.equal(tracked.milestones[0].id,savedMilestone.id);

 // Notification ownership.
 const notifications=await owner('GET','/notifications');

 const alert=notifications.find(row=>
  row.title==='Overdue project task'&&
  row.description===task.name
 );

 assert.ok(alert);

 await attacker('PUT','/notifications',{
  id:alert.id,
  read:true
 },404);

 assert.equal(
  (await owner('GET','/notifications'))
   .find(row=>row.id===alert.id).read,
  false
 );

 // Aggregate workspace isolation.
 const ownerWorkspace=await owner('GET','/workspace');
 const peerWorkspace=await attacker('GET','/workspace');

 assert.deepEqual(
  ownerWorkspace.tenders.map(row=>row.id).sort(),
  [tender.id,sibling.id].sort()
 );

 assert.deepEqual(
  peerWorkspace.tenders.map(row=>row.id),
  [peer.id]
 );

 assert.equal(peerWorkspace.projects.length,0);

 assert.ok(
  peerWorkspace.notifications.every(
   row=>row.id!==alert.id
  )
 );

 assert.ok(
  peerWorkspace.activity.every(
   row=>row.tender.id===peer.id
  )
 );

 assert.deepEqual(
  (await attacker('GET','/tenders')).map(row=>row.id),
  [peer.id]
 );

 assert.deepEqual(
  await attacker('GET','/projects'),
  []
 );
});