import {URL} from 'node:url';

const placeholders=new Set(['', 'change-me', 'changeme', 'secret', 'jwt-secret', 'replace-me']);
function repeatedSecret(secret){
 const value=secret.toLowerCase();

 for(let size=1;size<=value.length/2;size++){
  if(
   value.length%size===0&&
   value.slice(0,size).repeat(value.length/size)===value
  ){
   return true;
  }
 }

 return false;
}

export function securityConfig(env=process.env,options={}){
 const production=options.production??env.NODE_ENV==='production';
 const databaseUrl=options.databaseUrl??env.DATABASE_URL??'';
 const secret=options.secret??env.JWT_SECRET??'';
 const origin=options.origin??env.CLIENT_ORIGIN??(production?'':'http://localhost:5173');
 const mailUrl=options.resetMailWebhook??env.RESET_MAIL_WEBHOOK??'';
 const demoEnabled=options.demoEnabled??(env.DEMO_ENABLED?env.DEMO_ENABLED==='true':!production);
 const host=options.host??env.HOST??(production?'0.0.0.0':'127.0.0.1');
 const port=Number(options.port??env.PORT??4000);
 const webhookToken=env.RESET_MAIL_TOKEN??'';
const allowedWebhookHosts=new Set(
 (env.RESET_MAIL_ALLOWED_HOSTS??'')
  .split(',')
  .map(host=>host.trim().toLowerCase())
  .filter(Boolean)
);
 if(production){
  try{
 const db=new URL(databaseUrl);

 if(
  db.protocol!=='mysql:'||
  !db.hostname||
  !db.pathname.slice(1)||
  db.hash
 ){
  throw new Error();
 }
}catch{
 throw new Error(
  'Set DATABASE_URL to a valid MySQL database URL for production startup.'
 );
}
  if(
 typeof secret!=='string'||
 !/^[a-fA-F0-9]{64,128}$/.test(secret)||
 secret.length%2!==0||
 new Set(secret.toLowerCase()).size<12||
repeatedSecret(secret)||
 placeholders.has(secret.trim().toLowerCase())
){
 throw new Error('Set JWT_SECRET to a securely generated hexadecimal secret containing 32 to 64 random bytes.');
}
  if(demoEnabled)throw new Error('Demo accounts must be disabled in production.');
 }
 let trustedOrigin;
 try{
  trustedOrigin=new URL(origin);
  if(!['http:','https:'].includes(trustedOrigin.protocol)||trustedOrigin.username||trustedOrigin.password)throw new Error();
  if(
 trustedOrigin.pathname!=='/'||
 trustedOrigin.search||
 trustedOrigin.hash
){
 throw new Error();
}
 }catch{
  throw new Error('Set CLIENT_ORIGIN to a valid HTTP or HTTPS origin without credentials or a path.');
 }
 if(production&&trustedOrigin.protocol!=='https:')throw new Error('Set CLIENT_ORIGIN to an HTTPS origin in production.');

if(mailUrl){
 let webhook;

 try{
  webhook=new URL(mailUrl);

  if(
   !['http:','https:'].includes(webhook.protocol)||
   webhook.username||
   webhook.password||
   webhook.hash||
   (production&&webhook.protocol!=='https:')
  ){
   throw new Error();
  }
 }catch{
  throw new Error(
   'RESET_MAIL_WEBHOOK must be a valid HTTP(S) URL without embedded credentials or fragments; HTTPS is required in production.'
  );
 }

 if(production){
  if(!allowedWebhookHosts.has(webhook.hostname.toLowerCase())){
   throw new Error(
    'RESET_MAIL_WEBHOOK hostname must appear in RESET_MAIL_ALLOWED_HOSTS.'
   );
  }

  if(webhook.port&&webhook.port!=='443'){
   throw new Error(
    'RESET_MAIL_WEBHOOK must use the standard HTTPS port.'
   );
  }
 }
}

 if(!Number.isInteger(port)||port<1||port>65535)throw new Error('PORT must be an integer from 1 through 65535.');
 if(!/^[A-Za-z0-9.*:_-]+$/.test(host))throw new Error('HOST contains unsupported characters.');

 return {
  production,
  databaseUrl,
  secret,
  origin:trustedOrigin.origin,
  mailUrl,
  webhookToken,
  demoEnabled,
  host,
  port
 };
}
