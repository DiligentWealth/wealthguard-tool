import {buildPlanningPreview} from './planningPreview';
import {computeScenarioSummary} from './scenarioSummary';
import {validateScenario} from './scenarioValidation';

const base=()=>({
  clientName:'Example Client', clientAge:55, retirementAge:60,
  cashflowMode:'annual', cash:500000, termDeposits:0,
  currentInvestments:[], annualIncome:40000, projectionYears:25,
  accumulationLumpSums:[{id:11,type:'deposit',label:'Property proceeds',year:1,amount:100000}],
  retirementLumpSums:[{id:12,type:'withdrawal',label:'House renovation',yearFromRetirement:2,amount:50000}],
  inflationRate:2
});

test('planning preview applies edits to both pre-retirement and retirement payments',()=>{
  const source=base();
  const revised=buildPlanningPreview(source,{
    accumulationLumpSums:[{...source.accumulationLumpSums[0],amount:250000}],
    retirementLumpSums:[{...source.retirementLumpSums[0],amount:20000}]
  });
  expect(revised.input.accumulationLumpSums[0].amount).toBe(250000);
  expect(revised.input.retirementLumpSums[0].amount).toBe(20000);
  expect(revised.preview.finalBalance).toBeGreaterThan(revised.baseline.finalBalance);
  expect(source.accumulationLumpSums[0].amount).toBe(100000);
});

test('user-defined inflation changes spending and saved scenario validation',()=>{
  const source=base();
  expect(()=>validateScenario({...source,inflationRate:4})).not.toThrow();
  expect(()=>validateScenario({...source,inflationRate:25})).toThrow();
  const two=computeScenarioSummary(source,{calculateIncomeCeiling:false});
  const four=computeScenarioSummary({...source,inflationRate:4},{calculateIncomeCeiling:false});
  expect(four.projectionData[10].drawdownRequired).toBeGreaterThan(two.projectionData[10].drawdownRequired);
  expect(four.finalBalance).toBeLessThan(two.finalBalance);
});

test('legacy saved scenarios default to 2 percent inflation',()=>{
  const source=base();
  delete source.inflationRate;
  const old=computeScenarioSummary(source,{calculateIncomeCeiling:false});
  const current=computeScenarioSummary({...source,inflationRate:2},{calculateIncomeCeiling:false});
  expect(old.finalBalance).toBe(current.finalBalance);
});
