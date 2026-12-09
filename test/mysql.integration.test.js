import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import mysql from 'mysql2/promise';
import {create,repository} from '../server/repository.js';
import {safeTestDatabaseUrl} from './mysqlSafety.js';

const databaseUrl=safeTestDatabaseUrl(
 process.env.TEST_DATABASE_URL??''
);
const mysqlTest={skip:!databaseUrl?'Set TEST_DATABASE_URL to run MySQL integration tests':false};

test('MySQL connectivity, schema initialization and repeated initialization',mysqlTest,async()=>{
 const pool=mysql.createPool({uri:databaseUrl,dateStrings:true,decimalNumbers:true,timezone:'Z'});
 let first,second;
 try{
  const [[versionRow]]=await pool.query('SELECT VERSION() AS version');
  assert.match(versionRow.version,/^8\.0\./);
  const [[databaseRow]]=await pool.query('SELECT DATABASE() AS database_name');
  assert.match(databaseRow.database_name,/^projectsight_ps(01|02)_test$/);

  first=await repository(databaseUrl);
  second=await repository(databaseUrl);
 }finally{
  await pool.end();
  await first?.close();
  await second?.close();
 }
});

test('MySQL PS-01 upgrade preserves synthetic rows and restores sessions schema',mysqlTest,async()=>{
 const pool=mysql.createPool({uri:databaseUrl,dateStrings:true,decimalNumbers:true,timezone:'Z'});
 const now=new Date().toISOString().slice(0,23).replace('T',' ');
 const userId=randomUUID(),email='upgrade-'+randomUUID()+'@example.test';
 let repo;
 try{
  const [[identity]]=await pool.query(
 'SELECT DATABASE() AS database_name, VERSION() AS version'
);

assert.equal(
 identity.database_name,
 'projectsight_ps02_test'
);

assert.match(identity.version,/^8\.0\./);

assert.equal(
 process.env.PS02_ALLOW_SCHEMA_RESET,
 '1',
 'Disposable schema reset requires explicit authorization.'
);

await pool.execute('DROP TABLE IF EXISTS sessions');
  await pool.execute(
   'INSERT INTO users (id,name,email,organization,alerts,demo,hash,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
   [userId,'Upgrade User',email,'Synthetic',1,0,'hash',0,now,now,null,null]
  );
  repo=await repository(databaseUrl);
  const [tables]=await pool.query("SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='sessions'");
  assert.equal(tables[0].count,1);
  const [users]=await pool.query('SELECT id,email FROM users WHERE id=?',[userId]);
  assert.equal(users[0].email,email);
 }finally{
  await repo?.close();
  await pool.end();
 }
});

test('MySQL close and reopen preserves authentication, tender and project records',mysqlTest,async()=>{
 let first,reopened;
 try{
 first=await repository(databaseUrl);
 const userId=randomUUID();
 let persistedUserId;
 await first.write(async db=>{
  const user=await db.put('users',create({
   name:'MySQL Synthetic User',email:'mysql-'+randomUUID()+'@example.test',organization:'Synthetic',
   alerts:true,demo:false,hash:'synthetic-hash',version:0
  },undefined,userId));
  persistedUserId=user.id;
   await db.put('sessions',create({expires:Date.now()+28800000,revokedAt:null},persistedUserId,persistedUserId));
 });
 const user=await first.read(async db=>(await db.list('users')).find(row=>row.id===persistedUserId));
 await first.close();first=null;

 reopened=await repository(databaseUrl);
 const persistedUser=await reopened.read(async db=>(await db.list('users')).find(row=>row.id===persistedUserId));
 assert.equal(persistedUser.email,user.email);
 const persistedSession=await reopened.read(async db=>(await db.list('sessions',persistedUserId))[0]);
 assert.ok(persistedSession.expires>Date.now());

 let tenderId;
 await reopened.write(async db=>{
  const tender=await db.put('tenders',create({
   reference:'MYSQL-'+randomUUID(),title:'MySQL synthetic tender',authority:'Synthetic authority',
   department:'Synthetic works',location:'Synthetic city',value:123456.78,
   deadline:'2027-01-15',openingDate:'2027-01-17',type:'Private',status:'Draft',
   assignee:'Synthetic team',scope:'Synthetic scope',notes:'Synthetic notes',demo:false,
   rates:{overhead:8,contingency:5,profit:10,tax:18},
   decision:{experience:80,complexity:20,financial:90}
  },persistedUser.id,persistedUser.id));
  tenderId=tender.id;
  await db.put('projects',create({
   name:'MySQL synthetic project',client:'Synthetic authority',start:'2027-02-01',end:'2027-08-31',
   budget:200000.25,estimated:180000.50,actual:25000.75,manager:'Synthetic manager',
   status:'Planning',progress:12.5
  },tenderId,persistedUser.id));
 });

 const detail=await reopened.read(async db=>{
  const tender=(await db.list('tenders',persistedUser.id)).find(row=>row.id===tenderId);
  const projects=await db.list('projects',tenderId);
  return {tender,project:projects[0]};
 });
 assert.equal(detail.tender.value,123456.78);
 assert.equal(detail.tender.rates.tax,18);
 assert.equal(detail.tender.decision.financial,90);
 assert.equal(detail.tender.deadline,'2027-01-15');
 assert.equal(detail.project.start,'2027-02-01');
 assert.equal(detail.project.budget,200000.25);
 assert.equal(detail.project.progress,12.5);
 }finally{
  await first?.close();
  await reopened?.close();
 }
});

test('MySQL unique constraints and foreign-key restrictions',mysqlTest,async()=>{
 const pool=mysql.createPool({uri:databaseUrl,dateStrings:true,decimalNumbers:true,timezone:'Z'});
 const now=new Date().toISOString().slice(0,23).replace('T',' ');
 const userId=randomUUID(),email='unique-'+randomUUID()+'@example.test';
 try{
  await pool.execute(
   'INSERT INTO users (id,name,email,organization,alerts,demo,hash,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
   [userId,'Unique User',email,'Synthetic',1,0,'hash',0,now,now,null,null]
  );
  await assert.rejects(pool.execute(
   'INSERT INTO users (id,name,email,organization,alerts,demo,hash,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
   [randomUUID(),'Duplicate User',email,'Synthetic',1,0,'hash',0,now,now,null,null]
  ),error=>error.code==='ER_DUP_ENTRY');

  const tenderId=randomUUID(),reference='UNIQUE-'+randomUUID();
  await pool.execute(
   'INSERT INTO tenders (id,user_id,`reference`,`title`,`authority`,`department`,`location`,`value`,`deadline`,`opening_date`,`type`,`status`,`assignee`,`scope`,`notes`,`demo`,`rates`,`decision`,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
   [tenderId,userId,reference,'Tender','Authority','Department','Location',100.25,'2027-01-15','2027-01-17','Private','Draft','Team','Scope','Notes',0,JSON.stringify({tax:18}),JSON.stringify({financial:90}),now,now,userId,userId]
  );
  await assert.rejects(pool.execute(
   'INSERT INTO tenders (id,user_id,`reference`,`title`,`authority`,`department`,`location`,`value`,`deadline`,`opening_date`,`type`,`status`,`assignee`,`scope`,`notes`,`demo`,`rates`,`decision`,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
   [randomUUID(),userId,reference,'Other','Authority','Department','Location',100.25,'2027-01-15','2027-01-17','Private','Draft','Team','Scope','Notes',0,JSON.stringify({tax:18}),JSON.stringify({financial:90}),now,now,userId,userId]
  ),error=>error.code==='ER_DUP_ENTRY');

  await assert.rejects(pool.execute('DELETE FROM users WHERE id=?',[userId]),error=>error.code==='ER_ROW_IS_REFERENCED_2');
 }finally{await pool.end();}
});

test('MySQL transaction rollback and document persistence',mysqlTest,async()=>{
 let repo;
 try{
  repo=await repository(databaseUrl);
  const email='rollback-'+randomUUID()+'@example.test';
  let userId;
  await repo.write(async db=>{
   const user=await db.put('users',create({
    name:'Rollback User',email,organization:'Synthetic',alerts:true,demo:false,hash:'hash',version:0
   },undefined,randomUUID()));
   userId=user.id;
  });
  await assert.rejects(repo.write(async db=>{
   await db.put('users',create({
    name:'Rolled Back User',email:'rollback-no-'+randomUUID()+'@example.test',organization:'Synthetic',
    alerts:true,demo:false,hash:'hash',version:0
   },undefined,randomUUID()));
   throw new Error('forced rollback');
  }),/forced rollback/);

  const rolledBack=await repo.read(async db=>(await db.list('users')).filter(row=>row.name==='Rolled Back User'));
  assert.equal(rolledBack.length,0);

  await repo.write(async db=>{
   const tender=await db.put('tenders',create({
    reference:'DOC-'+randomUUID(),title:'Document Tender',authority:'Synthetic authority',
    department:'',location:'Synthetic city',value:500000,deadline:'2027-03-15',
    openingDate:'',type:'Government',status:'Draft',assignee:'',scope:'Synthetic scope',
    notes:'',demo:false,rates:{overhead:8,contingency:5,profit:10,tax:18},decision:{experience:50,complexity:50,financial:50}
   },userId,userId));
   await db.put('tender_documents',create({
    name:'synthetic.txt',type:'text/plain',extension:'txt',size:17,status:'Analyzed',
    content:'c3ludGhldGljIGNvbnRlbnQ=',analysis:{summary:{Title:'Synthetic'},requirements:{}},error:null
   },tender.id,userId));
  });
  const documentResult=await repo.read(async db=>{
   const tender=(await db.list('tenders',userId))[0];
   return (await db.list('tender_documents',tender.id))[0];
  });
  assert.equal(documentResult.name,'synthetic.txt');
  assert.equal(documentResult.content,'c3ludGhldGljIGNvbnRlbnQ=');
  assert.equal(documentResult.analysis.summary.Title,'Synthetic');
 }finally{
  await repo?.close();
 }
});

test('JSON and MySQL adapters produce equivalent financial, date and JSON round trips',mysqlTest,async()=>{
 const folder=await mkdtemp(join(tmpdir(),'projectsight-mysql-parity-'));
 let json,sql;
 try{
  json=await repository('',join(folder,'store.json'));
  sql=await repository(databaseUrl);
  let jsonUserId,sqlUserId;

  await json.write(async db=>{
   const user=await db.put('users',create({
   name:'Parity JSON',email:'parity-json-'+randomUUID()+'@example.test',organization:'Synthetic',
   alerts:true,demo:false,hash:'hash',version:0
   },undefined,randomUUID()));
   jsonUserId=user.id;
  });
  await sql.write(async db=>{
   const user=await db.put('users',create({
   name:'Parity SQL',email:'parity-sql-'+randomUUID()+'@example.test',organization:'Synthetic',
   alerts:true,demo:false,hash:'hash',version:0
   },undefined,randomUUID()));
   sqlUserId=user.id;
  });

  const body={
   reference:'PARITY-'+randomUUID(),title:'Parity Tender',authority:'Synthetic',
   department:'',location:'Synthetic',value:987654.32,deadline:'2027-04-15',
   openingDate:'2027-04-17',type:'Government',status:'Draft',assignee:'',
   scope:'Synthetic',notes:'',demo:false,
   rates:{overhead:8,contingency:5,profit:10,tax:18},
   decision:{experience:75,complexity:25,financial:85}
  };
  let jsonTender,sqlTender;
  await json.write(async db=>{jsonTender=await db.put('tenders',create(body,jsonUserId,jsonUserId));});
  await sql.write(async db=>{sqlTender=await db.put('tenders',create(body,sqlUserId,sqlUserId));});
  const jsonRead=await json.read(async db=>(await db.list('tenders',jsonUserId))[0]);
  const sqlRead=await sql.read(async db=>(await db.list('tenders',sqlUserId))[0]);
  assert.equal(jsonRead.value,sqlRead.value);
  assert.equal(jsonRead.deadline,sqlRead.deadline);
  assert.equal(jsonRead.openingDate,sqlRead.openingDate);
  assert.deepEqual(jsonRead.rates,sqlRead.rates);
  assert.deepEqual(jsonRead.decision,sqlRead.decision);
 }finally{
  await json?.close();
  await sql?.close();
  await rm(folder,{recursive:true,force:true});
 }
});
