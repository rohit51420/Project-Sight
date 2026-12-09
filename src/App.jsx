import React,{useState} from 'react';
import {Navigate,NavLink,Outlet,Route,Routes,useLocation} from 'react-router-dom';
import {Bell,Building2,ChevronDown,FileText,FolderKanban,LayoutDashboard,Menu,Settings,UserRound} from 'lucide-react';
import {useResource,useSession,request} from './services.jsx';
import {Button,Feedback,useAction} from './ui.jsx';
import {Auth,Account} from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import {TenderList,TenderForm} from './pages/Tenders.jsx';
import TenderDetail from './pages/TenderDetail.jsx';
import {Projects,ProjectDetail,Notifications} from './pages/Projects.jsx';
import {authModes,protectedRoutes} from '../shared/routes.js';

export function Brand(){return <div className="brand"><span><Building2 size={22}/></span><div>Project<span>Sight</span><small>CONTRACTOR WORKSPACE</small></div></div>;}
const main=[['/','Overview',LayoutDashboard],['/tenders','Tenders',FileText],['/projects','Projects',FolderKanban],['/notifications','Notifications',Bell]];
function Shell(){
 const {user,setUser}=useSession(),location=useLocation();
 const [open,setOpen]=useState(false),[menu,setMenu]=useState(false),action=useAction();
 const resource=useResource('/workspace?alerts='+user.alerts);
 const count=resource.data?.notifications.filter(n=>!n.read).length??0;
 const section=main.find(([path])=>path!=='/'&&location.pathname.startsWith(path))?.[1]??(location.pathname==='/profile'?'Profile':location.pathname==='/settings'?'Settings':'Overview');
 return <div className="shell">
  {open&&<button type="button" className="overlay" aria-label="Close navigation" onClick={()=>setOpen(false)}/>}
  <aside className={'sidebar '+(open?'open':'')}><Brand/>
   <nav aria-label="Main navigation"><div className="nav-label">WORKSPACE</div>{main.map(([to,label,Icon])=><NavLink end={to==='/'} key={to} to={to} onClick={()=>setOpen(false)}><Icon size={18}/>{label}{label==='Notifications'&&count>0&&<span className="nav-count">{count}</span>}</NavLink>)}
   <div className="nav-label second">PREFERENCES</div><NavLink to="/settings" onClick={()=>setOpen(false)}><Settings size={18}/>Settings</NavLink></nav>
   <div className="org"><div className="org-icon"><Building2 size={17}/></div><div><strong>{user.organization||'My workspace'}</strong><small>{user.demo?'Demo workspace':'Contractor workspace'}</small></div></div>
  </aside>
  <div className="app-body"><header className="topbar"><div className="crumb"><Button variant="icon" className="menu-toggle" aria-label="Open navigation" onClick={()=>setOpen(!open)}><Menu size={21}/></Button><span>Workspace</span><span className="slash">/</span><strong>{section}</strong></div>
   <div className="top-actions">{user.demo&&<span className="demo-label"><span/>Demo data</span>}<NavLink className="bell" aria-label={'Notifications, '+count+' unread'} to="/notifications"><Bell size={19}/>{count>0&&<i/>}</NavLink>
   <div className="account"><Button variant="icon" aria-expanded={menu} aria-label="Account menu" onClick={()=>setMenu(!menu)}><span className="avatar">{user.name.split(' ').slice(0,2).map(word=>word[0]).join('')}</span><ChevronDown size={14}/></Button>
   {menu&&<div className="account-menu"><strong>{user.name}</strong><NavLink to="/profile" onClick={()=>setMenu(false)}><UserRound size={15}/>Profile</NavLink><Button variant="secondary" disabled={action.busy} onClick={()=>action.run(async()=>{await request('post','/auth/logout');setUser(null);})}>Sign out</Button><Feedback action={action}/></div>}</div></div>
  </header><main><Outlet context={resource}/></main></div>
 </div>;
}
function Guard(){
 const {user,startup,initialize}=useSession();
 if(user===undefined)return <div className="center">Loading ProjectSight…</div>;
 if(startup)return <div className="center" role="alert"><p>{startup}</p><Button onClick={initialize}>Retry</Button></div>;
 return user?<Shell/>:<Navigate to="/login" replace/>;
}
export default function App(){
 return <Routes>
  {authModes.map(mode=><Route key={mode} path={'/'+mode} element={<Auth mode={mode}/>}/>)}
  <Route element={<Guard/>}>
   <Route index element={<Dashboard/>}/><Route path={protectedRoutes.tenders} element={<TenderList/>}/>
   <Route path={protectedRoutes.newTender} element={<TenderForm/>}/><Route path={protectedRoutes.editTender} element={<TenderForm/>}/>
   <Route path={protectedRoutes.tenderDetail} element={<TenderDetail/>}/>
   <Route path={protectedRoutes.projects} element={<Projects/>}/><Route path={protectedRoutes.projectDetail} element={<ProjectDetail/>}/>
   <Route path={protectedRoutes.notifications} element={<Notifications/>}/>
   <Route path={protectedRoutes.profile} element={<Account/>}/><Route path={protectedRoutes.settings} element={<Account settings/>}/>
   <Route path={protectedRoutes.notFound} element={<div className="empty"><strong>Page not found</strong><Button to="/">Back to overview</Button></div>}/>
  </Route>
 </Routes>;
}
