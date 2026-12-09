import {randomBytes,createHash} from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {Router} from 'express';
import rateLimit from 'express-rate-limit';
import {z} from 'zod';
import {create,update} from './repository.js';
import {email,password,required,profile,fail} from './validation.js';
import {seed} from './seed.js';
import {securityLog} from './securityLog.js';
import {parseCookies,isValidCsrfToken} from './requestSecurity.js';

const digest=token=>createHash('sha256').update(token).digest('hex');
const publicUser=({id,name,email,organization,alerts,demo})=>({id,name,email,organization,alerts,demo});
const cookie='projectsight_session';
const csrfCookie='projectsight_csrf';

export function authentication(repo,{secret,secure,demoEnabled,localReset,sendReset}){
 const router=Router();
 const common={httpOnly:true,sameSite:'strict',secure,path:'/'};
 const readToken=req=>parseCookies(req)[cookie];
 const limiter=(limit,max)=>rateLimit({windowMs:15*60*1000,limit:max,standardHeaders:true,legacyHeaders:false,handler:(req,res)=>{securityLog('rate_limit',{method:req.method,path:req.path,ip:req.ip});res.status(429).json({success:false,message:'Too many attempts. Try again later.',errors:[]})}});
 const registerLimit=limiter('register',10),loginLimit=limiter('login',20),resetLimit=limiter('reset',10),demoLimit=limiter('demo',5);
 async function createSession(res,db,user){
  const expires=Date.now()+28800000;
  for(const old of await db.list('sessions',user.id))if(old.expires<=Date.now()||old.revokedAt)await db.remove('sessions',old.id);
  const session=await db.put('sessions',create({expires,revokedAt:null},user.id,user.id));
  res.cookie(cookie,jwt.sign({sid:session.id,version:user.version},secret,{subject:user.id,expiresIn:'8h',algorithm:'HS256'}),{...common,maxAge:28800000});
  return session;
 }
 async function protect(req,res,next){
  let claims;
  try{claims=jwt.verify(readToken(req),secret,{algorithms:['HS256']});}catch{fail(401,'Sign in to continue.');}
  req.user=await repo.read(async db=>{
  const user=(await db.list('users')).find(row=>row.id===claims.sub&&row.version===claims.version);
  if(!user)return null;
  const session=(await db.list('sessions',user.id)).find(row=>row.id===claims.sid&&!row.revokedAt&&row.expires>Date.now());
  if(!session)return null;
  return user;
  });
  if(!req.user){securityLog('session_rejected',{userId:claims.sub});fail(401,'Your session has expired. Sign in again.');}
  next();
 }

router.get('/csrf',(req,res)=>{
 const existing=parseCookies(req)[csrfCookie];

 const token=isValidCsrfToken(existing)
  ?existing
  :randomBytes(32).toString('hex');

 res.cookie(csrfCookie,token,{
  httpOnly:false,
  sameSite:'strict',
  secure,
  path:'/',
  maxAge:28800000
 }).json({
  success:true,
  data:token
 });
});

 router.post('/register',registerLimit,async(req,res)=>{
  const data=z.object({name:required,email,password}).parse(req.body);
  const hash=await bcrypt.hash(data.password,12);
  const user=await repo.write(async db=>{
   if((await db.list('users')).some(row=>row.email===data.email))fail(409,'This email is already registered.');
   return db.put('users',create({name:data.name,email:data.email,hash,version:0,organization:'',alerts:true}));
  });
  await repo.write(db=>createSession(res,db,user));
  securityLog('account_registered',{userId:user.id});
  res.status(201).json({success:true,data:publicUser(user)});
 });
 router.post('/login',loginLimit,async(req,res)=>{
  const data=z.object({email,password:z.string().min(1).refine(s=>Buffer.byteLength(s)<=72,'Password must fit within 72 bytes')}).parse(req.body);
  const user=await repo.read(async db=>(await db.list('users')).find(row=>row.email===data.email&&!row.demo));
  const valid=await bcrypt.compare(data.password,user?.hash??'$2b$12$O9eUjph3G8qESn8DbTyAWeFSUHuE3O2vpxQP5qWrFUXghZA3PyF6m');
  if(!user||!valid){securityLog('authentication_failed',{reason:'invalid_credentials'});fail(401,'Email or password is incorrect.');}
  await repo.write(db=>createSession(res,db,user));
  securityLog('login_succeeded',{userId:user.id});
  res.json({success:true,data:publicUser(user)});
 });
 router.post('/demo',demoLimit,async(req,res)=>{
  if(!demoEnabled)fail(404,'Demo access is disabled.');
  const user=await repo.write(async db=>{
  if((await db.list('users')).filter(row=>row.demo).length>=50)fail(429,'Demo workspace capacity reached.');
   const row=await db.put('users',create({name:'Aarav Sharma',email:randomBytes(12).toString('hex')+'@demo.invalid',organization:'Shahzad Khan Govt. Contractor & Interior Decorator',alerts:true,version:0,demo:true}));
   await seed(db,row);return row;
  });
  await repo.write(db=>createSession(res,db,user));
  securityLog('demo_created',{userId:user.id});
  res.json({success:true,data:publicUser(user)});
 });

 router.post('/logout',async(req,res)=>{
  let claims;

  try{
   claims=jwt.verify(readToken(req),secret,{
    algorithms:['HS256']
   });
  }catch{
   // An absent, invalid or expired token has no active
   // authenticated session to revoke.
   return res
    .clearCookie(cookie,common)
    .json({success:true,data:null});
  }

  try{
   await repo.write(async db=>{
    const sessions=await db.list('sessions',claims.sub);

    for(const session of sessions){
     if(session.id===claims.sid){
      await db.remove('sessions',session.id);
     }
    }
   });
  }catch{
   securityLog('logout_failed',{
    reason:'session_revocation_failed'
   });

   return res.status(503).json({
    success:false,
    message:'Could not securely sign out. Please try again.',
    errors:[]
   });
  }

  securityLog('logout',{userId:claims.sub});

  return res
   .clearCookie(cookie,common)
   .json({success:true,data:null});
 });

 router.get('/me',protect,(req,res)=>res.json({success:true,data:publicUser(req.user)}));
 router.put('/me',protect,async(req,res)=>{
  const data=profile.parse(req.body);
  const user=await repo.write(async db=>{
   const latest=(await db.list('users')).find(row=>row.id===req.user.id);
   return db.put('users',update(latest,data,req.user.id));
  });
  res.json({success:true,data:publicUser(user)});
 });
 router.post('/forgot',resetLimit,async(req,res)=>{
  const address=email.parse(req.body?.email);
  let resetToken;
  if(localReset||sendReset){
   await repo.write(async db=>{
    const user=(await db.list('users')).find(row=>row.email===address&&!row.demo);
    if(!user)return;
    for(const row of await db.list('password_resets',user.id))await db.remove('password_resets',row.id);
    resetToken=randomBytes(32).toString('hex');
    await db.put('password_resets',create({digest:digest(resetToken),expires:Date.now()+1800000},user.id,user.id));
   });

if(resetToken&&sendReset){
 try{
  await sendReset(address,resetToken);
 }catch{
  securityLog('password_reset_delivery_failed',{
   reason:'webhook_delivery_failed'
  });
 }
}

  }else fail(503,'Password recovery requires a configured mail delivery service.');
  res.json({success:true,data:localReset&&resetToken?{resetToken}:null,message:'If the account exists, a reset link has been generated.'});
 });
 router.post('/reset',resetLimit,async(req,res)=>{
  const data=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),password}).parse(req.body);
  const hash=await bcrypt.hash(data.password,12);
  await repo.write(async db=>{
   const reset=(await db.list('password_resets')).find(row=>row.digest===digest(data.token)&&row.expires>Date.now());
   if(!reset)fail(400,'This reset link is invalid or has expired.');
   const user=(await db.list('users')).find(row=>row.id===reset.parentId);
   await db.put('users',update(user,{hash,version:user.version+1},user.id));
   await db.remove('password_resets',reset.id);
   for(const session of await db.list('sessions',user.id))await db.remove('sessions',session.id);
   securityLog('password_reset',{userId:user.id});
  });
  res.json({success:true,data:null,message:'Password updated. Sign in with your new password.'});
 });
 return {router,protect};
}
