// Historical review calculations. All displayed projections use annual modelling
// steps; calendar dates are used to align old forecasts to a new review.
export function reviewDateLocal(date = new Date()) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid review date.');
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
export function parseReviewDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Enter a valid review date.');
  const day = new Date(value+'T12:00:00Z');
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0,10)!==value) throw new Error('Enter a valid review date.');
  return day;
}
export function sourceReviewDate(saved) {
  const raw=saved?.data?.reviewDate || saved?.savedAt;
  if (!raw) throw new Error('The saved scenario has no reference date.');
  return parseReviewDate(String(raw).slice(0,10)).toISOString().slice(0,10);
}
export function reviewElapsedYears(start,end) {
  const from=parseReviewDate(start),to=parseReviewDate(end);
  if (to<from) throw new Error('The new review date must be on or after the saved plan date.');
  return (to-from)/86400000/365.2425;
}
export function wholeReviewYears(start,end) {
  const a=parseReviewDate(start),b=parseReviewDate(end);
  let years=b.getUTCFullYear()-a.getUTCFullYear();
  const anniversary=new Date(Date.UTC(b.getUTCFullYear(),a.getUTCMonth(),a.getUTCDate(),12));
  if (anniversary>b) years--;
  return Math.max(0,years);
}
// Move the model forward by whole years so ages and cash-flow event indices remain
// whole numbers. Events before the new origin are removed to avoid duplicate flows.
// All balances are deliberately retained as editable inputs, not treated as actuals.
export function createReviewDraft(saved,reviewDate) {
  const sourceDate=sourceReviewDate(saved);
  const elapsed=reviewElapsedYears(sourceDate,reviewDate);
  const years=wholeReviewYears(sourceDate,reviewDate);
  const previous=saved.data;
  const originalRetirement=Math.max(0,(previous.retirementAge??65)-(previous.clientAge??60),
    previous.partnerName?.trim() ? (previous.partnerRetirementAge??65)-(previous.partnerAge??60) : 0);
  // Household drawdown begins at the earlier retirement date, not the later one.
  const clientRetirement=Math.max(0,(previous.retirementAge??65)-(previous.clientAge??60));
  const partnerRetirement=previous.partnerName?.trim()
    ? Math.max(0,(previous.partnerRetirementAge??((previous.partnerAge??60)+clientRetirement))-(previous.partnerAge??60))
    : clientRetirement;
  const firstRetirement=Math.min(clientRetirement,partnerRetirement);
  const newFirstRetirement=Math.max(0,firstRetirement-years);
  const newRetirementEvents=(previous.retirementLumpSums||[])
    .map(e=>({...e,yearFromRetirement:e.yearFromRetirement+firstRetirement-years-newFirstRetirement}))
    .filter(e=>e.yearFromRetirement>=0);
  const futureAccumulation=(previous.accumulationLumpSums||[])
    .map(e=>({...e,year:e.year-years})).filter(e=>e.year>=0 && e.year<newFirstRetirement);
  // Once first retirement happened, remaining retirement events should stay in
  // the retirement phase. Existing accumulation events before today are dropped.
  return {...previous,
    clientAge:Math.min(120,(previous.clientAge??60)+years),
    partnerAge:Math.min(120,(previous.partnerAge??60)+years),
    projectionYears:Math.max(1,(previous.projectionYears??30)+firstRetirement-years-newFirstRetirement),
    accumulationLumpSums:futureAccumulation,
    retirementLumpSums:newRetirementEvents,
    reviewDate,
    priorScenarioId:String(saved.id),
    inflationRate:Math.min(5,previous.inflationRate??2)
  };
}
export function historicalAt(projection,year) {
  if (!Array.isArray(projection) || year<0 || year>projection.length-1) return null;
  const low=Math.floor(year),fraction=year-low;
  const a=projection[low]?.Total,b=projection[Math.min(low+1,projection.length-1)]?.Total;
  return Number.isFinite(a)&&Number.isFinite(b)?a+(b-a)*fraction:null;
}
