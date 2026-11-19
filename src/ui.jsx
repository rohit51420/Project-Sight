import React,{useEffect,useRef,useState} from 'react';
import {AlertCircle,Check,FolderOpen,LoaderCircle,Search,X} from 'lucide-react';
import {Link} from 'react-router-dom';
import {issue} from './services.jsx';

export function Button({to,children,variant='primary',className='',...props}){
 const classes='button '+variant+' '+className;
 return to?<Link to={to} className={classes} {...props}>{children}</Link>:<button type="button" className={classes} {...props}>{children}</button>;
}
export function Badge({children}){
 const color={'Won':'green','Complete':'green','Analyzed':'green','Low':'green','Approved':'green','Accepted':'green','In Progress':'green','Under Review':'blue','Submitted':'blue','Processing':'blue','Bid Preparation':'amber','Pending':'amber','Medium':'amber','High':'red','Critical':'red','Missing':'red','Failed':'red','Lost':'red'}[children]??'neutral';
 return <span className={'badge '+color}><span/>{children}</span>;
}
export function Empty({title='No records yet',detail}){
 return <div className="empty"><FolderOpen size={26}/><strong>{title}</strong>{detail&&<span>{detail}</span>}</div>;
}
export function Load({resource,children}){
 if(resource.error)return <div className="empty" role="alert"><AlertCircle/><strong>{resource.error}</strong><Button variant="secondary" onClick={resource.reload}>Try again</Button></div>;
 if(!resource.data)return <div className="empty" role="status"><LoaderCircle className="spin"/>Loading workspace…</div>;
 return children(resource.data);
}
export function InputFields({fields,values,setValues}){
 return <div className="fields">{fields.map(([key,label,type])=>{
  const numeric=['number','percent','quantity'].includes(type);
  const value=values[key]??(Array.isArray(type)?type[0]:'');
  const change=e=>setValues({...values,[key]:numeric&&e.target.value!==''?Number(e.target.value):e.target.value});
  return <label key={key} className={type==='textarea'?'wide':''}><span>{label}</span>{Array.isArray(type)?<select value={value} onChange={change}>{type.map(option=><option key={option}>{option}</option>)}</select>:type==='textarea'?<textarea rows={3} maxLength={12000} value={value} onChange={change}/>:<input required={!['optional','optionalDate'].includes(type)} type={numeric?'number':['date','optionalDate'].includes(type)?'date':'text'} min={numeric?(type==='quantity'?0.01:0):undefined} max={numeric?(type==='percent'?100:type==='quantity'?1e6:1e9):undefined} step={numeric?.01:undefined} maxLength={key==='reference'?80:250} value={value} onChange={change}/>}</label>;
 })}</div>;
}
export function defaults(fields){return Object.fromEntries(fields.map(([key,,type])=>[key,Array.isArray(type)?type[0]:['number','percent','quantity'].includes(type)?(type==='quantity'?1:0):'']));}
export function useAction(){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[success,setSuccess]=useState('');
 async function run(fn,message='Saved successfully'){
  setBusy(true);setError('');setSuccess('');
  try{const result=await fn();setSuccess(message);return {ok:true,result};}catch(err){setError(issue(err));return {ok:false};}finally{setBusy(false);}
 }
 return {run,busy,error,success};
}
export function Feedback({action}){
 return action.error?<div className="message danger" role="alert">{action.error}</div>:action.success?<div className="message good" role="status"><Check size={16}/>{action.success}</div>:null;
}
export function RecordForm({fields,initial,onSave,onCancel,label='Save changes'}){
 const [values,setValues]=useState(()=>({...defaults(fields),...initial})),action=useAction();
 return <form onSubmit={async event=>{event.preventDefault();const {ok,result}=await action.run(()=>onSave(values));if(ok)onCancel?.(result);}}>
  <InputFields fields={fields} values={values} setValues={setValues}/><Feedback action={action}/>
  <div className="actions">{onCancel&&<Button variant="secondary" onClick={()=>onCancel()}>Cancel</Button>}<Button type="submit" disabled={action.busy}>{action.busy?'Saving…':label}</Button></div>
 </form>;
}
export function Modal({title,onClose,children}){
 const dialog=useRef(null);
 useEffect(()=>{dialog.current.showModal();},[]);
 return <dialog ref={dialog} onCancel={event=>{event.preventDefault();onClose();}} aria-label={title}><div className="modal-head"><h2>{title}</h2><Button variant="icon" aria-label="Close" onClick={onClose}><X size={20}/></Button></div><div className="modal-body">{children}</div></dialog>;
}
export function Table({columns,rows,empty='No records found'}){
 return rows.length?<div className="table-scroll"><table><thead><tr>{columns.map(([key,label])=><th key={key} scope="col">{label}</th>)}</tr></thead><tbody>{rows.map((row,index)=><tr key={row.id??index}>{columns.map(([key,,render])=><td key={key}>{render?render(row):row[key]===''?'—':row[key]??'—'}</td>)}</tr>)}</tbody></table></div>:<Empty title={empty}/>;
}
export function SearchBox({value,onChange,placeholder='Search…'}){
 return <label className="search"><Search size={17}/><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)}/></label>;
}
export function Progress({value,label='Progress'}){
 return <div className="progress"><progress aria-label={label} max="100" value={value}/><span>{Math.round(value)}%</span></div>;
}
export function Heading({title,description,children}){
 return <div className="heading"><div><h1>{title}</h1>{description&&<p>{description}</p>}</div>{children&&<div className="heading-actions">{children}</div>}</div>;
}
export function Panel({title,aside,children,className=''}){
 return <section className={'panel '+className}>{title&&<header className="panel-header"><h2>{title}</h2>{aside}</header>}{children}</section>;
}
