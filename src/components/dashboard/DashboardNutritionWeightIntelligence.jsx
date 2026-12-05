import { useMemo, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { buildNutritionWeightIntelligence } from '../../services/ai/NutritionWeightIntelligenceService.js';

const fmt=(v,d=1)=>v==null?'—':v.toLocaleString(undefined,{maximumFractionDigits:d});
const signed=(v,d=2)=>v==null?'—':`${v>0?'+':''}${fmt(v,d)}`;
const dateLabel=d=>d?new Date(`${d}T12:00:00`).toLocaleDateString(undefined,{day:'numeric',month:'short'}):'—';
const dayNum=d=>Date.parse(d)/86400000;
const card='rounded-xl border border-slate-700/60 bg-slate-950/40 p-4';
function WeightChart({period}){
  const points=period.weight.points;
  if(!points.length)return <div className="flex min-h-32 items-center justify-center text-sm text-slate-400">No weight measurements in this period.</div>;
  const lo=Math.min(...points.map(p=>p.kg)),hi=Math.max(...points.map(p=>p.kg));
  const padding=Math.max((hi-lo)*.15,.25),min=lo-padding,max=hi+padding;
  const x=d=>47+(dayNum(d)-dayNum(period.startDate))/(period.days-1)*339;
  const y=kg=>12+(max-kg)/(max-min)*117;
  return <svg viewBox="0 0 400 158" className="mt-3 w-full" role="img" aria-label={`Weight measurements, ${points.length} logged days. ${fmt(lo,2)} to ${fmt(hi,2)} kg.`}>
    {[0,.5,1].map(t=>{const kg=max-(max-min)*t;return <g key={t}><line x1="47" x2="386" y1={y(kg)} y2={y(kg)} stroke="#334155" strokeDasharray="4 4"/><text x="40" y={y(kg)+3} fill="#94a3b8" textAnchor="end" fontSize="10">{fmt(kg,1)}</text></g>;})}
    {points.slice(1).map((p,i)=>{const prev=points[i];return dayNum(p.date)-dayNum(prev.date)===1?<line key={p.date} x1={x(prev.date)} y1={y(prev.kg)} x2={x(p.date)} y2={y(p.kg)} stroke="#34d399" strokeWidth="2"/>:null;})}
    {points.map(p=><circle key={p.date} cx={x(p.date)} cy={y(p.kg)} r="3.5" fill="#34d399"><title>{p.date}: {p.kg} kg</title></circle>)}
    <text x="47" y="149" fontSize="10" fill="#94a3b8">{dateLabel(period.startDate)}</text><text x="386" y="149" fontSize="10" fill="#94a3b8" textAnchor="end">{dateLabel(period.endDate)}</text>
  </svg>;
}
function MetricCard({label,unit,data,days}){
  return <article className={card}>
    <h3 className="text-sm font-semibold text-slate-300">{label}</h3>
    <p className="mt-2 text-2xl font-bold">{fmt(data.average)} <span className="text-sm font-normal text-slate-400">{unit}</span></p>
    <p className="mt-1 text-xs text-slate-400">Logged average · {data.loggedDays}/{days} days</p>
    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-700"><div className="h-full rounded-full bg-emerald-400" style={{width:`${data.loggedDays/days*100}%`}}/></div>
    <div className="mt-4 space-y-2 border-t border-slate-800 pt-3 text-xs text-slate-300">
      <p>Comparable days: <strong>{data.comparableDays}/{days}</strong></p>
      <p>Paired actual / target avg: <strong>{fmt(data.pairedAverage)} / {fmt(data.pairedTargetAverage)} {unit}</strong></p>
      <p>Average difference: <strong>{signed(data.averageDifference)} {data.averageDifference==null?'':unit}</strong></p>
      <p>Target met: <strong>{data.adherencePct==null?'—':`${data.adherencePct}% (${data.metDays}/${data.comparableDays})`}</strong></p>
      <p>{data.belowDays} below{label==='Calories'?` · ${data.aboveDays} above ±10% band`: ' target'}</p>
      {!data.eligible&&<p className="text-amber-300">Limited comparable data; review threshold not met.</p>}
    </div>
  </article>;
}
export default function DashboardNutritionWeightIntelligence(){
  const {appData,cloudReady}=useApp();
  const [days,setDays]=useState(30);
  const day=new Date().toDateString();
  const {dailyHistory,workoutHistory,history,onboardingProfile,goals}=appData||{};
  const report=useMemo(()=>cloudReady?buildNutritionWeightIntelligence({dailyHistory,workoutHistory,history,onboardingProfile,goals}):null,[cloudReady,dailyHistory,workoutHistory,history,onboardingProfile,goals,day]);
  if(!report)return null;
  const period=report.periods[days],w=period.weight;
  const trendLabel={flat:'Relatively flat',up:'Upward',down:'Downward',insufficient:'More measurements needed'}[w.direction];
  const alignmentLabel={consistent:'Direction consistent with goal',different:'Direction differs from goal',flat:'Relatively flat direction',not_assessable:'Not assessable from scale alone',unknown:'Not enough evidence or unspecified goal'}[report.alignment];
  return <section className="my-6 rounded-2xl border border-emerald-500/20 bg-slate-900 p-4 text-slate-100 sm:p-6" aria-label="Nutrition and weight intelligence">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-widest text-emerald-400">✦ SHRED Intelligence</p><h2 className="mt-2 text-2xl font-bold">Nutrition &amp; Weight Intelligence</h2><p className="mt-1 text-sm text-slate-400">Historical intake, weight trend and strategy review</p></div>
      <div className="flex flex-wrap gap-1 rounded-xl border border-slate-700 bg-slate-950/40 p-1" aria-label="Analysis period">{[7,14,30].map(n=><button key={n} type="button" aria-pressed={days===n} onClick={()=>setDays(n)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${days===n?'bg-emerald-500/20 text-emerald-300':'text-slate-400 hover:bg-slate-800'}`}>{n} days</button>)}</div>
    </div>
    <p className="mt-4 text-xs text-slate-400">{dateLabel(period.startDate)} – {dateLabel(period.endDate)} · Completed days only</p>
    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <article className={card}>
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">Weight trend</h3><span className="text-xs text-emerald-300">{trendLabel}</span></div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{[['First in period',w.firstKg,'kg'],['Latest in period',w.lastKg,'kg'],['Observed change',w.changeKg,'kg',true],['Fitted weekly trend',w.weeklyKg,'kg/wk',true]].map(([label,value,unit,isSigned])=><div key={label}><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-lg font-semibold">{isSigned?signed(value,3):fmt(value,2)} {value==null?'':unit}</p></div>)}</div>
        <WeightChart period={period}/><p className="text-xs text-slate-400">{w.loggedDays}/{days} measurement days · {w.spanDays}-day span. Gaps are not filled. {w.eligible?`Fitted trend: ${signed(w.weeklyPct,3)}% per week.`:'More measurements across the period are needed to estimate a weekly trend.'}</p>
      </article>
      <div className="grid gap-3 sm:grid-cols-2"><MetricCard label="Calories" unit="kcal" data={period.calories} days={days}/><MetricCard label="Protein" unit="g" data={period.protein} days={days}/></div>
    </div>
    <div className="mt-4 grid gap-3 md:grid-cols-3">
      <article className={card}><p className="text-xs uppercase tracking-wide text-slate-400">Current goal</p><h3 className="mt-2 font-semibold">{report.goal.label}</h3><p className="mt-2 text-sm text-slate-300">{alignmentLabel} (30 days)</p>{report.targetWeightKg!==null&&<p className="mt-2 text-xs text-slate-400">Recorded target: {fmt(report.targetWeightKg,2)} kg. {report.targetDistanceKg!==null?`Target minus latest: ${signed(report.targetDistanceKg)} kg.`:''}</p>}</article>
      <article className={card}><p className="text-xs uppercase tracking-wide text-slate-400">Training context · 30 days</p><h3 className="mt-2 font-semibold">{report.strength.comparableExercises} comparable exercises</h3><p className="mt-2 text-sm text-slate-300">{report.strength.improving} improving · {report.strength.declining} declining · {report.strength.unchanged} unchanged</p><p className="mt-2 text-xs text-slate-400">Actual reps at matched load and prescription. Not a body-composition measure.</p></article>
      <article className={card}><p className="text-xs uppercase tracking-wide text-slate-400">Evidence coverage</p><h3 className="mt-2 font-semibold capitalize">{report.coverage}</h3><p className="mt-2 text-sm text-slate-300">{report.periods[30].calories.comparableDays}/30 calorie days · {report.periods[30].protein.comparableDays}/30 protein days · {report.periods[30].weight.loggedDays}/30 weight days</p><p className="mt-2 text-xs text-slate-400">Coverage describes recorded data, not clinical confidence.</p></article>
    </div>
    <article className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4"><p className="text-xs font-bold uppercase tracking-wide text-emerald-400">Strategy assessment · 14 / 30 days</p><h3 className="mt-2 text-lg font-semibold">{report.strategy.title}</h3><p className="mt-2 text-sm leading-relaxed text-slate-300">{report.strategy.detail}</p>{report.flatTrendReview&&report.strategy.key!=='flat_review'&&<p className="mt-2 text-xs text-slate-400">A relatively flat recorded trend also warrants review; it is not a confirmed plateau.</p>}</article>
    <p className="mt-4 text-xs leading-relaxed text-slate-400">{report.limitations}</p>
  </section>;
}
