import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMemoryRouter,matchRoutes} from 'react-router-dom';
import {z, ZodError} from 'zod';
import {email,password,required,profile,schemas} from '../server/validation.js';
import {authModes,protectedRoutes} from '../shared/routes.js';

const routeConfig=[
 ...authModes.map(mode=>({path:'/'+mode})),
 {path:'/',children:[
  {index:true},
  {path:protectedRoutes.tenders},
  {path:protectedRoutes.newTender},
  {path:protectedRoutes.editTender},
  {path:protectedRoutes.tenderDetail},
  {path:protectedRoutes.projects},
  {path:protectedRoutes.projectDetail},
  {path:protectedRoutes.notifications},
  {path:protectedRoutes.profile},
  {path:protectedRoutes.settings},
  {path:protectedRoutes.notFound}
 ]}
];

test('React Router 7 route matching, parameters, queries and navigation',async()=>{
 for(const mode of authModes)assert.ok(matchRoutes(routeConfig,'/'+mode)?.[0],mode);
 assert.ok(matchRoutes(routeConfig,'/tenders/new')?.at(-1)?.route);
 const tender=matchRoutes(routeConfig,'/tenders/fixture-id/boq')?.at(-1);
 assert.equal(tender?.params.id,'fixture-id');
 assert.equal(tender?.params.tab,'boq');
 const tenderOverview=matchRoutes(routeConfig,'/tenders/fixture-id')?.at(-1);
 assert.equal(tenderOverview?.params.id,'fixture-id');
 assert.equal(tenderOverview?.params.tab,undefined);
 const edit=matchRoutes(routeConfig,'/tenders/fixture-id/edit')?.at(-1);
 assert.equal(edit?.params.id,'fixture-id');
 const project=matchRoutes(routeConfig,'/projects/project-123')?.at(-1);
 assert.equal(project?.params.id,'project-123');
 assert.equal(matchRoutes(routeConfig,'/definitely-not-a-route')?.at(-1)?.route.path,'*');

 const router=createMemoryRouter(routeConfig,{initialEntries:['/tenders?status=Draft&sort=value']});
 await router.navigate('/projects/project-123');
 assert.equal(router.state.location.pathname,'/projects/project-123');
 await router.navigate(-1);
 assert.equal(router.state.location.pathname,'/tenders');
 assert.equal(router.state.location.search,'?status=Draft&sort=value');
 await router.navigate(1);
 assert.equal(router.state.location.pathname,'/projects/project-123');
 await router.navigate('/tenders/fixture-id/risk');
 assert.equal(router.state.location.pathname,'/tenders/fixture-id/risk');
 await router.navigate('/not-a-route');
 assert.equal(router.state.location.pathname,'/not-a-route');
});

test('Zod 4 required, optional, enum, date, numeric and collection validation',()=>{
 assert.throws(()=>required.parse('   '),ZodError);
 assert.equal(required.parse('  Tender 01  '),'Tender 01');
 assert.equal(email.parse('  USER@Example.COM  '),'user@example.com');
 assert.throws(()=>email.parse('not-an-email'),ZodError);
 assert.throws(()=>password.parse('short'),ZodError);
 assert.doesNotThrow(()=>password.parse('valid-pass'));
 assert.throws(()=>password.parse('x'.repeat(73)),ZodError);
 assert.throws(()=>z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s);return !isNaN(d)&&d.toISOString().slice(0,10)===s;}).parse('2026-02-30'),ZodError);

 assert.equal(profile.parse({name:'User',organization:undefined,alerts:true}).organization,'');
 assert.throws(()=>profile.parse({name:'User',alerts:'yes'}),ZodError);

 const boq=schemas.boq_items;
 assert.throws(()=>boq.parse({name:'Item',category:'Civil',unit:'each',quantity:0,rate:1}),ZodError);
 assert.throws(()=>boq.parse({name:'Item',category:'Civil',unit:'each',quantity:1,rate:-1}),ZodError);
 assert.doesNotThrow(()=>boq.parse({name:'Item',category:'Civil',unit:'each',quantity:1,rate:1}));
 assert.throws(()=>boq.parse({name:'Item',category:'Unknown',unit:'each',quantity:1,rate:1}),ZodError);

 assert.throws(()=>schemas.quotations.parse({client:'Client',project:'Project',status:'Draft',terms:'',rates:{overhead:8,contingency:5,profit:10,tax:18},items:[]}),ZodError);
 assert.throws(()=>schemas.quotations.parse({client:'Client',project:'Project',status:'Draft',terms:'',rates:{overhead:8,contingency:5,profit:10,tax:18},items:Array.from({length:201},()=>({name:'Item',category:'Civil',unit:'each',quantity:1,rate:1}))}),ZodError);
});
