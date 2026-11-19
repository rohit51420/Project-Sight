import {statuses,quoteStatuses,categories,complianceStatuses,priorities} from './domain.js';
export const fields={
 tenders:[['reference','Tender reference'],['title','Tender title'],['authority','Client / authority'],['department','Department','optional'],['location','Location'],['value','Tender value','number'],['deadline','Submission deadline','date'],['openingDate','Opening date','optionalDate'],['type','Tender type',['Government','Private']],['status','Status',statuses],['assignee','Assigned team member','optional'],['scope','Scope of work','textarea'],['notes','Notes','textarea']],
 boq_items:[['name','Item'],['category','Category',categories],['description','Description','textarea'],['unit','Unit'],['quantity','Quantity','quantity'],['rate','Rate (₹)','number']],
 compliance_requirements:[['name','Requirement'],['category','Category',['Registration','Experience','Technical','Financial','Certificates','Documentation','Submission']],['status','Status',complianceStatuses],['document','Required document','optional'],['missingDocument','Missing document','optional'],['priority','Priority',priorities],['expiry','Expiry date','optionalDate'],['remarks','Remarks','textarea']],
 projects:[['name','Project name'],['client','Client'],['start','Start date','date'],['end','End date','date'],['budget','Budget','number'],['estimated','Estimated cost','number'],['actual','Actual cost','number'],['manager','Project manager'],['status','Status',['Planning','In Progress','On Hold','Complete']],['progress','Progress (%)','percent']],
 project_tasks:[['name','Task name'],['assignee','Assignee'],['start','Start date','date'],['due','Due date','date'],['status','Status',['Pending','In Progress','Complete']],['priority','Priority',priorities]],
 project_milestones:[['name','Milestone'],['due','Date','date'],['status','Status',['Pending','In Progress','Complete']]],
 quotations:[['client','Client'],['project','Project'],['status','Status',quoteStatuses],['terms','Terms and conditions','textarea']],
 rates:[['overhead','Overhead (%)','percent'],['contingency','Contingency (%)','percent'],['profit','Profit (%)','percent'],['tax','Tax (%)','percent']],
 decision:[['experience','Relevant experience (%)','percent'],['complexity','Project complexity (%)','percent'],['financial','Financial readiness (%)','percent']]
};
