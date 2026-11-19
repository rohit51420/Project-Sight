import {randomBytes,createHash} from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {Router} from 'express';
import rateLimit from 'express-rate-limit';
import {z} from 'zod';
import {create,update} from './repository.js';
import {email,password,required,profile,fail} from './validation.js';
import {seed} from './seed.js';

const digest=token=>createHash('sha256').update(token).digest('hex');
const publicUser=({id,name,email,organization,alerts,demo})=>({id,name,email,organization,alerts,demo});
const cookie='projectsight_session';
export function authentication(repo,{secret,secure,demoEnabled,localReset,sendReset}){
 const router=Router();
 const common={httpOnly:true,sameSite:'strict',secure,path:'/'};
 const readToken=req=>req.cookies?.[cookie]??req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
 const session=(res,user)=>res.cookie(cookie,jwt.sign({version:user.version},secret,{subject:user.id,expiresIn:'8h',algorithm:'HS256'}),{...common,maxAge:28800000}).json({success:true,data:publicUser(user)});
 const limit=rateLimit({windowMs:15*60*1000,limit:40,standardHeaders:true,legacyHeaders:false,message:{success:false,message:'Too many attempts. Try again later.',errors:[]}});
 async function protect(req,res,next){
  let claims;
  try{claims=jwt.verify(readToken(req),secret,{algorithms:['HS256']});}catch{fail(401,'Sign in to continue.');}
  req.user=await repo.read(async db=>(await db.list('users')).find(row=>row.id===claims.sub&&row.version===claims.version));
  if(!req.user)fail(401,'Your session has expired. Sign in again.');
  next();
 }
 router.post('/register',limit,async(req,res)=>{
  const data=z.object({name:required,email,password}).parse(req.body);
  const hash=await bcrypt.hash(data.password,12);
  const user=await repo.write(async db=>{
   if((await db.list('users')).some(row=>row.email===data.email))fail(409,'This email is already registered.');
   return db.put('users',create({name:data.name,email:data.email,hash,version:0,organization:'',alerts:true}));
  });
  res.status(201);session(res,user);
 });
 router.post('/login',limit,async(req,res)=>{
  const data=z.object({email,password:z.string().min(1).max(72)}).parse(req.body);
  const user=await repo.read(async db=>(await db.list('users')).find(row=>row.email===data.email&&!row.demo));
  const valid=await bcrypt.compare(data.password,user?.hash??'$2b$12$O9eUjph3G8qESn8DbTyAWeFSUHuE3O2vpxQP5qWrFUXghZA3PyF6m');
  if(!user||!valid)fail(401,'Email or password is incorrect.');
  session(res,user);
 });
 router.post('/demo',limit,async(req,res)=>{
  if(!demoEnabled)fail(404,'Demo access is disabled.');
  const user=await repo.write(async db=>{
   const row=await db.put('users',create({name:'Aarav Sharma',email:randomBytes(12).toString('hex')+'@demo.invalid',organization:'Shahzad Khan Govt. Contractor & Interior Decorator',alerts:true,version:0,demo:true}));
   await seed(db,row);return row;
  });
  session(res,user);
 });
 router.post('/logout',(req,res)=>res.clearCookie(cookie,common).json({success:true,data:null}));
 router.get('/me',protect,(req,res)=>res.json({success:true,data:publicUser(req.user)}));
 router.put('/me',protect,async(req,res)=>{
  const data=profile.parse(req.body);
  const user=await repo.write(async db=>{
   const latest=(await db.list('users')).find(row=>row.id===req.user.id);
   return db.put('users',update(latest,data,req.user.id));
  });
  res.json({success:true,data:publicUser(user)});
 });
 router.post('/forgot',limit,async(req,res)=>{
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
   if(resetToken&&sendReset)await sendReset(address,resetToken);
  }else fail(503,'Password recovery requires a configured mail delivery service.');
  res.json({success:true,data:localReset&&resetToken?{resetToken}:null,message:'If the account exists, a reset link has been generated.'});
 });
 router.post('/reset',limit,async(req,res)=>{
  const data=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),password}).parse(req.body);
  const hash=await bcrypt.hash(data.password,12);
  await repo.write(async db=>{
   const reset=(await db.list('password_resets')).find(row=>row.digest===digest(data.token)&&row.expires>Date.now());
   if(!reset)fail(400,'This reset link is invalid or has expired.');
   const user=(await db.list('users')).find(row=>row.id===reset.parentId);
   await db.put('users',update(user,{hash,version:user.version+1},user.id));
   await db.remove('password_resets',reset.id);
  });
  res.json({success:true,data:null,message:'Password updated. Sign in with your new password.'});
 });
 return {router,protect};
}
