import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {sqlStore} from './sqlStore.js';
export const parents={tenders:'users',tender_documents:'tenders',boq_items:'tenders',compliance_requirements:'tenders',risk_assessments:'tenders',quotations:'tenders',quotation_items:'quotations',projects:'tenders',project_tasks:'projects',project_milestones:'projects',notifications:'users',activity:'tenders',password_resets:'users',sessions:'users'};
export const create=(body,parentId,actor)=>({...body,id:randomUUID(),parentId,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),createdBy:actor,updatedBy:actor});
export const update=(row,body,actor)=>({...row,...body,updatedAt:new Date().toISOString(),updatedBy:actor});
function table(name){
 if(name!=='users'&&!Object.hasOwn(parents,name))throw new Error('Unknown table');
 return name;
}
export async function repository(url,file='.data/store.json'){
 if(url){
  const pool=mysql.createPool({uri:url,dateStrings:true,decimalNumbers:true,timezone:'Z'});
  const schema=await readFile(new URL('../database/schema.sql',import.meta.url),'utf8');
  try{for(const sql of schema.split(';').map(s=>s.trim()).filter(Boolean))await pool.query(sql);}
  catch(error){await pool.end();throw error;}
  async function run(fn,write){
   const db=await pool.getConnection();
   try{
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await db.beginTransaction();
    if(write)await db.query('SELECT id FROM workspace_lock WHERE id=1 FOR UPDATE');
    const result=await fn(sqlStore(db));
    await db.commit();return result;
   }catch(error){await db.rollback();throw error;}finally{db.release();}
  }
  return {read:fn=>run(fn,false),write:fn=>run(fn,true),ready:async()=>{await pool.query('SELECT 1')},close:()=>pool.end()};
 }
 await mkdir(dirname(file),{recursive:true});
 let state;
 try{state=JSON.parse(await readFile(file,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;state={};}
 let queue=Promise.resolve();
 const adapter=draft=>{
  const rows=name=>draft[table(name)]??=[];
  return {list:async(name,parent)=>rows(name).filter(row=>!parent||row.parentId===parent),
   put:async(name,row)=>{draft[name]=[...rows(name).filter(r=>r.id!==row.id),row];return row;},
   remove:async(name,id)=>{draft[name]=rows(name).filter(row=>row.id!==id);}};
 };
 return {
  read:fn=>queue.then(()=>fn(adapter(structuredClone(state)))),
  write(fn){
   const next=queue.then(async()=>{
    const draft=structuredClone(state),result=await fn(adapter(draft));
    await writeFile(file+'.tmp',JSON.stringify(draft),{mode:0o600});await rename(file+'.tmp',file);state=draft;
    return result;
   });
   queue=next.catch(()=>{});return next;
  },
  ready:async()=>true,
  close:async()=>{}
 };
}
