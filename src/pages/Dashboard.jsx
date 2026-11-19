import React from 'react';
import {Link,useOutletContext} from 'react-router-dom';
import {ArrowRight,ArrowUpRight,Bell,CalendarClock,CalendarDays,ClipboardCheck,FileText,FolderKanban,Plus,ShieldAlert} from 'lucide-react';
import {active,days,date,money} from '../../shared/domain.js';
import {Badge,Button,Empty,Heading,Load,Panel,Progress,Table} from '../ui.jsx';
const tone=['teal','amber','blue','red','violet','amber'];
export const tenderColumns=[
 ['title','Tender',row=><Link className="record-link" to={'/tenders/'+row.id}><strong>{row.title}</strong><small>{row.reference} · {row.authority}</small></Link>],
 ['value','Tender value',row=><span className="nowrap">{money(row.value)}</span>],
 ['deadline','Deadline',row=><span className={'nowrap '+(active(row)&&days(row.deadline)<=3?'urgent':'')}>{date(row.deadline)}</span>],
 ['status','Status',row=><Badge>{row.status}</Badge>],
 ['open','',row=><Link className="row-arrow" aria-label={'View '+row.title} to={'/tenders/'+row.id}><ArrowUpRight size={17}/></Link>]
];
export default function Dashboard(){
 const resource=useOutletContext();
 return <Load resource={resource}>{({tenders,projects,notifications,activity})=>{
  const open=tenders.filter(active);
  const closing=open.filter(t=>!['Submitted'].includes(t.status)&&days(t.deadline)>0&&days(t.deadline)<=7).sort((a,b)=>a.deadline.localeCompare(b.deadline));
  const inProgress=projects.filter(p=>p.status==='In Progress');
  const milestones=projects.flatMap(p=>p.milestones.filter(m=>m.status!=='Complete'&&days(m.due)>0).map(m=>({...m,project:p}))).sort((a,b)=>a.due.localeCompare(b.due));
  const stats=[
   ['Active tenders',open.length,FileText,'Across the tender pipeline','/tenders'],
   ['Closing this week',closing.length,CalendarClock,'Submission due within 7 days','/tenders?window=week'],
   ['Pending quotations',open.filter(t=>['Draft','Under Review'].includes(t.quoteStatus)).length,ClipboardCheck,'Draft or awaiting approval','/tenders?quotes=pending'],
   ['High-risk tenders',open.filter(t=>['High','Critical'].includes(t.risk)).length,ShieldAlert,'Require further review','/tenders?risk=attention'],
   ['Projects in progress',inProgress.length,FolderKanban,'Awarded work in delivery','/projects?status=In%20Progress'],
   ['Compliance pending',open.reduce((sum,t)=>sum+t.openCompliance,0),ClipboardCheck,'Open checklist items','/tenders?compliance=open']
  ];
  const ordered=[...open].sort((a,b)=>a.deadline.localeCompare(b.deadline));
  const distribution=['Draft','Under Review','Bid Preparation','Submitted','Won','Lost'].map(status=>[status,tenders.filter(t=>t.status===status).length]);
  const issueCount=notifications.filter(n=>!n.read).length;
  return <>
   <Heading title="Workspace overview" description="Track tender deadlines, bid readiness and active projects."><span className="today"><CalendarDays size={16}/>{date(new Date())}</span><Button to="/tenders/new"><Plus size={17}/>New tender</Button></Heading>
   <div className="stats">{stats.map(([title,num,Icon,caption,to],i)=><Link key={title} to={to} className="stat"><div className="stat-top"><div className={'tile '+tone[i]}><Icon size={18}/></div><ArrowUpRight className="stat-arrow" size={16}/></div><strong>{num}</strong><span>{title}</span><small>{caption}</small></Link>)}</div>
   <div className="dashboard-grid"><div className="dashboard-column">
    <Panel title="Tender pipeline" aside={<Link className="text-link" to="/tenders">View all tenders <ArrowRight size={15}/></Link>}>
     <div className="panel-caption">Active tenders ordered by submission deadline</div>
     <Table columns={tenderColumns} rows={ordered.slice(0,5)} empty="No active tenders"/>
    </Panel>
    <Panel title="Project progress" aside={<Link className="text-link" to="/projects">View projects <ArrowRight size={15}/></Link>}>
     {projects.length?<div className="progress-list">{projects.slice(0,4).map(p=><Link key={p.id} to={'/projects/'+p.id}><div><strong>{p.name}</strong><small>{p.client}</small></div><Progress value={p.progress} label={p.name}/></Link>)}</div>:<Empty title="No projects yet"/>}
    </Panel>
    <Panel title="Recent tender activity"><div className="feed">{activity.slice(0,5).map(a=><Link key={a.id} to={'/tenders/'+a.tender.id+'/activity'}><span className="tile teal"><FileText size={15}/></span><div><strong>{a.message}</strong><small>{a.tender.title}</small></div><small>{date(a.createdAt)}</small></Link>)}{!activity.length&&<Empty title="No tender activity yet"/>}</div></Panel>
   </div><div className="dashboard-column">
    <Panel title="Upcoming deadlines" aside={<CalendarDays size={17}/>}><div className="panel-caption">Tender submissions and project milestones</div><div className="deadlines">
     {[...closing.map(t=>({id:t.id,name:t.title,due:t.deadline,url:'/tenders/'+t.id,kind:'Tender submission'})),...milestones.map(m=>({...m,url:'/projects/'+m.project.id,kind:'Project milestone'}))].sort((a,b)=>a.due.localeCompare(b.due)).slice(0,5).map(row=><Link key={row.id} to={row.url}><div className="datebox"><strong>{row.due.slice(8)}</strong><span>{date(row.due).split(' ')[1]}</span></div><div><strong>{row.name}</strong><small>{row.kind}</small></div><ArrowUpRight size={15}/></Link>)}
     {!closing.length&&!milestones.length&&<Empty title="No upcoming deadlines"/>}
    </div></Panel>
    <Panel title="Tender status" aside={<span className="muted">{tenders.filter(t=>t.status!=='Archived').length} tenders</span>}><div className="distribution">{distribution.map(([status,count])=><div key={status}><span>{status}</span><progress max={Math.max(1,...distribution.map(r=>r[1]))} value={count} aria-label={status}/><strong>{count}</strong></div>)}</div></Panel>
    <Panel title="Notifications" aside={<Link className="text-link" to="/notifications"><Bell size={15}/>{issueCount} unread</Link>}><div className="feed">{notifications.slice(0,3).map(n=><Link key={n.id} to={n.link}><span className={'tile '+(n.priority==='High'?'red':'amber')}><Bell size={15}/></span><div><strong>{n.title}</strong><small>{n.description}</small></div></Link>)}{!notifications.length&&<Empty title="You’re all caught up"/>}</div></Panel>
   </div></div>
  </>;
 }}</Load>;
}
