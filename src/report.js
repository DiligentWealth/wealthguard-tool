import {propertyCashflows} from './propertyPlan.js';
import {incomeEndYear} from './otherIncome';
import { HORIZONS, brandAsset } from './brand';
import { normaliseAllocations, runMonteCarlo } from './engine';

export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => new Intl.NumberFormat('en-NZ',{style:'currency',currency:'NZD',maximumFractionDigits:0}).format(Number(n)||0);
const pct = (n, digits = 1) => `${Number(n || 0).toFixed(digits)}%`;
const chunks = (a,n) => Array.from({length:Math.ceil(a.length/n)},(_,i)=>a.slice(i*n,(i+1)*n));
let assetsPromise;
export function loadReportAssets(){
  if(!assetsPromise) assetsPromise = Promise.all(['diligent-logo.png','wealthguard-logo.png','report-hero.jpg',...['inter','manrope'].flatMap(f=>[400,600,700].map(w=>`fonts/${f}-latin-${w}-normal.woff2`))].map(async name=>{
    const res=await fetch(brandAsset(name)); if(!res.ok) throw new Error(`Report asset unavailable: ${name}`);
    const blob=await res.blob(); const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});return [name,data];
  })).then(Object.fromEntries).catch(e=>{assetsPromise=null;throw e;});
  return assetsPromise;
}
function chart(data, series, label, calendarStart=null, shade=false){
  const w=640,h=180,l=64,r=18,t=20,b=38;
  const max=Math.max(1,...data.flatMap(d=>series.map(s=>Number(d[s.key])||0)))*1.08;
  const maxYear=Math.max(1,...data.map(d=>d.year));
  const x=y=>l+(w-l-r)*y/maxYear, y=v=>h-b-(h-t-b)*v/max;
  let svg=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHTML(label)}"><title>${escapeHTML(label)}</title>`;
  for(let i=0;i<=4;i++){const v=max*i/4;svg+=`<line x1="${l}" x2="${w-r}" y1="${y(v)}" y2="${y(v)}" stroke="#DFE2E7"/><text x="${l-8}" y="${y(v)+4}" text-anchor="end">${v>=1e6?(v/1e6).toFixed(1)+'m':Math.round(v/1000)+'k'}</text>`;}
  for(let i=0;i<=4;i++){const v=Math.round(maxYear*i/4);svg+=`<text x="${x(v)}" y="${h-17}" text-anchor="middle">${calendarStart===null?v:calendarStart+v}</text>`;}
  if(shade)data.filter(d=>d.shortfall>0.01).forEach(d=>{svg+=`<rect x="${x(d.year)}" y="${t}" width="${Math.max(0,x(Math.min(maxYear,d.year+1))-x(d.year))}" height="${h-b-t}" fill="#F4DAD3" opacity=".65"/>`;});
  series.forEach(s=>{svg+=`<path d="${data.map((d,i)=>`${i?'L':'M'}${x(d.year).toFixed(2)},${y(Number(d[s.key])||0).toFixed(2)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.5"${s.dash?` stroke-dasharray="${s.dash}"`:""}/>`;});
  svg+=`<text x="${w/2}" y="${h-1}" text-anchor="middle">${calendarStart===null?'Years from today':'Calendar year'}</text></svg>`;
  return svg+`<div class="legend">${series.map(s=>`<span><i style="background:${s.color}"></i>${escapeHTML(s.label)}</span>`).join('')}</div>`;
}
function monteCarloFan(bands){
  if(!bands?.length) return '';
  const w=640,h=240,l=64,r=18,t=16,b=38;
  const max=Math.max(1,...bands.map(d=>d.p90))*1.08;
  const maxYear=Math.max(1,...bands.map(d=>d.year));
  const x=v=>l+(w-l-r)*v/maxYear,y=v=>h-b-(h-t-b)*v/max;
  const points=(rows,key)=>rows.map((d,i)=>`${i?'L':'M'}${x(d.year).toFixed(2)},${y(d[key]).toFixed(2)}`).join(' ');
  const area=(low,high,color)=>`<path d="${points(bands,high)} ${points([...bands].reverse(),low).replace(/^M/,'L')} Z" fill="${color}"/>`;
  let svg=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Monte Carlo investment balance range in future dollars"><title>Monte Carlo investment balance range in future dollars</title>`;
  for(let i=0;i<=4;i++){const v=max*i/4;svg+=`<line x1="${l}" x2="${w-r}" y1="${y(v)}" y2="${y(v)}" stroke="#DFE2E7"/><text x="${l-8}" y="${y(v)+4}" text-anchor="end">${v>=1e6?(v/1e6).toFixed(1)+'m':Math.round(v/1000)+'k'}</text>`;const year=Math.round(maxYear*i/4);svg+=`<text x="${x(year)}" y="${h-17}" text-anchor="middle">${year}</text>`;}
  svg+=area('p10','p90','#DEE6F0')+area('p25','p75','#91A9C6')+`<path d="${points(bands,'p50')}" fill="none" stroke="#293A61" stroke-width="3"/><text x="${w/2}" y="${h-1}" text-anchor="middle">Years from today</text></svg>`;
  return svg+'<div class="legend"><span><i style="background:#293A61"></i>Median (50th percentile)</span><span><i style="background:#91A9C6"></i>Middle 50% (25th–75th)</span><span><i style="background:#DEE6F0"></i>Middle 80% (10th–90th)</span></div>';
}
function shortfallHistogram(mc,yearsUntilRetirement){
  const counts=new Map();
  mc.depletionYears.forEach(year=>{const start=Math.floor((year-yearsUntilRetirement)/5)*5;counts.set(start,(counts.get(start)||0)+1);});
  const bins=[...counts].sort((a,b)=>a[0]-b[0]);
  if(!bins.length) return '<p class="note">Every test met the planned spending, one-off payments and savings target.</p>';
  const w=640,h=130,l=40,b=32,t=12,space=(w-l-12)/bins.length,max=Math.max(...bins.map(x=>x[1]));
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Number of simulations by first unmet target, in years from first retirement"><title>Number of simulations by first unmet target, in years from first retirement</title>${bins.map(([year,count],i)=>{const height=(h-b-t-14)*count/max;const x=l+i*space+space*.15;return `<rect x="${x}" y="${h-b-height}" width="${space*.7}" height="${height}" fill="#D5A65A"/><text x="${x+space*.35}" y="${h-b-height-5}" text-anchor="middle">${count}</text><text x="${x+space*.35}" y="${h-17}" text-anchor="middle">${year}–${year+4}</text>`;}).join('')}<text x="${w/2}" y="${h-1}" text-anchor="middle">Years from first retirement</text></svg>`;
}
function table(headers,rows){return `<table><thead><tr>${headers.map(h=>`<th>${escapeHTML(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(c=>`<td>${escapeHTML(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}
function metric(label,value,note=''){return `<div class="metric"><small>${escapeHTML(label)}</small><strong>${escapeHTML(value)}</strong><span>${escapeHTML(note)}</span></div>`;}
// Always include a simulation using the same inputs as the exported report.
export function resolveReportMonteCarlo(cached, signature, params, requestedRuns) {
  const n = Math.max(100, Math.min(5000, Math.round(requestedRuns) || 1000));
  if (cached?.reportSignature === signature && cached.numSims === n &&
      Number.isFinite(cached.successRate) && cached.bands?.length === params.yearsUntilRetirement + params.projectionYears + 1 &&
      Array.isArray(cached.depletionYears)) return cached;
  const result = runMonteCarlo(params, n);
  if (!Number.isFinite(result.successRate) || result.bands.length !== params.yearsUntilRetirement + params.projectionYears + 1) {
    throw new Error('Monte Carlo results could not be calculated. Please check the plan and try again.');
  }
  return {...result, reportSignature: signature};
}

export function buildReportHTML(p,assets,options={}){
  const s=p.scenario,d=p.projectionData;
  const names=[s.clientName,s.partnerName].filter(n=>n?.trim()).join(' & ')||'Retirement scenario';
  const date=new Date(s.reviewDate ? s.reviewDate+'T12:00:00Z' : (p.generatedAt||Date.now())).toLocaleDateString('en-NZ',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const years=p.yearsUntilRetirement;
  const last=d[d.length-1];
  const first=d.find(row=>row.year===years)||d[0];
  const allocationAmounts=s.cashflowMode === 'quarterly' ? first.bucketBalances : p.retirementAllocDollars;
  const weights=s.cashflowMode === 'quarterly' ? Object.fromEntries(HORIZONS.map(b=>[b.key,first.accessibleTotal>0 ? (allocationAmounts?.[b.key] || 0)*100/first.accessibleTotal : 0])) : normaliseAllocations(s.allocations);
  const details=p.reportDetails||s.reportDetails||{};
  const business=p.reportBusiness||{};
  const proposal=details.kind==='proposal';
  const textBlock=(title,value)=>value?.trim()?`<h3>${escapeHTML(title)}</h3><p class="user-text">${escapeHTML(value)}</p>`:'';
  const pages=[];
  const add=(title,sub,body)=>pages.push({title,sub,body});
  const todayYear=Number((s.reviewDate||p.generatedAt||new Date().toISOString()).slice(0,4));
  const real=(v,y)=>v/Math.pow(1+(s.inflationRate??2)/100,y);
  const joint=Boolean(s.partnerName?.trim());
  const people=[{name:s.clientName||'Client',age:s.clientAge,retire:s.retirementAge,ks:p.annualKsClient},...(joint?[{name:s.partnerName,age:s.partnerAge,retire:s.partnerRetirementAge,ks:p.annualKsPartner}]:[])];
  const property=propertyCashflows(s.propertyPlan,years,last.year-years,s.accumulationLumpSums||[],s.retirementLumpSums||[]);
  if(property.error)throw new Error(property.error);
  const eventsAll=[...property.accumulationLumpSums.map(e=>({...e,at:e.year})),...property.retirementLumpSums.map(e=>({...e,at:years+e.yearFromRetirement}))].filter(e=>e.amount>0);
  const futureAdditions=eventsAll.filter(e=>e.type==='deposit').reduce((a,e)=>a+e.amount,0);
  const maxKnown=Number.isFinite(p.maxSustainableIncome);
  const firstMiss=d.find(x=>x.shortfall>0.01||x.lumpSumShortfall>0.01);
  const depleted=d.find(x=>x.year>=years&&x.Total<=0);
  const ageLabel=y=>people.map(x=>x.name+' '+(x.age+y)).join(' / ');
  const cap=(v)=>Math.max(0,Math.min(100,v));
  const bar=(parts)=>'<div class="story-bar">'+parts.filter(x=>x.amount>0).map(x=>'<span style="flex:'+x.amount+';background:'+x.color+'"></span>').join('')+'</div>';
  const lineItems=parts=>parts.map(x=>'<div class="story-line"><span><i style="background:'+x.color+'"></i>'+escapeHTML(x.label)+'</span><b>'+money(x.amount)+'</b></div>').join('');
  const colors=['#94A3B8','#72A8B0','#C99B52','#526D91','#243958'];
  const preview=Boolean(p.sourcePreview);
  add('Your retirement outlook',proposal?'Your retirement strategy':'Your retirement review',`
    <p class="lead">${escapeHTML(names)}, your plan brings together your investments, income and lifestyle goals for the years ahead. ${years===0?'Retirement spending starts in the current model year.':`Your first retirement is modelled in ${todayYear+years}.`}</p>
    <div class="metrics story-metrics">${metric('Investments today',money(p.totalPortfolio),'Including KiwiSaver')}${metric('Desired spending',money(s.annualIncome/52)+'/wk','Today’s dollars')}${metric('Estimated maximum income',maxKnown?money(p.maxSustainableIncome/52)+'/wk':'Not available','Estimate, not guaranteed income')}${metric('At first retirement',money(p.portfolioAtRetirement),'Future dollars')}${metric('Future capital additions',money(futureAdditions),'Money expected in future')}${metric('At end of plan',money(last.Total),`Future dollars · ${todayYear+last.year}`)}</div>
    <div class="callout"><strong>${p.planFunded?'On track under the modelled assumptions':'Your plan needs further review'}</strong><p>${p.planFunded?'The model meets the recorded spending, one-off payments and remaining-balance target.':`The current projection does not fully meet the recorded targets. ${firstMiss&&!preview?`The first unmet payment is modelled in ${todayYear+firstMiss.year} (${escapeHTML(ageLabel(firstMiss.year))}).`:''} Modelled cumulative spending and one-off shortfalls total ${money(p.totalShortfall)} in future dollars; this is not a lump sum needed today.`}</p></div>
    ${textBlock('Your retirement objectives',details.goals)}
    <p class="note">Planning estimates only, not a promise or a recommendation. See Important information and limitations at the end. ${preview?'Some source figures are not available in this preview.':''}</p>
    ${s.useGrossSuper?'<p class="note"><strong>NZ Super before tax:</strong> You may need to withdraw more from your investments once tax is taken out.</p>':''}
  `);
  const holdings=Array.isArray(s.currentInvestments)?s.currentInvestments.filter(i=>joint||i.id!==2).filter(i=>i.amount>0).map(i=>[i.id===1?people[0].name+' KiwiSaver':i.id===2?people[1].name+' KiwiSaver':i.label||'Other investment',i.amount]):null;
  if(holdings){if(s.cash>0)holdings.push(['Cash savings',s.cash]);if(s.termDeposits>0)holdings.push(['Term deposits',s.termDeposits]);}
  const totalHoldings=holdings?.reduce((sum,x)=>sum+x[1],0);
  const netContrib=(p.annualContribution||0)*years;
  const ksContrib=people.reduce((sum,x)=>sum+(x.ks||0)*Math.min(years,Math.max(0,x.retire-x.age)),0);
  const preEvents=eventsAll.filter(e=>e.at<years).reduce((a,e)=>a+(e.type==='deposit'?e.amount:-e.amount),0);
  const increase=p.portfolioAtRetirement-p.totalPortfolio;
  add('Your financial position today','Where you are now',`
    <p class="lead">Your starting investments are the foundation of this retirement plan.</p>
    ${holdings?table(['Investment or account','Current value'],[...holdings.map(x=>[x[0],money(x[1])]),['Total investment balance',money(p.totalPortfolio)]]):`<div class="callout"><strong>${money(p.totalPortfolio)} recorded total</strong><p>Individual investment and KiwiSaver balances were not included in the supplied report. The live calculator will populate this table from the original holdings.</p></div>`}
    ${holdings&&Math.abs(totalHoldings-p.totalPortfolio)>1?'<p class="note">Please check these account balances. They do not add up to the total used in your plan.</p>':''}
    ${!preview?`<div class="metrics">${metric('Accessible today',money(d[0].accessibleTotal))}${metric('KiwiSaver not yet accessible',money(d[0].lockedKiwiSaver))}</div>`:''}
    <h3>Building towards first retirement</h3>
    ${bar([{amount:p.totalPortfolio,color:'#243958'},{amount:Math.max(0,increase),color:'#C99B52'}])}
    ${lineItems([{label:'Investments today',amount:p.totalPortfolio,color:'#243958'},{label:'Projected net change',amount:increase,color:'#C99B52'}])}
    ${table(['What contributes to the change','Amount'],[['Regular contributions',money(netContrib)],['KiwiSaver contributions',money(ksContrib)],['Scheduled net capital payments before retirement',money(preEvents)],['Estimated growth and other changes',money(increase-netContrib-ksContrib-preEvents)],['Projected balance at first retirement',money(p.portfolioAtRetirement)]])}
    <p class="note">Projected retirement values are in future dollars. The growth figure is the net change after savings and planned payments.</p>
  `);
  if(property.plan.enabled){
    const home=property.plan,release=property.release,now=property.rows[0],later=property.rows[years],end=property.rows.at(-1);
    add('Your home and property equity','An additional source of financial security',`
      <p class="lead">Your home is shown separately from your investments. It could give you more options later in life, but you can only spend its value if you release money from it.</p>
      <div class="metrics">${metric('Home value today',money(home.homeValue))}${metric('Mortgage owing',money(home.mortgageBalance))}${metric('Home equity today',money(now.equity))}</div>
      ${table(['Home equity','Estimated value'],[['At first retirement',money(later.remainingEquity)],['At end of plan',money(end.remainingEquity)],['Annual home price growth',home.growthRate+'%']])}
      ${property.rows.every(row=>row.equity>=0&&row.remainingEquity>=0)?chart(property.rows,[{key:'equity',label:'Without downsizing',color:'#526D91'},{key:'remainingEquity',label:'With selected plan',color:'#72A8B0'}],'Estimated home equity',todayYear):''}
      ${release?`<h3>Possible downsizing in ${todayYear+release.year}</h3>${table(['Estimated sale and purchase','Amount'],[['Home sale price',money(release.home)],['Pay off mortgage',money(release.mortgage)],['Money kept for your next home',money(release.retained)],['Selling and moving costs',money(release.costs)],['Net money added to investments',money(release.amount)]])}<p>${release.amount>0?'The retirement projection includes this money as a one-off investment addition.':'These assumptions do not leave any money to invest, so no sale is modelled.'}</p>`:'<p>No sale or equity release is included in your retirement income. Your home remains a separate asset.</p>'}
      <p class="note">Future dollar values. Mortgage repayments are not included automatically.</p>
    `);
  }
  const milestones=[...people.flatMap(x=>[{at:Math.max(0,x.retire-x.age),label:x.name+' retires',note:'Age '+x.retire},{at:Math.max(0,65-x.age),label:x.name+(x.age>65?' is over 65':' reaches 65'),note:'Assumed KiwiSaver access; NZ Super subject to eligibility'}]),...eventsAll.map(e=>({at:e.at,label:e.label||'One-off payment',note:(e.type==='deposit'?'Assumed addition: ':'Planned withdrawal: ')+money(e.amount)})),...(s.incomeReductionEnabled?[{at:years+s.incomeReductionAfterYears,label:'Planned lifestyle spending reduces',note:s.incomeReductionPercent+'% reduction in regular spending'}]:[]),{at:last.year,label:'End of planning horizon',note:ageLabel(last.year)}].filter(x=>x.at<=last.year).sort((a,b)=>a.at-b.at);
  add('Your retirement journey','Your goals and milestones',`
    <p class="lead">The timing of retirement, income changes and major spending matters as much as the amount invested.</p>
    <div class="timeline">${milestones.map(x=>`<div class="timeline-row"><b>${todayYear+x.at}</b><strong>${escapeHTML(x.label)}</strong><small>${escapeHTML(x.note)}</small></div>`).join('')}</div>
    <p class="note">Estimated dates and future payment amounts.</p>
  `);
  const firstIncome=[{label:'Employment income',amount:real(first.employmentIncome||0,years),color:'#526D91'},{label:'NZ Super',amount:real(first.superIncome||0,years),color:'#72A8B0'},{label:'Other retirement income',amount:real(first.otherIncome||0,years),color:'#94A3B8'},{label:'Investment withdrawals needed',amount:real(first.drawdownRequired||0,years),color:'#C99B52'}];
  const phaseYears=[...new Set([years,...people.map(x=>Math.max(0,x.retire-x.age)),...people.map(x=>Math.max(0,65-x.age))])].filter(y=>y>=years&&y<last.year).sort((a,b)=>a-b);
  add('How your retirement income is funded','Your lifestyle and income',`
    <div class="metrics">${metric('Weekly target',money(s.annualIncome/52))}${metric('Monthly target',money(s.annualIncome/12))}${metric('Annual target',money(s.annualIncome))}</div>
    <h3>First retirement year · today’s dollars</h3>${bar(firstIncome)}${lineItems(firstIncome)}
    <h3>How your income changes</h3>
    ${table(['Year / ages','Work income','NZ Super','Other income','Investment draw needed'],phaseYears.map(y=>{const x=d.find(v=>v.year===y);return [todayYear+y+' · '+ageLabel(y),...['employmentIncome','superIncome','otherIncome','drawdownRequired'].map(k=>money(preview&&y!==years?Math.round(real(x[k]||0,y)/100)*100:real(x[k]||0,y)))];}))}
    <p class="note">All figures are shown in today’s dollars, so they reflect what money can buy now. If you earn more than you spend, we have not assumed that you invest the extra money. Large one-off expenses and any added care costs are separate from your regular spending. NZ Super payments are subject to eligibility.</p>
    ${preview?'<p class="note"><strong>Preview only:</strong> First-year figures come from the earlier report. Later figures are estimates read from its chart.</p>':''}
    ${s.incomeReductionEnabled?`<div class="callout"><strong>Later retirement</strong><p>Regular spending is assumed to fall by ${s.incomeReductionPercent}% after ${s.incomeReductionAfterYears} retirement years, to ${money(s.annualIncome*(1-s.incomeReductionPercent/100)/52)} per week in today’s dollars.</p></div>`:''}
  `);
  // A review begun from a saved plan compares historical expected balances
  // with the updated portfolio at the same calendar dates (nominal NZD).
  if(p.historicalReview?.rows?.length) {
    const h=p.historicalReview;
    const common=h.rows.filter(row=>Number.isFinite(row.previous));
    if(common.length) {
      const now=common[0];
      const difference=now.current-now.previous;
      add('Progress against the previous plan','Review-date investment comparison',`
        <p class="lead">This review updates your financial position as at ${escapeHTML(h.reviewDate)} and compares it with the projection recorded on ${escapeHTML(h.priorDate)}.</p>
        <div class="metrics">${metric('Updated investment balance',money(now.current),'At new review date')}${metric('Previously projected balance',money(now.previous),'Expected at the same date')}${metric('Difference',money(difference),'Not investment performance alone')}</div>
        <h3>Updated projection versus previous expectations</h3>
        ${chart(common,[{key:'current',label:'Updated review plan',color:'#293A61'},{key:'previous',label:'Previous plan forecast',color:'#c07820',dash:'7 4'}],'Comparison of investment projections from the review date')}
        <p class="note">Your original plan (${escapeHTML(h.priorName)}) has not changed. Both lines show the dollar amounts at the future dates shown, without adjusting for rising prices. Any difference may come from savings, withdrawals, returns, fees or changes to the plan. It does not show investment performance alone. Figures between review dates are estimated.</p>
      `);
    }
  }
  add('Five buckets. One strategy.','How WealthGuard organises your investments',`
    <p class="lead">WealthGuard organises investments according to the period in which the money may be needed, from nearer-term spending through to longer-term retirement needs.</p>
    
    <div class="allocation-bar">${HORIZONS.map((b,i)=>`<span style="width:${weights[b.key]}%;background:${colors[i]}"></span>`).join('')}</div>
    ${table(['Bucket','Purpose','Allocation','Amount'],HORIZONS.map(b=>[b.label,b.purpose,pct(weights[b.key]),money(allocationAmounts?.[b.key])]))}
    <p class="note">Allocation at first retirement in future dollars. Locked KiwiSaver (${money(first.lockedKiwiSaver)}) is excluded.</p>
    <div class="flow"><div class="flow-dark">Steady Growth + Strategic Long Term Growth</div><b>↓</b><div class="flow-gold">Income Generator · replenish when conditions permit</div><b>↓</b><div class="flow-pair"><div>Capital Preservation<br><small>Reserve in weaker markets</small></div><div>Cash Savings<br><small>Regular top-ups</small></div></div><b>↓</b><div class="flow-dark">Your bank account · regular retirement income</div></div><h3>Supporting regular spending</h3><p>Regular withdrawals would generally be met first from the investments allocated for nearer-term spending. Your adviser will review how and when those investments should be replenished, taking account of your spending needs, remaining investments and market conditions.</p>
    <p>Keeping money for near-term spending may reduce the need to sell longer-term investments when markets fall.</p>
  `);
  const reserveTransition=d.find(x=>x.retirementTransition)?.retirementTransition;
  if(reserveTransition) add('Protective reserves at final retirement','Employment-to-retirement transition',`
    <p>When the last working partner stops receiving employment income, the projection establishes Cash and Capital Preservation reserves based on the spending gap after NZ Super and other income.</p>
    <div class="metrics">${metric('Investment-funded spending gap',money(reserveTransition.annualGap),'Annual spending gap in transition-year dollars')}${metric('Cash target',money(reserveTransition.targetCash),'For near-term withdrawals')}${metric('Capital Preservation target',money(reserveTransition.targetTerm),'For emergency reserve')}</div>
    <p>Transferred from accessible growth investments: <strong>${money(reserveTransition.totalTransferred)}</strong>. Amount sold while below previous return peak: <strong>${money(reserveTransition.forcedSales)}</strong>. This reallocation leaves total wealth unchanged but may realise losses in weak markets. Locked KiwiSaver remains excluded.</p>
    <p class="note">This shows how money could be moved between buckets. It is not an instruction to buy or sell investments. Your adviser can change this approach to suit your plan.</p>
  `);
  const realRows=d.map(r=>({...r,...Object.fromEntries(['Total','accessibleTotal','lockedKiwiSaver','drawdownRequired','drawdownActual','employmentIncome','superIncome','otherIncome'].map(k=>[k,real(r[k]||0,r.year)]))}));
  add('Your future investment and income outlook','Retirement projections',`
    <h3>Investment balances · today’s purchasing power</h3>${chart(realRows,[{key:'Total',label:'Total investments',color:'#243958'},{key:'accessibleTotal',label:'Accessible investments',color:'#526D91',dash:'6 3'},{key:'lockedKiwiSaver',label:'Locked KiwiSaver',color:'#C99B52'}],'Projected portfolio balances',todayYear,true)}
    <h3>Annual investment withdrawals · today’s purchasing power</h3>${chart(realRows.slice(0,-1),[{key:'drawdownRequired',label:'Needed',color:'#243958'},{key:'drawdownActual',label:'Available from investments',color:'#C99B52',dash:'6 3'}],'Investment withdrawals',todayYear,true)}
    <p class="note">The pink areas show years when your investments may not cover all your planned regular spending. Balances are shown at the start of each year. The last point shows the money left at the end of the plan. One-off payments are shown separately.</p>
    ${preview?'<p class="note"><strong>Preview only:</strong> These charts are estimates taken from the earlier report, not new calculations.</p>':''}
    <p class="note">The main projection assumes steady investment returns. ${p.mcResults?'See the Monte Carlo section for different market outcomes.':''}</p>
  `);
  add('Is your retirement plan sustainable?','Decisions and trade-offs',`
    <div class="metrics">${metric('Target weekly spending',money(s.annualIncome/52))}${metric('Estimated maximum weekly income',maxKnown?money(p.maxSustainableIncome/52):'Not available')}${metric('Weekly gap to target',maxKnown?money(Math.max(0,s.annualIncome-p.maxSustainableIncome)/52):'Not available')}</div>
    ${maxKnown?`<div class="story-bar"><span style="width:${cap(p.maxSustainableIncome/Math.max(s.annualIncome,1)*100)}%;background:#243958"></span></div><p class="note">Estimated maximum income assumes steady returns; it is not a recommended spending amount.</p>`:''}
    <div class="metrics">${metric('First year money falls short',firstMiss&&!preview?String(todayYear+firstMiss.year):preview?'Not confirmed':'None modelled',firstMiss&&!preview?ageLabel(firstMiss.year):'')}${metric('Investments run out',depleted&&!preview?String(todayYear+depleted.year):preview?'Not confirmed':'Not modelled',depleted&&!preview?ageLabel(depleted.year):'')}${metric('End balance target',money(s.legacyTarget),'Future dollars; $0 means no minimum entered')}</div>
    <h3>Options to explore with your adviser</h3><ul><li>Review spending and travel priorities.</li><li>Compare different retirement dates and income sources.</li><li>Test the effect of delayed or reduced future capital receipts.</li><li>Allow for investment volatility, longer retirement and care costs.</li></ul>
    <p class="note">${p.mcResults?'The Monte Carlo section shows how your plan could perform if investment returns rise and fall over time.':'Monte Carlo results are not available in this document.'} ${p.comparison?'See the comparison of other retirement options.':'Other retirement options have not been compared in this report.'} A test of poor investment returns in the first year: ${s.badFirstYearEnabled?'included; see assumptions':'not included'}.</p>
  `);
  add('Investment return assumptions','The basis of your projection',`
    ${table(['Bucket','Return during retirement / year','Return before retirement / year'],HORIZONS.map(b=>[b.label,pct(s.returns[b.returnKey],2),['cashSavings','balancedPortfolio','growthPortfolio'].includes(b.key)?pct(s.accumulationReturns[b.key],2):'Not used']))}
    <h3>Returns after fees and tax</h3><p>Your adviser’s return assumptions allow for the assumed tax, fund, platform and advice fees. These costs are already reflected in the projection and are not deducted again.</p>
    <h3>Before retirement</h3>${table(['Bucket','Illustrated allocation'],HORIZONS.filter(b=>['cashSavings','balancedPortfolio','growthPortfolio'].includes(b.key)).map(b=>[b.label,pct(normaliseAllocations(s.accumulationAllocations)[b.key])]))}
    <p class="note">These are the investment mix and expected returns used until retirement. KiwiSaver that cannot yet be withdrawn uses the same settings until the person is expected to be able to access it.</p>
    <p class="note">Talk to your adviser about whether the proposed investment mix suits your circumstances, goals and ability to withstand losses.</p>
  `);
  if(s.cashflowMode === 'quarterly') {
    const audit=d.find(x=>x.year===p.yearsUntilRetirement)?.quarters || [];
    add('Quarterly retirement transfers','Quarterly Income Model',`
      <p>This table uses the current calculator plan: total annual spending of <strong>${money(s.annualIncome)}</strong> in today’s dollars, including NZ Super. Investment withdrawals cover the shortfall after NZ Super, any working income and recorded other income. The cash buffer is not additional spending. Comparison scenarios are shown separately on the comparison page.</p>
      <p>First retirement year, in future dollars. Transfers are modelled at the start of each quarter; spending is paid monthly. See How the projection works for transfer timing and the funding rules.</p>
      ${table(['Quarter','Required transfer','From Income Generator','Recovered growth','Forced growth sale','From Capital Preservation','Spending paid','Spending shortfall'],audit.map(q=>[q.quarter,money(q.required),money(q.fromIncome),money(q.fromGrowth||0),money(q.forcedGrowthSale||0),money(q.fromTerm),money(q.spent),money(q.shortfall)]))}
      <p class="note">A missed top-up may be covered by cash already held. A spending shortfall means there was not enough cash for a planned monthly payment.</p>
       <h3>Forced sales across the projection</h3><p>Total forced sales from unrecovered growth: <strong>${money(d.reduce((sum,row)=>sum+(row.quarters||[]).reduce((a,q)=>a+(q.forcedGrowthSale||0),0),0))}</strong> in future-year dollars (undiscounted cumulative total). These are not additional spending or guaranteed distributions.</p>
      <p class="note">The appendix explains how each bucket is topped up.</p>
    `);
  }
  const assumptions=[
    ['Calculation mode',s.cashflowMode === 'quarterly' ? 'Quarterly Income Model' : 'Annual Income Model'],
    ['Inflation',`${s.inflationRate ?? 2}% a year from today for retirement spending and additional care costs; actual living costs may increase differently.`],
    ['Regular contributions',`${money(p.annualContribution)} a year; end when the first person retires.`],
    ['KiwiSaver at access',s.cashflowMode === 'quarterly' ? 'Each person’s available KiwiSaver is split equally between Income Generator, Steady Growth and Strategic Long Term Growth. None is allocated directly to Cash or Capital Preservation.' : 'Released KiwiSaver follows the selected allocation weights.'],
    ['KiwiSaver contributions',`${money(p.annualKsClient)} client; ${money(p.annualKsPartner)} partner a year. Each stops at that person’s retirement in this projection.`],
    ['KiwiSaver access','Assumed at each person’s age 65. Actual eligibility and restrictions need to be confirmed.'],
    ['NZ Super',`${s.useGrossSuper?'Gross':'After-tax M tax-code'} rates dated 1 April 2026; ${s.inflateSuper?`future increases modelled at ${s.inflationRate ?? 2}% a year; actual NZ Super also reflects wage growth`:'payments held fixed'}. Client ${s.clientSuperIneligible?'excluded':'assumed eligible from 65'}; partner ${s.partnerSuperIneligible?'excluded':'assumed eligible from 65 if joint'}.`],
    ['Spending reduction',s.incomeReductionEnabled?`${s.incomeReductionPercent}% after ${s.incomeReductionAfterYears} years from first retirement.`:'No reduction included.'],
    ['Additional care costs',s.agedCareEnabled?`${money(s.agedCareAnnualCost)} a year in today’s dollars, from year ${s.agedCareStartYear} after first retirement, ${s.agedCareDurationYears?`for ${s.agedCareDurationYears} years`:'ongoing'}.`:'No additional care-cost provision included.'],
    ['First-year market stress',s.badFirstYearEnabled?`${pct(s.badFirstYearShockPercent)} return applied to Steady Growth and Strategic Long Term Growth in the first retirement year.`:'Not included.'],
    ['Money remaining at the end',s.legacyTarget>0?`${money(s.legacyTarget)} target in future dollars.`:'$0 minimum target entered in this projection.']
  ];
  add('Your plan assumptions','Understanding the calculation',`${table(['Assumption','What is included'],assumptions)}
    ${!(s.legacyTarget>0)?'<p class="note">A $0 target means no minimum amount has been set to leave at the end of your plan. It is not a recommendation to spend all your money.</p>':''}
    `);
  const methodBlock=(title,body)=>`<div class="method-block"><h3>${title}</h3><p>${body}</p></div>`;
  add('How the projection works','Appendix · modelling methodology',`
    ${s.cashflowMode==='quarterly'?
      methodBlock('1. Paying your retirement income','Each quarter, the model transfers one quarter of the annual spending gap (after NZ Super, employment and other income) into Cash Savings. Spending is paid monthly. Top-ups are planned for the 15th of the first month of each quarter; the model uses the start of the quarter instead and does not model distribution settlement. The cash buffer is not extra spending.')+
      methodBlock('2. Where top-ups come from','If Income Generator and both growth buckets are all below their previous return peaks, use Capital Preservation first. Otherwise use Income Generator, then recovered Steady Growth and Strategic Long Term Growth. Capital Preservation can also be used if all three market buckets are exhausted.')+
      methodBlock('3. When markets fall','If Cash and the permitted transfers cannot meet essential quarterly spending, sell only the minimum needed from growth investments that have not recovered. These forced sales are reported separately. If money still runs short, record missed spending rather than automatically sell more unrecovered growth.')+
      methodBlock('4. Rebuilding the reserves','Review Income Generator annually and refill it from recovered growth only once Income Generator has recovered. Restore Capital Preservation to its initial retirement target once all three market buckets have recovered. Refill targets are fixed dollar amounts, increased by allocated new deposits and any final-retirement reserve transition.')+
      methodBlock('5. KiwiSaver and new money','Available KiwiSaver is split equally between Income Generator and the two growth buckets. The Income Generator share increases its refill target. Contributions and one-off payments are applied at the start of their selected year.')+
      methodBlock('6. How investment returns are modelled','Annual returns are converted to effective monthly rates. Simulated market returns are smoothed within each year, so price swings within the year are not separately tested. Recovery is measured against previous dollar-value net total-return peaks, not account balances affected by withdrawals. Ages and inflation update annually.'):
      methodBlock('1. Starting each year','Contributions and one-off payments are applied at the start of each model year.')+
      methodBlock('2. Investment returns and spending','The model applies annual investment returns, followed by annual spending withdrawals. It does not model the exact timing of cash flows through the year.')+
      methodBlock('3. Updating the plan','Ages and inflation update annually. Actual cash flows, returns and outcomes may differ from the model.')}
    <p class="note">See Important information and limitations for the assumptions that apply to the whole report.</p>`);
  const events=[...property.accumulationLumpSums.filter(e=>e.amount>0).map(e=>[e.label||'Before-retirement payment',e.type==='deposit'?'Money added':'Money withdrawn',`Year ${e.year} from today`,money(e.amount)]),...property.retirementLumpSums.filter(e=>e.amount>0).map(e=>[e.label||'Retirement payment',e.type==='deposit'?'Money added':'Money withdrawn',`Year ${e.yearFromRetirement} after first retirement`,money(e.amount)])];
  chunks(events,12).forEach((rows,i)=>add('Planned additions and withdrawals',i?'One-off payments · continued':'One-off payments',`${table(['Description','Payment','Timing','Amount'],rows)}<p class="note">Estimated amounts in the selected year, without further inflation. Payments are modelled at the start of the year.</p>`));
  if(p.mcResults){const mc=p.mcResults;add('What if investment returns vary?','Exploring uncertainty',`
    <p class="lead">Poor returns early in retirement can have a lasting effect, particularly when money is being withdrawn at the same time.</p><p>A Monte Carlo simulation tests your retirement plan against many different patterns of investment returns. This helps us see how your plan could hold up in good and bad markets.</p>
    <p class="note">A test of poor returns in the first retirement year is ${s.badFirstYearEnabled?`included at ${pct(s.badFirstYearShockPercent)} for Steady Growth and Strategic Long Term Growth`:"not included"}.</p>
    <div class="metrics">${metric('Scenarios meeting all targets',pct(mc.successRate*100))}${metric('Scenarios tested',Number(mc.numSims).toLocaleString('en-NZ'))}${metric('Scenarios missing at least one target',Number(mc.depletionYears.length).toLocaleString('en-NZ'))}</div>
    <p>Meeting all targets means covering the spending, one-off withdrawals and remaining-balance target in this report. Other scenarios miss at least one target; this does not necessarily mean investments are exhausted.</p>
    <p class="note">The percentage is the share of tests that met every goal, not a guaranteed chance of success.</p>
    <h3>Market fluctuation assumptions</h3>${table(['Bucket','Assumed annual variability'],[['Income Generator',pct(s.volatilities.incomeGenerator)],['Steady Growth',pct(s.volatilities.steadyGrowth)],['Strategic Long Term Growth',pct(s.volatilities.strategicGrowth)]])}
    <p class="note">These figures show how much investment returns can rise or fall from year to year in the tests. Market changes before retirement are ${s.mcAccumulationEnabled?'included':'not included'}. ${s.cashflowMode === 'quarterly' ? 'The quarterly model looks at whether investments have recovered from earlier losses. The annual model’s market-fall rule is not used.' : `The withdrawal-rule down-year threshold is ${pct(s.mcSettings.downYearThreshold)}.`}</p>
    <p class="note">Cash Savings and Capital Preservation use fixed returns in the simulation.</p>
  `);
    if(mc.bands?.length){const end=mc.bands[mc.bands.length-1];add('The range of simulated outcomes','Monte Carlo simulation graphs',`
      <h3>Investment balances across simulated outcomes · future dollars</h3>${monteCarloFan(mc.bands)}
      <p class="note">Dark shading: middle 50% of results. Light shading: middle 80%. Dark blue line: middle result.</p>
      <div class="metrics">${metric('Lower end balance',money(end.p10),'10th percentile')}${metric('Median end balance',money(end.p50),'50th percentile')}${metric('Upper end balance',money(end.p90),'90th percentile')}</div>
      <h3>When simulated runs first missed a target</h3>${shortfallHistogram(mc,years)}
      <p class="note">Each bar counts tests that first missed a goal in that five-year period. A missed goal does not always mean money ran out.</p>
    `);}
  }
  if((s.otherIncomeSources||[]).length) add('Other retirement income','Income outside your investments',`${table(['Source','Net amount','Years from today','Inflation'],s.otherIncomeSources.map(source=>{
    const end=incomeEndYear(source,{...s,yearsUntilRetirement:years});
    return [source.label||'Other income',money(source.amount)+(source.frequency==='monthly'?' / month':' / year'),`${source.startYear}–${Number.isFinite(end)?end:'ongoing'}${source.endWithDeposit?' · ends before linked deposit':''}`,source.inflate?`${s.inflationRate??2}% p.a. from today`:'Fixed amount'];
  }))}<p class="note">This is income left after tax, expenses and loan payments. It helps pay for retirement during the years shown; extra income is not automatically invested. Year 0 means today, and the last year is included. If income ends when you release property equity, it stops before the money is added. Investment income already counted in returns is not counted again.</p>`);
  if(p.comparison){const c=p.comparison;const cols=c.columns;
    const rows=[['Calculation mode',...cols.map(x=>x.summary.cashflowMode === 'quarterly' ? 'Quarterly Income Model' : 'Annual Income Model')],...(c.agesDiffer ? [['Current ages (client / partner)',...cols.map(x=>`${x.summary.clientAge}${x.summary.partnerName ? ` / ${x.summary.partnerAge}` : ''}`)],['Ages at comparison end',...cols.map(x=>`${x.summary.clientAge+c.endYears}${x.summary.partnerName ? ` / ${x.summary.partnerAge+c.endYears}` : ''}`)]] : []),['Client retirement age',...cols.map(x=>x.summary.retirementAge)],['Partner retirement age',...cols.map(x=>x.summary.partnerName?x.summary.partnerRetirementAge:'—')],["Spending / year (today’s dollars)",...cols.map(x=>money(x.summary.annualIncome))],['Balance at first retirement¹',...cols.map(x=>money(x.summary.portfolioAtRetirement))],['Available at first retirement¹',...cols.map(x=>money(x.summary.accessibleAtRetirement))],["First-year withdrawal needed (today’s dollars)",...cols.map(x=>money(x.summary.firstYearDrawdown))],['Spending / withdrawal shortfalls¹',...cols.map(x=>money(x.summary.totalShortfall))],['Balance at common end date¹',...cols.map(x=>money(x.summary.finalBalance))],['Remaining-balance target¹',...cols.map(x=>money(x.summary.legacyTarget))],['Remaining-balance target met?',...cols.map(x=>x.summary.legacyMet?'Yes':'No')]];
    const comparisonEvents=cols.flatMap(x=>[
      ...(x.data?.accumulationLumpSums||[]).filter(e=>e.amount>0).map(e=>[x.label,e.label||'Before-retirement payment',e.type==='deposit'?'Money added':'Money withdrawn',`Year ${e.year} from today`,money(e.amount)]),
      ...(x.data?.retirementLumpSums||[]).filter(e=>e.amount>0).map(e=>[x.label,e.label||'Retirement payment',e.type==='deposit'?'Money added':'Money withdrawn',`Year ${x.summary.yearsUntilRetirement+e.yearFromRetirement} from today`,money(e.amount)]),
      ...(x.summary.propertyModel?.release?.amount>0?[[x.label,'Net proceeds from downsizing','Money added',`Year ${x.summary.propertyModel.release.year} from today`,money(x.summary.propertyModel.release.amount)]]:[]),
      ...(x.data?.contributionAmount>0&&x.summary.yearsUntilRetirement>0?[[x.label,'Regular contributions','Money added',`Before first retirement (year ${x.summary.yearsUntilRetirement})`,`${money(x.data.contributionAmount)} / ${x.data.contributionFrequency||'annual'}`]]:[])
    ]);
    add('Comparing your retirement options','Scenario comparison',`<p>Each column uses its own saved inputs. Its spending target includes NZ Super; investment withdrawals cover the remaining shortfall. The main report and quarterly transfer table use the current calculator inputs.</p><p>All scenarios end ${c.endYears} years from today, at age ${c.finalAge} for Scenario A’s younger client${cols[0].summary.partnerName?'':' (or the client if single)'}. Earlier retirement generally means fewer contribution years and more withdrawal years.</p>
      ${c.warnings?.length?`<p class="note"><strong>Check the selected scenarios:</strong> ${escapeHTML(c.warnings.join(' '))} All scenarios use the same number of years from today; final ages may differ.</p>`:''}<p class="note">${cols.map((x,i)=>`${['A','B','C'][i]}: ${escapeHTML(x.label)}`).join(' · ')}</p>
      ${table(['Comparison',...cols.map((x,i)=>`Scenario ${['A','B','C'][i]}`)],rows).replace('<table>','<table class="comparison-table">')}
      ${chart(c.chart,cols.map((x,i)=>({key:'scenario'+i,label:`Scenario ${['A','B','C'][i]}`,color:['#293A61','#f97316','#16a34a'][i],dash:['','7 3','2 3'][i]})),'Investment balances compared to a common end date')}
      ${comparisonEvents.length?`<h3>Payments included in the comparison</h3>${table(['Scenario','Payment / event','Direction','Timing','Amount'],comparisonEvents)}<p class="note">These payments can change how much money you have over time. One-off payments are shown at the amount entered. Regular savings are shown at the frequency selected. Payments are treated as happening at the start of the chosen year.</p>`:''}
      <p class="note">¹ Future dollars are the estimated amounts at the dates shown. They may buy less than the same amount today. A shortfall is money the plan cannot provide to cover planned spending or payments.</p>
      <p class="note">Each option may use different spending, investments, payments or retirement dates. Check what has changed before comparing the results. ${cols.some(x=>!(x.summary.legacyTarget>0))?"A $0 end balance target means no minimum has been set. It is not a recommendation to spend all your money. ":""}${c.differences.length?'Other financial inputs differ: '+escapeHTML(c.differences.join(', '))+'.':'Retirement dates are the only financial inputs changed; the comparison end date is aligned.'}</p>
      <p class="note">${c.relativeEvents?'If retirement dates change, planned payments, care costs, spending reductions and the first-year market test may move to different years too. ':''}These estimates use set assumptions. They do not predict what will happen or tell you which option is right for you. Your saved plans have not changed.</p>`);
  }
  add('Keeping your retirement plan up to date','Your review and next steps',`
    <p>This report is a retirement-planning illustration based on the information and assumptions recorded for you. It should be read alongside the advice provided by your adviser${proposal?' and any relevant disclosure information':''}.</p>
    ${textBlock('Adviser observations',details.commentary)}${textBlock('Recommendations',details.recommendations)}${textBlock('Agreed next steps',details.nextSteps)}<h3>Check the information used</h3><p>Please check that your retirement dates, spending, investments, income and other material assumptions have been recorded correctly. Tell your adviser if anything is incorrect or has changed, as this may affect the projection and the advice provided.</p>
    ${textBlock('Related advice document',details.adviceReference)}
    ${proposal?`${textBlock('Disclosure and complaints information',business.disclosureReference)}<h3>Fees and disclosure information</h3><p>Your relevant advice and disclosure information explains the fees and costs that apply, adviser remuneration, material conflicts of interest, the scope and limitations of the advice, and the complaints process. Ask your adviser if you would like another copy or anything explained.</p>`:''}
    <h3>Update your plan annually</h3><p>Retirement projections should be reviewed over time because investment values, spending and personal circumstances change. We recommend reviewing and updating your retirement plan annually. Contact us sooner if there is a material change to your financial position, spending, health, employment or family circumstances.</p>
    <div class="callout"><strong>Please ask about anything that is unclear</strong><p>Please ask about anything in this report that you do not understand. It is important that you understand the assumptions, key risks and implications of the advice before deciding whether to proceed.</p></div>
  `);
  if(options.appendix) chunks(d,14).forEach((rows,i)=>add('Your annual projection',`Annual figures · ${i+1}`,`${table(['Year','Investment balance','KiwiSaver not yet available','Employment income','NZ Super','Other income','Withdrawals needed','Projected withdrawals','Projected shortfall'],rows.map(r=>[r.year,money(r.Total),money(r.lockedKiwiSaver),money(r.employmentIncome),money(r.superIncome),money(r.otherIncome),money(r.drawdownRequired),money(r.drawdownActual),money(r.shortfall+r.lumpSumShortfall)]))}<p class="note">Amounts are shown in future dollars. Balances are at the start of each year. Shortfalls include missed spending and one-off payments, but not a missed end-of-plan savings goal. One-off payments are listed separately. The last row shows the money left at the end of the plan.</p>`));
  add('Important information and limitations','About this report',`
    <div class="disclaimer-block"><h3>Planning, not a promise</h3><p>This report is a guide to help you plan, not a promise of future income, returns or balances, or a recommendation to invest. Read it alongside your adviser’s advice. Results may change with returns, inflation, tax, fees, spending or how long you live. Check the recorded information with your adviser and review your plan regularly.</p></div>
    <div class="disclaimer-block"><h3>Dollar values and future payments</h3><p>Today’s dollars show what money can buy now. Future dollars include assumed price changes where relevant. Planned one-off payments use the stated amounts; dates and future receipts such as inheritances or sales are not guaranteed. The estimated growth figure is the change left after savings and planned payments, not a guaranteed return. Scheduled payments are shown before missed payments or changes. Only assets entered into the plan are included.</p></div>
    <div class="disclaimer-block"><h3>Investment risks and the five buckets</h3><p>Investments can lose value. No bucket guarantees income or protects against all losses. Selling investments during a market fall can lock in losses. Projected allocations are estimates. Actual returns, tax, fees and adviser remuneration may differ; see the relevant advice and disclosure information for your actual fees. Discuss risks, costs and alternatives with your adviser before changing investments. Estimated maximum income assumes steady returns and is not a recommended spending amount.</p></div>
    ${property.plan.enabled?`<div class="disclaimer-block"><h3>Home and property equity</h3><p>Home prices may rise or fall. The mortgage balance is held unchanged until the selected repayment year; repayments must be included separately in your spending. Downsizing proceeds are estimates, not a guaranteed sale price or a reverse mortgage. Home equity remains separate unless a planned release is included.</p></div>`:''}
    <div class="disclaimer-block"><h3>Income, care and eligibility</h3><p>NZ Super is subject to eligibility; payment amounts and tax depend on your circumstances and the rules at the time. KiwiSaver access is assumed at age 65, subject to actual eligibility and restrictions. Care costs are estimates; the model does not assess eligibility for government-funded care or other assistance. Extra employment income is not automatically invested and gifts only affect the plan if entered. The model stops at the final year shown.</p><p class="note">NZ Super rate source: workandincome.govt.nz/eligibility/seniors/superannuation/how-much-you-can-get.html</p></div>
    ${p.mcResults?`<div class="disclaimer-block"><h3>Monte Carlo simulations</h3><p>These tests show possible results, not predictions or a proven chance of success. Extreme losses, long downturns and unusual events may be understated. Fixed cash and reserve returns are assumptions, not protection from losses. The chart shows a range of future-dollar results rather than any one investment path. Better or worse outcomes are possible; repeating the tests may produce different results.</p></div>`:''}
  `);
  const appendixTitles=new Set(['Investment return assumptions','Quarterly retirement transfers','Your plan assumptions','How the projection works','Your annual projection','Planned additions and withdrawals','Protective reserves at final retirement']);
  const order=page=>page.title==='Important information and limitations'?3:appendixTitles.has(page.title)?2:page.title==='Keeping your retirement plan up to date'?1:0;
  pages.sort((a,b)=>order(a)-order(b));
  const logo=`<img class="logo" src="${assets['diligent-logo.png']}" alt="Diligent Wealth">`;
  const wealthguardLogo=`<img class="wealthguard-logo" src="${assets['wealthguard-logo.png']}" alt="WealthGuard™">`;
  const total=pages.length+1;
  const footer=i=>`<footer><span>${escapeHTML(names)} · Confidential</span><span>WealthGuard · ${i} / ${total}</span></footer>`;
  const fontCSS=['inter','manrope'].flatMap(f=>[400,600,700].map(w=>`@font-face{font-family:${f};font-style:normal;font-weight:${w};src:url('${assets[`fonts/${f}-latin-${w}-normal.woff2`]}') format('woff2');}`)).join('');
  return `<!doctype html><html lang="en-NZ"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHTML(names)} - WealthGuard Report</title><style>${fontCSS}
.user-text{white-space:pre-wrap;overflow-wrap:anywhere}.comparison-table{font-size:7.5pt}.comparison-table td{padding:1.6mm 2mm}.comparison-table th{padding:2mm}*{box-sizing:border-box}body{margin:0;background:#F2F3F5;color:#202630;font:8.5pt/1.4 Inter,Arial,sans-serif}.controls{max-width:190mm;margin:16px auto;display:flex;gap:16px;align-items:center;padding:0 12px;font-size:10pt}.controls button:disabled{opacity:.6;cursor:wait}.controls button{background:#293A61;color:white;border:0;border-radius:4px;padding:10px 16px;font:inherit;cursor:pointer}.report-page{width:194mm;height:278mm;padding:12mm 12mm 22mm;display:block;position:relative;background:white;margin:18px auto;overflow:hidden;box-shadow:0 2px 10px #0001;}.report-page + .report-page{page-break-before:always}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #DFE2E7;padding-bottom:7mm;margin-bottom:8mm}.logo{width:48mm;height:auto}.wealthguard-logo{display:block;width:100%;height:auto}.report-brand{display:block;width:45mm}.report-brand span{display:block;margin-top:1mm}header small{font-size:8pt;text-align:right;color:#626A76}h1,h2,h3{font-family:Manrope,Arial,sans-serif;color:#293A61;line-height:1.2;letter-spacing:-.025em}h1{font-size:28pt;margin:8mm 0}h2{font-size:23pt;margin:0 0 4mm}h3{font-size:12pt;margin:5mm 0 2.5mm}.eyebrow{text-transform:uppercase;letter-spacing:.16em;font-size:8pt;color:#626A76;margin-bottom:3mm}p{margin:0 0 4mm}.lead{font-size:11pt;color:#626A76;margin-bottom:6mm}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:4mm;margin:5mm 0}.metric{border-top:2px solid #D5A65A;padding:4mm 0}.metric small,.metric span{display:block;line-height:1.3;font-size:8pt;color:#626A76}.metric strong{display:block;font-family:Manrope,Arial,sans-serif;color:#293A61;font-size:17pt;line-height:1.2;margin:2mm 0;overflow-wrap:anywhere}.callout{background:#FAF9F6;border-left:2px solid #D5A65A;padding:5mm;margin:5mm 0}.callout p{margin:2mm 0 0}.note{font-size:8pt;color:#626A76;margin:4mm 0}table{width:100%;border-collapse:collapse;font-size:8pt;table-layout:fixed}th{text-align:left;background:#293A61;color:white;font-weight:600;padding:3mm 2mm}td{padding:2mm 2mm;border-bottom:1px solid #DFE2E7;vertical-align:top;overflow-wrap:anywhere}tr:nth-child(even) td{background:#FAF9F6}footer{margin-top:auto;padding-top:4mm;border-top:1px solid #DFE2E7;display:flex;justify-content:space-between;gap:6mm;font-size:7pt;color:#626A76}.report-page>footer{position:absolute;left:12mm;right:12mm;bottom:16mm;margin:0}header{flex-shrink:0}.report-page main>svg{max-height:95mm}.cover footer{position:absolute;left:12mm;right:12mm;bottom:18mm;margin:0}footer span:first-child{max-width:70%;overflow-wrap:anywhere}.horizon-line{display:flex;justify-content:space-between;margin:5mm 0}.horizon-line div{text-align:center;flex:1}.horizon-line span{display:flex;align-items:center;justify-content:center;width:12mm;height:12mm;margin:0 auto 2mm;border:1px solid #D5A65A;border-radius:50%;color:#293A61}.horizon-line strong{display:block;font-size:8pt;line-height:1.3;padding:0 1mm;color:#293A61}.allocation-bar{display:flex;height:4mm;margin-bottom:5mm}.allocation-bar span{display:block}svg{display:block;width:100%;height:auto}svg text{font-family:Inter,Arial,sans-serif;font-size:11px;fill:#626A76}.legend{display:flex;gap:4mm;flex-wrap:wrap;font-size:7pt;color:#626A76;margin:2mm 0 5mm}.legend i{display:inline-block;width:10px;height:3px;margin-right:5px;vertical-align:middle}.cover{display:flex;padding:0;flex-direction:row;background:#FAF9F6}.cover-art{width:60mm;flex-shrink:0;background:#17243D;display:flex;flex-direction:column}.cover-art img{width:100%;height:auto;display:block}.cover-art p{color:#FAF9F6;padding:12mm 8mm;font-family:Manrope,Arial,sans-serif;font-size:17pt;line-height:1.4}.cover-panel{position:relative;padding:16mm 10mm 28mm;flex:1;min-width:0;display:flex;flex-direction:column}.wordmark{margin:12mm 0 6mm;border-top:1px solid #D5A65A;padding-top:5mm}.cover h1{font-size:29pt;line-height:1.2}.client-name{font-size:15pt;color:#293A61;overflow-wrap:anywhere}.cover-summary{margin:12mm 0;padding-top:5mm;border-top:1px solid #DFE2E7}.cover-summary strong{display:block;font-family:Manrope;font-size:20pt;color:#293A61}.cover-summary small{font-size:8pt;color:#626A76}.cover footer{font-size:7pt}.cover-date{color:#626A76;font-size:9pt}ul{padding-left:5mm}li{margin:4mm 0}@media print{@page{size:A4;margin:8mm}html,body{background:white;margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.controls{display:none}.report-page{margin:0;box-shadow:none;width:194mm;height:278mm;display:block;position:relative;padding:12mm 12mm 22mm;overflow:hidden;page-break-before:always}.report-page.cover{page-break-before:auto}.report-page>footer{position:absolute;left:12mm;right:12mm;bottom:16mm;margin:0}.report-page.cover{display:flex;padding:0;overflow:hidden}.cover-panel{position:relative;padding-bottom:28mm}.cover footer{position:absolute;left:12mm;right:12mm;bottom:18mm;margin:0}header,h2,h3,svg,.metrics{break-inside:avoid}h3{break-after:avoid}}@media screen and (max-width:800px){body{overflow-x:auto}.controls{min-width:700px}}
.story-metrics{grid-template-columns:repeat(2,1fr)}.story-metrics .metric{padding:2mm 0}.story-bar{display:flex;height:7mm;background:#eceff3;border-radius:2mm;overflow:hidden;margin:3mm 0}.story-line{display:flex;justify-content:space-between;align-items:center;gap:4mm;padding:2mm 0;border-bottom:1px solid #DFE2E7}.story-line i{display:inline-block;width:3mm;height:3mm;border-radius:1mm;vertical-align:middle;margin-right:2mm}.timeline{border-left:2px solid #D5A65A;padding-left:4mm;margin:5mm 0}.timeline-row{display:grid;grid-template-columns:18mm 1fr;gap:3mm;padding:2.5mm 0;border-bottom:1px solid #e5e7eb}.timeline-row b{color:#293A61}.timeline-row small{display:block;color:#626A76;font-size:8pt}.flow{text-align:center;margin:4mm 0;display:flex;flex-direction:column;gap:1mm}.flow-dark,.flow-gold,.flow-pair>div{padding:2mm;border-radius:2mm;font-weight:600}.flow-dark{background:#243958;color:white}.flow-gold{background:#e5c893;color:#243958}.flow-pair{display:flex;gap:2mm}.flow-pair>div{flex:1;background:#edf1f4}.flow small{font-size:7.5pt;font-weight:400}.report-page{padding:9mm 12mm 20mm}header{padding-bottom:4mm;margin-bottom:5mm}h2{font-size:21pt;margin-bottom:3mm}h3{margin:3.5mm 0 2mm}p{margin-bottom:3mm}.lead{margin-bottom:4mm}.metrics{margin:3mm 0;gap:3mm}.metric{padding:2.5mm 0}.note{margin:2.5mm 0}.callout{padding:3.5mm;margin:3mm 0}li{margin:2mm 0}td{padding:1.7mm 2mm}th{padding:2.5mm 2mm}@media print{.report-page{padding:9mm 12mm 20mm}.report-page.cover{padding:0}}
.note{font-size:9.5pt;color:#374151;line-height:1.45}.metric small,.metric span,.legend,.timeline-row small{color:#374151;font-size:9pt}.lead{color:#374151}svg text{fill:#374151}.note strong{color:#293A61}

/* The cover has its own fixed layout in preview and on paper. Keep the footer
   in the same flow as the disclaimer so it cannot float over the text. */
.report-page.cover{display:flex;flex-direction:row;padding:0;align-items:stretch}
.cover-panel{padding:12mm 10mm 9mm;min-height:0}
.cover-panel>*{flex-shrink:0}
.cover-panel .wordmark{margin:7mm 0 4mm;padding-top:4mm}
.cover-panel .wordmark .wealthguard-logo{width:90mm;max-width:100%}
.cover-panel h1{margin:5mm 0}
.cover-panel .cover-summary{margin:6mm 0;padding-top:4mm}
.cover-panel>.note{margin:3mm 0 4mm}
.cover-panel>footer{position:static;margin: auto 0 0;padding-top:3mm;gap:4mm;flex-shrink:0}
.cover-panel>footer span:last-child{white-space:nowrap;flex-shrink:0}
.cover-panel>footer span:first-child{min-width:0;overflow-wrap:anywhere}
.cover.cover-compact .cover-panel{padding-top:9mm}
.cover.cover-compact .wordmark{margin:4mm 0 3mm;padding-top:3mm}
.cover.cover-compact .wordmark .wealthguard-logo{width:78mm}
.cover.cover-compact h1{font-size:25pt;margin:3mm 0}
.cover.cover-compact .client-name{font-size:12pt;line-height:1.2}
.cover.cover-compact .cover-summary{margin:4mm 0;padding-top:3mm}


/* More usable A4 space, matching preview and printed geometry. */
.report-page:not(.cover){padding:8mm 8mm 15mm}
.report-page:not(.cover)>footer{left:8mm;right:8mm;bottom:8mm}
.report-page:not(.cover)>header{padding-bottom:3mm;margin-bottom:4mm}
.timeline{margin:3mm 0;padding-left:3mm}
.timeline-row{grid-template-columns:15mm minmax(0,1fr) minmax(0,1.25fr);align-items:start;gap:3mm;padding:2.3mm 0;line-height:1.4;overflow-wrap:anywhere}
.timeline-row strong{font-size:9.5pt;line-height:1.4}
.timeline-row small{font-size:9pt;line-height:1.45}

.method-block,.disclaimer-block{border-left:2px solid #D5A65A;padding:1.5mm 0 1.5mm 3mm;margin:0 0 2mm;break-inside:avoid}
.method-block h3,.disclaimer-block h3{margin:0 0 1.2mm;font-size:11pt}
.method-block p,.disclaimer-block p{font-size:9.5pt;line-height:1.4;margin:0;color:#374151}
.disclaimer-block .note{margin-top:1.2mm;overflow-wrap:anywhere}
</style></head><body><div class="controls"><button id="print-report" type="button" disabled>Preparing report…</button><span id="report-status" role="status">Please wait for the images, fonts and page layout to finish loading.</span></div>
<section class="report-page cover"><div class="cover-art"><img src="${assets['report-hero.jpg']}" alt="New Zealand lake and mountains"><p>A more intentional approach to wealth.</p></div><div class="cover-panel">${logo}<div class="wordmark">${wealthguardLogo}</div><div class="eyebrow">${s.cashflowMode === 'quarterly' ? 'Quarterly Income Model · ' : 'Annual Income Model · '}${proposal?'Proposed retirement strategy':'Retirement planning illustration'}</div><h1>${proposal?'Your retirement strategy.':'Your retirement review.'}</h1><p class="client-name">${escapeHTML(names)}</p><p class="cover-date">Prepared ${escapeHTML(date)}${business.adviserName?.trim()?`<br>By ${escapeHTML(business.adviserName)}`:''}<br>Diligent Wealth Management Limited</p><div class="cover-summary"><small>Current portfolio</small><strong>${money(p.totalPortfolio)}</strong><small>Weekly retirement spending target · today’s dollars</small><strong>${money(s.annualIncome/52)}</strong></div><p class="note">Prepared to support your retirement review with your adviser. Projected figures are estimates based on the assumptions recorded in this report. They are not guaranteed investment returns, retirement income or future account balances. All amounts are New Zealand dollars.</p>${footer(1)}</div></section>
${pages.map((page,i)=>`<section class="report-page"><header>${logo}<small class="report-brand">${wealthguardLogo}<span>${escapeHTML(date)}</span></small></header><div class="eyebrow">${escapeHTML(page.sub)}</div><h2>${escapeHTML(page.title)}</h2><main>${page.body}</main>${footer(i+2)}</section>`).join('')}
<script>
var printButton=document.getElementById('print-report');
var statusText=document.getElementById('report-status');
function imageReady(image){
  return new Promise(function(resolve,reject){
    function loaded(){
      if(!image.naturalWidth){reject(new Error('A report image could not be loaded.'));return;}
      if(image.decode) image.decode().then(resolve,function(){resolve();});else resolve();
    }
    if(image.complete) loaded();
    else {image.addEventListener('load',loaded,{once:true});image.addEventListener('error',function(){reject(new Error('A report image could not be loaded.'));},{once:true});}
  });
}
function paintReady(){return new Promise(function(resolve){requestAnimationFrame(function(){requestAnimationFrame(resolve);});});}
window.reportReady=Promise.all([
  document.fonts ? document.fonts.ready : Promise.resolve(),
  Promise.all(Array.from(document.images).map(imageReady))
]).then(paintReady).then(function(){
  var all=Array.from(document.querySelectorAll('.report-page:not(.cover)'));
  // Screen and print share the same fixed A4 geometry. Never measure a
  // flex layout that can shrink its header, charts or footer to hide overflow.
  function fits(p){
    var main=p.querySelector('main'),footer=p.querySelector('footer');
    var contentBottom=main.getBoundingClientRect().top+main.scrollHeight;
    return contentBottom<=footer.getBoundingClientRect().top-16;
  }
  for(var index=0;index<all.length;index++){
    var page=all[index],main=page.querySelector('main'),moved=[];
    while(!fits(page)&&main.children.length){
      var node=main.lastElementChild;
      if(node.tagName==='TABLE'&&node.tBodies[0].rows.length>1){
        var row=node.tBodies[0].lastElementChild;
        if(moved[0]&&moved[0].tagName==='TABLE'&&moved[0].dataset.source===String(index)) moved[0].tBodies[0].prepend(row);
        else{var next=node.cloneNode(false);next.dataset.source=String(index);next.append(node.tHead.cloneNode(true));next.append(document.createElement('tbody'));next.tBodies[0].append(row);moved.unshift(next);}
      } else if(node.classList.contains('timeline')&&node.children.length>1){
        var row=node.lastElementChild;
        if(moved[0]&&moved[0].classList.contains('timeline')&&moved[0].dataset.source===String(index)) moved[0].prepend(row);
        else{var next=node.cloneNode(false);next.dataset.source=String(index);next.append(row);moved.unshift(next);}
      } else {moved.unshift(node);node.remove();}
    }
    if(moved.length===1&&moved[0].classList.contains('note')&&main.lastElementChild?.classList.contains('timeline')&&main.lastElementChild.children.length>1){
      var timeline=main.lastElementChild,nextTimeline=timeline.cloneNode(false);
      nextTimeline.append(timeline.lastElementChild);moved.unshift(nextTimeline);
    }
    if(moved.length && main.children.length>1 && /^H[23]$/.test(main.lastElementChild.tagName)) {
      moved.unshift(main.lastElementChild); main.lastElementChild.remove();
    }
    if(moved.length){
      // One unusually tall element receives smaller type; keep its full text.
      if(!main.children.length){main.append(moved.shift());main.style.fontSize='8pt';main.style.lineHeight='1.35';main.querySelectorAll('td').forEach(function(c){c.style.fontSize='7pt';c.style.padding='2mm';});if(!fits(page))throw new Error('A report section is too long for one page. Shorten the adviser commentary and export again.');}
      if(moved.length){var continuation=page.cloneNode(true);var cm=continuation.querySelector('main');cm.replaceChildren.apply(cm,moved);continuation.querySelector('.eyebrow').textContent+=' · continued';page.after(continuation);all.splice(index+1,0,continuation);}
    }
  }
  var sections=Array.from(document.querySelectorAll('.report-page'));
  sections.forEach(function(p,i){p.querySelector('footer span:last-child').textContent='WealthGuard · '+(i+1)+' / '+sections.length;});
  // A long client name may need a smaller cover treatment.
  var cover=sections[0];
  function coverFits(){
    var panel=cover.querySelector('.cover-panel'),note=panel.querySelector('.note');
    var footer=panel.querySelector('footer').getBoundingClientRect();
    var pageBottom=cover.getBoundingClientRect().bottom;
    return note.getBoundingClientRect().bottom<=footer.top-10 &&
      footer.bottom<=pageBottom-28;
  }
  if(!coverFits())cover.classList.add('cover-compact');
  if(!coverFits())throw new Error('The cover details are too long. Shorten the client or adviser name and export again.');
}).then(paintReady).then(function(){
  printButton.disabled=false;
  printButton.textContent='Save as PDF / Print';
  statusText.textContent='Ready. Choose A4, 100% scale, background graphics on and browser headers/footers off. The report includes its own 8 mm page margins. This report contains confidential scenario details.';
}).catch(function(error){
  printButton.textContent='Report not ready';
  statusText.textContent='The report could not finish loading. Close this tab and export it again. '+error.message;
});
// Printing stays in the original click event. Readiness is handled before
// enabling the button, so no asynchronous work precedes the print dialog.
printButton.addEventListener('click',function(){if(printButton.disabled)return;window.print();});
</script></body></html>`;
}


