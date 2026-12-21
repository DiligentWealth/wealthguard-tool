import {establishRetirementReserves,runSimulation} from './engine';
import {newRecoveryState} from './quarterlyRules';

test('staggered household establishes cash and preservation reserves at final employment retirement',()=>{
  const params={
    totalPortfolio:1000000,allocations:{cashSavings:3,termDeposit:0,incomePortfolio:0,balancedPortfolio:50,growthPortfolio:47},
    accumulationAllocations:{cashSavings:3,balancedPortfolio:50,growthPortfolio:47},
    returns:{cashSavings:0,capitalPreservation:0,incomeGenerator:0,steadyGrowth:0,strategicGrowth:0},
    accumulationReturns:{cashSavings:0,balancedPortfolio:0,growthPortfolio:0},
    lockedKiwiSaver:[],yearsUntilRetirement:2,yearsUntilClientRetirement:2,
    yearsUntilPartnerRetirement:4,projectionYears:8,annualContribution:0,
    annualIncome:100000,clientWorkingIncome:0,partnerWorkingIncome:100000,
    getSuperForYear:()=>0,inflateSuper:false,annualKsClient:0,annualKsPartner:0,
    incomeReductionEnabled:false,agedCareEnabled:false,
    retirementLumpSums:[],accumulationLumpSums:[],otherIncomeSources:[],
    badFirstYearEnabled:false,legacyTarget:0,cashMonths:4.5,tdYears:1.5,
    cashflowMode:'quarterly',inflationRate:0,autoFullRetirementReserves:true
  };
  const enabled=runSimulation(params);
  const disabled=runSimulation({...params,autoFullRetirementReserves:false});
  expect(enabled[3]['Capital Preservation']).toBe(0);
  expect(enabled[4]['Capital Preservation']).toBeCloseTo(150000,0);
  expect(enabled[4].retirementTransition.targetCash).toBeCloseTo(37500,0);
  expect(enabled[4].retirementTransition.targetTerm).toBeCloseTo(150000,0);
  expect(enabled[4].retirementTransition.totalTransferred).toBeGreaterThan(0);
  expect(enabled[4].Total).toBe(disabled[4].Total);
  expect(disabled[4]['Capital Preservation']).toBe(0);
  expect(disabled[4].retirementTransition).toBeUndefined();
});

test('retirement transition can sell below-peak growth but must disclose forced sales',()=>{
  const state={cash:0,termDep:0,income:10000,balanced:100000,growth:100000};
  const recovery=newRecoveryState();
  recovery.balanced.index=.75; recovery.growth.index=.85;
  const before=Object.values(state).reduce((a,b)=>a+b,0);
  const t=establishRetirementReserves(state,recovery,40000,4.5,1.5);
  expect(t.forcedSales).toBeCloseTo(75000,1);
  expect(t.termAfter).toBeCloseTo(60000,1);
  expect(t.cashAfter).toBeCloseTo(15000,1);
  expect(Object.values(state).reduce((a,b)=>a+b,0)).toBeCloseTo(before,1);
  expect(state.income).toBe(10000);
});

test('locked KiwiSaver and reserves are not converted from non-accessible assets',()=>{
  const state={cash:0,termDep:0,income:0,balanced:0,growth:30000};
  const t=establishRetirementReserves(state,newRecoveryState(),100000,4.5,1.5);
  expect(t.totalTransferred).toBeCloseTo(30000,1);
  expect(t.termAfter).toBe(0);
  expect(state.growth).toBe(0);
});

test('single-person retirement and non-working staggered retirement do not create a second transition',()=>{
  const base={
    totalPortfolio:500000,allocations:{cashSavings:5,termDeposit:0,incomePortfolio:0,balancedPortfolio:50,growthPortfolio:45},
    accumulationAllocations:{cashSavings:5,balancedPortfolio:50,growthPortfolio:45},
    returns:{cashSavings:0,capitalPreservation:0,incomeGenerator:0,steadyGrowth:0,strategicGrowth:0},
    accumulationReturns:{cashSavings:0,balancedPortfolio:0,growthPortfolio:0},
    lockedKiwiSaver:[],yearsUntilRetirement:2,yearsUntilClientRetirement:2,
    yearsUntilPartnerRetirement:2,projectionYears:6,annualContribution:0,
    annualIncome:50000,clientWorkingIncome:0,partnerWorkingIncome:0,
    getSuperForYear:()=>0,inflateSuper:false,annualKsClient:0,annualKsPartner:0,
    cashMonths:4.5,tdYears:1.5,cashflowMode:'quarterly',
    inflationRate:0,autoFullRetirementReserves:true
  };
  expect(runSimulation(base).every(x=>!x.retirementTransition)).toBe(true);
  expect(runSimulation({...base,yearsUntilPartnerRetirement:4}).every(x=>!x.retirementTransition)).toBe(true);
});
