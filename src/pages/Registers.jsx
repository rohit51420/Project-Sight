import React,{useState} from 'react';
import {Copy,Edit3,Plus,Trash2} from 'lucide-react';
import {categories,date,money,readiness,round} from '../../shared/domain.js';
import {fields} from '../../shared/forms.js';
import {request} from '../services.jsx';
import {Badge,Button,Feedback,Modal,Panel,Progress,RecordForm,SearchBox,Table,useAction} from '../ui.jsx';

export const itemColumns=[['name','Item',r=><div className="record-link"><strong>{r.name}</strong><small>{r.description}</small></div>],['category','Category'],['unit','Unit'],['quantity','Quantity'],['rate','Rate',r=>money(r.rate)],['amount','Amount',r=>money(round(r.rate*r.quantity))]];
export const complianceColumns=[['name','Requirement'],['category','Category'],['status','Status',r=><Badge>{r.status}</Badge>],['document','Required document'],['missingDocument','Missing document'],['priority','Priority',r=><Badge>{r.priority}</Badge>],['expiry','Expiry',r=>date(r.expiry)],['remarks','Remarks']];
export const taskColumns=[['name','Task'],['assignee','Assignee'],['start','Start',r=>date(r.start)],['due','Due',r=>date(r.due)],['status','Status',r=><Badge>{r.status}</Badge>],['priority','Priority',r=><Badge>{r.priority}</Badge>]];
export const milestoneColumns=[['name','Milestone'],['due','Date',r=>date(r.due)],['status','Status',r=><Badge>{r.status}</Badge>]];
export function Register({title,singular,type,columns,rows,url,reload,tools=false,duplicate=false,children}){
 const [editing,setEditing]=useState(null),[removing,setRemoving]=useState(null),[search,setSearch]=useState(''),[category,setCategory]=useState('');
 const action=useAction();
 const filtered=rows.filter(row=>(!category||row.category===category)&&[row.name,row.description,row.category].some(value=>value?.toLowerCase().includes(search.trim().toLowerCase())));
 const controls=['actions','',row=><div className="row-actions">
  <Button variant="icon" aria-label={'Edit '+row.name} onClick={()=>setEditing(row)}><Edit3 size={16}/></Button>
  {duplicate&&<Button variant="icon" aria-label={'Duplicate '+row.name} disabled={action.busy} onClick={()=>action.run(async()=>{await request('post',url,{...row,name:row.name.slice(0,243)+' (copy)'});reload();},'Item duplicated')}><Copy size={16}/></Button>}
  <Button variant="icon" aria-label={'Remove '+row.name} onClick={()=>setRemoving(row)}><Trash2 size={16}/></Button>
 </div>];
 return <Panel title={title} aside={<Button onClick={()=>setEditing({})}><Plus size={16}/>Add {singular.toLowerCase()}</Button>}>
  {children}
  {tools&&<div className="filters"><SearchBox value={search} onChange={setSearch} placeholder="Search BOQ items"/><label className="filter"><span>Category</span><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label></div>}
  <Feedback action={action}/><Table columns={[...columns,controls]} rows={filtered}/>
  {editing&&<Modal title={(editing.id?'Edit ':'Add ')+singular.toLowerCase()} onClose={()=>setEditing(null)}><RecordForm fields={fields[type]} initial={editing} onSave={data=>request(editing.id?'put':'post',url+(editing.id?'/'+editing.id:''),data)} onCancel={saved=>{setEditing(null);if(saved)reload();}}/></Modal>}
  {removing&&<Modal title={'Remove '+singular.toLowerCase()} onClose={()=>setRemoving(null)}><p>Remove {removing.name}?</p><Feedback action={action}/><div className="actions"><Button variant="secondary" onClick={()=>setRemoving(null)}>Cancel</Button><Button variant="danger-btn" disabled={action.busy} onClick={async()=>{const result=await action.run(()=>request('delete',url+'/'+removing.id),'Record removed');if(result.ok){setRemoving(null);reload();}}}>Remove</Button></div></Modal>}
 </Panel>;
}
export function Compliance({data,url,reload}){
 return <Register title="Compliance checklist" singular="Requirement" type="compliance_requirements" columns={complianceColumns} rows={data.requirements} url={url+'/compliance'} reload={reload}><div className="compliance-progress"><strong>Overall compliance</strong><Progress value={readiness(data.requirements)}/></div></Register>;
}
