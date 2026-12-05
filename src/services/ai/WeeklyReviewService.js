import { buildCoachHistory, buildTrendSummary, localDateKey } from './AIHistoryService.js';

// Percentage of observed days meeting historical targets. Missing days are
// never scored as failures; coverage is displayed separately.
export const DIMENSIONS = [
  { key: 'workout', label: 'Training', weight: 25 },
  { key: 'calories', label: 'Calorie target', weight: 15 },
  { key: 'protein', label: 'Protein', weight: 15 },
  { key: 'water', label: 'Hydration', weight: 15 },
  { key: 'steps', label: 'Movement', weight: 15 },
  { key: 'sleep', label: 'Sleep', weight: 15 },
];
const shift = (date, days) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const finite = n => typeof n === 'number' && Number.isFinite(n);
const round = n => Math.round(n * 10) / 10;

function summarize(window) {
  const dimensions = DIMENSIONS.map(({ key, label, weight }) => {
    if (key === 'workout') {
      const w = window.workouts;
      const known = w.scheduledDaysKnown + w.knownRestDays;
      return { key, label, weight, known, compared: w.scheduledDaysKnown,
        hits: w.scheduledDaysWithLoggedCompletion, average: null,
        pct: w.scheduledDayAdherencePct,
        eligible: known >= 4 && w.scheduledDaysKnown > 0 && finite(w.scheduledDayAdherencePct) };
    }
    const m = window.metrics[key];
    return { key, label, weight, known: m.loggedDays, compared: m.targetKnownDays,
      hits: m.targetMetDays, average: m.average, pct: m.targetAdherencePct,
      eligible: m.targetKnownDays >= 4 && finite(m.targetAdherencePct) };
  });
  const eligible = dimensions.filter(d => d.eligible);
  const totalWeight = eligible.reduce((a, d) => a + d.weight, 0);
  const score = window.daysWithLogs >= 4 && eligible.length >= 3
    ? Math.round(eligible.reduce((a, d) => a + d.weight * d.pct, 0) / totalWeight) : null;
  return { startDate: window.startDate, endDate: window.endDate,
    daysWithLogs: window.daysWithLogs, archivedDays: window.archivedDays,
    dimensions, score, scoreBasis: eligible.map(d => d.key),
    sessions: window.workouts.totalCompletedSessions,
    weight: window.weight };
}

export function buildWeeklyReview(appData = {}, now = new Date()) {
  const today = localDateKey(now);
  if (!today) return null;
  const history = buildCoachHistory(appData, now);
  const current = summarize(buildTrendSummary(history, today).last7Days);
  const previous = summarize(buildTrendSummary(history, shift(today, -7)).last7Days);
  const comparable = current.score !== null && previous.score !== null &&
    current.scoreBasis.join(',') === previous.scoreBasis.join(',');
  const scoreChange = comparable ? current.score - previous.score : null;
  const eligible = current.dimensions.filter(d => d.eligible);
  const strongest = [...eligible].sort((a,b) => b.pct-a.pct)[0];
  const weakest = [...eligible].sort((a,b) => a.pct-b.pct)[0];
  const achievement = strongest && strongest.pct >= 80 ?
    `${strongest.label}: ${strongest.hits} of ${strongest.compared} comparable days met the target.` :
    current.sessions > 0 ? `${current.sessions} completed workout session${current.sessions === 1 ? '' : 's'} logged.` : null;
  const priority = weakest && weakest.pct < 80 ? weakest.label : current.daysWithLogs < 7 ? 'Consistent logging' : null;
  const byDate = new Map(history.map(d => [d.date, d]));
  const proteinDays = Array.from({ length: 7 }, (_, i) => {
    const date = shift(current.startDate, i), day = byDate.get(date);
    return { date, actual: day?.protein ?? null, target: day?.targets?.protein ?? null };
  });
  // Compact, deterministic API payload. Do not send names, injury notes,
  // raw meal logs or other personal information to the weekly endpoint.
  const payload = { version: 1, current, previous, scoreChange, achievement, priority };
  // Exact serialized comparison avoids collision-based cache reuse.
  const cacheKey = JSON.stringify(payload);
  return { ...payload, cacheKey, proteinDays,
    canGenerate: current.daysWithLogs >= 3 };
}

export function getCachedWeeklyReview(appData, report, ownerId) {
  const item = appData?.weeklyReviews?.[report?.current.endDate];
  return item?.ownerId === ownerId && item?.cacheKey === report?.cacheKey &&
    typeof item?.review?.summary === 'string' ? item.review : null;
}
export function storeWeeklyReview(appData, report, ownerId, review) {
  const entries = { ...(appData.weeklyReviews || {}), [report.current.endDate]: {
    ownerId, cacheKey: report.cacheKey, review,
  } };
  return { ...appData, weeklyReviews: Object.fromEntries(Object.entries(entries)
    .sort(([a], [b]) => b.localeCompare(a)).slice(0, 8)) };
}
