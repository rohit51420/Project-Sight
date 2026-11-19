export const statuses=['Draft','Under Review','Bid Preparation','Submitted','Won','Lost','Archived'];
export const quoteStatuses=['Draft','Under Review','Approved','Sent','Accepted','Rejected'];
export const categories=['Civil','Electrical','Plumbing','Flooring','Painting','Carpentry','False Ceiling','Materials','Labour','Equipment'];
export const complianceStatuses=['Complete','Pending','Missing','Not Applicable'];
export const priorities=['Low','Medium','High','Critical'];
export const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n);
export const date=v=>v?new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(v)):'—';
export const days=v=>Math.ceil((Date.parse(v)+66600000-Date.now())/86400000);
export const active=t=>!['Won','Lost','Archived'].includes(t.status);
export const round=n=>Math.round((n+Number.EPSILON)*100)/100;
export const defaultRates={overhead:8,contingency:5,profit:10,tax:18};
export function totals(items,rates=defaultRates){
 const subtotal=round(items.reduce((sum,i)=>sum+round(i.quantity*i.rate),0));
 const overhead=round(subtotal*rates.overhead/100),contingency=round(subtotal*rates.contingency/100);
 const profit=round((subtotal+overhead+contingency)*rates.profit/100);
 const net=round(subtotal+overhead+contingency+profit),tax=round(net*rates.tax/100);
 return {subtotal,overhead,contingency,profit,tax,total:round(net+tax)};
}
export function readiness(rows){
 const required=rows.filter(r=>r.status!=='Not Applicable');
 return required.length?Math.round(100*required.filter(r=>r.status==='Complete').length/required.length):0;
}
