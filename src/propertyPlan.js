// Property is not spendable capital until an explicit downsizing event.
export const DEFAULT_PROPERTY_PLAN = Object.freeze({enabled:false,homeValue:0,mortgageBalance:0,growthRate:3,mortgagePaidYear:null,releaseEnabled:false,releaseYear:10,retainPct:70,saleCostPct:3});
export function propertyCashflows(input, first, duration, accumulation=[], retirement=[]) {
  const plan={...DEFAULT_PROPERTY_PLAN,...input};
  const result={plan,rows:[],release:null,error:null,accumulationLumpSums:accumulation,retirementLumpSums:retirement};
  if (!plan.enabled) return result;
  const valid=(v,min,max,integer=false)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v));
  const horizon=first+duration;
  if (typeof plan.enabled!=='boolean'||typeof plan.releaseEnabled!=='boolean'||!valid(plan.homeValue,0,1e12)||!valid(plan.mortgageBalance,0,1e12)||!valid(plan.growthRate,-20,20)||!(plan.mortgagePaidYear===null||valid(plan.mortgagePaidYear,1,240,true))||!valid(plan.retainPct,0,100)||!valid(plan.saleCostPct,0,100)) {
    return {...result,error:'Check your home value, mortgage, growth rate and downsizing assumptions.'};
  }
  if (plan.releaseEnabled&&!valid(plan.releaseYear,0,horizon-1,true)) return {...result,error:'The downsizing year must be within the years covered by the plan.'};
  const growth=1+plan.growthRate/100;
  for(let year=0;year<=horizon;year++){
    const home=plan.homeValue*Math.pow(growth,year);
    const mortgage=plan.mortgagePaidYear!==null&&year>=plan.mortgagePaidYear?0:plan.mortgageBalance;
    const equity=home-mortgage;
    if(plan.releaseEnabled&&year===plan.releaseYear){
      const retained=Math.max(0,equity)*plan.retainPct/100;
      const costs=home*plan.saleCostPct/100;
      const amount=Math.max(0,equity-retained-costs);
      result.release={year,home,mortgage,equity,retained,costs,amount};
      if(amount>0){
        const event={id:Number.MAX_SAFE_INTEGER,label:'Net proceeds from downsizing home',type:'deposit',amount};
        if(year<first)result.accumulationLumpSums=[...accumulation,{...event,year}];
        else result.retirementLumpSums=[...retirement,{...event,yearFromRetirement:year-first}];
      }
    }
    const sold=result.release?.amount>0&&year>=result.release.year;
    const remainingEquity=sold?result.release.retained*Math.pow(growth,year-result.release.year):equity;
    result.rows.push({year,home,mortgage,equity,remainingEquity});
  }
  return result;
}
