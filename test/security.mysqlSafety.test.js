
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {safeTestDatabaseUrl} from './mysqlSafety.js';

test('SEC-DB-001 absent test URL permits JSON testing',()=>{
 assert.equal(safeTestDatabaseUrl(''),'');
});

test('SEC-DB-002 authorized synthetic database URL is accepted',()=>{
 const url='mysql://projectsight_ps02:synthetic-password@127.0.0.1:3307/projectsight_ps02_test';

 assert.equal(safeTestDatabaseUrl(url),url);
});

test('SEC-DB-003 unsafe database targets are rejected',()=>{
 const unsafe=[
  'invalid-url',
  'mysql://root:password@127.0.0.1:3307/projectsight_ps02_test',
  'mysql://projectsight_ps02:password@127.0.0.1:3306/projectsight_ps02_test',
  'mysql://projectsight_ps02:password@127.0.0.1:3307/production',
  'mysql://projectsight_ps02:password@remote.example.test:3307/projectsight_ps02_test',
  'mysql://projectsight_ps02@127.0.0.1:3307/projectsight_ps02_test',
  'mysql://projectsight_ps02:password@127.0.0.1:3307/projectsight_ps02_test?ssl=false'
 ];

 for(const url of unsafe){
  assert.throws(()=>safeTestDatabaseUrl(url));
 }
});
