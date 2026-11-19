import {readiness,days} from '../shared/domain.js';
import {fail} from './validation.js';
const patterns={Eligibility:/eligib|registration|experience|turnover|capacity/i,'Required documents':/certificate|attach|document|affidavit/i,Technical:/technical|specification|material|standard|drawing/i,Financial:/financial|turnover|deposit|emd|security|payment/i,Submission:/submit|submission|upload|envelope|portal/i,'Contract conditions':/penalt|liquidated|retention|termination|defect|warranty|contractual/i};
export function extractRequirements(text){
 const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 return Object.fromEntries(Object.entries(patterns).map(([key,pattern])=>[key,lines.filter(line=>pattern.test(line)).slice(0,10)]));
}
export function generateTenderSummary(text){
 const field=labels=>text.match(new RegExp('^\\s*(?:'+labels+')\\s*[:–-]\\s*([^\\r\\n]+)','im'))?.[1]?.trim()??'';
 return {Title:field('tender title|title|name of work'),Authority:field('authority|client|department'),Deadline:field('submission deadline|deadline|last date'),Value:field('estimated value|tender value|estimated cost'),Scope:field('scope of work|scope|work description')};
}
export function analyzeTenderDocument(text){
 if(text.trim().length<15)fail(422,'Insufficient searchable text. Upload a searchable copy or a text transcription.');
 return {summary:generateTenderSummary(text),requirements:extractRequirements(text),excerpt:text.slice(0,20000),note:'AI-assisted extraction. Please verify against the original tender document.'};
}
export function analyzeTenderRisk({tender,requirements,estimate,documents}){
 const risks=[],add=(name,severity,explanation,action)=>risks.push({name,severity,explanation,action});
 const left=days(tender.deadline),open=requirements.filter(row=>['Pending','Missing'].includes(row.status));
 if(left<=7&&['Draft','Under Review','Bid Preparation'].includes(tender.status))add('Submission window',left<=0?'Critical':left<=3?'High':'Medium',left<=0?'The submission cutoff has arrived or passed.':left+' days remain before submission.','Confirm the cutoff and prioritize submission checks.');
 if(open.length)add('Open compliance items',open.some(row=>['High','Critical'].includes(row.priority))?'High':'Medium',open.length+' requirements need attention.','Assign owners and gather supporting records.');
 if(open.some(row=>['Experience','Registration','Technical'].includes(row.category)))add('Eligibility evidence','High','Eligibility evidence is unresolved.','Check the eligibility clauses and supporting certificates.');
 if(open.some(row=>row.category==='Financial'))add('Financial qualification','High','Financial qualification requires verification.','Confirm turnover, deposits and working capital.');
 if((tender.scope??'').length<35)add('Scope clarification','Medium','The stored scope has limited detail.','Review drawings and request written clarifications.');
 if(tender.value&&estimate.total>tender.value)add('Estimate exceeds tender value','High','The estimate exceeds the recorded tender value.','Review quantities, supplier rates and allowances.');
 if(documents.some(doc=>doc.analysis?.requirements['Contract conditions']?.length))add('Contract conditions','Medium','Contract terms were flagged in an attachment.','Review the extracted clauses against the tender pack.');
 if(!documents.length||!requirements.length)add('Incomplete tender file','Medium','Documents or requirements are missing.','Upload the tender pack and prepare a checklist.');
 if(open.length>=5)add('Documentation workload','Medium',open.length+' open requirements need coordination.','Assign owners and internal cutoffs.');
 return risks;
}
export function generateBidRecommendation({tender,requirements,estimate,risks,decision}){
 const range=n=>Math.round(Math.max(0,Math.min(100,n)));
 const factors=[
  ['Eligibility',readiness(requirements.filter(r=>['Registration','Experience','Technical'].includes(r.category))),20],
  ['Profitability',estimate.subtotal&&tender.value?range(50+500*(tender.value-estimate.total)/tender.value):0,15],
  ['Previous experience',decision.experience,10],['Timeline',range(days(tender.deadline)*10),15],
  ['Documentation readiness',readiness(requirements),15],['Project complexity',100-decision.complexity,5],
  ['Financial readiness',decision.financial,10],['Risk level',risks.reduce((s,r)=>Math.min(s,{Low:100,Medium:65,High:25,Critical:0}[r.severity]),100),10]
 ].map(([name,value,weight])=>({name,value,weight}));
 const score=Math.round(factors.reduce((s,f)=>s+f.value*f.weight/100,0));
 return {score,factors,recommendation:days(tender.deadline)<=0||score<50?'Not recommended':score>=75&&factors[0].value>=75&&factors[1].value>=50&&factors[7].value>=65?'Recommended — Bid':'Review carefully'};
}
export const aiService={extractRequirements,generateTenderSummary,analyzeTenderDocument,analyzeTenderRisk,generateBidRecommendation};
