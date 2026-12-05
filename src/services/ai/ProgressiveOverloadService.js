import { localDateKey } from './AIHistoryService.js';
import { buildAdaptiveIntelligence } from './AdaptiveIntelligenceService.js';

// Advisory product rules, not a test of physiological readiness.
export const PROGRESSION_RULES = Object.freeze({ windowDays: 90, recentDays: 14, declineRatio: 0.9 });
const arr = v => Array.isArray(v) ? v : [];
const norm = v => typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g,' ') : '';
const numeric = v => (typeof v === 'number' || (typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()))) && Number.isFinite(Number(v)) ? Number(v) : null;
const repsValue = v => { const n = numeric(v); return Number.isInteger(n) && n > 0 && n <= 1000 ? n : null; };
const loadValue = v => { const n = numeric(v); return n !== null && n >= 0 && n <= 100000 ? n : null; };
const round = n => Math.round(n * 100) / 100;
const shift = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
const mean = a => a.reduce((s,v)=>s+v,0)/a.length;

export function parseRepTarget(value) {
  const m = String(value ?? '').trim().match(/^(\d+)\s*(?:[-–—]\s*(\d+))?$/);
  if (!m) return null;
  const min = repsValue(m[1]), max = repsValue(m[2] ?? m[1]);
  return min !== null && max !== null && max >= min ? { min, max } : null;
}

// Existing sessions prefill reps from targetReps. An unchanged fixed target
// cannot prove actual repetitions, unlike an explicitly edited value.
export function readActualReps(set, exercise) {
  if (set?.completed !== true) return null;
  const reps = repsValue(set.reps);
  if (reps === null || set.repsRecorded === false) return null;
  if (set.repsRecorded === true) return reps;
  const target = parseRepTarget(exercise?.targetReps ?? exercise?.reps);
  if (!target || (target.min === target.max && reps === target.min)) return null;
  return reps; // legacy numeric value differs from the prefilled target
}

function identity(ex) {
  const name = norm(ex?.name), equipment = norm(ex?.equipment), category = norm(ex?.category);
  if (!name) return null;
  // Exclude assisted, band, bodyweight, cardio and non-strength work from
  // external-load comparisons; assistance may invert the meaning of load.
  const eligible = category === 'strength' && Boolean(equipment) &&
    !/assist|body\s*weight|band|none|no equipment/.test(`${name} ${equipment}`);
  const unit = norm(ex.weightUnit || ex.loadUnit) || 'unspecified';
  return { key: JSON.stringify([name,equipment,category,unit]), name: ex.name.trim(), equipment: ex.equipment || '', category, unit, eligible };
}

function sessionsInWindow(appData, now, start, today) {
  const map = new Map();
  const insert = s => {
    const date = localDateKey(s?.completedAt), time = Date.parse(s?.completedAt);
    if (s?.status !== 'completed' || !date || date < start || date > today || !Number.isFinite(time) || time > now.getTime()) return;
    const key = String(s.sessionId || s.id || JSON.stringify([s.completedAt,s.planId,s.dayId]));
    map.set(key, { ...s, key, date, time });
  };
  for (const record of Object.values(appData?.dailyHistory || {})) for (const s of arr(record?.workouts)) insert(s);
  for (const s of arr(appData?.workoutHistory)) insert(s); // canonical copy wins
  return [...map.values()].sort((a,b)=>a.time-b.time || a.key.localeCompare(b.key));
}

function summarizeExercise(ex, session, meta) {
  const target = parseRepTarget(ex.targetReps ?? ex.reps);
  const targetSets = repsValue(ex.targetSets);
  const sets = arr(ex.sets);
  const actual = sets.filter(s=>s?.completed===true).map(s=>({ reps:readActualReps(s,ex), load:loadValue(s.weight), explicit:s.repsRecorded===true }));
  const logged = actual.filter(s=>s.reps!==null);
  const weighted = meta.eligible ? logged.filter(s=>s.load!==null && s.load>0) : [];
  const uniformLoad = weighted.length && weighted.every(s=>s.load===weighted[0].load) ? weighted[0].load : null;
  const complete = targetSets!==null && sets.length===targetSets && actual.length===targetSets && weighted.length===targetSets;
  const maxLoad = weighted.length ? Math.max(...weighted.map(s=>s.load)) : null;
  const estimates = weighted.filter(s=>s.reps<=10).map(s=>s.reps===1?s.load:s.load*(1+s.reps/30));
  return { sessionId:session.key, date:session.date, time:session.time, planId:session.planId??null, dayId:session.dayId??null,
    target, targetSets, completedSets:actual.length, validRepSets:logged.length, validLoadSets:weighted.length,
    excludedSets:actual.length-logged.length, maxLoad, maxReps:logged.length?Math.max(...logged.map(s=>s.reps)):null,
    // Partial volume is labelled as recorded valid-set volume, not total session volume.
    volume:weighted.length?round(weighted.reduce((s,x)=>s+x.load*x.reps,0)):null,
    estimated1RM:estimates.length?round(Math.max(...estimates)):null,
    averageReps:logged.length?round(mean(logged.map(s=>s.reps))):null,
    uniformLoad, complete, allExplicit:complete&&weighted.every(s=>s.explicit),
    allAtTop:complete&&Boolean(target)&&weighted.every(s=>s.reps>=target.max),
    allAtMinimum:complete&&Boolean(target)&&weighted.every(s=>s.reps>=target.min) };
}

function comparable(a,b) {
  return Boolean(a&&b&&a.complete&&b.complete&&a.target&&b.target&&a.planId!=null&&a.dayId!=null&&
    String(a.planId)===String(b.planId)&&String(a.dayId)===String(b.dayId)&&a.targetSets===b.targetSets&&
    a.target.min===b.target.min&&a.target.max===b.target.max&&a.uniformLoad!==null&&a.uniformLoad===b.uniformLoad&&a.date!==b.date);
}
function hasRestriction(profile = {}) {
  const meaningful = v => Array.isArray(v) ? v.some(meaningful) : typeof v === 'string' ? Boolean(norm(v)&&!/^(none|no|n\/a|not applicable|nil|no restrictions|no injuries|no medical conditions)$/.test(norm(v))) : Boolean(v);
  return ['medicalConditions','injuries','medicalRestrictions','medications'].some(k=>meaningful(profile?.[k]));
}
function chooseStatus(meta, history, today, guard) {
  const latest=history.at(-1), prior=history.at(-2), third=history.at(-3);
  if (!meta.eligible) return ['observe','Track repetitions or completion; external-load progression is not assessed for this exercise type.'];
  if (!latest || latest.date<shift(today,-PROGRESSION_RULES.recentDays+1)) return ['insufficient','Log a recent session before reviewing progression.'];
  if (!latest.complete || !latest.target || !latest.allExplicit) return ['insufficient','Record actual repetitions and positive load for every prescribed set; prefilled or ambiguous values cannot qualify for progression.'];
  if (!comparable(prior,latest) || !prior.allExplicit) return ['insufficient','Two recent, comparable sessions on different days with explicitly logged sets are needed.'];
  if (prior.date<shift(today,-PROGRESSION_RULES.recentDays+1)) return ['insufficient','Both comparable sessions must be within the last 14 calendar days.'];
  if (comparable(third,prior) && third.allExplicit && third.date>=shift(today,-PROGRESSION_RULES.recentDays+1) &&
      latest.averageReps<prior.averageReps && prior.averageReps<third.averageReps && latest.averageReps<=third.averageReps*PROGRESSION_RULES.declineRatio) {
    return ['review','Recorded repetitions fell across three comparable sessions. Review technique, effort and recovery; do not increase load based on this trend.'];
  }
  if (!latest.allAtMinimum || !prior.allAtMinimum) return ['maintain','Review the prescribed repetition range at the current load before considering progression.'];
  if (latest.allAtTop&&prior.allAtTop) {
    if (guard.blocked) return ['review',`Repetition targets were met, but ${guard.reason} Review recovery and suitability before any progression.`];
    return ['candidate','Both sessions reached the top of the prescribed range. Review technique, effort, pain-free movement and recovery before considering the smallest available load increase. No change is applied.'];
  }
  return ['maintain','Keep the current load under review and focus on controlled repetitions within the prescribed range.'];
}

export function buildProgressiveOverload(appData = {}, now = new Date()) {
  const clock = now instanceof Date ? now : new Date(typeof now==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(now)?`${now}T23:59:59.999`:now);
  const today = localDateKey(clock);
  if (!today) return null;
  const startDate=shift(today,-PROGRESSION_RULES.windowDays+1);
  const sessions=sessionsInWindow(appData,clock,startDate,today);
  const adaptive=buildAdaptiveIntelligence(appData,clock);
  const sleep=adaptive?.signals.find(s=>s.key==='sleep');
  const training=adaptive?.signals.find(s=>s.key==='training');
  const guard=hasRestriction(appData?.onboardingProfile) ? {blocked:true,reason:'profile restrictions or health considerations require individual review.'} :
    sleep?.status!=='maintain' ? {blocked:true,reason:'sleep/recovery evidence is insufficient or suggests review.'} :
    training?.status==='review' ? {blocked:true,reason:'training consistency suggests review.'} : {blocked:false,reason:null};
  const groups=new Map();
  for (const s of sessions) {
    const occurrences=new Map();
    for (const ex of arr(s.exercises)) {
      const meta=identity(ex); if (!meta) continue;
      const bucket=occurrences.get(meta.key)||{meta,exercises:[]}; bucket.exercises.push(ex); occurrences.set(meta.key,bucket);
    }
    for (const {meta,exercises} of occurrences.values()) {
      const group=groups.get(meta.key)||{...meta,history:[]};
      // Multiple entries of the same exercise in one session may have different
      // prescriptions. Do not combine them into a false comparable session.
      const row=summarizeExercise(exercises[0],s,meta);
      if(exercises.length>1) { row.complete=false;row.allExplicit=false;row.ambiguous=true;row.volume=null;row.estimated1RM=null;row.maxLoad=null;row.maxReps=null;row.validRepSets=0;row.validLoadSets=0;row.excludedSets=0;row.completedSets=0;row.averageReps=null; }
      group.history.push(row);groups.set(meta.key,group);
    }
  }
  const maxOrNull=values=>values.length?Math.max(...values):null;
  const exercises=[...groups.values()].map(group=>{
    const {history}=group;const latest=history.at(-1);
    const [status,action]=chooseStatus(group,history,today,guard);
    const validLoads=history.map(r=>r.maxLoad).filter(n=>n!==null);
    const validReps=history.map(r=>r.maxReps).filter(n=>n!==null);
    const estimates=history.map(r=>r.estimated1RM).filter(n=>n!==null);
    return {...group,latest,status,action,sessionCount:history.length, bestLoad:maxOrNull(validLoads),bestReps:maxOrNull(validReps),bestEstimated1RM:maxOrNull(estimates)};
  }).sort((a,b)=>({candidate:0,review:1,maintain:2,insufficient:3,observe:4}[a.status]-{candidate:0,review:1,maintain:2,insufficient:3,observe:4}[b.status])||b.latest.time-a.latest.time||a.name.localeCompare(b.name));
  return {version:1,startDate,endDate:today,completedSessions:sessions.length,exercises,progressionCandidates:exercises.filter(e=>e.status==='candidate').length,
    guard,advisoryOnly:true,limitations:'Last 90 calendar days including completed sessions today. Matching uses exercise name, equipment, category and declared unit; equipment setup may vary. Load units are not inferred. Estimates are descriptive, not a prescription. No automatic plan changes.'};
}
export default buildProgressiveOverload;
