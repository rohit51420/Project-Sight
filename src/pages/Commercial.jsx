import React,{useState} from 'react';
import {CheckCircle2,Plus,Printer,Trash2} from 'lucide-react';
import {defaultRates,money,totals} from '../../shared/domain.js';
import {fields} from '../../shared/forms.js';
import {request,useSession} from '../services.jsx';
import {Badge,Button,defaults,Empty,Feedback,InputFields,Modal,Panel,Progress,RecordForm,Table,useAction} from '../ui.jsx';
import {itemColumns} from './Registers.jsx';

export function Totals({estimate}){
 const labels={subtotal:'BOQ subtotal',overhead:'Overhead',contingency:'Contingency',profit:'Profit allowance',tax:'Tax',total:'Final amount'};
 return <dl className="totals">{Object.entries(labels).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{money(estimate[key])}</dd></div>)}</dl>;
}
export function Estimate({data,url,reload}){
 const [rates,setRates]=useState(data.tender.rates??defaultRates),action=useAction();
 const breakdown=Object.entries(data.boq.reduce((result,row)=>({...result,[row.category]:(result[row.category]??0)+row.quantity*row.rate}),{}));
 return <div className="dashboard-grid equal"><div className="stack">
  <Panel title="Direct costs by BOQ category"><Table rows={breakdown.map(([name,cost])=>({id:name,name,cost}))} columns={ [['name','Category'],['cost','Amount',r=>money(r.cost)]] } empty="Add BOQ items to calculate direct costs"/></Panel>
  <Panel title="Edit direct costs"><div className="section-body"><p>Update material, labour and equipment quantities and rates in the bill of quantities.</p><Button to={url+'/boq'} variant="secondary">Open BOQ</Button></div></Panel>
 </div><Panel title="Estimate allowances"><form className="section-body" onSubmit={e=>{e.preventDefault();action.run(async()=>{await request('put',url+'/rates',rates);reload();});}}><InputFields fields={fields.rates} values={rates} setValues={setRates}/><Totals estimate={totals(data.boq,rates)}/><Feedback action={action}/><div className="actions"><Button type="submit" disabled={action.busy}>Save estimate</Button></div></form></Panel></div>;
}
export function Risks({data,url,reload}){
 const action=useAction();
 return <Panel title="Prototype risk analysis" aside={<Button disabled={action.busy} onClick={()=>action.run(async()=>{await request('post',url+'/risks');reload();},'Assessment saved')}>Save assessment</Button>}>
 <div className="section-body"><p className="muted">Review the current flags against tender documents and team capacity before taking action.</p>{data.assessment&&<small className="muted">Last saved {new Date(data.assessment.updatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} · {data.assessment.level} risk</small>}<Feedback action={action}/>
 {data.risks.length?<div className="risk-list">{data.risks.map(row=><article key={row.name}><div><h3>{row.name}</h3><Badge>{row.severity}</Badge></div><p>{row.explanation}</p><small><strong>Suggested action</strong> · {row.action}</small></article>)}</div>:<Empty title="No risk flags currently detected"/>}
 {data.assessment&&<details className="saved-risks"><summary>Last saved assessment · {data.assessment.risks.length} flags</summary><ul>{data.assessment.risks.map(row=><li key={row.name}>{row.severity} · {row.name} — {row.explanation}</li>)}</ul></details>}</div></Panel>;
}
export function Decision({data,url,reload}){
 const [edit,setEdit]=useState(false),{decision}=data;
 return <div className="dashboard-grid equal"><Panel title="Bid / no-bid recommendation" aside={<Button variant="secondary" onClick={()=>setEdit(true)}>Edit review inputs</Button>}><div className="section-body"><span className="muted">Advisory assessment</span><div className="score">{decision.score}<small> / 100</small></div><h3>{decision.recommendation}</h3><p>Review eligibility, margins and unresolved risks before making a bid decision.</p><h3>Positive factors</h3><p>{decision.factors.filter(f=>f.value>=70).map(f=>f.name).join(' · ')||'No factor reached 70%'}</p><h3>Concerns</h3><p>{decision.factors.filter(f=>f.value<50).map(f=>f.name).join(' · ')||'No factor below 50%'}</p></div></Panel><Panel title="Scoring breakdown"><div className="section-body factors">{decision.factors.map(f=><div key={f.name}><span>{f.name} <small>({f.weight}% weight)</small></span><Progress value={f.value} label={f.name}/></div>)}</div></Panel>
 {edit&&<Modal title="Edit bid review inputs" onClose={()=>setEdit(false)}><RecordForm initial={data.tender.decision??{experience:50,complexity:50,financial:50}} fields={fields.decision} onSave={values=>request('put',url+'/decision',values)} onCancel={saved=>{setEdit(false);if(saved)reload();}}/></Modal>}</div>;
}
export function Quotation({data,url,reload}){
 const {user}=useSession();
 const [quote,setQuote]=useState(()=>data.quote??{client:data.tender.authority,project:data.tender.title,status:'Draft',terms:'',rates:data.tender.rates??defaultRates,items:data.boq});
 const [preview,setPreview]=useState(false),action=useAction();
 const setItem=(index,row)=>setQuote({...quote,items:quote.items.map((item,i)=>i===index?row:item)});
 const estimate=totals(quote.items,quote.rates);
 return <><form className="stack quotation-form" onSubmit={e=>{e.preventDefault();action.run(async()=>{await request('put',url+'/quotation',quote);reload();},'Quotation saved');}}>
  <Panel title="Quotation details" aside={<Button variant="secondary" onClick={()=>setPreview(true)}>Preview quotation</Button>}><div className="section-body"><InputFields fields={fields.quotations} values={quote} setValues={setQuote}/></div></Panel>
  <Panel title="Quotation items" aside={<div className="heading-actions">{!quote.items.length&&data.boq.length>0&&<Button variant="secondary" onClick={()=>setQuote({...quote,items:data.boq})}>Import BOQ</Button>}<Button variant="secondary" onClick={()=>setQuote({...quote,items:[...quote.items,{...defaults(fields.boq_items),unit:'each',id:crypto.randomUUID()}]})}><Plus size={16}/>Add item</Button></div>}>
   <div className="section-body">{quote.items.map((item,index)=><fieldset key={item.id??index} className="quote-item"><legend>Item {index+1} · {money(item.quantity*item.rate)}</legend><InputFields fields={fields.boq_items} values={item} setValues={row=>setItem(index,row)}/><Button variant="secondary" onClick={()=>setQuote({...quote,items:quote.items.filter((_,i)=>i!==index)})}><Trash2 size={15}/>Remove item</Button></fieldset>)}{!quote.items.length&&<Empty title="Add an item to prepare a quotation"/>}</div>
  </Panel>
  <Panel title="Commercial terms"><div className="section-body"><InputFields fields={fields.rates} values={quote.rates} setValues={rates=>setQuote({...quote,rates})}/><Totals estimate={estimate}/><Feedback action={action}/><div className="actions"><Button type="submit" disabled={action.busy||!quote.items.length}><CheckCircle2 size={17}/>Save quotation</Button></div></div></Panel>
 </form>
 {preview&&<Modal title="Quotation preview" onClose={()=>setPreview(false)}><div className="print-quotation"><div className="preview-title"><div><h2>{user.organization||user.name}</h2><p>Quotation · {data.tender.reference}</p></div><Badge>{quote.status}</Badge></div><h3>{quote.project}</h3><p>Prepared for {quote.client}</p><Table columns={itemColumns} rows={quote.items}/><Totals estimate={estimate}/><h3>Terms and conditions</h3><p className="preserve">{quote.terms||'—'}</p></div><div className="actions no-print"><Button onClick={()=>window.print()}><Printer size={16}/>Print quotation</Button></div></Modal>}</>;
}
