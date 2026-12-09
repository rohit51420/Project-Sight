import 'dotenv/config';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import {ZodError} from 'zod';
import {repository} from './repository.js';
import {authentication} from './auth.js';
import {workspace} from './workspace.js';
import {securityConfig} from './securityConfig.js';
import {securityLog} from './securityLog.js';
import {csrfProtection} from './requestSecurity.js';
export async function makeApp(options={}){
 let config;
 try{config=securityConfig(process.env,{...options,production:options.production});}
 catch(error){securityLog('configuration_failure',{reason:'invalid_configuration'});throw error;}
 const production=config.production,secret=config.secret,origin=config.origin,mailUrl=config.mailUrl;
 let repo;
 try{repo=await repository(config.databaseUrl,options.file);}
 catch(error){securityLog('database_startup_failure',{reason:'database_unavailable'});throw error;}
 const app=express();
 const auth=authentication(repo,{secret:secret||randomBytes(48).toString('hex'),secure:production,
  demoEnabled:config.demoEnabled,localReset:!production&&!mailUrl,
  sendReset:mailUrl?async(email,token)=>{
   const response=await fetch(mailUrl,{method:'POST',headers:{'Content-Type':'application/json',...(process.env.RESET_MAIL_TOKEN?{Authorization:'Bearer '+process.env.RESET_MAIL_TOKEN}:{})},
    body:JSON.stringify({email,resetUrl:new URL('/reset?token='+token,origin).href}),signal:AbortSignal.timeout(10000),redirect:'manual'});
   if(!response.ok)throw new Error('Reset mail delivery failed');
  }:null});
 app.disable('x-powered-by');
  app.set('trust proxy',false);
  app.use(helmet({
   crossOriginResourcePolicy:{policy:'same-origin'},
   contentSecurityPolicy:{directives:{
    defaultSrc:["'self'"],baseUri:["'self'"],formAction:["'self'"],frameAncestors:["'none'"],
    objectSrc:["'none'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:'],connectSrc:["'self'"]
   }},
   referrerPolicy:{policy:'no-referrer'}
  }));
 app.use('/api',cors({origin,credentials:true}),express.json({limit:'512kb'}));
 app.use('/api',(req,res,next)=>{
  res.set('Cache-Control','no-store');
  const site=req.get('Sec-Fetch-Site'),requestOrigin=req.get('Origin');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)&&((requestOrigin&&requestOrigin!==origin)||(site==='cross-site')))return res.status(403).json({success:false,message:'Request origin is not allowed.',errors:[]});
  next();
 });
 app.use('/api',csrfProtection);
 app.get('/api/health',(req,res)=>{
  repo.ready().then(()=>res.json({success:true,data:{status:'ok'}})).catch(()=>res.status(503).json({success:false,message:'Service unavailable.',errors:[]}));
 });
 app.use('/api/auth',auth.router);
 app.use('/api',auth.protect,workspace(repo));
 app.use('/api',(req,res)=>res.status(404).json({success:false,message:'Endpoint not found.',errors:[]}));
 const dist=fileURLToPath(new URL('../dist/',import.meta.url));
 if(existsSync(dist)){app.use(express.static(dist));app.get(/.*/,(req,res)=>res.sendFile('index.html',{root:dist}));}
 app.use((error,req,res,next)=>{
  if(res.headersSent)return next(error);
  const status=error instanceof ZodError?400:error.code==='LIMIT_FILE_SIZE'?413:error.name==='MulterError'?400:error.status??500;
 if(status>=500){
 securityLog('request_failed',{
  reason:'internal_server_error',
  method:req.method,
  status
 });
}
  res.status(status).json({success:false,message:error instanceof ZodError?'Check the highlighted fields.':status===413?'File or request is too large.':status>=500?'The server could not complete this request.':error.message,errors:error instanceof ZodError?error.issues.map(i=>({field:i.path.join('.'),message:i.message})):[]});
 });
 return {app,close:repo.close};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let runtime;
 try{
  const {app,close}=await makeApp();
  const port=Number(process.env.PORT??4000);
  runtime=app.listen(port,process.env.HOST??'127.0.0.1',()=>console.log(JSON.stringify({event:'server_started',port,host:process.env.HOST??'127.0.0.1'})));
  const shutdown=async signal=>{
   securityLog('server_shutdown',{signal});
   runtime.close(async error=>{
    await close();
    if(error)process.exitCode=1;
    process.exit();
   });
  };
  process.once('SIGTERM',()=>shutdown('SIGTERM'));
  process.once('SIGINT',()=>shutdown('SIGINT'));
 }catch(error){
 securityLog('startup_failure',{reason:'server_initialization_failed'});
  process.exitCode=1;
 }
}
