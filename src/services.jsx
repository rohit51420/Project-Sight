import React,{createContext,useCallback,useContext,useEffect,useState} from 'react';
import axios from 'axios';
export const api=axios.create({baseURL:'/api',timeout:25000});

let csrfPending=null;

export const ensureCsrf=async()=>{
 if(!csrfPending){
  csrfPending=api.get('/auth/csrf')
   .then(response=>{
    const token=response.data?.data;

    if(typeof token!=='string'||!token){
     throw new Error('Unable to initialize request security.');
    }

    return token;
   })
   .finally(()=>{
    csrfPending=null;
   });
 }

 return csrfPending;
};

api.interceptors.request.use(async config=>{
 const method=(config.method||'get').toLowerCase();

 if(['post','put','patch','delete'].includes(method)){
  config.headers['X-CSRF-Token']=await ensureCsrf();
 }

 return config;
});

export const issue=error=>{
 const body=error.response?.data;
 return body?.errors?.length?body.errors.map(item=>item.field+': '+item.message).join(' · '):body?.message??(error.code==='ECONNABORTED'?'The request timed out. Try again.':'Could not reach the server. Check your connection and try again.');
};
export const request=async(method,url,data)=>(await api({method,url,data})).data.data;
const Context=createContext(null);
export const useSession=()=>useContext(Context);
export function Session({children}){
 const [user,setUser]=useState(undefined),[startup,setStartup]=useState('');
 const initialize=useCallback(async()=>{
  setStartup('');setUser(undefined);
  try{await ensureCsrf();setUser(await request('get','/auth/me'));}
  catch(error){
   if(error.response?.status===401){setUser(null);return;}
   setStartup(issue(error));setUser(null);
  }
 },[]);
 useEffect(()=>{initialize();},[initialize]);
 useEffect(()=>{
  const id=api.interceptors.response.use(undefined,error=>{
   if(error.response?.status===401&&!error.config?.url?.startsWith('/auth/'))setUser(null);
   return Promise.reject(error);
  });
  return ()=>api.interceptors.response.eject(id);
 },[]);
 return <Context.Provider value={{user,setUser,startup,initialize}}>{children}</Context.Provider>;
}
export function useResource(path){
 const [state,setState]=useState({path,data:null,error:''});
 const [version,setVersion]=useState(0);
 const reload=useCallback(()=>setVersion(n=>n+1),[]);
 useEffect(()=>{
  let live=true;
  if(!path)return;
  request('get',path).then(data=>{if(live)setState({path,data,error:''});},error=>{if(live)setState({path,data:null,error:issue(error)});});
  return ()=>{live=false;};
 },[path,version]);
 return {...(state.path===path?state:{data:null,error:''}),reload};
}
