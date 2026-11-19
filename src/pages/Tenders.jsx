import React,{useState} from 'react';
import {ArrowLeft,Plus} from 'lucide-react';
import {useNavigate,useOutletContext,useParams,useSearchParams} from 'react-router-dom';
import {active,days,priorities,statuses} from '../../shared/domain.js';
import {fields} from '../../shared/forms.js';
import {request,useResource} from '../services.jsx';
import {Badge,Button,Heading,Load,Panel,RecordForm,SearchBox,Table} from '../ui.jsx';
import {tenderColumns} from './Dashboard.jsx';

export function TenderList(){
 const resource=useOutletContext(),[params,setParams]=useSearchParams();
 const [query,setQuery]=useState(''),[page,setPage]=useState(1);
 const set=(key,value)=>{const next=new URLSearchParams(params);if(value)next.set(key,value);else next.delete(key);setParams(next);setPage(1);};
 const clear=()=>{setParams({});setQuery('');setPage(1);};
 const select=(key,label,options)=><label className="filter"><span>{label}</span><select value={params.get(key)??''} onChange={e=>set(key,e.target.value)}><option value="">All</option>{options.map(([value,text])=><option value={value} key={value}>{text}</option>)}</select></label>;
 return <Load resource={resource}>{({tenders})=>{
  const filtered=tenders.filter(t=>{
   const deadline=days(t.deadline);
   const filters={status:t.status,location:t.location};
   if(![t.title,t.reference,t.authority].some(v=>v.toLowerCase().includes(query.trim().toLowerCase())))return false;
   if(Object.keys(filters).some(key=>params.has(key)&&filters[key]!==params.get(key)))return false;
   if(!params.has('status')&&t.status==='Archived')return false;
   if(params.has('risk')&&(params.get('risk')==='attention'?(!active(t)||!['High','Critical'].includes(t.risk)):t.risk!==params.get('risk')))return false;
   if(params.get('window')==='week'&&(!active(t)||t.status==='Submitted'||deadline<=0||deadline>7))return false;
   if(params.get('window')==='expired'&&deadline>0)return false;
   if(params.get('value')==='under'&&t.value>=5000000||params.get('value')==='over'&&t.value<5000000)return false;
   if(params.get('quotes')==='pending'&&(!active(t)||!['Draft','Under Review'].includes(t.quoteStatus)))return false;
   return params.get('compliance')!=='open'||active(t)&&t.openCompliance>0;
  }).sort((a,b)=>params.get('sort')==='value'?b.value-a.value:params.get('sort')==='created'?b.createdAt.localeCompare(a.createdAt):a.deadline.localeCompare(b.deadline));
  const pages=Math.max(1,Math.ceil(filtered.length/10)),current=Math.min(page,pages);
  return <><Heading title="Tenders" description="Manage opportunities, submission deadlines and bid status."><Button to="/tenders/new"><Plus size={17}/>New tender</Button></Heading>
   <Panel><div className="filters"><SearchBox value={query} onChange={q=>{setQuery(q);setPage(1);}} placeholder="Search title, reference or authority"/>
   {select('status','Status',statuses.map(s=>[s,s]))}{select('location','Location',[...new Set(tenders.map(t=>t.location))].sort().map(s=>[s,s]))}
   {select('window','Deadline',[['week','Due within 7 days'],['expired','Expired']])}{select('value','Value',[['under','Below ₹50 lakh'],['over','₹50 lakh and above']])}
   {select('risk','Risk',[...priorities.map(s=>[s,s]),['attention','High or critical']])}
   <label className="filter"><span>Sort by</span><select value={params.get('sort')??''} onChange={e=>set('sort',e.target.value)}><option value="">Deadline</option><option value="value">Tender value</option><option value="created">Newest created</option></select></label><Button variant="secondary" onClick={clear}>Clear</Button></div>
   {(params.has('quotes')||params.has('compliance'))&&<div className="panel-caption">Showing tenders with {params.has('quotes')?'pending quotations':'open compliance items'}</div>}
   <Table rows={filtered.slice((current-1)*10,current*10)} columns={[...tenderColumns.slice(0,4),['risk','Risk',t=><Badge>{t.risk}</Badge>],tenderColumns[4]]} empty="No tenders match your filters"/>
   <div className="pagination"><span>{filtered.length} {filtered.length===1?'tender':'tenders'}</span><div><Button variant="secondary" disabled={current<=1} onClick={()=>setPage(current-1)}>Previous</Button><span>{current} / {pages}</span><Button variant="secondary" disabled={current>=pages} onClick={()=>setPage(current+1)}>Next</Button></div></div></Panel></>;
 }}</Load>;
}
export function TenderForm(){
 const {id}=useParams(),navigate=useNavigate(),workspace=useOutletContext(),resource=useResource(id?'/tenders/'+id:null);
 const render=initial=><><Button to={id?'/tenders/'+id:'/tenders'} variant="link"><ArrowLeft size={16}/>Back to {id?'tender':'tenders'}</Button><Heading title={id?'Edit tender':'Create tender'} description="Record the opportunity and key submission information."/><Panel title="Tender details" className="compact-panel"><RecordForm key={id??'new'} fields={fields.tenders} initial={initial} onSave={data=>request(id?'put':'post','/tenders'+(id?'/'+id:''),data)} onCancel={saved=>{if(saved)workspace.reload();navigate(saved?'/tenders/'+saved.id:id?'/tenders/'+id:'/tenders');}} label={id?'Save changes':'Create tender'}/></Panel></>;
 return id?<Load resource={resource}>{data=>render(data.tender)}</Load>:render({location:'',type:'Government',status:'Draft'});
}
