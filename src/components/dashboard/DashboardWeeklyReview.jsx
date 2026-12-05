import { useLayoutEffect, useRef, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { buildWeeklyReview, getCachedWeeklyReview, storeWeeklyReview } from '../../services/ai/WeeklyReviewService';
import { generateWeeklyReview } from '../../services/weeklyReviewApi';

const number = (n, digits = 0) => typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—';
const dateLabel = date => new Date(`${date}T12:00:00`).toLocaleDateString(undefined,{ day:'numeric',month:'short' });
const units = { calories:'kcal', protein:'g', water:'L', steps:'steps', sleep:'h' };

export default function DashboardWeeklyReview() {
  const { user } = useAuth();
  const { cloudReady } = useApp();
  if (!user?.id || !cloudReady) return null;
  // Account switches unmount the old request and its visible data.
  return <WeeklyReviewContent key={user.id} ownerId={user.id} />;
}
function WeeklyReviewContent({ ownerId }) {
  const { appData, setAppData } = useApp();
  const report = buildWeeklyReview(appData);
  const cacheKey = report?.cacheKey;
  const cached = getCachedWeeklyReview(appData, report, ownerId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(null);
  const latest = useRef(null);
  useLayoutEffect(() => {
    latest.current = { ownerId, cacheKey };
    setBusy(false);
    setError('');
    return () => {
      active.current?.abort();
      active.current = null;
      latest.current = null;
    };
  }, [ownerId, cacheKey]);

  async function generate() {
    if (!report?.canGenerate || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const isCurrent = () => !controller.signal.aborted && latest.current?.ownerId === ownerId && latest.current?.cacheKey === cacheKey;
    setBusy(true); setError('');
    try {
      const review = await generateWeeklyReview(report, { signal: controller.signal });
      if (!isCurrent()) return;
      setAppData(prev => {
        if (!isCurrent() || buildWeeklyReview(prev)?.cacheKey !== cacheKey) return prev;
        return storeWeeklyReview(prev, report, ownerId, review);
      });
    } catch (err) {
      if (isCurrent()) setError(err?.message || 'Could not generate weekly coaching.');
    } finally {
      if (active.current === controller) active.current = null;
      if (isCurrent()) setBusy(false);
    }
  }
  if (!report) return null;
  const { current, previous, scoreChange } = report;
  const proteinMax = Math.max(1, ...report.proteinDays.flatMap(d => [d.actual ?? 0,d.target ?? 0]));
  const weightChange = current.weight.changeKg;
  const score = current.score;
  const circumference = 2 * Math.PI * 44;
  return (
    <section className="my-6 rounded-2xl border border-emerald-500/20 bg-slate-900 p-4 text-slate-100 sm:p-6" aria-label="AI weekly review">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">✦ SHRED Intelligence</p>
          <h2 className="mt-2 text-2xl font-bold">AI Weekly Review</h2>
          <p className="mt-1 text-sm text-slate-400">{dateLabel(current.startDate)} – {dateLabel(current.endDate)} {current.endDate.slice(0,4)} · Last 7 completed days</p>
        </div>
        <button type="button" onClick={generate} disabled={busy || !report.canGenerate} className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-400 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? 'Analyzing your week…' : cached ? '↻ Refresh AI review' : 'Generate AI review'}
        </button>
      </div>
      <div className="mt-5 grid gap-3 lg:grid-cols-3">
        <div className="flex items-center gap-4 rounded-xl border border-slate-700/60 bg-slate-950/50 p-4 lg:col-span-2">
          <svg viewBox="0 0 110 110" className="h-28 w-28 shrink-0" role="img" aria-label={score === null ? 'Score unavailable' : `Adherence score ${score} out of 100`}>
            <circle cx="55" cy="55" r="44" fill="none" stroke="currentColor" className="text-slate-700" strokeWidth="9" />
            {score !== null && <circle cx="55" cy="55" r="44" fill="none" stroke="currentColor" className="text-emerald-400" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${circumference*score/100} ${circumference}`} transform="rotate(-90 55 55)" />}
            <text x="55" y="58" textAnchor="middle" fill="currentColor" fontSize="29" fontWeight="700">{score ?? '—'}</text>
            <text x="55" y="75" textAnchor="middle" fill="#94a3b8" fontSize="10">{score === null ? 'PENDING' : 'OUT OF 100'}</text>
          </svg>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Weekly adherence score</p>
            <h3 className="mt-1 font-bold text-lg">{score === null ? 'More history needed' : score >= 80 ? 'Strong recorded adherence' : score >= 60 ? 'Building consistency' : 'Room to improve'}</h3>
            <p className="mt-2 text-sm text-slate-400">{scoreChange === null ? 'No comparable previous-week score yet.' : `${scoreChange > 0 ? '+' : ''}${scoreChange} points vs. prior 7 days`}</p>
            <p className="mt-1 text-xs text-slate-500">{score === null ? 'Requires 4 logged days and 3 eligible metrics.' : `Based on ${current.scoreBasis.length} of 6 eligible metrics; unknown data excluded.`}</p>
          </div>
        </div>
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Data coverage</p>
          <p className="mt-2 text-3xl font-bold">{current.daysWithLogs}<span className="text-base text-slate-400"> / 7 days</span></p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-emerald-400" style={{width:`${current.daysWithLogs/7*100}%`}} /></div>
          <p className="mt-2 text-xs text-slate-400">At least one recorded metric or workout. Logs may be incomplete.</p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {current.dimensions.map(d => <div key={d.key} className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-4">
          <div className="flex items-center justify-between gap-2"><p className="font-semibold">{d.label}</p><span className="text-sm font-bold text-emerald-400">{d.pct === null ? '—' : `${number(d.pct,1)}%`}</span></div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-emerald-400" style={{width:`${d.pct ?? 0}%`}} /></div>
          <p className="mt-2 text-xs text-slate-400">{d.key === 'workout' ? `${d.hits}/${d.compared} known scheduled days with logged completion · ${d.known}/7 schedule known` : `${d.compared ? `${d.hits}/${d.compared} comparable days met target` : 'No comparable targets'} · ${d.known}/7 logged`}</p>
          <p className="mt-1 text-xs text-slate-500">{d.key === 'workout' ? `${current.sessions} completed sessions logged` : d.average === null ? 'No recorded average' : `Average: ${number(d.average,2)} ${units[d.key]}`}{!d.eligible ? ' · Not scored' : ''}</p>
        </div>)}
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-4">
          <h3 className="font-semibold">Protein over the week</h3>
          <p className="mt-1 text-xs text-slate-400">Daily logged grams · dashed marker = historical target</p>
          <div className="mt-4 grid grid-cols-7 gap-2" aria-label="Daily protein values and historical targets">
            {report.proteinDays.map(d => <div key={d.date} className="min-w-0 text-center" title={`${dateLabel(d.date)}: ${d.actual === null ? 'not logged' : `${d.actual} g`}; target ${d.target === null ? 'unknown' : `${d.target} g`}`}>
              <p className="mb-1 text-xs tabular-nums text-slate-300">{number(d.actual,1)}</p>
              <div className="relative mx-auto h-24 w-full max-w-12 rounded-md bg-slate-800/60">
                {d.actual !== null && <div className="absolute inset-x-1 bottom-0 rounded-t bg-emerald-500/80" style={{height:`${d.actual/proteinMax*100}%`}} />}
                {d.actual === null && <span className="absolute inset-0 flex items-center justify-center text-slate-500">—</span>}
                {d.target !== null && <div className="absolute inset-x-0 border-t-2 border-dashed border-amber-300/90" style={{bottom:`${d.target/proteinMax*100}%`}} />}
              </div>
              <p className="mt-2 text-[10px] text-slate-400">{dateLabel(d.date)}</p>
            </div>)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-4">
          <h3 className="font-semibold">Weight & comparison</h3>
          <p className="mt-3 text-2xl font-bold">{weightChange === null ? '—' : `${weightChange > 0 ? '+' : ''}${number(weightChange,2)} kg`}</p>
          <p className="mt-1 text-xs text-slate-400">{current.weight.loggedDays} measurement days · {weightChange === null ? 'Two separate days required' : `${number(current.weight.firstKg,2)} → ${number(current.weight.lastKg,2)} kg, first to last`}</p>
          <p className="mt-4 border-t border-slate-700/60 pt-3 text-sm text-slate-300">Prior week: {dateLabel(previous.startDate)} – {dateLabel(previous.endDate)}</p>
          <p className="mt-1 text-xs text-slate-400">{previous.daysWithLogs}/7 days logged · score {previous.score ?? 'unavailable'}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-700/60 p-4"><p className="text-xs font-bold uppercase tracking-wide text-emerald-400">Recorded achievement</p><p className="mt-2 text-sm text-slate-300">{report.achievement || 'No clear achievement yet from available records.'}</p></div>
        <div className="rounded-xl border border-slate-700/60 p-4"><p className="text-xs font-bold uppercase tracking-wide text-amber-300">Next focus</p><p className="mt-2 text-sm text-slate-300">{report.priority || 'Maintain consistent tracking and review your goals.'}</p></div>
      </div>
      <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
        <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">Your AI coach</p>
        {cached ? <>
          <p className="mt-2 text-sm leading-6 text-slate-200">{cached.summary}</p>
          <p className="mt-3 text-sm text-slate-300"><strong>Win:</strong> {cached.win}</p>
          <p className="mt-2 text-sm text-slate-300"><strong>Focus:</strong> {cached.priority}</p>
          <div className="mt-3 grid gap-2 md:grid-cols-3">{(cached.actions || []).map((action,i)=><div key={i} className="rounded-lg bg-slate-950/50 p-3 text-sm leading-6 text-slate-300"><span className="mr-2 font-bold text-emerald-400">{i+1}.</span>{action}</div>)}</div>
          <p className="mt-3 text-xs text-slate-500">Saved review · {new Date(cached.generatedAt).toLocaleString()}</p>
        </> : <p className="mt-2 text-sm text-slate-400">{busy ? 'Reviewing your recorded performance…' : report.canGenerate ? 'Generate a personalized interpretation of your recorded week. Your statistics are available without AI.' : 'Log activity on at least 3 completed days to unlock AI coaching.'}</p>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-500">Method: calorie adherence is within ±10% of the historical target; other goals use at-or-above target. Training is weighted 25%, each other metric 15%, normalized over eligible metrics only. Each non-training metric requires 4 comparable days; training requires 4 known schedule days and at least one scheduled workout. Scores with different eligible metrics are not compared. Missing logs are not zero intake. Today is excluded.</p>
    </section>
  );
}
