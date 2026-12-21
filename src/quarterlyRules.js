// WealthGuard Quarterly Income Model rules. Market recovery uses nominal net total-return
// indices, independent of transfers/withdrawals. Annual return paths are smoothed
// into monthly effective returns; this does not simulate intrayear volatility.
const EPS = 1e-8;
export function newRecoveryState() {
  return Object.fromEntries(['income','balanced','growth'].map(k=>[k,{index:1,peak:1}]));
}
export function recovered(recovery,k) { return recovery[k].index >= recovery[k].peak - EPS; }
export function allMarketsDown(recovery) { return ['income','balanced','growth'].every(k=>!recovered(recovery,k)); }
export function investmentBucketsExhausted(state) { return ['income','balanced','growth'].every(k=>state[k] <= EPS); }
function take(state,k,amount) { const paid=Math.min(Math.max(0,state[k]),Math.max(0,amount));state[k]-=paid;return paid; }
function takeGrowthByWeight(state,keys,amount) {
  const total=keys.reduce((a,k)=>a+Math.max(0,state[k]),0);
  const target=Math.min(Math.max(0,amount),total);
  if(total>0) keys.forEach(k=>{state[k]-=target*Math.max(0,state[k])/total;});
  return target;
}
function takeRecoveredGrowth(state,recovery,amount) {
  return takeGrowthByWeight(state,['balanced','growth'].filter(k=>recovered(recovery,k)),amount);
}
export function quarterlyLumpWithdrawal(state,recovery,amount) {
  let remaining=amount;
  remaining-=take(state,'cash',remaining);
  if(allMarketsDown(recovery)) remaining-=take(state,'termDep',remaining);
  // Preserve the regular income-paying bucket when a one-off capital expense can
  // be met from growth assets that have recovered to their prior return peaks.
  remaining-=takeRecoveredGrowth(state,recovery,remaining);
  remaining-=take(state,'income',remaining);
  // Reserve is also available once all three investment buckets are exhausted.
  if(investmentBucketsExhausted(state)) remaining-=take(state,'termDep',remaining);
  return amount-remaining;
}
// A large capital withdrawal can leave Income below its normal funding target.
// Restore it immediately (rather than after a full year of quarterly payments),
// using only growth assets that satisfy the existing market-recovery rule.
export function restoreIncomeAfterLump(state,recovery,incomeTarget) {
  if (!recovered(recovery,'income')) return 0;
  const transferred=takeRecoveredGrowth(state,recovery,Math.max(0,incomeTarget-state.income));
  state.income+=transferred;
  return transferred;
}
export function runQuarterlyYear({state,recovery,annualReturns,annualNeed,incomeTarget,termTarget,record=true}) {
  const monthly=Object.fromEntries(Object.entries(annualReturns).map(([k,v])=>[k,Math.max(0,1+v/100)**(1/12)]));
  const quarters=[];let actual=0;
  for(let quarter=1;quarter<=4;quarter++) {
    const required=annualNeed/4;
    const down=allMarketsDown(recovery);
    let remaining=required,fromTerm=0,fromIncome=0;
    if(down) {fromTerm=take(state,'termDep',remaining);remaining-=fromTerm;}
    fromIncome=take(state,'income',remaining);remaining-=fromIncome;
    // When Income Generator is empty or underfunded, draw the remaining
    // quarterly spending gap from growth assets that have recovered to their
    // previous total-return peaks. These proceeds go into Cash, not spending
    // directly, so the monthly cash-flow audit remains consistent.
    const fromGrowth=takeRecoveredGrowth(state,recovery,remaining);
    remaining-=fromGrowth;
    const exhausted=investmentBucketsExhausted(state);
    if(exhausted && remaining>0) {const extra=take(state,'termDep',remaining);fromTerm+=extra;remaining-=extra;}
    // Genuine last resort: draw from unrecovered growth only if existing Cash
    // plus all permitted Income / Capital Preservation transfers cannot meet
    // this quarter's actual spending. This is a forced sale at depressed prices,
    // not a reserve top-up or a claim that the strategy avoided sequence risk.
    // In particular, do not treat a temporarily empty Income Generator bucket
    // as an unfunded retirement when substantial liquid growth assets exist.
    const forcedGrowthSale=takeGrowthByWeight(
      state,
      ['balanced','growth'].filter(k=>!recovered(recovery,k)),
      Math.max(0,remaining-state.cash)
    );
    remaining-=forcedGrowthSale;
    state.cash+=fromTerm+fromIncome+fromGrowth+forcedGrowthSale;
    let spent=0;
    for(let month=0;month<3;month++) {
      for(const k of Object.keys(state))state[k]*=monthly[k];
      for(const k of ['income','balanced','growth']) {
        recovery[k].index*=monthly[k];
        recovery[k].peak=Math.max(recovery[k].peak,recovery[k].index);
      }
      const paid=take(state,'cash',annualNeed/12);spent+=paid;actual+=paid;
    }
    if(record)quarters.push({quarter,required,fromIncome,fromGrowth,forcedGrowthSale,fromTerm,transferred:fromIncome+fromGrowth+forcedGrowthSale+fromTerm,spent,shortfall:Math.max(0,required-spent) < 1e-7 ? 0 : Math.max(0,required-spent),allMarketsDown:down,investmentBucketsExhausted:exhausted,cashClosing:state.cash});
  }
  // Review annually. Rebuild Income first, then the depleted emergency reserve.
  // Income itself must have recovered before growth is sold to replenish it.
  let incomeRefill=0,termRefill=0;
  if(recovered(recovery,'income')) {
    incomeRefill=takeRecoveredGrowth(state,recovery,Math.max(0,incomeTarget-state.income));
    state.income+=incomeRefill;
  }
  if(['income','balanced','growth'].every(k=>recovered(recovery,k))) {
    termRefill=takeRecoveredGrowth(state,recovery,Math.max(0,termTarget-state.termDep));
    state.termDep+=termRefill;
  }
  return {state,recovery,actual,shortfall:Math.max(0,annualNeed-actual) < 1e-7 ? 0 : Math.max(0,annualNeed-actual),quarters,incomeRefill,termRefill};
}
export const QUARTERLY_RULES_TEXT = 'Quarterly top-ups are scheduled for the 15th of the first month of each quarter, allowing time for cash distributions to settle into the portfolio. Transfer one quarter of the annual spending gap after NZ Super, working income and other income into Cash Savings, then pay spending monthly. The additional cash buffer is not extra spending. For this projection, transfers are approximated at quarter start; the exact day and distribution settlement dates are not separately modelled. Use Capital Preservation first only while Income Generator and both growth buckets are below their previous nominal net total-return peaks. Otherwise use Income Generator, then recovered Steady Growth and Strategic Growth assets if Income Generator cannot cover the quarterly transfer. If Income Generator and both growth buckets are exhausted, Capital Preservation can also fund ongoing spending. If Cash plus permitted safe transfers cannot meet essential quarterly spending, sell only the minimum needed from unrecovered growth as an explicitly reported last resort; this incurs sequence risk. Refill Income Generator annually from recovered growth buckets only when Income Generator has recovered; then restore Capital Preservation to its initial retirement target once all three market buckets have recovered. Refill targets are fixed nominal amounts, increased by allocated new deposits and any separately recorded final-retirement reserve transition. Available KiwiSaver is split equally between Income Generator and the two growth buckets; its Income share increases the Income refill target. If permitted funding and Cash run out, record a spending shortfall rather than automatically sell unrecovered growth assets.';

