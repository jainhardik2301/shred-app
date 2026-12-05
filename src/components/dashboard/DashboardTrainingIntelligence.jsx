import { useMemo, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { buildProgressiveOverload } from '../../services/ai/ProgressiveOverloadService.js';

const statuses = {
  candidate: ['Progression candidate','text-emerald-300 border-emerald-500/30 bg-emerald-500/10'],
  review: ['Review before progression','text-amber-300 border-amber-500/30 bg-amber-500/10'],
  maintain: ['Maintain current load','text-sky-300 border-sky-500/30 bg-sky-500/10'],
  insufficient: ['More evidence needed','text-slate-300 border-slate-700 bg-slate-800'],
  observe: ['Repetition tracking','text-slate-300 border-slate-700 bg-slate-800'],
};
const fmt = n => n == null ? '—' : Number(n).toLocaleString(undefined,{maximumFractionDigits:2});
const dateLabel = date => new Date(`${date}T12:00:00`).toLocaleDateString(undefined,{day:'numeric',month:'short'});
const unit = ex => ex.unit==='unspecified'?'logged units':ex.unit;
function Metric({label,value,detail}) {
  return <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/50 p-3"><p className="text-xs text-slate-400">{label}</p><p className="mt-1 break-words text-xl font-bold text-slate-100">{value}</p>{detail&&<p className="mt-1 text-xs text-slate-500">{detail}</p>}</div>;
}
function LoadChart({exercise}) {
  const rows=exercise.history.slice(-12), values=rows.filter(r=>r.maxLoad!==null).map(r=>r.maxLoad);
  if (!values.length) return <p className="text-xs text-slate-400">No valid external-load measurements yet.</p>;
  const max=Math.max(...values), min=Math.min(...values), range=Math.max(max-min,max*.1,1);
  const xy=(r,i)=>[20+i*280/Math.max(rows.length-1,1), 86-(r.maxLoad-min)/range*65];
  return <div className="rounded-xl bg-slate-950/50 p-3">
    <p className="text-xs font-semibold text-slate-300">Recent peak logged load · {unit(exercise)}</p>
    <svg viewBox="0 0 320 110" className="mt-2 w-full" role="img" aria-label={`Peak recorded load by session, from ${fmt(values[0])} to ${fmt(values.at(-1))} ${unit(exercise)}. Gaps indicate missing data.`}>
      {[20,53,86].map(y=><line key={y} x1="15" x2="305" y1={y} y2={y} stroke="#334155" strokeDasharray="4 4"/>)}
      {rows.map((r,i)=>r.maxLoad!==null&&i>0&&rows[i-1].maxLoad!==null?<line key={`l-${i}`} x1={xy(rows[i-1],i-1)[0]} y1={xy(rows[i-1],i-1)[1]} x2={xy(r,i)[0]} y2={xy(r,i)[1]} stroke="#34d399" strokeWidth="2.5"/>:null)}
      {rows.map((r,i)=>r.maxLoad!==null?<circle key={r.sessionId} cx={xy(r,i)[0]} cy={xy(r,i)[1]} r="4" fill="#34d399"><title>{dateLabel(r.date)}: {fmt(r.maxLoad)}</title></circle>:null)}
      <text x="15" y="104" fontSize="10" fill="#94a3b8">{dateLabel(rows[0].date)}</text><text x="305" y="104" textAnchor="end" fontSize="10" fill="#94a3b8">{dateLabel(rows.at(-1).date)}</text>
    </svg>
  </div>;
}
export default function DashboardTrainingIntelligence() {
  const { appData, cloudReady }=useApp();
  const [selected,setSelected]=useState('');
  const [filter,setFilter]=useState('all');
  const day=new Date().toDateString();
  const report=useMemo(()=>cloudReady?buildProgressiveOverload(appData):null,[appData,cloudReady,day]);
  if(!report) return null;
  const filtered=report.exercises.filter(e=>filter==='all'||e.status===filter);
  const ex=filtered.find(e=>e.key===selected)||filtered[0];
  return <section className="my-6 rounded-2xl border border-emerald-500/20 bg-slate-900 p-4 text-slate-100 sm:p-6" aria-label="Training intelligence">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-emerald-400">✦ SHRED Intelligence</p><h2 className="mt-2 text-2xl font-bold">Training Intelligence</h2><p className="mt-1 text-sm text-slate-400">Progressive overload · {dateLabel(report.startDate)} – {dateLabel(report.endDate)} · 90 calendar days</p></div><span className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300">Local analytics · Advisory only</span></div>
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3"><Metric label="Completed sessions" value={report.completedSessions}/><Metric label="Exercises tracked" value={report.exercises.length}/><Metric label="Progression candidates" value={report.progressionCandidates}/></div>
    {report.guard.blocked&&<p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-200">Progression review guardrail: {report.guard.reason} No load increase is prescribed.</p>}
    {!report.exercises.length?<div className="mt-5 rounded-xl border border-slate-800 p-5 text-sm text-slate-300">Finish a workout and record actual repetitions and loads to unlock exercise history. No sample data is inserted.</div>:<>
      <div className="mt-5 grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium text-slate-400">Filter<select className="mt-1 block w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100" value={filter} onChange={e=>{setFilter(e.target.value);setSelected('');}}><option value="all">All exercises</option>{Object.entries(statuses).map(([key,[label]])=><option key={key} value={key}>{label}</option>)}</select></label><label className="text-xs font-medium text-slate-400">Exercise<select className="mt-1 block w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100" value={ex?.key||''} onChange={e=>setSelected(e.target.value)} disabled={!ex}>{!ex&&<option value="">No matching exercises</option>}{filtered.map(e=><option key={e.key} value={e.key}>{e.name} · {e.equipment||e.category||'Unspecified'} · {unit(e)}</option>)}</select></label></div>
      {ex&&<article className="mt-4 rounded-xl border border-slate-700/60 bg-slate-950/30 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-lg font-bold">{ex.name}</h3><p className="text-xs text-slate-400">{ex.sessionCount} logged sessions · latest {dateLabel(ex.latest.date)} · {unit(ex)}</p></div><span className={`rounded-full border px-3 py-1 text-xs ${statuses[ex.status][1]}`}>{statuses[ex.status][0]}</span></div>
        <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4"><Metric label="Latest peak load" value={fmt(ex.latest.maxLoad)} detail={unit(ex)}/><Metric label="90-day best load" value={fmt(ex.bestLoad)} detail={unit(ex)}/><Metric label="90-day best reps / set" value={fmt(ex.bestReps)}/><Metric label="Best estimated 1RM" value={fmt(ex.bestEstimated1RM)} detail="Epley · descriptive only"/></div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2"><LoadChart exercise={ex}/><div className="rounded-xl border border-slate-800 p-4"><p className="text-xs font-bold uppercase tracking-wide text-emerald-400">Suggested next step</p><p className="mt-2 text-sm leading-relaxed text-slate-200">{ex.action}</p><p className="mt-3 text-xs text-slate-400">Latest: {ex.latest.validRepSets} valid rep sets / {ex.latest.completedSets} marked complete. {ex.latest.ambiguous?'Repeated exercise entries make this session ambiguous.':''}</p></div></div>
        <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-slate-300">Session history ({ex.sessionCount})</summary><div className="mt-3 overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-xs"><thead className="text-slate-400"><tr>{['Date','Valid reps / complete','Peak load','Best reps','Valid-set volume','Est. 1RM'].map(h=><th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead><tbody>{[...ex.history].reverse().map(r=><tr key={r.sessionId} className="border-t border-slate-800 text-slate-300"><td className="p-2">{dateLabel(r.date)}</td><td className="p-2">{r.validRepSets} / {r.completedSets}</td><td className="p-2">{fmt(r.maxLoad)}</td><td className="p-2">{fmt(r.maxReps)}</td><td className="p-2">{fmt(r.volume)}</td><td className="p-2">{fmt(r.estimated1RM)}</td></tr>)}</tbody></table></div></details>
      </article>}
    </>}
    <p className="mt-4 text-xs leading-relaxed text-slate-400">Enter actual reps even when they match the prescribed target (edit the prefilled field if necessary). Mark completed sets only after performing them. {report.limitations} Volume uses logged load × actual reps; it does not double dumbbell loads or convert units. Estimated 1RM uses valid sets of 1–10 reps and is not a maximum-lift instruction.</p>
  </section>;
}
