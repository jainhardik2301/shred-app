import { buildAdaptiveIntelligence } from './AdaptiveIntelligenceService.js';
import { buildProgressiveOverload } from './ProgressiveOverloadService.js';
import { buildNutritionWeightIntelligence } from './NutritionWeightIntelligenceService.js';
import { buildWeeklyReview } from './WeeklyReviewService.js';
import { localDateKey } from './AIHistoryService.js';

// Approved, advisory-only actions. AI can select an implementation style, but
// never invent a target, exercise prescription, or change the priority order.
export const ACTIONS = Object.freeze({
  individual: ['Individual review first', 'Health', 'Discuss the suitability of your current plan with a qualified professional.', 'Write down questions about your current plan for a qualified professional.'],
  recovery: ['Review recovery habits', 'Recovery', 'Review your sleep routine and recorded recovery before increasing training demands.', 'Set aside time to review sleep and recovery records and identify a manageable routine change.'],
  calories: ['Review meal-log consistency', 'Nutrition', 'Check meal-log completeness and the suitability of your existing target.', 'Review your recent meal records for missing entries before discussing any target change.'],
  protein: ['Review protein consistency', 'Nutrition', 'Review practical protein sources that fit your existing plan and preferences.', 'Plan a convenient protein source within your existing meals and review its suitability.'],
  training: ['Review training consistency', 'Training', 'Review scheduling and barriers to completing or logging planned sessions.', 'Review your calendar and identify a realistic time for your existing planned sessions; do not double missed sessions.'],
  water: ['Review hydration routine', 'Habits', 'Review your hydration records and existing guidance, including any fluid restrictions.', 'Identify a convenient reminder to record hydration within your existing guidance.'],
  steps: ['Review movement routine', 'Habits', 'Review barriers to logging or meeting your existing movement goal, as tolerated.', 'Review when movement fits your routine without conflicting with recovery or medical guidance.'],
  weight: ['Review weight trend and goal', 'Progress', 'Review measurement consistency and goal suitability; no calorie change is suggested.', 'Review your weight records under comparable measurement conditions if appropriate for your goal.'],
  performance: ['Review exercise performance', 'Training', 'Review technique, effort and recovery before increasing training demands.', 'Use Training Intelligence to review comparable sets and discuss concerns with a qualified trainer if needed.'],
  progression: ['Review progression candidates', 'Training', 'Review the flagged exercises, technique, effort and recovery before considering any progression.', 'Open Training Intelligence and review the flagged comparable sets; keep the plan unchanged until suitability is confirmed.'],
  logging: ['Build more complete records', 'Tracking', 'Record actual meals, completed sets and relevant habits where appropriate.', 'Choose one missing logging habit to make easier and review its coverage at the next check-in.'],
  monitor: ['Maintain and monitor', 'Strategy', 'Continue reviewing the existing plan without automatic changes.', 'Set a regular check-in to review recorded progress and the suitability of the existing plan.'],
});
const add = (list, id, priority, evidence, compared = null, hits = null) => {
  if (!list.some(r => r.id === id)) list.push({ id, priority, evidence, compared, hits, title: ACTIONS[id][0], category: ACTIONS[id][1], action: ACTIONS[id][2] });
};
export function buildAdaptiveStrategy(appData = {}, now = new Date()) {
  const today = localDateKey(now); if (!today) return null;
  const adaptive = buildAdaptiveIntelligence(appData, now);
  const nutrition = buildNutritionWeightIntelligence(appData, now);
  const training = buildProgressiveOverload(appData, now);
  const weekly = buildWeeklyReview(appData, now);
  const signals = Object.fromEntries(adaptive.signals.map(s => [s.key, s]));
  const restricted = nutrition.strategy.key === 'individual_review';
  const recommendations = [];
  if (restricted) add(recommendations, 'individual', 100, 'Individual guidance is appropriate before interpreting or changing a fitness strategy.');
  else {
    const rules = [['sleep','recovery',95],['calories','calories',90],['protein','protein',85],['training','training',80],['water','water',65],['steps','steps',60]];
    for (const [key,id,priority] of rules) {
      const s = signals[key];
      if (s.status === 'review') add(recommendations,id,priority,s.observation,s.evidence.comparableDays ?? s.evidence.scheduledDays ?? null,s.evidence.targetMetDays ?? s.evidence.scheduledDaysWithLoggedCompletion ?? null);
    }
    // Prefer the longer-window nutrition strategy only where it adds a distinct
    // finding; avoid duplicating short-window nutrition signals.
    const ns = nutrition.strategy.key;
    if (ns === 'logging_review') add(recommendations,'calories',90,nutrition.strategy.detail,nutrition.periods[14].calories.comparableDays,nutrition.periods[14].calories.metDays);
    if (ns === 'protein_review') add(recommendations,'protein',85,nutrition.strategy.detail,nutrition.periods[14].protein.comparableDays,nutrition.periods[14].protein.metDays);
    if (ns === 'recovery_review') add(recommendations,'recovery',95,nutrition.strategy.detail);
    if (['flat_review','direction_review'].includes(ns) && !recommendations.some(r=>['calories','protein','recovery'].includes(r.id))) add(recommendations,'weight',70,nutrition.strategy.detail,nutrition.periods[30].weight.loggedDays,null);
    const reviewCount = training.exercises.filter(e=>e.status==='review').length;
    if (reviewCount) add(recommendations,'performance',78,`${reviewCount} exercise(s) flagged for performance or suitability review.`);
    // A progression signal is suppressed if any unresolved higher-priority
    // training, nutrition or recovery signal exists, or coverage is inadequate.
    if (training.progressionCandidates && !training.guard.blocked && ['training','sleep','calories','protein'].every(k=>signals[k].status==='maintain') && !recommendations.some(r=>['performance','weight','water','steps'].includes(r.id))) {
      add(recommendations,'progression',50,`${training.progressionCandidates} exercise(s) meet the recorded progression-candidate rules; readiness is not established.`);
    }
    if (signals && (adaptive.signals.some(s=>s.status==='insufficient') || nutrition.coverage==='limited' || adaptive.daysWithLogs<14)) add(recommendations,'logging',40,`${adaptive.daysWithLogs} of 14 completed days have at least one log. Records may be incomplete.`);
    if (!recommendations.length) add(recommendations,'monitor',30,'No higher-priority review was identified from the available records.');
  }
  recommendations.sort((a,b)=>b.priority-a.priority || a.id.localeCompare(b.id));
  const selected = recommendations.slice(0,4);
  // Only bounded aggregate data and fixed identifiers go to Gemini. No profile,
  // exercise names, free-text notes, raw logs, or user identifier.
  const payload = {version:1, daysWithLogs:adaptive.daysWithLogs, weeklyScore:weekly.current.score,
    scoreChange:weekly.scoreChange, coverage:nutrition.coverage,
    recommendations:selected.map(({id,compared,hits})=>({id,compared,hits}))};
  const canGenerate = !restricted && adaptive.daysWithLogs>=3;
  return {version:1, date:today, recommendations:selected, payload, cacheKey:JSON.stringify({date:today,payload}), canGenerate, restricted, weeklyScore:weekly.current.score, scoreChange:weekly.scoreChange, coverage:nutrition.coverage, daysWithLogs:adaptive.daysWithLogs};
}
const styles = ['review','routine'];
export function validInterpretation(value, report) {
  if (!value || Object.keys(value).length!==2 || !['focused','checkin'].includes(value.framing) || !Array.isArray(value.choices) || value.choices.length!==report.recommendations.length) return false;
  return report.recommendations.every(r=>value.choices.filter(c=>c?.id===r.id&&Object.keys(c).length===2&&styles.includes(c.style)).length===1);
}
export function actionText(rec, interpretation) {
  return ACTIONS[rec.id]?.[interpretation?.choices?.find(c=>c.id===rec.id)?.style==='routine'?3:2] ?? rec.action;
}
export function strategySummary(report, interpretation) {
  const top=report.recommendations[0];
  if(report.restricted)return "Review the suitability of your current plan with individualized guidance before considering changes.";
  return interpretation?.framing==='checkin' ? `At your next check-in, start with ${top.title.toLowerCase()}. Review the other items against your recorded progress.` : `Start with ${top.title.toLowerCase()}. Work through the remaining review topics as appropriate, without automatically changing your plan.`;
}
const validOwner = id => typeof id==='string' && id.length>0;
function stateFor(appData,ownerId) {
  const s=appData?.adaptiveStrategyState;
  return validOwner(ownerId)&&s?.ownerId===ownerId ? s : {ownerId,cache:null,decisions:{}};
}
export function getCachedStrategy(appData,report,ownerId) {
  if(!report?.canGenerate || !validOwner(ownerId))return null;
  const c=stateFor(appData,ownerId).cache;
  return c?.cacheKey===report.cacheKey && validInterpretation(c.interpretation,report)?c.interpretation:null;
}
export function storeStrategy(appData,report,ownerId,interpretation) {
  if(!validOwner(ownerId)||!report?.canGenerate||!validInterpretation(interpretation,report))return appData;
  return {...appData,adaptiveStrategyState:{...stateFor(appData,ownerId),cache:{cacheKey:report.cacheKey,interpretation}}};
}
const shift=(date,n)=>{const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
export function getStrategyDecisions(appData,ownerId,today) {
  const records=stateFor(appData,ownerId).decisions||{};
  return Object.fromEntries(Object.entries(records).filter(([id,d])=>Object.hasOwn(ACTIONS,id)&&d&&['accepted','dismissed','deferred','completed'].includes(d.status)&&localDateKey(d.date)===d.date&&d.date<=today&&(d.status==='accepted'||(localDateKey(d.until)===d.until&&d.until>today))));
}
// Acceptance adds a review task, never edits a goal or plan. A decision is
// scoped to a stable topic; accepted tasks survive changes in daily evidence.
export function setStrategyDecision(appData,report,ownerId,id,status,interpretation=null) {
  if(!validOwner(ownerId)||!report||!Object.hasOwn(ACTIONS,id)||!['accepted','dismissed','deferred','completed','undo'].includes(status))return appData;
  const s=stateFor(appData,ownerId), decisions=getStrategyDecisions(appData,ownerId,report.date), current=decisions[id];
  const rec=report.recommendations.find(r=>r.id===id);
  if(status==='undo'){if(!current)return appData;delete decisions[id];}
  else if(status==='completed'){if(current?.status!=='accepted')return appData;decisions[id]={...current,status,date:report.date,until:shift(report.date,7)};}
  else {if(!rec||current)return appData;decisions[id]={status,date:report.date,until:status==='accepted'?null:shift(report.date,status==='deferred'?3:7),style:interpretation?.choices?.find(c=>c.id===id)?.style==='routine'?'routine':'review'};}
  return {...appData,adaptiveStrategyState:{...s,decisions}};
}
