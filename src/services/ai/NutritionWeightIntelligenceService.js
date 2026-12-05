import { buildCoachHistory, localDateKey } from './AIHistoryService.js';
import { buildProgressiveOverload } from './ProgressiveOverloadService.js';
import { buildAdaptiveIntelligence } from './AdaptiveIntelligenceService.js';

// Descriptive product heuristics, not clinical targets.
export const NUTRITION_RULES = Object.freeze({
  periods: [7, 14, 30], weightDays: {7:3,14:5,30:10}, weightSpan: {7:3,14:7,30:21},
  comparableDays: {7:4,14:8,30:20}, flatPctPerWeek: .1, adherenceReviewBelow: 70,
});
const finite = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const positive = n => finite(n) && n > 0;
const round = (n,d=2) => Number(n.toFixed(d));
const avg = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : null;
const displayAvg = xs => xs.length ? round(avg(xs)) : null;
const shift = (date,n) => {const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const distance = (a,b) => (Date.parse(b)-Date.parse(a))/86400000;
const norm = v => typeof v==='string'?v.trim().toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' '):'';
const positiveInput = v => (typeof v==='number'||(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v.trim())))&&positive(Number(v))?Number(v):null;
export function classifyGoal(value) {
  const key=norm(value);
  if (['fat loss','weight loss','lose weight','lose fat','lose body fat'].includes(key)) return {key:'loss',label:'Weight / fat loss'};
  if (['muscle gain','gain muscle','weight gain','gain weight','build muscle'].includes(key)) return {key:'gain',label:'Muscle / weight gain'};
  if (['body recomposition','recomposition','body recomp','recomp'].includes(key)) return {key:'recomp',label:'Body recomposition'};
  if (['maintain weight','maintenance','weight maintenance','maintain','maintain fitness'].includes(key)) return {key:'maintain',label:'Maintenance'};
  return {key:'unknown',label:'Other or unspecified goal'};
}
function metric(rows,key,days) {
  const logged=rows.filter(r=>finite(r[key]));
  const paired=logged.filter(r=>positive(r.targets?.[key]));
  const below=paired.filter(r=>key==='calories'?r[key]<r.targets[key]*.9-1e-9:r[key]<r.targets[key]).length;
  const above=key==='calories'?paired.filter(r=>r[key]>r.targets[key]*1.1+1e-9).length:0;
  const hits=paired.length-below-above;
  const targets=paired.map(r=>r.targets[key]);
  return {loggedDays:logged.length, comparableDays:paired.length, average:displayAvg(logged.map(r=>r[key])),
    pairedAverage:displayAvg(paired.map(r=>r[key])), pairedTargetAverage:displayAvg(targets),
    targetMin:targets.length?Math.min(...targets):null,targetMax:targets.length?Math.max(...targets):null,
    averageDifference:displayAvg(paired.map(r=>r[key]-r.targets[key])),belowDays:below,aboveDays:above,metDays:hits,
    adherencePct:paired.length?round(hits/paired.length*100,1):null,
    eligible:paired.length>=NUTRITION_RULES.comparableDays[days]};
}
function weight(rows,days) {
  const points=rows.filter(r=>positive(r.weight)).map(r=>({date:r.date,kg:r.weight}));
  const first=points[0],last=points.at(-1),span=first&&last?distance(first.date,last.date):0;
  const enough=points.length>=NUTRITION_RULES.weightDays[days]&&span>=NUTRITION_RULES.weightSpan[days];
  const values=points.map(p=>p.kg), mean=avg(values);
  let weekly=null,percent=null,direction='insufficient';
  if(enough){
    const xs=points.map(p=>distance(first.date,p.date)), mx=avg(xs);
    const denominator=xs.reduce((s,x)=>s+(x-mx)**2,0);
    if(denominator>0){
      weekly=7*xs.reduce((s,x,i)=>s+(x-mx)*(values[i]-mean),0)/denominator;
      percent=weekly/mean*100;
      direction=Math.abs(percent)<=NUTRITION_RULES.flatPctPerWeek+1e-12?'flat':percent<0?'down':'up';
    }
  }
  return {points,loggedDays:points.length,spanDays:span,firstKg:first?.kg??null,lastKg:last?.kg??null,
    firstDate:first?.date??null,lastDate:last?.date??null,averageKg:mean===null?null:round(mean),
    changeKg:points.length>=2?round(last.kg-first.kg):null,weeklyKg:weekly===null?null:round(weekly,3),
    weeklyPct:percent===null?null:round(percent,3),direction,eligible:weekly!==null};
}
function summarize(history,today,days){
  const startDate=shift(today,-days),endDate=shift(today,-1);
  const rows=history.filter(r=>r.date>=startDate&&r.date<=endDate);
  return {days,startDate,endDate,calories:metric(rows,'calories',days),protein:metric(rows,'protein',days),weight:weight(rows,days)};
}
// Exercise trends use only explicitly recorded comparable working sets, and are
// contextual observations, not evidence of muscle gain or fat loss.
function strengthContext(appData,now,start,end){
  const report=buildProgressiveOverload(appData,now);
  let comparable=0,improving=0,declining=0;
  for(const ex of report?.exercises||[]){
    const rows=ex.history.filter(r=>r.date>=start&&r.date<=end);
    const a=rows.at(-2),b=rows.at(-1);
    if(!ex.eligible||!a||!b||!a.allExplicit||!b.allExplicit||a.date===b.date||a.planId==null||a.dayId==null||String(a.planId)!==String(b.planId)||String(a.dayId)!==String(b.dayId)||a.targetSets!==b.targetSets||!a.target||!b.target||a.target.min!==b.target.min||a.target.max!==b.target.max||!positive(a.uniformLoad)||a.uniformLoad!==b.uniformLoad||!positive(a.averageReps)||!positive(b.averageReps))continue;
    comparable++;if(b.averageReps>a.averageReps)improving++;else if(b.averageReps<a.averageReps)declining++;
  }
  return {comparableExercises:comparable,improving,declining,unchanged:comparable-improving-declining};
}
function hasHealthContext(profile){
  const meaningful=v=>Array.isArray(v)?v.some(meaningful):typeof v==='string'?Boolean(norm(v)&&!/^(none|no|n\/a|not applicable|nil|no restrictions|no injuries|no medical conditions)$/.test(norm(v))):Boolean(v);
  const age=positiveInput(profile?.age);
  return (age!==null&&age<18)||['medicalConditions','injuries','medicalRestrictions','medications','nutritionalDeficiencies'].some(k=>meaningful(profile?.[k]));
}
export function buildNutritionWeightIntelligence(appData={},now=new Date()){
  appData=appData||{};
  const today=localDateKey(now);if(!today)return null;
  const history=buildCoachHistory(appData,now);
  const periods=Object.fromEntries(NUTRITION_RULES.periods.map(days=>[days,summarize(history,today,days)]));
  const recent=periods[14],long=periods[30],w=long.weight,c=long.calories,p=recent.protein;
  const profile=appData.onboardingProfile||{},goal=classifyGoal(profile.primaryGoal);
  const target=positiveInput(appData.goals?.targetWeight)??positiveInput(profile.targetWeight);
  const targetDistanceKg=target!==null&&w.lastKg!==null?round(target-w.lastKg):null;
  const strength=strengthContext(appData,new Date(`${today}T00:00:00`),long.startDate,long.endDate);
  const adaptive=buildAdaptiveIntelligence(appData,now);
  const recovery=adaptive?.signals.find(s=>s.key==='sleep')?.status??'insufficient';
  const restricted=hasHealthContext(profile);
  // A nearly flat fitted trend is not a confirmed plateau. Require broad target
  // coverage and a stable target before raising a review flag.
  const stableTarget=c.targetMin!==null&&c.targetMax/c.targetMin<=1.05+1e-12;
  const flatTrendReview=['loss','gain'].includes(goal.key)&&w.direction==='flat'&&recent.weight.direction==='flat'&&c.eligible&&c.adherencePct>=80&&stableTarget;
  const alignment=!w.eligible||goal.key==='unknown'?'unknown':goal.key==='recomp'?'not_assessable':
    goal.key==='maintain'?(w.direction==='flat'?'consistent':'different'):
    w.direction==='flat'?'flat':(goal.key==='loss'?w.direction==='down':w.direction==='up')?'consistent':'different';
  let strategy;
  const set=(key,title,detail)=>({key,title,detail});
  if(restricted) strategy=set('individual_review','Individual review first','Health or age considerations call for individualized guidance. This panel does not recommend calorie or weight-target changes.');
  else if(!recent.calories.eligible||!w.eligible) strategy=set('more_data','Build more complete records','Record meals and weight consistently where appropriate. There is not enough comparable nutrition and weight evidence for a strategy assessment.');
  else if(recent.calories.adherencePct<NUTRITION_RULES.adherenceReviewBelow) strategy=set('logging_review','Review recorded calorie consistency','Check whether meal logs are complete and the existing target is appropriate before considering changes. Intake versus a target is not measured energy balance.');
  else if(p.eligible&&p.adherencePct<NUTRITION_RULES.adherenceReviewBelow) strategy=set('protein_review','Review protein consistency','Review practical protein sources within the existing plan. Do not change calorie targets based on these records alone.');
  else if(recovery==='review') strategy=set('recovery_review','Review recovery habits','Recorded sleep adherence suggests a review of recovery before considering more demanding training or nutrition changes.');
  else if(goal.key==='recomp') strategy=set('recomp_monitor','Monitor multiple indicators','Scale direction alone cannot assess body recomposition. Review comparable exercise performance, nutrition and recovery together; body composition is not measured here.');
  else if(flatTrendReview) strategy=set('flat_review','Review a relatively flat trend','The recorded weight trend is relatively flat across both windows with substantial calorie-target coverage. Review logging, measurement conditions and the current plan; this is not a confirmed plateau.');
  else if(alignment==='different') strategy=set('direction_review','Review goal alignment','The recorded weight direction differs from the selected goal. Verify measurements, goal suitability and logging before considering any change.');
  else if(alignment==='consistent') strategy=set('monitor','Monitor existing strategy','Recorded direction is consistent with the selected goal, but does not establish an appropriate rate of progress or plan effectiveness. No target change is suggested.');
  else strategy=set('observe','Continue monitoring','Review the longer-term record with your goals and circumstances. No target change is suggested.');
  const coverage=long.calories.comparableDays>=20&&long.protein.comparableDays>=20&&w.eligible?'substantial':recent.calories.eligible&&recent.protein.eligible&&recent.weight.eligible?'partial':'limited';
  return {version:1,asOfLocalDate:today,goal,targetWeightKg:target,targetDistanceKg,periods,strength,recovery,coverage,alignment,flatTrendReview:!restricted&&flatTrendReview,strategy,advisoryOnly:true,
    limitations:'Completed local calendar days only. Recorded intake may be incomplete; historical target comparisons do not measure energy expenditure or energy balance. Scale trends and exercise records do not measure body composition. Coverage is not clinical confidence. No automatic target changes.'};
}
export default buildNutritionWeightIntelligence;
