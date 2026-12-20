
import {timingSafeEqual} from 'node:crypto';

export function parseCookies(req){
 const source=req.headers.cookie??'';
 const cookies=Object.create(null);

 for(const part of source.split(';')){
  const index=part.indexOf('=');

  if(index<=0)continue;

  const name=part.slice(0,index).trim();
  const value=part.slice(index+1).trim();

  if(!name)continue;

  // Reject ambiguous duplicate cookie names.
  if(Object.hasOwn(cookies,name)){
   cookies[name]=null;
   continue;
  }

  try{
   cookies[name]=decodeURIComponent(value);
  }catch{
   cookies[name]=null;
  }
 }

 return cookies;
}

export function isValidCsrfToken(token){
 return typeof token==='string'&&/^[a-f0-9]{64}$/.test(token);
}

export function csrfProtection(req,res,next){
 if(['GET','HEAD','OPTIONS'].includes(req.method)){
  return next();
 }

 const cookies=parseCookies(req);
 const header=req.get('x-csrf-token');
 const cookie=cookies.projectsight_csrf;

 const reject=()=>res.status(403).json({
  success:false,
  message:'CSRF validation failed.',
  errors:[]
 });

 if(!isValidCsrfToken(header)||!isValidCsrfToken(cookie)){
  return reject();
 }

 if(!timingSafeEqual(Buffer.from(header),Buffer.from(cookie))){
  return reject();
 }

 return next();
}
