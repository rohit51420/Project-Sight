import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import mysql from 'mysql2/promise';
import {create,repository} from '../server/repository.js';
import {runMigrations,migrationStatus} from '../server/migrations.js';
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
await pool.execute('DROP TABLE IF EXISTS schema_migrations');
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


test('PS03-MIG-001 migration tracking, idempotency, and checksum mismatch detection',mysqlTest,async()=>{
 const pool=mysql.createPool({uri:databaseUrl,dateStrings:true,decimalNumbers:true,timezone:'Z'});
 try{
  const first=await runMigrations(pool);
  assert.equal(first.total,2);
  assert.equal(first.currentVersion,'002');

  const second=await runMigrations(pool);
  assert.equal(second.applied.length,0);
  const status=await migrationStatus(pool);
  assert.equal(status.appliedCount,2);
  assert.equal(status.pending.length,0);
  assert.equal(status.mismatches.length,0);

  const [[orig]]=await pool.execute("SELECT checksum FROM schema_migrations WHERE version='002'");
  await pool.execute("UPDATE schema_migrations SET checksum=? WHERE version='002'",['0'.repeat(64)]);
  try{
   await assert.rejects(()=>runMigrations(pool),/checksum mismatch/i);
  }finally{
   await pool.execute("UPDATE schema_migrations SET checksum=? WHERE version='002'",[orig.checksum]);
  }
 }finally{
  await pool.end();
 }
});

test('PS03-MIG-002 PS-02 database upgrade preserves records and applies indexes and constraints',mysqlTest,async()=>{
 const pool=mysql.createPool({uri:databaseUrl,dateStrings:true,decimalNumbers:true,timezone:'Z'});
 let repo;
 try{
  assert.equal(process.env.PS02_ALLOW_SCHEMA_RESET,'1','Disposable schema reset requires explicit authorization.');
  const [[identity]]=await pool.query('SELECT DATABASE() AS database_name, VERSION() AS version');
  assert.equal(identity.database_name,'projectsight_ps02_test');
  assert.match(identity.version,/^8\.0\./);

  const now=new Date().toISOString().slice(0,23).replace('T',' ');
  const userId=randomUUID(),tenderId=randomUUID(),docId=randomUUID(),boqId=randomUUID(),projId=randomUUID(),sessId=randomUUID();
  await pool.execute('DROP TABLE IF EXISTS schema_migrations');
  await pool.execute('INSERT INTO users (id,name,email,organization,alerts,demo,hash,version,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
   [userId,'PS02 Upgrade',`ps02-${randomUUID()}@example.test`,'PS02 Org',1,0,'hash',0,now,now]);
  await pool.execute('INSERT INTO tenders (id,user_id,reference,title,authority,department,location,value,deadline,opening_date,type,status,assignee,scope,notes,demo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
   [tenderId,userId,`UPG-${randomUUID().slice(0,8)}`,'PS02 Tender','Authority','Dept','Delhi',500000.50,'2027-07-01','2027-07-03','Government','Won','PM','Long scope text for upgrade check.','',0,now,now]);
  await pool.execute('INSERT INTO tender_documents (id,tender_id,name,type,extension,size,status,content,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
   [docId,tenderId,'legacy.txt','text/plain','.txt',21,'Uploaded',Buffer.from('Legacy tender content').toString('base64'),now,now]);
  await pool.execute('INSERT INTO boq_items (id,tender_id,name,category,description,unit,quantity,rate,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
   [boqId,tenderId,'Cement','Civil','OPC 53','bag',10,350,now,now]);
  await pool.execute('INSERT INTO projects (id,tender_id,name,client,start,end,budget,estimated,actual,manager,status,progress,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
   [projId,tenderId,'PS02 Project','Authority','2027-08-01','2027-12-31',500000.50,450000,100000,'PM','In Progress',25,now,now]);
  await pool.execute('INSERT INTO sessions (id,user_id,expires,revoked_at,created_at,updated_at) VALUES (?,?,?,?,?,?)',
   [sessId,userId,Date.now()+3600000,null,now,now]);

  repo=await repository(databaseUrl);

  const [migRows]=await pool.query('SELECT version FROM schema_migrations ORDER BY version ASC');
  assert.deepEqual(migRows.map(r=>r.version),['001','002']);

  const [cols]=await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='tender_documents' AND column_name='content_sha256'");
  assert.equal(cols.length,1);
  const [idxRows]=await pool.query("SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='tenders' AND index_name='idx_tenders_user_value'");
  assert.ok(idxRows.length>=1);
  const [chkRows]=await pool.query("SELECT constraint_name FROM information_schema.table_constraints WHERE table_schema=DATABASE() AND table_name='tenders' AND constraint_name='chk_tenders_value'");
  assert.equal(chkRows.length,1);

  const check=await repo.read(async db=>({
   user:await db.get('users',userId),
   tender:await db.owned('tenders',tenderId,userId),
   docMeta:await db.get('tender_documents',docId,{exclude:['content']}),
   boq:await db.owned('boq_items',boqId,userId),
   project:await db.owned('projects',projId,userId),
   session:await db.get('sessions',sessId)
  }));
  assert.equal(check.user.id,userId);
  assert.equal(check.tender.value,500000.5);
  assert.equal('content' in check.docMeta,false);
  assert.equal(check.docMeta.name,'legacy.txt');
  assert.equal(check.boq.rate,350);
  assert.equal(check.project.budget,500000.5);
  assert.equal(check.session.id,sessId);

  await assert.rejects(
   pool.execute('INSERT INTO tenders (id,user_id,reference,title,authority,department,location,value,deadline,type,status,assignee,scope,notes,demo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [randomUUID(),userId,`NEG-${randomUUID().slice(0,8)}`,'Bad','Auth','Dept','Delhi',-10,'2027-07-01','Government','Draft','PM','Scope','',0,now,now]),
   err=>err.code==='ER_CHECK_CONSTRAINT_VIOLATED'
  );
 }finally{
  await repo?.close();
  await pool.end();
 }
});

test('PS03-PERF-001 EXPLAIN index usage and concurrent cross-tenant writes',mysqlTest,async()=>{
 const pool=mysql.createPool({uri:databaseUrl,dateStrings:true,decimalNumbers:true,timezone:'Z'});
 let repo;
 try{
  repo=await repository(databaseUrl);

  const [emailExplain]=await pool.query("EXPLAIN SELECT id FROM users WHERE email='missing@example.test' LIMIT 1");
  assert.ok(['const','ref','eq_ref'].includes(emailExplain[0].type)||emailExplain[0].Extra?.includes('no matching row'));

  const [tenderExplain]=await pool.query("EXPLAIN SELECT id FROM tenders WHERE user_id='00000000-0000-0000-0000-000000000000' ORDER BY value DESC LIMIT 10");
  assert.ok(['ref','range','index'].includes(tenderExplain[0].type)||tenderExplain[0].key==='idx_tenders_user_value');

  const u1Id=randomUUID(),u2Id=randomUUID();
  await repo.write(async db=>{
   await db.put('users',create({name:'Tenant 1',email:`t1-${randomUUID()}@example.test`,organization:'',alerts:true,demo:false,hash:'h',version:0},undefined,u1Id));
   await db.put('users',create({name:'Tenant 2',email:`t2-${randomUUID()}@example.test`,organization:'',alerts:true,demo:false,hash:'h',version:0},undefined,u2Id));
  });
  const [t1,t2]=await repo.read(async db=>[
   (await db.list('users')).find(u=>u.createdBy===u1Id),
   (await db.list('users')).find(u=>u.createdBy===u2Id)
  ]);

  await Promise.all([
   ...Array.from({length:6},(_,i)=>repo.write(async db=>{
    await db.put('tenders',create({
     reference:`CT1-${i}-${randomUUID().slice(0,6)}`,title:`T1 ${i}`,authority:'A',department:'',location:'Delhi',
     value:1000+i,deadline:'2027-08-01',openingDate:'',type:'Government',status:'Draft',assignee:'',scope:'Scope',notes:'',demo:false
    },t1.id,t1.id));
   },{lockUserId:t1.id})),
   ...Array.from({length:6},(_,i)=>repo.write(async db=>{
    await db.put('tenders',create({
     reference:`CT2-${i}-${randomUUID().slice(0,6)}`,title:`T2 ${i}`,authority:'B',department:'',location:'Mumbai',
     value:2000+i,deadline:'2027-08-01',openingDate:'',type:'Private',status:'Draft',assignee:'',scope:'Scope',notes:'',demo:false
    },t2.id,t2.id));
   },{lockUserId:t2.id}))
  ]);

  const counts=await repo.read(async db=>[
   await db.count('tenders',{parentId:t1.id}),
   await db.count('tenders',{parentId:t2.id})
  ]);
  assert.deepEqual(counts,[6,6]);
 }finally{
  await repo?.close();
  await pool.end();
 }
});
