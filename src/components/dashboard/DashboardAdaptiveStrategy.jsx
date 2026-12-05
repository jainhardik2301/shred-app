import { useMemo, useState, useRef, useLayoutEffect } from 'react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { buildAdaptiveStrategy, getCachedStrategy, storeStrategy, getStrategyDecisions, setStrategyDecision, actionText, strategySummary, ACTIONS } from '../../services/ai/AdaptiveStrategyService.js';
import { generateAdaptiveStrategy } from '../../services/adaptiveStrategyApi.js';

const btn='rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed';
const labels={accepted:'Accepted',dismissed:'Dismissed',deferred:'Deferred',completed:'Completed'};
function StrategyPanel({ownerId,appData,setAppData}){
  const day=new Date().toDateString();
  const report=useMemo(()=>buildAdaptiveStrategy(appData),[appData,day]);
  const key=report?.cacheKey;
  const latest=useRef(null), request=useRef(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useLayoutEffect(()=>{
    latest.current={key,ownerId};
    return ()=>{latest.current=null;request.current?.abort();request.current=null;};
  },[key,ownerId]);
  useLayoutEffect(()=>{setBusy(false);setError('');},[key,ownerId]);
  if(!report)return null;
  const interpretation=getCachedStrategy(appData,report,ownerId);
  const decisions=getStrategyDecisions(appData,ownerId,report.date);
  const accepted=Object.entries(decisions).filter(([,d])=>d.status==='accepted');
  const pendingRecommendations=report.recommendations.filter(r=>!decisions[r.id]);
  const pending=pendingRecommendations.length;
  const next=pendingRecommendations[0];
  const same=()=>latest.current?.key===key&&latest.current?.ownerId===ownerId;
  async function generate(){
    if(request.current||!report.canGenerate||!same())return;
    const controller=new AbortController();request.current=controller;setBusy(true);setError('');
    try{
      const result=await generateAdaptiveStrategy(report,{signal:controller.signal});
      if(!controller.signal.aborted&&same())setAppData(prev=>{
        if(controller.signal.aborted||!same())return prev;
        return storeStrategy(prev,report,ownerId,result);
      });
    }catch(e){if(!controller.signal.aborted&&same())setError(e?.message||'Unable to generate AI strategy.');}
    finally{if(request.current===controller){request.current=null;if(same())setBusy(false);}}
  }
  function decide(id,status){if(same())setAppData(prev=>same()?setStrategyDecision(prev,report,ownerId,id,status,interpretation):prev);}
  return <section className="my-6 rounded-2xl border border-emerald-500/20 bg-slate-900 p-4 text-slate-100 sm:p-6" aria-label="Adaptive AI strategy">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-widest text-emerald-400">✦ SHRED AI Coach</p><h2 className="mt-2 text-2xl font-bold">Your Adaptive Strategy</h2><p className="mt-1 text-sm text-slate-400">Daily strategy · {report.date} · Based on recorded fitness evidence</p></div>
      <button type="button" disabled={busy||!report.canGenerate} onClick={generate} className={`${btn} border-emerald-500/30 bg-emerald-500/10 text-emerald-300`}>{busy?'Analyzing…':interpretation?'Refresh AI strategy':'Generate AI strategy'}</button>
    </div>
    <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">{interpretation?'AI-assisted strategy':'Local strategy · no AI request'}</p>
      <h3 className="mt-2 text-lg font-semibold">{next?.title || "Current recommendations reviewed"}</h3><p className="mt-2 text-sm text-slate-300">{next?strategySummary({...report,recommendations:pendingRecommendations},interpretation):"Review your accepted tasks or undo a decision below. New evidence may bring new topics."}</p>
      {!report.canGenerate&&<p className="mt-2 text-xs text-slate-400">{report.restricted?'Individual review is suggested; AI interpretation is disabled.':'AI interpretation becomes available after at least three completed days with records.'}</p>}
      {error&&<p role="alert" className="mt-2 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
    </div>
    <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[['Weekly score',report.weeklyScore==null?'—':`${report.weeklyScore}/100`],['Evidence days',`${report.daysWithLogs}/14`],['Pending reviews',pending],['Accepted tasks',accepted.length]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-3"><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-xl font-bold">{value}</p></div>)}
    </div>
    <div className="mt-4 grid gap-3 lg:grid-cols-2">
      {report.recommendations.map((r,i)=>{const d=decisions[r.id];return <article key={r.id} className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-4">
        <div className="flex flex-wrap justify-between gap-2 text-xs"><span className="uppercase tracking-wide text-slate-400">{r.category}</span><span className={i===0?'text-amber-300':'text-slate-400'}>{i===0?'Top priority':`Priority ${i+1}`}</span></div>
        <h3 className="mt-2 font-semibold">{r.title}</h3><p className="mt-2 text-sm leading-relaxed text-slate-300">{r.evidence}</p><p className="mt-3 border-t border-slate-800 pt-3 text-sm text-slate-300">{actionText(r,interpretation)}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">{d?<><span className="text-xs font-semibold text-emerald-300">{labels[d.status]}{d.until?` · until ${d.until}`:''}</span><button type="button" className={btn} onClick={()=>decide(r.id,'undo')}>Undo</button></>:<><button type="button" className={`${btn} border-emerald-500/30 text-emerald-300`} onClick={()=>decide(r.id,'accepted')}>Accept</button><button type="button" className={btn} onClick={()=>decide(r.id,'dismissed')}>Dismiss</button><button type="button" className={btn} onClick={()=>decide(r.id,'deferred')}>Later</button></>}</div>
      </article>;})}
    </div>
    <div className="mt-5 border-t border-slate-800 pt-4"><h3 className="font-semibold">My action plan</h3><p className="mt-1 text-xs text-slate-400">Accepted review tasks remain here until completed or undone. No fitness settings are changed.</p>
      {!accepted.length?<p className="mt-3 text-sm text-slate-400">No accepted tasks yet.</p>:<div className="mt-3 space-y-2">{accepted.map(([id,d])=>{const current=report.recommendations.some(r=>r.id===id);return <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-700/60 p-3"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{ACTIONS[id][0]}</p><p className="mt-1 text-xs text-slate-400">{current?ACTIONS[id][d.style==='routine'?3:2]:'Not a current recommendation. Reassess before acting.'}</p><p className="mt-1 text-xs text-slate-500">Accepted {d.date}</p></div><button type="button" className={btn} onClick={()=>decide(id,'completed')}>Mark complete</button><button type="button" className={btn} onClick={()=>decide(id,'undo')}>Undo</button></div>;})}</div>}
      {Object.entries(decisions).some(([,d])=>d.status==='completed')&&<details className="mt-3 text-sm text-slate-300"><summary className="cursor-pointer">Recently completed</summary>{Object.entries(decisions).filter(([,d])=>d.status==='completed').map(([id,d])=><div key={id} className="mt-2 flex items-center justify-between gap-2"><span>{ACTIONS[id][0]} · {d.date}</span><button type="button" className={btn} onClick={()=>decide(id,'undo')}>Undo</button></div>)}</details>}
    </div>
    <p className="mt-4 text-xs leading-relaxed text-slate-400">Advisory only. Gemini selects approved review approaches; priorities and evidence are calculated locally. Dismissed or completed topics can reappear after 7 days; deferred topics after 3 days. Recorded evidence may be incomplete. No automatic workout, calorie or goal changes.</p>
  </section>;
}
export default function DashboardAdaptiveStrategy(){
  const {appData,setAppData,cloudReady}=useApp();const {user}=useAuth();
  return cloudReady&&user?.id?<StrategyPanel key={user.id} ownerId={user.id} appData={appData} setAppData={setAppData}/>:null;
}
