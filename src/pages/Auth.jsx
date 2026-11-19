import React,{useState} from 'react';
import {ArrowRight,Building2,FileText,FolderKanban,ShieldCheck} from 'lucide-react';
import {Link, Navigate,useNavigate,useSearchParams} from 'react-router-dom';
import {Brand} from '../App.jsx';
import {request,useSession} from '../services.jsx';
import {Button,Feedback,Heading,Panel,useAction} from '../ui.jsx';
const titles={login:'Sign in to ProjectSight',register:'Create an account',forgot:'Reset your password',reset:'Set a new password'};
export function Auth({mode}){
 const {user,setUser}=useSession(),action=useAction(),demo=useAction(),navigate=useNavigate();
 const [query]=useSearchParams();
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[token,setToken]=useState('');
 if(user)return <Navigate to="/" replace/>;
 const recover=mode==='forgot',reset=mode==='reset',register=mode==='register';
 async function submit(e){
  e.preventDefault();
  const result=await action.run(()=>request('post','/auth/'+mode,reset?{password,token:query.get('token')}:recover?{email}:{name,email,password}),recover?'If the account exists, a reset link has been generated.':reset?'Password updated. Sign in with your new password.':'Signed in');
  if(!result.ok)return;
  if(recover)setToken(result.result?.resetToken??'');
  else if(reset)navigate('/login');
  else setUser(result.result);
 }
 return <div className="auth"><div className="auth-side"><Brand/><div className="auth-intro"><div className="blueprint"><Building2 size={112} strokeWidth={.75}/></div><h1>Tender & contract<br/>intelligence.</h1><p>Manage tender documents, build estimates and track awarded projects in one workspace.</p><div className="auth-features"><span><FileText size={17}/>Tender management</span><span><ShieldCheck size={17}/>Compliance review</span><span><FolderKanban size={17}/>Project delivery</span></div></div><small>Shahzad Khan Govt. Contractor & Interior Decorator</small></div>
 <main className="auth-main"><div className="auth-card"><h2>{titles[mode]}</h2><p>{mode==='login'?'Enter your credentials to open your workspace.':register?'Set up your contractor workspace.':recover?'Enter the email address on your account.':'Choose a password with at least eight characters.'}</p>
 <form key={mode} onSubmit={submit}>
 {register&&<label>Full name<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required maxLength={250}/></label>}
 {!reset&&<label>Email address<input autoComplete="email" type="email" placeholder="you@company.in" value={email} onChange={e=>setEmail(e.target.value)} required/></label>}
 {!recover&&<label>Password<input autoComplete={mode==='login'?'current-password':'new-password'} type="password" required minLength={mode==='login'?1:8} maxLength={72} value={password} onChange={e=>setPassword(e.target.value)}/></label>}
 {mode==='login'&&<Link className="forgot" to="/forgot">Forgot password?</Link>}
 <Feedback action={action}/>{token&&recover&&<Link to={'/reset?token='+token}>Open local development reset link</Link>}
 <Button className="block" type="submit" disabled={action.busy}>{action.busy?'Please wait…':mode==='login'?'Sign in':register?'Create account':recover?'Request reset link':'Update password'}<ArrowRight size={16}/></Button>
 </form>
 {mode==='login'?<><div className="divider"/><Button className="block" variant="secondary" disabled={demo.busy} onClick={async()=>{const result=await demo.run(()=>request('post','/auth/demo'));if(result.ok)setUser(result.result);}}>{demo.busy?'Opening demo…':'Explore demo workspace'}</Button><Feedback action={demo}/><p className="auth-bottom">New to ProjectSight? <Link to="/register">Create an account</Link></p></>:<p className="auth-bottom"><Link to="/login">Back to sign in</Link></p>}
 </div></main></div>;
}
export function Account({settings=false}){
 const {user,setUser}=useSession(),[form,setForm]=useState(user),action=useAction();
 const set=(key,value)=>setForm({...form,[key]:value});
 return <><Heading title={settings?'Workspace settings':'Your profile'} description={settings?'Manage your workspace and notification preferences.':'Update your name and organization.'}/><Panel title={settings?'Preferences':'Account details'} className="compact-panel"><form onSubmit={e=>{e.preventDefault();action.run(async()=>setUser(await request('put','/auth/me',{name:form.name,organization:form.organization,alerts:form.alerts})));}}>
 <div className="fields">{settings?<label className="check"><input type="checkbox" checked={form.alerts} onChange={e=>set('alerts',e.target.checked)}/> Show tender and project alerts</label>:<><label>Full name<input required value={form.name} onChange={e=>set('name',e.target.value)}/></label><label>Email address<input readOnly value={form.email}/></label></>}<label>Organization<input value={form.organization} onChange={e=>set('organization',e.target.value)}/></label></div><Feedback action={action}/><div className="actions"><Button type="submit" disabled={action.busy}>Save changes</Button></div></form></Panel></>;
}
