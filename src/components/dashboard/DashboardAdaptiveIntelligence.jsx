import { useMemo } from 'react';
import { useApp } from '../../contexts/AppContext';
import { buildAdaptiveIntelligence } from '../../services/ai/AdaptiveIntelligenceService.js';

const status = {
  review: ['Review suggested','text-amber-300 border-amber-500/30 bg-amber-500/10'],
  maintain: ['Monitor current plan','text-emerald-300 border-emerald-500/30 bg-emerald-500/10'],
  insufficient: ['More data needed','text-slate-300 border-slate-600 bg-slate-800'],
  observe: ['Trend to monitor','text-sky-300 border-sky-500/30 bg-sky-500/10'],
};
const dateLabel = date => new Date(`${date}T12:00:00`).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
export default function DashboardAdaptiveIntelligence() {
  const { appData, cloudReady } = useApp();
  const day = new Date().toDateString();
  const report = useMemo(() => cloudReady ? buildAdaptiveIntelligence(appData) : null,[appData,cloudReady,day]);
  if (!report) return null;
  return (
    <section className="my-6 rounded-2xl border border-emerald-500/20 bg-slate-900 p-4 text-slate-100 sm:p-6" aria-label="Adaptive intelligence">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">✦ SHRED Intelligence</p>
          <h2 className="mt-2 text-2xl font-bold">Adaptive Intelligence</h2>
          <p className="mt-1 text-sm text-slate-400">{dateLabel(report.startDate)} – {dateLabel(report.endDate)} · Last 14 completed days</p>
        </div>
        <span className="rounded-lg border border-slate-700 bg-slate-950/40 px-3 py-2 text-xs text-slate-300">Local analytics · No AI request</span>
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Data coverage</p>
          <p className="mt-2 text-2xl font-bold">{report.daysWithLogs} / 14 days</p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-700" role="progressbar" aria-label="Days with logs" aria-valuenow={report.daysWithLogs} aria-valuemin={0} aria-valuemax={14}>
            <div className="h-full rounded-full bg-emerald-400" style={{width:`${report.daysWithLogs/14*100}%`}} />
          </div>
          <p className="mt-2 text-xs text-slate-400">At least one metric or workout logged.</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 md:col-span-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">Suggested next focus</p>
          <h3 className="mt-2 text-lg font-semibold">{report.priority.label}</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">{report.priority.action}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {report.signals.map(item=>{
          const [label,color] = status[item.status];
          const value = item.evidence.adherencePct;
          return <article key={item.key} className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{item.label}</h3>
              <span className={`rounded-full border px-2 py-1 text-xs ${color}`}>{label}</span>
            </div>
            {item.status !== 'insufficient' && typeof value === 'number' && <div className="mt-3 flex items-center gap-3"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-700"><div className="h-full rounded-full bg-emerald-400" style={{width:`${value}%`}} /></div><span className="text-sm font-semibold">{value}%</span></div>}
            <p className="mt-3 text-sm leading-relaxed text-slate-300">{item.observation}</p>
            <p className="mt-3 border-t border-slate-800 pt-3 text-xs leading-relaxed text-slate-400">{item.action}</p>
          </article>;
        })}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-slate-400">{report.limitations}</p>
    </section>
  );
}
