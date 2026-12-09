// Known entity fields define the projection and parameterized write columns.
const entities = {
 "users": [
  "name",
  "email",
  "organization",
  "alerts",
  "demo",
  "hash",
  "version"
 ],
 "tenders": [
  "reference",
  "title",
  "authority",
  "department",
  "location",
  "value",
  "deadline",
  "openingDate",
  "type",
  "status",
  "assignee",
  "scope",
  "notes",
  "demo",
  "rates",
  "decision"
 ],
 "tender_documents": [
  "name",
  "type",
  "extension",
  "size",
  "status",
  "content",
  "analysis",
  "error"
 ],
 "boq_items": [
  "name",
  "category",
  "description",
  "unit",
  "quantity",
  "rate"
 ],
 "compliance_requirements": [
  "name",
  "category",
  "status",
  "document",
  "missingDocument",
  "priority",
  "expiry",
  "remarks"
 ],
 "risk_assessments": [
  "risks",
  "level"
 ],
 "quotations": [
  "client",
  "project",
  "status",
  "terms",
  "rates"
 ],
 "quotation_items": [
  "name",
  "category",
  "description",
  "unit",
  "quantity",
  "rate"
 ],
 "projects": [
  "name",
  "client",
  "start",
  "end",
  "budget",
  "estimated",
  "actual",
  "manager",
  "status",
  "progress"
 ],
 "project_tasks": [
  "name",
  "assignee",
  "start",
  "due",
  "status",
  "priority"
 ],
 "project_milestones": [
  "name",
  "due",
  "status"
 ],
 "notifications": [
  "key",
  "priority",
  "link"
 ],
 "activity": [
  "message"
 ],
 "password_resets": [
  "digest",
  "expires"
 ],
 "sessions": [
  "expires",
  "revokedAt"
 ]
};
const parentColumns = {
 "tenders": "user_id",
 "tender_documents": "tender_id",
 "boq_items": "tender_id",
 "compliance_requirements": "tender_id",
 "risk_assessments": "tender_id",
 "quotations": "tender_id",
 "quotation_items": "quotation_id",
 "projects": "tender_id",
 "project_tasks": "project_id",
 "project_milestones": "project_id",
 "notifications": "user_id",
 "activity": "tender_id",
 "password_resets": "user_id",
 "sessions": "user_id"
};
const dates=new Set(['openingDate','expiry']);
const structured=new Set(['rates','decision','analysis','risks']);
const switches=new Set(['alerts','demo']);
const snake=key=>key.replace(/[A-Z]/g,letter=>'_'+letter.toLowerCase());
const audit=['createdAt','updatedAt','createdBy','updatedBy'];
function encode(key,value){
 if(value==null||dates.has(key)&&!value)return null;
 if(structured.has(key))return JSON.stringify(value);
 if(key==='createdAt'||key==='updatedAt')return new Date(value);
 return value;
}
function decode(key,value){
 if(value===null)return dates.has(key)?'':undefined;
 if(structured.has(key)&&typeof value==='string')return JSON.parse(value);
 if(switches.has(key))return Boolean(value);
 if(key==='createdAt'||key==='updatedAt')return value.replace(' ','T')+'Z';
 return value;
}
export function sqlStore(db){
 function columns(table){
  if(!Object.hasOwn(entities,table))throw new Error('Unknown table');
  const keys=['id',...entities[table],...audit,...(parentColumns[table]?['parentId']:[])];
  return keys.map(key=>[key,key==='parentId'?parentColumns[table]:snake(key)]);
 }
 return {
  async list(name,parent){
   const fields=columns(name);
   const where=parent?' WHERE '+parentColumns[name]+'=?':'';
   const [rows]=await db.execute('SELECT * FROM '+name+where,parent?[parent]:[]);
   return rows.map(row=>Object.fromEntries(fields.map(([key,col])=>[key,decode(key,row[col])])));
  },
  async put(name,row){
   const fields=columns(name);
   const cols=fields.map(([,col])=>'`'+col+'`');
   const updates=cols.filter(col=>col!=='`id`').map(col=>col+'=VALUES('+col+')');
   const values=fields.map(([key])=>encode(key,row[key]));
   await db.execute('INSERT INTO '+name+' ('+cols.join(',')+') VALUES ('+values.map(()=>'?').join(',')+') ON DUPLICATE KEY UPDATE '+updates.join(','),values);
   return row;
  },
  async remove(name,id){columns(name);await db.execute('DELETE FROM '+name+' WHERE id=?',[id]);}
 };
}
