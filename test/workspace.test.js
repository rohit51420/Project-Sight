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

let base,stop,folder;
const address=randomUUID()+'@example.test';
let pass='demonstration-882';
function client(){
 let cookie='';
 return async(method,path,body,expected=200)=>{
  const response=await fetch(base+'/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body)});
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
 const {app,close}=await makeApp({databaseUrl:process.env.TEST_DATABASE_URL??'',file:join(folder,'store.json'),demoEnabled:true});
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
