import { buildCoachHistory, localDateKey } from './AIHistoryService.js';

// Product heuristics, not clinical thresholds or prescriptions.
export const ADAPTIVE_RULES = Object.freeze({ windowDays: 14, minimumMetricDays: 8,
  minimumKnownScheduleDays: 8, minimumScheduledDays: 3, reviewBelowPct: 70,
  minimumWeightDaysPerWeek: 3, minimumWeightSpanDays: 3 });
const shift = (date, offset) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const finite = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const positive = n => finite(n) && n > 0;
const round = (n, digits = 1) => Number(n.toFixed(digits));
const average = values => values.length ? round(values.reduce((a,b) => a+b,0)/values.length,2) : null;
const pct = (a,b) => b ? round(100*a/b) : null;
const coverageText = (count) => `${count} of 14 completed days`;
const signal = (key, label, status, evidence, observation, action, priority = 0) =>
  ({ key, label, status, evidence, observation, action, priority });

function metricEvidence(days, key) {
  const logged = days.filter(d => finite(d[key]));
  const comparable = logged.filter(d => positive(d.targets?.[key]));
  const hits = comparable.filter(d => key === 'calories'
    ? Math.abs(d[key]-d.targets[key])/d.targets[key] <= .1 + 1e-12
    : d[key] >= d.targets[key]);
  return { loggedDays: logged.length, comparableDays: comparable.length,
    average: average(logged.map(d => d[key])), targetMetDays: hits.length,
    adherencePct: pct(hits.length, comparable.length),
    belowDays: comparable.filter(d => key === 'calories' ? d[key] < d.targets[key]*.9 - 1e-9 : d[key] < d.targets[key]).length,
    aboveDays: key === 'calories' ? comparable.filter(d => d[key] > d.targets[key]*1.1 + 1e-9).length : null };
}

const metricConfig = {
  protein: { label: 'Protein', unit: 'g', action: 'Review whether your recorded meals include practical protein sources that fit your preferences and existing plan.', maintain: 'Continue the existing nutrition plan if it remains suitable.' },
  calories: { label: 'Calorie consistency', unit: 'kcal', action: 'Check meal-log completeness and review your current plan before considering any calorie changes.', maintain: 'Keep monitoring the existing calorie target rather than changing it based on a short period.' },
  water: { label: 'Hydration', unit: 'L', action: 'Review your hydration routine and existing target; follow any clinician-provided fluid restrictions.', maintain: 'Continue monitoring hydration within your existing guidance.' },
  steps: { label: 'Movement', unit: 'steps', action: 'Review barriers to recording or meeting your existing movement goal, without adding activity that conflicts with recovery or medical guidance.', maintain: 'Maintain your current movement routine as tolerated.' },
  sleep: { label: 'Sleep & recovery', unit: 'h', action: 'Review sleep timing and recovery habits before considering any increase in training demands.', maintain: 'Continue monitoring sleep; a logged target hit does not establish recovery readiness.' },
};
function metricSignal(days, key) {
  const e = metricEvidence(days, key), c = metricConfig[key];
  const avg = e.average === null ? '' : ` Logged average: ${e.average} ${c.unit}.`;
  if (e.comparableDays < ADAPTIVE_RULES.minimumMetricDays) {
    return signal(key,c.label,'insufficient',e,
      `${coverageText(e.loggedDays)} have logs; ${e.comparableDays} have a recorded target.${avg}`,
      'Build more complete logs with historical targets before interpreting adherence.');
  }
  const fact = `${e.targetMetDays} of ${e.comparableDays} comparable days met the recorded target (${e.adherencePct}%).${avg}`;
  const detail = key === 'calories' ? ` ${e.belowDays} below and ${e.aboveDays} above the ±10% target band.` : '';
  if (e.adherencePct < ADAPTIVE_RULES.reviewBelowPct) {
    return signal(key,c.label,'review',e,fact+detail,c.action,key === 'sleep' ? 90 : key === 'calories' ? 85 : key === 'protein' ? 80 : 60);
  }
  return signal(key,c.label,'maintain',e,fact+detail,c.maintain);
}

function trainingSignal(days) {
  const known = days.filter(d => typeof d.workoutScheduled === 'boolean');
  const scheduled = known.filter(d => d.workoutScheduled);
  const hits = scheduled.filter(d => d.workoutCompleted === true).length;
  const e = { knownScheduleDays: known.length, scheduledDays: scheduled.length,
    restDays: known.length-scheduled.length, scheduledDaysWithLoggedCompletion: hits,
    adherencePct: pct(hits,scheduled.length), totalCompletedSessions: days.reduce((a,d)=>a+(finite(d.completedWorkouts)?d.completedWorkouts:0),0) };
  if (known.length < ADAPTIVE_RULES.minimumKnownScheduleDays || scheduled.length < ADAPTIVE_RULES.minimumScheduledDays) {
    return signal('training','Training','insufficient',e,`${known.length} of 14 days have known schedules; ${e.totalCompletedSessions} completed sessions logged.`, 'Continue logging completed sessions and maintaining a current workout schedule.');
  }
  const fact = `${hits} of ${scheduled.length} known scheduled days have a logged completion (${e.adherencePct}%). Rest days excluded.`;
  return e.adherencePct < ADAPTIVE_RULES.reviewBelowPct
    ? signal('training','Training','review',e,fact,'Review scheduling and any barriers to logging or completing your current plan; do not make up missed sessions by doubling training.',75)
    : signal('training','Training','maintain',e,fact,'Keep tracking completed sets and actual repetitions. Attendance alone is not evidence that load should increase.');
}
function weightSignal(days, today) {
  const week = (start,end) => days.filter(d=>d.date>=start && d.date<=end && positive(d.weight));
  const previous = week(shift(today,-14),shift(today,-8));
  const current = week(shift(today,-7),shift(today,-1));
  const span = rows => rows.length > 1 ? (Date.parse(rows.at(-1).date)-Date.parse(rows[0].date))/86400000 : 0;
  const enough = rows => rows.length>=ADAPTIVE_RULES.minimumWeightDaysPerWeek && span(rows)>=ADAPTIVE_RULES.minimumWeightSpanDays;
  const a = average(previous.map(d=>d.weight)), b = average(current.map(d=>d.weight));
  const comparable = enough(previous) && enough(current);
  const e = { previousLoggedDays:previous.length,currentLoggedDays:current.length,previousAverageKg:a,currentAverageKg:b,
    changeKg:comparable?round(b-a,2):null };
  if (!comparable) return signal('weight','Weight trend','insufficient',e,
    `Weight recorded on ${previous.length} days in the earlier week and ${current.length} days in the latest week.`,
    'If weight tracking is appropriate for your goal, use consistent measurement conditions. No target change is suggested.');
  const signed = e.changeKg > 0 ? `+${e.changeKg}` : `${e.changeKg}`;
  return signal('weight','Weight trend','observe',e,`Weekly logged averages: ${a} → ${b} kg (${signed} kg).`,
    'Review this alongside longer-term trends, your goals and measurement variability. This is not a plateau or body-composition assessment.');
}

export function buildAdaptiveIntelligence(appData = {}, now = new Date()) {
  const today = localDateKey(now);
  if (!today) return null;
  const startDate = shift(today,-ADAPTIVE_RULES.windowDays), endDate = shift(today,-1);
  const days = buildCoachHistory(appData, now).filter(d=>d.date>=startDate && d.date<=endDate);
  const daysWithLogs = days.filter(d=>['calories','protein','water','steps','sleep'].some(k=>finite(d[k])) || positive(d.weight) || d.workoutCompleted===true).length;
  const signals = [trainingSignal(days),metricSignal(days,'calories'),metricSignal(days,'protein'),metricSignal(days,'water'),metricSignal(days,'steps'),metricSignal(days,'sleep'),weightSignal(days,today)];
  // Select a review topic only from evidence-qualified signals. Logging is the
  // fallback when coverage is limited; no missing day is treated as a failure.
  const review = signals.filter(s=>s.status==='review').sort((a,b)=>b.priority-a.priority || (a.evidence.adherencePct??100)-(b.evidence.adherencePct??100));
  const top = review[0];
  const priority = top ? {key:top.key,label:top.label,action:top.action} :
    signals.some(s=>s.status==='insufficient') ? {key:'logging',label:'Build consistent records',action:'Improve the coverage of your fitness logs before considering changes to your plan.'} :
    {key:'maintain',label:'Maintain and monitor',action:'Continue reviewing your recorded progress without automatically changing your plan.'};
  return {version:1,startDate,endDate,daysWithLogs,calendarDays:14,signals,priority,
    advisoryOnly:true,limitations:'Recorded logs may be incomplete. Historical targets and known schedules only. No diagnosis, automatic plan edits, calorie prescriptions or load increases.'};
}
export default buildAdaptiveIntelligence;
