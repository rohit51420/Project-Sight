import {Router} from 'express';
import rateLimit from 'express-rate-limit';
import {create,update,parents} from './repository.js';
import {schemas,fail} from './validation.js';
import {aiService} from './aiService.js';
import {upload,document,metadata,extract,limitUploads} from './documents.js';
import {active,days,defaultRates,totals,priorities} from '../shared/domain.js';

const find=(rows,id)=>rows.find(row=>row.id===id)??fail(404,'Record not found.');
const add=(db,name,body,parent,user)=>db.put(name,create(body,parent,user));
const log=(db,tender,user,message)=>add(db,'activity',{message},tender,user);
const list=(db,name,id)=>db.list(name,id);
const labels={boq_items:'BOQ item',compliance_requirements:'Compliance requirement',project_tasks:'Task',project_milestones:'Milestone'};
async function owned(db,type,id,user){
 if(!Object.hasOwn(parents,type))fail(404,'Resource not found.');
 if(parents[type]==='users')return find(await list(db,type,user),id);
 const row=find(await list(db,type),id);
 await owned(db,parents[type],row.parentId,user);
 return row;
}
async function tenderDetails(db,tender){
 const [documents,boq,requirements,assessments,quotes,projects,activity]=await Promise.all(
  ['tender_documents','boq_items','compliance_requirements','risk_assessments','quotations','projects','activity'].map(name=>list(db,name,tender.id)));
 const quote=quotes[0];
 const estimate=totals(boq,tender.rates??defaultRates);
 const context={tender,documents,requirements,estimate};
 const risks=aiService.analyzeTenderRisk(context);
 return {tender,documents:documents.map(metadata),boq,requirements,risks,assessment:assessments[0],estimate,
  decision:aiService.generateBidRecommendation({...context,risks,decision:tender.decision??{experience:50,complexity:50,financial:50}}),
  quote:quote?{...quote,items:await list(db,'quotation_items',quote.id)}:null,project:projects[0],activity:activity.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))};
}
const highest=risks=>risks.reduce((level,risk)=>priorities.indexOf(risk.severity)>priorities.indexOf(level)?risk.severity:level,'Low');
async function projectDetails(db,row){
 return {...row,tasks:await list(db,'project_tasks',row.id),milestones:await list(db,'project_milestones',row.id)};
}
async function overview(db,user){
 const tenders=await Promise.all((await list(db,'tenders',user.id)).map(row=>tenderDetails(db,row)));
 const projects=await Promise.all(tenders.filter(row=>row.project).map(row=>projectDetails(db,row.project)));
 const read=await list(db,'notifications',user.id);
 const alerts=[];
 function alert(id,title,description,priority,link,timestamp){
  alerts.push({id,title,description,priority,link,timestamp,read:read.some(row=>row.key===id)});
 }
 if(user.alerts){
  for(const {tender,requirements,quote,risks} of tenders.filter(row=>active(row.tender))){
   const url='/tenders/'+tender.id;
   const left=days(tender.deadline);
   if(['Draft','Under Review','Bid Preparation'].includes(tender.status)&&left>0&&left<=7)alert(tender.id+'-deadline-'+tender.deadline,'Tender deadline approaching',tender.title,left<=3?'High':'Medium',url,tender.updatedAt);
   for(const row of requirements){
    if(row.status==='Missing')alert(row.id+'-missing-'+row.updatedAt,'Missing compliance document',row.missingDocument||row.document||row.name,row.priority,url+'/compliance',row.updatedAt);
    if(row.expiry&&days(row.expiry)<=14&&row.status!=='Not Applicable')alert(row.id+'-expiry-'+row.expiry,'Requirement expiry',row.name,row.priority,url+'/compliance',row.updatedAt);
   }
   if(quote?.status==='Under Review')alert(quote.id+'-review-'+quote.updatedAt,'Quotation pending approval',quote.project,'Medium',url+'/quotation',quote.updatedAt);
   const level=highest(risks);
   if(['High','Critical'].includes(level))alert(tender.id+'-risk-'+level,'Elevated tender risk',tender.title,level,url+'/risk',tender.updatedAt);
  }
  for(const project of projects.filter(row=>row.status!=='Complete')){
   for(const row of project.tasks)if(row.status!=='Complete'&&days(row.due)<=0)alert(row.id+'-overdue-'+row.due,'Overdue project task',row.name,row.priority,'/projects/'+project.id,row.updatedAt);
   for(const row of project.milestones)if(row.status!=='Complete'&&days(row.due)>0&&days(row.due)<=14)alert(row.id+'-upcoming-'+row.due,'Project milestone approaching',row.name,'Medium','/projects/'+project.id,row.updatedAt);
  }
 }
 return {tenders:tenders.map(({tender,risks,requirements,quote})=>({...tender,risk:highest(risks),openCompliance:requirements.filter(r=>['Pending','Missing'].includes(r.status)).length,quoteStatus:quote?.status})),projects,notifications:alerts.sort((a,b)=>b.timestamp.localeCompare(a.timestamp)),activity:tenders.flatMap(({tender,activity})=>activity.map(row=>({...row,tender}))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,20)};
}
export function workspace(repo){
 const router=Router();
 const uploadLimit=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false,message:{success:false,message:'Too many upload attempts. Try again later.',errors:[]}});
 const extractionLimit=rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:true,legacyHeaders:false,message:{success:false,message:'Too many extraction attempts. Try again later.',errors:[]}});
 const handler=(write,fn,status=200)=>async(req,res)=>{
  const data=await repo[write?'write':'read'](db=>fn(db,req,req.user.id));
  res.status(status).json({success:true,data});
 };
 router.get('/workspace',handler(false,(db,req)=>overview(db,req.user)));
 router.get('/tenders',handler(false,async(db,req,user)=>(await overview(db,req.user)).tenders));
 router.post('/tenders',handler(true,async(db,req,user)=>{
  const data=schemas.tenders.parse(req.body);
  if((await list(db,'tenders',user)).some(row=>row.reference.toLowerCase()===data.reference.toLowerCase()))fail(409,'Tender reference already exists.');
  const row=await add(db,'tenders',data,user,user);
  await log(db,row.id,user,'Tender created');
  return row;
 },201));
 router.get('/tenders/:id',handler(false,async(db,req,user)=>tenderDetails(db,await owned(db,'tenders',req.params.id,user))));
 router.put('/tenders/:id',handler(true,async(db,req,user)=>{
  const row=await owned(db,'tenders',req.params.id,user),data=schemas.tenders.parse(req.body);
  if((await list(db,'tenders',user)).some(tender=>tender.id!==row.id&&tender.reference.toLowerCase()===data.reference.toLowerCase()))fail(409,'Tender reference already exists.');
  const saved=await db.put('tenders',update(row,data,user));
  await log(db,row.id,user,row.status===data.status?'Tender updated':'Tender moved to '+data.status);
  return saved;
 }));
 router.delete('/tenders/:id',handler(true,async(db,req,user)=>{
  const row=await owned(db,'tenders',req.params.id,user);
  if(row.status!=='Archived'){
   await db.put('tenders',update(row,{status:'Archived'},user));
   await log(db,row.id,user,'Tender archived');
  }
  return {id:row.id,status:'Archived'};
 }));
 for(const [type,resource] of [['boq_items','boq'],['compliance_requirements','compliance'],['project_tasks','tasks'],['project_milestones','milestones']]){
  const parent=parents[type], prefix=parent+'/:id/'+resource;
  const event=async(db,parentRow,user,verb)=>log(db,parent==='projects'?parentRow.parentId:parentRow.id,user,labels[type]+' '+verb);
  router.get('/'+prefix,handler(false,async(db,req,user)=>list(db,type,(await owned(db,parent,req.params.id,user)).id)));
  router.post('/'+prefix,handler(true,async(db,req,user)=>{
   const row=await owned(db,parent,req.params.id,user);
   const item=await add(db,type,schemas[type].parse(req.body),row.id,user);
   await event(db,row,user,'added');return item;
  },201));
  for(const verb of ['put','delete'])router[verb]('/'+prefix+'/:item',handler(true,async(db,req,user)=>{
   const row=await owned(db,parent,req.params.id,user),item=find(await list(db,type,row.id),req.params.item);
   if(verb==='delete'){await db.remove(type,item.id);await event(db,row,user,'removed');return null;}
   const saved=await db.put(type,update(item,schemas[type].parse(req.body),user));
   await event(db,row,user,'updated');return saved;
  }));
 }
 for(const name of ['rates','decision'])router.put('/tenders/:id/'+name,handler(true,async(db,req,user)=>{
  const row=await owned(db,'tenders',req.params.id,user);
  const saved=await db.put('tenders',update(row,{[name]:schemas[name].parse(req.body)},user));
  await log(db,row.id,user,name==='rates'?'Estimate allowances updated':'Bid review inputs updated');
  return saved;
 }));
 router.post('/tenders/:id/risks',handler(true,async(db,req,user)=>{
  const row=await owned(db,'tenders',req.params.id,user), details=await tenderDetails(db,row);
  const prior=details.assessment;
  const saved=prior?await db.put('risk_assessments',update(prior,{risks:details.risks,level:highest(details.risks)},user)):await add(db,'risk_assessments',{risks:details.risks,level:highest(details.risks)},row.id,user);
  await log(db,row.id,user,'Risk assessment saved');return saved;
 },201));
 router.put('/tenders/:id/quotation',handler(true,async(db,req,user)=>{
  const row=await owned(db,'tenders',req.params.id,user),{items,...data}=schemas.quotations.parse(req.body);
  const existing=(await list(db,'quotations',row.id))[0];
  const quote=existing?await db.put('quotations',update(existing,data,user)):await add(db,'quotations',data,row.id,user);
  for(const item of await list(db,'quotation_items',quote.id))await db.remove('quotation_items',item.id);
  for(const item of items)await add(db,'quotation_items',item,quote.id,user);
  await log(db,row.id,user,'Quotation saved · '+data.status);return quote;
 }));
 router.get('/projects',handler(false,async(db,req)=> (await overview(db,req.user)).projects));
 router.get('/projects/:id',handler(false,async(db,req,user)=>projectDetails(db,await owned(db,'projects',req.params.id,user))));
 router.post('/tenders/:id/project',handler(true,async(db,req,user)=>{
  const row=await owned(db,'tenders',req.params.id,user);
  if(row.status!=='Won')fail(409,'Change tender status to Won before creating a project.');
  if((await list(db,'projects',row.id)).length)fail(409,'A project already exists for this tender.');
  const saved=await add(db,'projects',schemas.projects.parse(req.body),row.id,user);
  await log(db,row.id,user,'Project created');return saved;
 },201));
 router.put('/projects/:id',handler(true,async(db,req,user)=>{
  const project=await owned(db,'projects',req.params.id,user);
  const saved=await db.put('projects',update(project,schemas.projects.parse(req.body),user));
  await log(db,project.parentId,user,'Project updated');return saved;
 }));
 router.get('/notifications',handler(false,async(db,req)=>(await overview(db,req.user)).notifications));
 router.put('/notifications',handler(true,async(db,req,user)=>{
  const {notifications}=await overview(db,req.user);
  if(typeof req.body.read!=='boolean')fail(400,'Set a valid read state.');
  const targets=req.body.id?[find(notifications,req.body.id)]:notifications;
  const current=await list(db,'notifications',user);
  for(const item of targets){
   const row=current.find(r=>r.key===item.id);
   if(row&&!req.body.read)await db.remove('notifications',row.id);
   if(!row&&req.body.read)await add(db,'notifications',{key:item.id,priority:item.priority,link:item.link},user,user);
  }
  return null;
 }));
 router.post('/tenders/:id/documents',uploadLimit,async(req,res,next)=>{
  await repo.read(db=>owned(db,'tenders',req.params.id,req.user.id));
  next();
 },limitUploads,upload.single('file'),handler(true,async(db,req,user)=>{
  const row=await owned(db,'tenders',req.params.id,user);
  if((await list(db,'tender_documents',row.id)).length>=20)fail(409,'This tender already holds 20 documents.');
  const doc=await add(db,'tender_documents',document(req.file),row.id,user);
  await log(db,row.id,user,'Document uploaded · '+doc.name);return metadata(doc);
 },201));
 router.get('/tenders/:id/documents/:doc/file',async(req,res)=>{
  const doc=await repo.read(async db=>{
   const row=await owned(db,'tenders',req.params.id,req.user.id);
   return find(await list(db,'tender_documents',row.id),req.params.doc);
  });
  res.attachment(doc.name).type(doc.type).send(Buffer.from(doc.content,'base64'));
 });
 router.post('/tenders/:id/documents/:doc/analyze',extractionLimit,async(req,res)=>{
 const user=req.user.id;

 const {previous,doc}=await repo.write(async db=>{
  const row=await owned(db,'tenders',req.params.id,user);

  const previous=find(
   await list(db,'tender_documents',row.id),
   req.params.doc
  );

  if(
   previous.status==='Processing'&&
   Date.now()-Date.parse(previous.updatedAt)<300000
  ){
   fail(409,'Analysis is already in progress.');
  }

  const doc=await db.put(
   'tender_documents',
   update(previous,{status:'Processing',error:null},user)
  );

  return {previous,doc};
 });

 let data;

 try{
  data={
   status:'Analyzed',
   analysis:aiService.analyzeTenderDocument(await extract(doc)),
   error:null
  };
 }catch(error){
  if([503,504].includes(error.status)){
   await repo.write(async db=>{
    const current=find(
     await list(db,'tender_documents',doc.parentId),
     doc.id
    );

    if(current.updatedAt!==doc.updatedAt){
     fail(409,'A newer analysis is available.');
    }

    await db.put(
     'tender_documents',
     update(current,{
      status:previous.status==='Processing'
       ?(previous.analysis?'Analyzed':'Uploaded')
       :previous.status,
      analysis:previous.analysis??null,
      error:previous.error??null
     },user)
    );
   });

   return res.status(error.status).json({
    success:false,
    message:'Document processing temporarily unavailable. Please retry.',
    errors:[]
   });
  }

  data={
   status:'Failed',
   analysis:null,
   error:'The file could not be parsed.'
  };
 }

 const saved=await repo.write(async db=>{
  const current=find(
   await list(db,'tender_documents',doc.parentId),
   doc.id
  );

  if(current.updatedAt!==doc.updatedAt){
   fail(409,'A newer analysis is available.');
  }

  const row=await db.put(
   'tender_documents',
   update(current,data,user)
  );

  await log(
   db,
   doc.parentId,
   user,
   'Document analysis '+(
    data.status==='Analyzed'?'completed':'failed'
   )+' · '+doc.name
  );

  return row;
 });

 res.json({success:true,data:metadata(saved)});
});
 return router;
}
