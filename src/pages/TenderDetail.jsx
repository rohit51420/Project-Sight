import React,{useState} from 'react';
import {Archive,ArrowLeft,CalendarDays,Edit3,FolderPlus,MapPin} from 'lucide-react';
import {NavLink,useNavigate,useOutletContext,useParams} from 'react-router-dom';
import {date,defaultRates,money} from '../../shared/domain.js';
import {fields} from '../../shared/forms.js';
import {request,useResource} from '../services.jsx';
import {Badge,Button,Empty,Feedback,Heading,Load,Modal,Panel,RecordForm,useAction} from '../ui.jsx';
import Documents from './Documents.jsx';
import {Compliance,itemColumns,Register} from './Registers.jsx';
import {Decision,Estimate,Quotation,Risks,Totals} from './Commercial.jsx';

const tabs=[['','Overview'],['documents','Documents'],['requirements','Requirements'],['boq','BOQ'],['estimate','Cost estimate'],['compliance','Compliance'],['risk','Risk'],['decision','Bid / no-bid'],['quotation','Quotation'],['activity','Activity']];
function Overview({data,url,reload}){
 const {tender,project,estimate}=data,[create,setCreate]=useState(false),navigate=useNavigate();
 return <div className="dashboard-grid equal">
  <Panel title="Tender information"><div className="section-body"><div className="summary-grid">{Object.entries({'Reference':tender.reference,'Authority':tender.authority,'Department':tender.department,'Tender type':tender.type,'Location':tender.location,'Tender value':money(tender.value),'Submission deadline':date(tender.deadline),'Opening date':date(tender.openingDate),'Assigned to':tender.assignee}).map(([key,value])=><div key={key}><small>{key}</small><strong>{value||'—'}</strong></div>)}</div><h3>Scope of work</h3><p className="preserve">{tender.scope||'Scope has yet to be recorded.'}</p><h3>Notes</h3><p className="preserve">{tender.notes||'No notes added.'}</p>
  {project?<Button to={'/projects/'+project.id}>View awarded project</Button>:tender.status==='Won'&&<Button onClick={()=>setCreate(true)}><FolderPlus size={16}/>Create awarded project</Button>}</div></Panel>
  <Panel title="Cost snapshot"><div className="section-body"><Totals estimate={estimate}/><Button to={url+'/estimate'} variant="secondary">Open cost estimate</Button></div></Panel>
  {create&&<Modal title="Create awarded project" onClose={()=>setCreate(false)}><RecordForm fields={fields.projects} initial={{name:tender.title,client:tender.authority,manager:tender.assignee,budget:tender.value,estimated:estimate.total}} onSave={values=>request('post',url+'/project',values)} onCancel={saved=>{setCreate(false);if(saved){reload();navigate('/projects/'+saved.id);}}}/></Modal>}
 </div>;
}
function Detail({data,tab,url,reload}){
 const {tender}=data,[archive,setArchive]=useState(false),action=useAction();
 const navigate=useNavigate();
 const modules={
  '':()=> <Overview data={data} url={url} reload={reload}/>,
  documents:()=> <Documents data={data} url={url} reload={reload}/>,
  requirements:()=> <Compliance data={data} url={url} reload={reload}/>,
  compliance:()=> <Compliance data={data} url={url} reload={reload}/>,
  boq:()=> <Register title="Bill of quantities" singular="Item" type="boq_items" columns={itemColumns} rows={data.boq} tools duplicate url={url+'/boq'} reload={reload}/>,
  estimate:()=> <Estimate data={data} url={url} reload={reload}/>,
  risk:()=> <Risks data={data} url={url} reload={reload}/>,
  decision:()=> <Decision data={data} url={url} reload={reload}/>,
  quotation:()=> <Quotation data={data} url={url} reload={reload}/>,
  activity:()=> <Panel title="Tender activity"><div className="activity section-body">{data.activity.map(a=><article key={a.id}><span/><div><strong>{a.message}</strong><small>{new Date(a.createdAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</small></div></article>)}{!data.activity.length&&<Empty title="No activity recorded"/>}</div></Panel>
 };
 return <>
  <Button to="/tenders" variant="link"><ArrowLeft size={16}/>Back to tenders</Button>
  <Heading title={tender.title} description={tender.reference+' · '+tender.authority}><Button to={url+'/edit'} variant="secondary"><Edit3 size={16}/>Edit tender</Button>{tender.status!=='Archived'&&<Button variant="secondary" onClick={()=>setArchive(true)}><Archive size={16}/>Archive</Button>}</Heading>
  <div className="detail-meta"><Badge>{tender.status}</Badge>{tender.demo&&<span className="demo-label"><span/>Illustrative tender</span>}<span><MapPin size={16}/>{tender.location}</span><span><CalendarDays size={16}/>Due {date(tender.deadline)}</span><strong>{money(tender.value)}</strong></div>
  <nav className="tabs" aria-label="Tender sections">{tabs.map(([slug,label])=><NavLink end key={slug} to={url+(slug?'/'+slug:'')}>{label}</NavLink>)}</nav>
  <div key={tab}>{Object.hasOwn(modules,tab)?modules[tab]():<Empty title="Tender section not found"/>}</div>
  {archive&&<Modal title="Archive tender" onClose={()=>setArchive(false)}><p>Archive {tender.title}? You can find it using the Archived status filter.</p><Feedback action={action}/><div className="actions"><Button variant="secondary" onClick={()=>setArchive(false)}>Cancel</Button><Button variant="danger-btn" disabled={action.busy} onClick={async()=>{const result=await action.run(()=>request('delete',url));if(result.ok){reload();navigate('/tenders');}}}>Archive tender</Button></div></Modal>}
 </>;
}
export default function TenderDetail(){
 const {id,tab=''}=useParams(),workspace=useOutletContext(),url='/tenders/'+id,resource=useResource(url);
 const reload=()=>{resource.reload();workspace.reload();};
 return <Load resource={resource}>{data=><Detail key={id} data={data} tab={tab} url={url} reload={reload}/>}</Load>;
}
