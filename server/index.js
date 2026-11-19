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
export async function makeApp(options={}){
 const production=process.env.NODE_ENV==='production';
 const secret=options.secret??process.env.JWT_SECRET??'';
 if(production&&secret.length<32)throw new Error('Set JWT_SECRET to a random secret of at least 32 characters.');
 const repo=await repository(options.databaseUrl??process.env.DATABASE_URL,options.file);
 const app=express(),origin=process.env.CLIENT_ORIGIN??'http://localhost:5173';
 const mailUrl=process.env.RESET_MAIL_WEBHOOK;
 const auth=authentication(repo,{secret:secret||randomBytes(48).toString('hex'),secure:production,demoEnabled:options.demoEnabled??(process.env.DEMO_ENABLED?process.env.DEMO_ENABLED==='true':!production),localReset:!production&&!mailUrl,
  sendReset:mailUrl?async(email,token)=>{
   const response=await fetch(mailUrl,{method:'POST',headers:{'Content-Type':'application/json',...(process.env.RESET_MAIL_TOKEN?{Authorization:'Bearer '+process.env.RESET_MAIL_TOKEN}:{})},
    body:JSON.stringify({email,resetUrl:new URL('/reset?token='+token,origin).href}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw new Error('Reset mail delivery failed');
  }:null});
 app.disable('x-powered-by');
 app.use(helmet());
 app.use('/api',cors({origin,credentials:true}),express.json({limit:'512kb'}));
 app.use('/api',(req,res,next)=>{
  res.set('Cache-Control','no-store');
  const site=req.get('Sec-Fetch-Site'),requestOrigin=req.get('Origin');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)&&site==='cross-site'&&requestOrigin!==origin)return res.status(403).json({success:false,message:'Request origin is not allowed.',errors:[]});
  next();
 });
 app.get('/api/health',(req,res)=>res.json({success:true,data:{status:'ok'}}));
 app.use('/api/auth',auth.router);
 app.use('/api',auth.protect,workspace(repo));
 app.use('/api',(req,res)=>res.status(404).json({success:false,message:'Endpoint not found.',errors:[]}));
 const dist=fileURLToPath(new URL('../dist/',import.meta.url));
 if(existsSync(dist)){app.use(express.static(dist));app.get(/.*/,(req,res)=>res.sendFile('index.html',{root:dist}));}
 app.use((error,req,res,next)=>{
  if(res.headersSent)return next(error);
  const status=error instanceof ZodError?400:error.code==='LIMIT_FILE_SIZE'?413:error.name==='MulterError'?400:error.status??500;
  if(status>=500)console.error(error.message);
  res.status(status).json({success:false,message:error instanceof ZodError?'Check the highlighted fields.':status===413?'File or request is too large.':status>=500&&error.status!==503?'The server could not complete this request.':error.message,errors:error instanceof ZodError?error.issues.map(i=>({field:i.path.join('.'),message:i.message})):[]});
 });
 return {app,close:repo.close};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {app}=await makeApp();
 const port=Number(process.env.PORT??4000);
 app.listen(port,process.env.HOST??'127.0.0.1',()=>console.log('ProjectSight listening on http://127.0.0.1:'+port));
}
