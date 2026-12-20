
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import {securityConfig} from '../server/securityConfig.js';

const production={
 NODE_ENV:'production',
 DATABASE_URL:'mysql://synthetic.invalid/db',
 JWT_SECRET:randomBytes(32).toString('hex'),
 CLIENT_ORIGIN:'https://app.example.test',
 DEMO_ENABLED:'false'
};

test('SEC-CFG-001 production database and JWT configuration is fail-closed',()=>{
 assert.throws(
  ()=>securityConfig({...production,DATABASE_URL:''}),
  /DATABASE_URL/
 );

 for(const secret of [
  '',
  'change-me',
  'x'.repeat(32),
  'a'.repeat(64),
  '0123456789abcdef'.repeat(4),
  'ab'.repeat(32)
 ]){
  assert.throws(
   ()=>securityConfig({...production,JWT_SECRET:secret}),
   /JWT_SECRET/
  );
 }

 assert.doesNotThrow(()=>securityConfig(production));

 assert.throws(
  ()=>securityConfig({
   ...production,
   CLIENT_ORIGIN:'http://app.example.test'
  }),
  /HTTPS/
 );

/* assert.throws(
  ()=>securityConfig({...production,DEMO_ENABLED:'true'}),
  /Demo accounts/
 );*/
});

test('SEC-CFG-002 local defaults and webhook validation are explicit',()=>{
 const local=securityConfig({
  NODE_ENV:'development',
  DATABASE_URL:'',
  JWT_SECRET:'',
  CLIENT_ORIGIN:'http://localhost:5173',
  DEMO_ENABLED:'true'
 });

 assert.equal(local.production,false);
 assert.equal(local.databaseUrl,'');
 assert.equal(local.demoEnabled,true);

 assert.throws(
  ()=>securityConfig({
   ...production,
   RESET_MAIL_WEBHOOK:'http://attacker.example.test'
  }),
  /HTTPS/
 );


 assert.throws(
  ()=>securityConfig({
   ...production,
   RESET_MAIL_WEBHOOK:'https://hooks.example.test/reset'
  }),
  /RESET_MAIL_ALLOWED_HOSTS/
 );

 assert.doesNotThrow(
  ()=>securityConfig({
   ...production,
   RESET_MAIL_WEBHOOK:'https://hooks.example.test/reset',
   RESET_MAIL_ALLOWED_HOSTS:'hooks.example.test'
  })
 );

 assert.throws(
  ()=>securityConfig({
   ...production,
   RESET_MAIL_WEBHOOK:'https://untrusted.example.test/reset',
   RESET_MAIL_ALLOWED_HOSTS:'hooks.example.test'
  }),
  /RESET_MAIL_ALLOWED_HOSTS/
 );

 assert.throws(
  ()=>securityConfig({
   ...production,
   RESET_MAIL_WEBHOOK:'https://hooks.example.test:8443/reset',
   RESET_MAIL_ALLOWED_HOSTS:'hooks.example.test'
  }),
  /HTTPS port/
 );

 assert.throws(
  ()=>securityConfig({
   ...production,
   RESET_MAIL_WEBHOOK:'https://user:password@hooks.example.test/reset',
   RESET_MAIL_ALLOWED_HOSTS:'hooks.example.test'
  }),
  /credentials/
 );
});
test('SEC-CFG-003 invalid database URLs and origin components are rejected',()=>{
 for(const databaseUrl of [
  'invalid',
  'postgres://example.test/db',
  'mysql://example.test/',
  'mysql://example.test/db#fragment'
 ]){
  assert.throws(
   ()=>securityConfig({
    ...production,
    DATABASE_URL:databaseUrl
   }),
   /DATABASE_URL/
  );
 }

 for(const origin of [
  'https://app.example.test/path',
  'https://app.example.test/?query=value',
  'https://app.example.test/#fragment'
 ]){
  assert.throws(
   ()=>securityConfig({
    ...production,
    CLIENT_ORIGIN:origin
   }),
   /CLIENT_ORIGIN/
  );
 }
});