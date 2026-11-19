import React,{useState} from 'react';
import {Download,FileText,Upload} from 'lucide-react';
import {date} from '../../shared/domain.js';
import {request} from '../services.jsx';
import {Badge,Button,Empty,Feedback,Panel,Table,useAction} from '../ui.jsx';
export default function Documents({data,url,reload}){
 const [selected,setSelected]=useState(null),[file,setFile]=useState(null),[key,setKey]=useState(0);
 const action=useAction();
 const doc=data.documents.find(row=>row.id===selected)??data.documents[0];
 return <div className="stack">
  <Panel title="Tender documents">
   <form className="upload" onSubmit={async e=>{e.preventDefault();if(!file)return;const body=new FormData();body.append('file',file);const result=await action.run(()=>request('post',url+'/documents',body),'Document uploaded');if(result.ok){setSelected(result.result.id);setFile(null);setKey(key+1);reload();}}}>
    <Upload size={21}/><div><label htmlFor="tender-file"><strong>Upload a tender document</strong></label><small>PDF, DOC, DOCX or TXT · Up to 8 MB</small><input key={key} id="tender-file" type="file" required accept=".pdf,.doc,.docx,.txt" onChange={e=>setFile(e.target.files[0])}/></div><Button type="submit" disabled={!file||file.size>8388608||action.busy}>Upload</Button>
   </form>
   {file?.size>8388608&&<div className="message danger">Select a document smaller than 8 MB.</div>}
   <Feedback action={action}/>
   <Table rows={data.documents} columns={[
    ['name','Document',row=><button type="button" className="text-link" onClick={()=>setSelected(row.id)}><FileText size={17}/>{row.name}</button>],
    ['size','Size',row=>Math.ceil(row.size/1024)+' KB'],['createdAt','Uploaded',row=>date(row.createdAt)],['status','Status',row=><Badge>{row.status}</Badge>],
    ['download','',row=><a className="row-arrow" aria-label={'Download '+row.name} href={'/api'+url+'/documents/'+row.id+'/file'}><Download size={16}/></a>]
   ]} empty="No tender documents uploaded"/>
  </Panel>
  {doc&&<Panel title="AI-assisted document analysis" aside={<Button disabled={action.busy} onClick={async()=>{await action.run(async()=>{const result=await request('post',url+'/documents/'+doc.id+'/analyze');reload();if(result.status==='Failed')throw {response:{data:{message:result.error}}};},'Analysis completed');}}>{action.busy?'Working…':doc.analysis?'Run again':'Analyze document'}</Button>}>
   <div className="section-body"><p className="muted">{doc.name} · Prototype analysis</p>
    {doc.error&&<p role="alert" className="message danger">{doc.error}</p>}
    {doc.analysis?<><p className="message">{doc.analysis.note}</p><h3>Tender summary</h3><div className="summary-grid">{Object.entries(doc.analysis.summary).map(([label,value])=><div key={label}><small>{label}</small><strong>{value||'No match found'}</strong></div>)}</div>
    <h3>Extracted requirements</h3><div className="extraction">{Object.entries(doc.analysis.requirements).map(([label,lines])=><details key={label} open={lines.length>0}><summary>{label} · {lines.length}</summary>{lines.length?<ul>{lines.map((line,index)=><li key={index}>{line}</li>)}</ul>:<p>No matching clauses found.</p>}</details>)}</div><details><summary>Extracted document text</summary><pre className="excerpt">{doc.analysis.excerpt}</pre></details></>:<Empty title="Analysis is ready to run" detail="Extract a summary, requirements and contractual clauses from searchable text."/>}
   </div>
  </Panel>}
 </div>;
}
