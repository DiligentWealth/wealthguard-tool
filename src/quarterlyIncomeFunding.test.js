import {newRecoveryState,runQuarterlyYear,quarterlyLumpWithdrawal} from './quarterlyRules';
import {runSimulation,runMonteCarlo,makeKiwiSaverPools} from './engine';

const ZERO_RETURNS={cash:0,termDep:0,income:0,balanced:0,growth:0};
const emptyState=()=>({cash:0,termDep:0,income:0,balanced:200000,growth:200000});

test('an empty Income Generator uses recovered growth to fund regular spending',()=>{
  const result=runQuarterlyYear({state:emptyState(),recovery:newRecoveryState(),annualReturns:ZERO_RETURNS,
    annualNeed:60000,incomeTarget:0,termTarget:0});
  expect(result.shortfall).toBeCloseTo(0,3);
  expect(result.quarters.every(q=>q.fromGrowth>0)).toBe(true);
  expect(result.quarters.every(q=>q.forcedGrowthSale===0)).toBe(true);
  expect(result.quarters.reduce((n,q)=>n+q.fromGrowth,0)).toBeCloseTo(60000,2);
});

test('cash is spent before an unrecovered growth asset is sold at a loss',()=>{
  const recovery=newRecoveryState();
  recovery.balanced.index=0.8;
  recovery.growth.index=0.8;
  const result=runQuarterlyYear({state:{...emptyState(),cash:15000},recovery,annualReturns:ZERO_RETURNS,
    annualNeed:60000,incomeTarget:0,termTarget:0});
  expect(result.shortfall).toBeCloseTo(0,2);
  expect(result.quarters[0].forcedGrowthSale).toBe(0);
  expect(result.quarters.slice(1).some(q=>q.forcedGrowthSale>0)).toBe(true);
  expect(result.quarters.reduce((n,q)=>n+q.forcedGrowthSale,0)).toBeCloseTo(45000,2);
  expect(result.state.balanced+result.state.growth).toBeCloseTo(355000,2);
});

test('Capital Preservation funds spending before an unrecovered market sale if all markets are down',()=>{
  const recovery=newRecoveryState();
  for(const key of ['income','balanced','growth'])recovery[key].index=0.8;
  const result=runQuarterlyYear({state:{...emptyState(),termDep:60000},recovery,annualReturns:ZERO_RETURNS,
    annualNeed:60000,incomeTarget:0,termTarget:0});
  expect(result.shortfall).toBeCloseTo(0,2);
  expect(result.quarters.every(q=>q.forcedGrowthSale===0)).toBe(true);
  expect(result.quarters.reduce((n,q)=>n+q.fromTerm,0)).toBeCloseTo(60000,2);
});

test('unrecoverable missing assets remain a genuine spending shortfall',()=>{
  const result=runQuarterlyYear({state:{cash:0,termDep:0,income:0,balanced:0,growth:0},
    recovery:newRecoveryState(),annualReturns:ZERO_RETURNS,annualNeed:40000,incomeTarget:0,termTarget:0});
  expect(result.shortfall).toBeCloseTo(40000,2);
  expect(result.quarters.every(q=>q.forcedGrowthSale===0)).toBe(true);
});

test('capital withdrawals still prioritize recovered growth without raiding protected growth',()=>{
  const recovery=newRecoveryState();
  recovery.balanced.index=0.8;recovery.growth.index=0.8;
  const state={cash:0,termDep:70000,income:50000,balanced:80000,growth:100000};
  expect(quarterlyLumpWithdrawal(state,recovery,40000)).toBe(40000);
  expect(state.balanced+state.growth).toBe(180000);
});

// A zero Income allocation with positive growth balances must not be treated as
// zero funding capacity. In the absence of liquid assets the model records the
// sequence-risk sale, while a portfolio that is actually depleted still fails.
test('a two-person retirement with no income sleeve can fund spending from growth',()=>{
  const holdings=[{id:1,amount:120000},{id:2,amount:130000},
    {id:3,amount:510000},{id:4,amount:85000},{id:5,amount:65000},{id:6,amount:170000}];
  const params={
    totalPortfolio:1110000,lockedKiwiSaver:makeKiwiSaverPools(holdings,61,54,true,4,6,0,0),
    yearsUntilRetirement:4,yearsUntilClientRetirement:4,yearsUntilPartnerRetirement:6,
    projectionYears:30,annualContribution:0,annualIncome:100000,annualKsClient:0,annualKsPartner:0,
    clientWorkingIncome:0,partnerWorkingIncome:100000,legacyTarget:0,
    allocations:{cashSavings:2.7,termDeposit:0,incomePortfolio:0,balancedPortfolio:46.6,growthPortfolio:50.7},
    accumulationAllocations:{cashSavings:2.7,balancedPortfolio:46.4,growthPortfolio:50.9},
    returns:{cashSavings:0.25,capitalPreservation:4,incomeGenerator:5,steadyGrowth:5.5,strategicGrowth:7.5},
    accumulationReturns:{cashSavings:0.25,balancedPortfolio:5.5,growthPortfolio:7.5},
    volatilities:{steadyGrowth:10,strategicGrowth:14,incomeGenerator:6},
    mcAccumulationEnabled:true,cashflowMode:'quarterly',inflationRate:0.02,inflateSuper:true,
    getSuperForYear:()=>0,cashMonths:4.5,downYearThreshold:0,
    badFirstYearEnabled:true,badFirstYearShockPercent:-20,
    incomeReductionEnabled:true,incomeReductionAfterYears:20,incomeReductionPercent:20,
    retirementLumpSums:[{yearFromRetirement:3,type:'deposit',amount:100000}]
  };
  const projection=runSimulation(params);
  const firstNeed=projection.find(d=>d.year>=6 && d.drawdownRequired>0);
  expect(firstNeed.drawdownActual).toBeGreaterThan(0);
  expect(firstNeed.shortfall).toBeLessThan(0.01);
  expect(projection.some(d=>d.quarters?.some(q=>q.forcedGrowthSale>0))).toBe(true);
});
