import {createReviewDraft, reviewElapsedYears, sourceReviewDate, historicalAt, wholeReviewYears} from './scenarioReview';
import {validateScenario} from './scenarioValidation';

const saved={id:'prior-1',savedAt:'2024-01-15T09:00:00Z',data:{
  clientName:'Example Client',clientAge:60,retirementAge:65,
  partnerName:'Partner',partnerAge:62,partnerRetirementAge:66,
  cashflowMode:'quarterly',currentInvestments:[{id:1,amount:50000},{id:2,amount:70000}],
  cash:10000,termDeposits:20000,projectionYears:30,inflationRate:2,
  accumulationLumpSums:[{id:11,label:'Already received',type:'deposit',year:0,amount:25000},{id:12,label:'Future sale',type:'deposit',year:3,amount:100000}],
  retirementLumpSums:[{id:20,label:'Retirement trip',type:'withdrawal',yearFromRetirement:1,amount:30000}]
}};

test('starts new review without overwriting the previous plan or adding past deposits again',()=>{
  const draft=createReviewDraft(saved,'2026-12-15');
  expect(draft.reviewDate).toBe('2026-12-15');
  expect(draft.priorScenarioId).toBe('prior-1');
  expect(draft.clientAge).toBe(62);
  expect(draft.partnerAge).toBe(64);
  expect(draft.cash).toBe(10000); // explicitly still an old input awaiting update
  expect(draft.accumulationLumpSums).toHaveLength(1);
  expect(draft.accumulationLumpSums[0].year).toBe(1);
  expect(saved.data.accumulationLumpSums).toHaveLength(2);
  expect(()=>validateScenario(draft)).not.toThrow();
});

test('elapsed dates use calendar time to interpolate the historical line',()=>{
  expect(sourceReviewDate(saved)).toBe('2024-01-15');
  expect(wholeReviewYears('2024-01-15','2026-12-15')).toBe(2);
  const elapsed=reviewElapsedYears('2024-01-15','2026-12-15');
  expect(elapsed).toBeGreaterThan(2.9);
  expect(historicalAt([{Total:100},{Total:200},{Total:300}],0.5)).toBe(150);
  expect(historicalAt([{Total:100},{Total:200}],2)).toBeNull();
});

test('inflation limit is five percent and old scenarios are capped in a new review',()=>{
  const older={...saved,data:{...saved.data,inflationRate:8}};
  const draft=createReviewDraft(older,'2026-12-15');
  expect(draft.inflationRate).toBe(5);
  expect(()=>validateScenario({...draft,inflationRate:5.01})).toThrow();
});

test('cannot start review before original saved date',()=>{
  expect(()=>createReviewDraft(saved,'2023-01-01')).toThrow();
});
