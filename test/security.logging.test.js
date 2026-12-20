
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {securityLog} from '../server/securityLog.js';

test('SEC-LOG-001 security logging excludes sensitive and unapproved fields',()=>{
 const messages=[];
 const original=console.error;

 try{
  console.error=value=>messages.push(value);

  securityLog('request_failed',{
   userId:'12345678-1234-1234-1234-123456789abc',
   reason:'internal_server_error',
   method:'POST',
   status:500,
   password:'synthetic-secret-password',
   token:'synthetic-secret-token',
   email:'private@example.test',
   authorization:'Bearer synthetic-credential',
   message:'mysql://user:password@localhost/database',
   document:'synthetic confidential document',
   ip:'127.0.0.1',
   path:'/private/path'
  });

  assert.equal(messages.length,1);

  const entry=JSON.parse(messages[0]);

  assert.deepEqual(Object.keys(entry).sort(),[
   'event',
   'timestamp',
   'userId',
   'reason',
   'method',
   'status'
  ].sort());

  assert.equal(entry.event,'request_failed');
  assert.equal(entry.status,500);
  assert.equal(entry.reason,'internal_server_error');

  assert.ok(Number.isFinite(Date.parse(entry.timestamp)));

  for(const sensitive of [
   'synthetic-secret-password',
   'synthetic-secret-token',
   'private@example.test',
   'synthetic-credential',
   'mysql://',
   'confidential document',
   '127.0.0.1',
   '/private/path'
  ]){
   assert.equal(messages[0].includes(sensitive),false);
  }
 }finally{
  console.error=original;
 }
});

test('SEC-LOG-002 invalid logging metadata is discarded',()=>{
 const messages=[];
 const original=console.error;

 try{
  console.error=value=>messages.push(value);

  securityLog('invalid event\ninjected',{
   userId:'private@example.test',
   reason:'raw error containing credentials',
   method:'INVALID',
   status:999,
   signal:'invalid'
  });

  const entry=JSON.parse(messages[0]);

  assert.equal(entry.event,'unknown_security_event');

  assert.deepEqual(Object.keys(entry).sort(),[
   'event',
   'timestamp'
  ].sort());
 }finally{
  console.error=original;
 }
});
