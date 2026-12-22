import {propertyCashflows} from './propertyPlan.js';
import {incomeEndYear} from './otherIncome.js';
import {retirementTimeline} from './engine.js';
// Reject malformed backups before they reach React or the cash-flow engines.
export function validateScenario(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('Invalid scenario data.');
  const visit = (v, key = '', depth = 0) => {
    if (depth > 8) throw new Error('Scenario nesting is too deep.');
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('Scenario numbers must be finite.');
    if (typeof v === 'string' && v.length > 2000) throw new Error('Scenario text is too long.');
    if (Array.isArray(v) && v.length > 200) throw new Error('Scenario contains too many entries.');
    if (v && typeof v === 'object') Object.entries(v).forEach(([k,x]) => {
      if (['__proto__','constructor','prototype'].includes(k)) throw new Error('Invalid scenario key.');
      visit(x,k,depth+1);
    });
  };
  visit(s);
  for (const key of ['clientName','partnerName']) if (s[key] != null && typeof s[key] !== 'string') throw new Error(key+' must be text.');
  if (s.reportDetails != null) {
    if (!s.reportDetails || typeof s.reportDetails !== 'object' || Array.isArray(s.reportDetails)) throw new Error('Invalid report details.');
    if (s.reportDetails.kind != null && !['review','proposal'].includes(s.reportDetails.kind)) throw new Error('Invalid report type.');
    for (const k of ['goals','commentary','adviceReference']) if (s.reportDetails[k] != null && typeof s.reportDetails[k] !== 'string') throw new Error('Report text must be text.');
  }
  if (s.reviewDate!=null && (typeof s.reviewDate!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.reviewDate))) throw new Error('Invalid review date.');
  if (s.priorScenarioId!=null && typeof s.priorScenarioId!=='string') throw new Error('Invalid prior scenario ID.');
  if (s.cashflowMode != null && !['annual','quarterly'].includes(s.cashflowMode)) throw new Error('Invalid calculation mode.');
  const money = ['clientWorkingIncome','partnerWorkingIncome','cash','termDeposits','annualIncome','contributionAmount','clientSalary','partnerSalary','legacyTarget','agedCareAnnualCost'];
  const numeric = (v,k,min=0,max=1e12,integer=false) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v<min || v>max || (integer && !Number.isInteger(v))) throw new Error('Invalid '+k+'.');
  };
  for (const k of money) if (s[k]!=null) numeric(s[k],k);
  for (const k of ['clientAge','partnerAge','retirementAge','partnerRetirementAge']) if (s[k]!=null) numeric(s[k],k,0,120,true);
  if (s.projectionYears!=null) numeric(s.projectionYears,'projectionYears',1,120,true);
  if (s.inflationRate!=null) numeric(s.inflationRate,'inflationRate',0,5);
  for (const k of ['allocations','accumulationAllocations','returns','accumulationReturns','recSettings','volatilities','mcSettings','giftingThresholds']) {
    if (s[k]!=null) {
      if (typeof s[k]!=='object' || Array.isArray(s[k])) throw new Error('Invalid '+k+'.');
      Object.entries(s[k]).forEach(([key,v])=>numeric(v,key, k.includes('Returns') || k==='returns' || key==='downYearThreshold' ? -100 : 0));
    }
  }
  for (const k of ['useGrossSuper','inflateSuper','clientSuperIneligible','partnerSuperIneligible','ksEnabled','incomeReductionEnabled','agedCareEnabled','badFirstYearEnabled','showTodaysDollars','mcAccumulationEnabled','giftingCalcEnabled','giftingBothApplyingTogether','wealthTransferEnabled']) {
    if (s[k]!=null && typeof s[k] !== 'boolean') throw new Error('Invalid '+k+'.');
  }
  for (const k of ['clientKsRate','clientKsEmployer','partnerKsRate','partnerKsEmployer','incomeReductionPercent','clientEsctRate','partnerEsctRate']) if (s[k]!=null) numeric(s[k],k,0,100);
  for (const k of ['incomeReductionAfterYears','agedCareStartYear','agedCareDurationYears','giftingYearsUntilCare']) if (s[k]!=null) numeric(s[k],k,0,240,true);
  if (s.livingSituation!=null && !['single_alone','single_shared'].includes(s.livingSituation)) throw new Error('Invalid living situation.');
  if (s.contributionFrequency!=null && !['annual','weekly','fortnightly','monthly'].includes(s.contributionFrequency)) throw new Error('Invalid contribution frequency.');
  for (const [k,required] of [['allocations',['cashSavings','termDeposit','incomePortfolio','balancedPortfolio','growthPortfolio']],['accumulationAllocations',['cashSavings','balancedPortfolio','growthPortfolio']],['returns',['cashSavings','capitalPreservation','incomeGenerator','steadyGrowth','strategicGrowth']],['accumulationReturns',['cashSavings','balancedPortfolio','growthPortfolio']]]) {
    if (s[k]) required.forEach(key=>numeric(s[k][key],key,k.includes('Returns') || k==='returns' ? -100 : 0));
  }
  for (const k of ['currentInvestments','accumulationLumpSums','retirementLumpSums']) {
    if (s[k]!=null && !Array.isArray(s[k])) throw new Error(k+' must be a list.');
    const ids = new Set();
    (s[k]||[]).forEach(item=>{
      if (ids.has(item?.id)) throw new Error('Duplicate entry ID.');
      ids.add(item?.id);
      if (!item || typeof item!=='object') throw new Error('Invalid '+k+' entry.');
      numeric(item.amount,'amount');
      numeric(item.id,'entry ID',0,Number.MAX_SAFE_INTEGER,true);
      if (item.label!=null && typeof item.label!=='string') throw new Error('Entry labels must be text.');
      if (k!=='currentInvestments') {
        const year = k==='accumulationLumpSums' ? item.year : item.yearFromRetirement;
        numeric(year,'lump-sum year',0,240,true);
        if (!['deposit','withdrawal'].includes(item.type)) throw new Error('Invalid lump-sum type.');
      }
    });
  }
  if (s.otherIncomeSources != null && !Array.isArray(s.otherIncomeSources)) throw new Error('Other income must be a list.');
  const otherIds=new Set();
  const clientYears=Math.max(0,(s.retirementAge??65)-(s.clientAge??60));
  const partnerYears=Math.max(0,(s.partnerRetirementAge??((s.partnerAge??60)+clientYears))-(s.partnerAge??60));
  const yearsUntilRetirement=retirementTimeline(clientYears,partnerYears,!!s.partnerName?.trim()).first;
  if(s.propertyPlan!=null && (typeof s.propertyPlan!=='object'||Array.isArray(s.propertyPlan)||typeof s.propertyPlan.enabled!=='boolean')) throw new Error('Invalid home equity plan.');
  const property=propertyCashflows(s.propertyPlan,yearsUntilRetirement,s.projectionYears??30);
  if(property.error) throw new Error(property.error);
  for (const source of s.otherIncomeSources||[]) {
    if (!source || typeof source!=='object' || Array.isArray(source)) throw new Error('Invalid other income entry.');
    numeric(source.id,'other income ID',0,Number.MAX_SAFE_INTEGER,true);
    if(otherIds.has(source.id))throw new Error('Duplicate other income ID.');otherIds.add(source.id);
    if(typeof source.label!=='string')throw new Error('Other income description must be text.');
    numeric(source.amount,'other income amount');
    if(!['monthly','annual'].includes(source.frequency))throw new Error('Invalid other income frequency.');
    numeric(source.startYear,'other income start year',0,240,true);
    if(source.endYear!=null){numeric(source.endYear,'other income end year',0,240,true);if(source.endYear<source.startYear)throw new Error('Other income must end on or after its start year.');}
    if(typeof source.inflate!=='boolean')throw new Error('Invalid other income inflation setting.');
    if(source.endWithDeposit && (typeof source.endWithDeposit!=='string' || !/^(accumulation|retirement):[0-9]+$/.test(source.endWithDeposit)))throw new Error('Invalid linked income deposit.');
    const end=incomeEndYear(source,{...s,yearsUntilRetirement});
    if(source.amount>0 && end<source.startYear)throw new Error('Other income starts on or after its linked equity-release deposit. Review the timing.');
  }
  return s;
}

