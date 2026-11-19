import {z} from 'zod';
import {fields} from '../shared/forms.js';
export const required=z.string().trim().min(1).max(250);
export const email=z.string().trim().toLowerCase().email().max(254);
export const password=z.string().min(8).refine(s=>Buffer.byteLength(s)<=72,'Password must fit within 72 bytes');
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s);return !isNaN(d)&&d.toISOString().slice(0,10)===s;},'Invalid date');
const optional=z.string().trim().max(12000).default('');
function field(type){
 if(Array.isArray(type))return z.enum(type);
 if(type==='date')return day;
 if(type==='optionalDate')return z.union([day,z.literal('')]).default('');
 if(type==='optional'||type==='textarea')return optional;
 if(['percent','quantity','number'].includes(type))return z.number().finite().min(type==='quantity'?0.01:0).max(type==='percent'?100:type==='quantity'?1e6:1e9);
 return required;
}
export const schemas=Object.fromEntries(Object.entries(fields).map(([name,rows])=>[name,z.object(Object.fromEntries(rows.map(([key,,type])=>[key,key==='reference'?required.max(80):field(type)])))]));
schemas.quotations=schemas.quotations.extend({rates:schemas.rates,items:z.array(schemas.boq_items).min(1).max(200)});
for(const [name,first,last] of [['tenders','deadline','openingDate'],['projects','start','end'],['project_tasks','start','due']]){
 schemas[name]=schemas[name].refine(row=>!row[last]||row[last]>=row[first],{path:[last],message:'Date must be on or after '+first});
}
export const profile=z.object({name:required,organization:optional,alerts:z.boolean()});
export const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
