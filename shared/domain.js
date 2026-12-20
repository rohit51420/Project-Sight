export const statuses=['Draft','Under Review','Bid Preparation','Submitted','Won','Lost','Archived'];
export const quoteStatuses=['Draft','Under Review','Approved','Sent','Accepted','Rejected'];
export const categories=['Civil','Electrical','Plumbing','Flooring','Painting','Carpentry','False Ceiling','Materials','Labour','Equipment'];
export const complianceStatuses=['Complete','Pending','Missing','Not Applicable'];
export const priorities=['Low','Medium','High','Critical'];
export const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n);
export const date=v=>v?new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(v)):'—';
export const days=v=>Math.ceil((Date.parse(v)+66600000-Date.now())/86400000);
export const active=t=>!['Won','Lost','Archived'].includes(t.status);
export const defaultRates={overhead:8,contingency:5,profit:10,tax:18};

function parseDecimal(value){
 const num=Number(value??0);
 if(!Number.isFinite(num))return {int:0n,scale:0};
 const str=num.toString().toLowerCase();
 const [coeff,expStr]=str.split('e');
 const exp=expStr?Number(expStr):0;
 const neg=coeff.startsWith('-');
 const clean=neg?coeff.slice(1):coeff;
 const [whole,frac='']=clean.split('.');
 const digits=(whole+frac).replace(/^0+/,'')||'0';
 let int=BigInt(digits);
 if(neg&&int!==0n)int=-int;
 let scale=frac.length-exp;
 if(scale<0){
  int*=10n**BigInt(-scale);
  scale=0;
 }
 return {int,scale};
}

function roundToPaise(int,scale){
 if(scale<=2)return int*(10n**BigInt(2-scale));
 const divisor=10n**BigInt(scale-2);
 const half=divisor/2n;
 const neg=int<0n;
 const abs=neg?-int:int;
 const q=abs/divisor;
 const r=abs%divisor;
 const rounded=r>=half?q+1n:q;
 return neg?-rounded:rounded;
}

const fromPaise=paise=>Number(paise)/100;

export function round(n){
 const parsed=parseDecimal(n);
 return fromPaise(roundToPaise(parsed.int,parsed.scale));
}

export function lineAmountPaise(quantity,rate){
 const q=parseDecimal(quantity);
 const r=parseDecimal(rate);
 return roundToPaise(q.int*r.int,q.scale+r.scale);
}

export function lineAmount(quantity,rate){
 return fromPaise(lineAmountPaise(quantity,rate));
}

function percentOfPaise(basePaise,percent){
 const p=parseDecimal(percent);
 return roundToPaise(basePaise*p.int,p.scale+4);
}

export function totals(items,rates=defaultRates){
 const r={...defaultRates,...rates};
 const subtotalPaise=items.reduce((sum,i)=>sum+lineAmountPaise(i.quantity,i.rate),0n);
 const overheadPaise=percentOfPaise(subtotalPaise,r.overhead);
 const contingencyPaise=percentOfPaise(subtotalPaise,r.contingency);
 const profitPaise=percentOfPaise(subtotalPaise+overheadPaise+contingencyPaise,r.profit);
 const netPaise=subtotalPaise+overheadPaise+contingencyPaise+profitPaise;
 const taxPaise=percentOfPaise(netPaise,r.tax);
 const totalPaise=netPaise+taxPaise;
 return {
  subtotal:fromPaise(subtotalPaise),
  overhead:fromPaise(overheadPaise),
  contingency:fromPaise(contingencyPaise),
  profit:fromPaise(profitPaise),
  tax:fromPaise(taxPaise),
  total:fromPaise(totalPaise)
 };
}

export function readiness(rows){
 const required=rows.filter(r=>r.status!=='Not Applicable');
 return required.length?Math.round(100*required.filter(r=>r.status==='Complete').length/required.length):0;
}
