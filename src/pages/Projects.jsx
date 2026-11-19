import React,{useState} from 'react';
import {ArrowLeft,ArrowUpRight,Bell,CheckCheck,Edit3} from 'lucide-react';
import {Link,useOutletContext,useParams,useSearchParams} from 'react-router-dom';
import {date,days,money} from '../../shared/domain.js';
import {fields} from '../../shared/forms.js';
import {request,useResource} from '../services.jsx';
import {Badge,Button,Empty,Feedback,Heading,Load,Modal,Panel,Progress,RecordForm,Table,useAction} from '../ui.jsx';
import {Register,milestoneColumns,taskColumns} from './Registers.jsx';

export function Projects(){
 const resource=useOutletContext(),[params,setParams]=useSearchParams();
 const status=params.get('status')??'';
 return <Load resource={resource}>{({projects})=><><Heading title="Projects" description="Track awarded work, project budgets and delivery milestones."/><Panel title="Project register" aside={<label className="filter"><span>Status</span><select value={status} onChange={e=>setParams(e.target.value?{status:e.target.value}:{})}><option value="">All</option>{['Planning','In Progress','On Hold','Complete'].map(s=><option key={s}>{s}</option>)}</select></label>}>
 <Table rows={projects.filter(p=>!status||p.status===status)} empty="No projects match this view" columns={[
  ['name','Project',p=><Link className="record-link" to={'/projects/'+p.id}><strong>{p.name}</strong><small>{p.client}</small></Link>],
  ['manager','Manager'],['status','Status',p=><Badge>{p.status}</Badge>],['budget','Budget',p=>money(p.budget)],['end','Target end',p=>date(p.end)],['progress','Progress',p=><Progress value={p.progress}/>],['open','',p=><Link className="row-arrow" to={'/projects/'+p.id} aria-label={'Open '+p.name}><ArrowUpRight size={16}/></Link>]
 ]}/></Panel></>}</Load>;
}
export function ProjectDetail(){
 const {id}=useParams(),url='/projects/'+id,resource=useResource(url),workspace=useOutletContext(),[edit,setEdit]=useState(false);
 const reload=()=>{resource.reload();workspace.reload();};
 return <Load resource={resource}>{p=>{
  const completed=p.tasks.filter(row=>row.status==='Complete').length;
  const overdue=p.tasks.filter(row=>row.status!=='Complete'&&days(row.due)<=0).length;
  const utilization=p.budget?100*p.actual/p.budget:0;
  const upcoming=p.milestones.filter(row=>row.status!=='Complete'&&days(row.due)>0).sort((a,b)=>a.due.localeCompare(b.due));
  return <div className="stack"><div><Button to="/projects" variant="link"><ArrowLeft size={16}/>Back to projects</Button><Heading title={p.name} description={p.client+' · '+p.manager}><Button variant="secondary" onClick={()=>setEdit(true)}><Edit3 size={16}/>Edit project</Button></Heading><div className="detail-meta"><Badge>{p.status}</Badge><span>{date(p.start)} – {date(p.end)}</span><Link className="text-link" to={'/tenders/'+p.parentId}>View awarded tender</Link></div></div>
  <div className="dashboard-grid equal"><Panel title="Delivery progress"><div className="section-body"><Progress value={p.progress}/><div className="summary-grid"><div><small>Completed tasks</small><strong>{completed} / {p.tasks.length}</strong></div><div><small>Overdue tasks</small><strong>{overdue}</strong></div><div><small>Next milestone</small><strong>{upcoming.length?upcoming[0].name+' · '+date(upcoming[0].due):'—'}</strong></div></div></div></Panel>
  <Panel title="Budget utilization"><div className="section-body"><Progress value={Math.min(100,utilization)} label="Budget utilization"/><div className="summary-grid"><div><small>Project budget</small><strong>{money(p.budget)}</strong></div><div><small>Estimated cost</small><strong>{money(p.estimated)}</strong></div><div><small>Actual cost</small><strong>{money(p.actual)}{p.budget?' · '+Math.round(utilization)+'%':''}</strong></div></div></div></Panel></div>
  <Register title="Project tasks" singular="Task" type="project_tasks" columns={taskColumns} rows={p.tasks} url={url+'/tasks'} reload={reload}/>
  <Register title="Project milestones" singular="Milestone" type="project_milestones" columns={milestoneColumns} rows={p.milestones} url={url+'/milestones'} reload={reload}/>
  {edit&&<Modal title="Edit project" onClose={()=>setEdit(false)}><RecordForm fields={fields.projects} initial={p} onSave={data=>request('put',url,data)} onCancel={saved=>{setEdit(false);if(saved)reload();}}/></Modal>}
  </div>;
 }}</Load>;
}
export function Notifications(){
 const resource=useOutletContext(),[only,setOnly]=useState(false),action=useAction();
 function mark(id,read){return action.run(async()=>{await request('put','/notifications',{id,read});resource.reload();},read?'Marked as read':'Marked as unread');}
 return <Load resource={resource}>{({notifications})=>{
  const unread=notifications.filter(n=>!n.read),rows=only?unread:notifications;
  return <><Heading title="Notifications" description="Review tender, compliance and project alerts."><Button variant="secondary" disabled={!unread.length||action.busy} onClick={()=>mark(undefined,true)}><CheckCheck size={16}/>Mark all as read</Button></Heading>
  <Panel title="Inbox" aside={<label className="check"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>Unread only ({unread.length})</label>}><Feedback action={action}/>{rows.length?<div className="notification-list">{rows.map(row=><article key={row.id} className={row.read?'':'unread'}><span className="tile teal"><Bell size={17}/></span><Link to={row.link}><strong>{row.title}</strong><small>{row.description}</small><small>{new Date(row.timestamp).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</small></Link><Badge>{row.priority}</Badge><Button variant="secondary" disabled={action.busy} onClick={()=>mark(row.id,!row.read)}>Mark {row.read?'unread':'read'}</Button></article>)}</div>:<Empty title="You’re all caught up"/>}</Panel></>;
 }}</Load>;
}
