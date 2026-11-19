import {create} from './repository.js';
export const relativeDay=(offset=0)=>new Date(Date.now()+19800000+offset*86400000).toISOString().slice(0,10);
export async function seed(db,user){
 const rows=[
 ['Administrative Block Interior Renovation','Civic Infrastructure Division','New Delhi',4850000,3,'Bid Preparation','Interior fit-out, modular partitions, false ceilings and electrical upgrades.'],
 ['Electrical Upgrades for Ward Offices','Municipal Facilities Unit','Noida',3275000,6,'Under Review','Upgrade distribution panels, cabling and fixtures across three ward offices.'],
 ['Community Centre Flooring Works','Community Assets Board','Gurugram',1875000,12,'Submitted','Remove existing flooring and install vitrified tiles with skirting.'],
 ['Civil Repairs at District Campus','District Facilities Cell','Faridabad',6200000,17,'Draft','Repair masonry, roof waterproofing and surface finishes.'],
 ['Public Library Modernisation','Public Buildings Unit','New Delhi',7350000,23,'Under Review','Renovate reading rooms, shelving, lighting and accessible washrooms.'],
 ['Training Centre Fit-out','Skills Campus Office','Noida',9200000,-20,'Won','Interior works, electrical distribution, carpentry and wall finishes.'],
 ['Zone Office Refurbishment','Regional Estates Cell','Gurugram',5700000,-15,'Won','Office refurbishment, painting, workstations and lighting.'],
 ['Visitor Centre Painting Works','Visitor Services Unit','New Delhi',1450000,26,'Bid Preparation','Interior and exterior protective coatings and application of washable paint.']
 ];
 const tenders=[];
 for(const [index,[title,authority,location,value,deadline,status,scope]] of rows.entries()){
  const row=await db.put('tenders',create({title,authority,location,value,deadline:relativeDay(deadline),openingDate:relativeDay(deadline+2),status,scope,reference:'PS-'+new Date().getFullYear()+'-'+String(18+index).padStart(3,'0'),type:'Government',department:'Works & Maintenance',assignee:index%2?'Sana Khan':'Aarav Sharma',notes:'Illustrative tender. Authority names and contracts are fictional.',demo:true},user.id,user.id));
  tenders.push(row);
  await db.put('activity',create({message:'Illustrative tender added'},row.id,user.id));
 }
 const first=tenders[0];
 const itemRows=[
  {name:'Gypsum board false ceiling',category:'False Ceiling',description:'12.5 mm board on GI grid',unit:'m²',quantity:480,rate:965},
  {name:'Vitrified tile flooring',category:'Flooring',description:'600 × 600 mm tiles with matching skirting',unit:'m²',quantity:640,rate:1280},
  {name:'Modular aluminium partitions',category:'Carpentry',description:'Powder coated framing with laminated infill',unit:'m²',quantity:245,rate:3250},
  {name:'LED panel light installation',category:'Electrical',description:'36 W recessed LED panels',unit:'each',quantity:120,rate:1850}
 ];
 for(const item of itemRows)await db.put('boq_items',create(item,first.id,user.id));
 for(const [name,category,status,document,priority] of [
  ['GST registration','Registration','Complete','GST certificate','Medium'],
  ['Similar works experience','Experience','Missing','Completion certificate','High'],
  ['Annual turnover declaration','Financial','Pending','Audited financial statements','High'],
  ['Technical bid pack','Documentation','Pending','Signed technical bid','Medium']
 ])await db.put('compliance_requirements',create({name,category,status,document,missingDocument:status==='Missing'?document:'',priority,remarks:'',expiry:''},first.id,user.id));
 for(const [index,parent] of [tenders[5],tenders[6]].entries()){
  const project=await db.put('projects',create({name:parent.title,client:parent.authority,start:relativeDay(-32),end:relativeDay(52),budget:parent.value,estimated:parent.value*.89,actual:parent.value*(index?.22:.48),manager:index?'Sana Khan':'Aarav Sharma',status:'In Progress',progress:index?32:68},parent.id,user.id));
  await db.put('project_milestones',create({name:index?'Material approvals':'Electrical first fix',due:relativeDay(index?8:4),status:'Pending'},project.id,user.id));
  await db.put('project_tasks',create({name:'Confirm subcontractor schedule',assignee:project.manager,start:relativeDay(-6),due:relativeDay(-1),status:'In Progress',priority:'High'},project.id,user.id));
 }
 const quote=await db.put('quotations',create({client:first.authority,project:first.title,status:'Under Review',terms:'Valid for 30 days. Final quantities subject to site measurement.',rates:{overhead:8,contingency:5,profit:10,tax:18}},first.id,user.id));
 for(const item of itemRows)await db.put('quotation_items',create(item,quote.id,user.id));
}
