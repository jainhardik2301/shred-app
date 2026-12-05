// Canonical history: AppContext.dailyHistory, workoutHistory and history.weight.
// Old AI-refresh snapshots are intentionally not used as fitness records.
const METRICS = ["calories", "protein", "water", "steps", "sleep"];
const NUTRITION = new Set(["calories", "protein"]);
const MAX_HISTORY = 30;
const array = (value) => Array.isArray(value) ? value : [];
const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const number = (value) => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const positive = (value) => { const n = number(value); return n > 0 ? n : null; };
const round = (value, digits = 2) => Number(value.toFixed(digits));

export function localDateKey(value = new Date()) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
  }
  if (value == null || value === "") return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
function shiftDay(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function inRange(date, start, end) { return Boolean(date && date >= start && date <= end); }
function completed(session) { return session?.status === "completed" && Boolean(localDateKey(session.completedAt)); }
function uniqueSessions(sessions) {
  const byId = new Map();
  for (const s of sessions) {
    if (!completed(s)) continue;
    const key = s.sessionId || s.id || `${s.completedAt}:${s.planId ?? ""}:${s.dayId ?? ""}`;
    byId.set(String(key), s);
  }
  return [...byId.values()];
}
function targetsAtArchive(appData) {
  const nutrition = appData?.nutritionPlan?.dailyTargets || {};
  const goals = appData?.goals || {};
  const assessment = appData?.assessment?.startingTargets || {};
  return {
    calories: positive(nutrition.calories) ?? positive(goals.calories) ?? positive(assessment.dailyCalories),
    protein: positive(nutrition.protein) ?? positive(goals.protein) ?? positive(assessment.proteinGrams),
    water: positive(nutrition.water) ?? positive(goals.water) ?? positive(assessment.waterLiters),
    steps: positive(goals.steps) ?? positive(assessment.dailySteps),
    sleep: positive(goals.sleep), // onboarding sleepHours describes habits, not necessarily a goal
  };
}
function scheduleAtArchive(appData, date) {
  const plan = array(appData?.workoutPlans).find(p => p?.isActive);
  const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const day = array(plan?.days).find(d => String(d?.day).toLowerCase() === weekday.toLowerCase());
  if (!day || typeof day.isRestDay !== "boolean") return null;
  return { scheduled: !day.isRestDay, planId: plan.id ?? null, dayId: day.id ?? null };
}
function observed(metric, value, record) {
  const n = number(value);
  if (n === null) return null;
  // Explicit evidence can preserve a genuine logged zero. Legacy default zeros
  // cannot be distinguished from no logging, so remain unknown.
  if (record.loggedMetrics?.[metric] === true || n > 0) return n;
  if (NUTRITION.has(metric) && array(record.meals).some(m => number(m?.[metric]) !== null)) return n;
  return null;
}

// Preserve the existing dailyHistory schema used by other SHRED screens.
export function rolloverDailyHistory(appData, now = new Date()) {
  if (!appData) return appData;
  const date = localDateKey(now);
  const previous = localDateKey(appData.currentDate);
  if (!date) return appData;
  if (!previous) return { ...appData, currentDate: date };
  // Do not archive a future date if the device clock moves backwards.
  if (previous >= date) return appData;
  const existing = object(appData.dailyHistory?.[previous]);
  const today = object(appData.today);
  const meals = array(appData.meals);
  const workouts = uniqueSessions([
    ...array(existing.workouts),
    ...array(appData.workoutHistory).filter(s => completed(s) && localDateKey(s.completedAt) === previous),
  ]).filter(s => localDateKey(s.completedAt) === previous);
  const nutrition = {};
  const habits = {};
  const loggedMetrics = {};
  for (const metric of [...METRICS, "carbs", "fat"]) {
    const isNutrition = NUTRITION.has(metric) || metric === "carbs" || metric === "fat";
    const group = isNutrition ? nutrition : habits;
    const previousGroup = isNutrition ? existing.nutrition : existing.habits;
    const evidence = { meals, loggedMetrics: appData.todayLoggedMetrics };
    const actual = observed(metric, today[metric], evidence);
    const old = observed(metric, previousGroup?.[metric], existing);
    group[metric] = actual ?? old ?? 0;
    loggedMetrics[metric] = actual !== null || old !== null;
  }
  const archived = {
    ...existing,
    date: previous,
    nutrition: { ...existing.nutrition, ...nutrition },
    habits: { ...existing.habits, ...habits },
    meals: meals.length ? meals : array(existing.meals),
    workouts,
    loggedMetrics,
    targets: existing.targets ?? targetsAtArchive(appData),
    schedule: existing.schedule ?? scheduleAtArchive(appData, previous),
    memoryVersion: 2,
  };
  return {
    ...appData,
    currentDate: date,
    dailyHistory: { ...object(appData.dailyHistory), [previous]: archived },
    today: { calories: 0, protein: 0, carbs: 0, fat: 0, water: 0, steps: 0, sleep: 0 },
    todayLoggedMetrics: {},
    meals: [],
  };
}

// Read only the last 30 completed local calendar days. No fabricated days.
export function buildCoachHistory(appData = {}, now = new Date()) {
  appData = object(appData);
  const today = localDateKey(now);
  if (!today) return [];
  const start = shiftDay(today, -MAX_HISTORY);
  const end = shiftDay(today, -1);
  const days = new Map();
  const ensure = (date) => {
    if (!days.has(date)) days.set(date, {
      date, archived: false, calories: null, protein: null, water: null,
      steps: null, sleep: null, weight: null, targets: {},
      workoutScheduled: null, workoutCompleted: null, completedWorkouts: null,
    });
    return days.get(date);
  };
  const sessions = [];
  for (const [key, raw] of Object.entries(object(appData.dailyHistory))) {
    const date = localDateKey(key);
    if (!inRange(date, start, end) || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const day = ensure(date);
    day.archived = true;
    for (const metric of METRICS) {
      const group = NUTRITION.has(metric) ? raw.nutrition : raw.habits;
      day[metric] = observed(metric, group?.[metric], raw);
      day.targets[metric] = positive(raw.targets?.[metric]);
    }
    day.workoutScheduled = typeof raw.schedule?.scheduled === "boolean" ? raw.schedule.scheduled : null;
    // This is a logged completion indicator, not proof of actual exercise.
    day.workoutCompleted = false;
    day.completedWorkouts = 0;
    sessions.push(...array(raw.workouts).filter(s => completed(s) && localDateKey(s.completedAt) === date));
  }
  sessions.push(...array(appData.workoutHistory).filter(s => completed(s) && inRange(localDateKey(s.completedAt), start, end)));
  for (const s of uniqueSessions(sessions)) {
    const date = localDateKey(s.completedAt);
    if (!inRange(date, start, end)) continue;
    const day = ensure(date);
    day.workoutCompleted = true;
    day.completedWorkouts = (day.completedWorkouts ?? 0) + 1;
  }
  const latestWeights = new Map();
  for (const entry of array(appData.history?.weight)) {
    const date = localDateKey(entry?.date);
    const weight = positive(entry?.value);
    if (!inRange(date, start, end) || weight === null) continue;
    const timestamp = new Date(entry.date).getTime();
    if (!latestWeights.has(date) || timestamp >= latestWeights.get(date).timestamp) {
      latestWeights.set(date, { timestamp, weight });
    }
  }
  for (const [date, entry] of latestWeights) ensure(date).weight = entry.weight;
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function summarizeWindow(history, today, days) {
  const startDate = shiftDay(today, -days);
  const endDate = shiftDay(today, -1);
  const records = history.filter(day => inRange(day.date, startDate, endDate));
  const metrics = {};
  for (const metric of METRICS) {
    const logged = records.filter(d => number(d[metric]) !== null);
    const comparable = logged.filter(d => positive(d.targets?.[metric]) !== null);
    const hits = comparable.filter(d => metric === "calories"
      ? Math.abs(d[metric] - d.targets[metric]) / d.targets[metric] <= 0.1 + 1e-12
      : d[metric] >= d.targets[metric]).length;
    metrics[metric] = {
      average: logged.length ? round(logged.reduce((sum, d) => sum + number(d[metric]), 0) / logged.length) : null,
      loggedDays: logged.length,
      targetKnownDays: comparable.length,
      targetMetDays: hits,
      targetAdherencePct: comparable.length ? round(100 * hits / comparable.length, 1) : null,
    };
  }
  const scheduled = records.filter(d => d.workoutScheduled === true);
  const completedScheduled = scheduled.filter(d => d.workoutCompleted === true).length;
  const weights = records.filter(d => positive(d.weight) !== null);
  const first = weights[0];
  const last = weights[weights.length - 1];
  return {
    startDate, endDate, calendarDays: days,
    archivedDays: records.filter(d => d.archived).length,
    daysWithLogs: records.filter(d => METRICS.some(m => number(d[m]) !== null) || positive(d.weight) !== null || d.workoutCompleted === true).length,
    metrics,
    workouts: {
      scheduledDaysKnown: scheduled.length,
      knownRestDays: records.filter(d => d.workoutScheduled === false).length,
      scheduledDaysWithLoggedCompletion: completedScheduled,
      scheduledDaysWithoutLoggedCompletion: scheduled.length - completedScheduled,
      scheduledDayAdherencePct: scheduled.length ? round(100 * completedScheduled / scheduled.length, 1) : null,
      totalCompletedSessions: records.reduce((sum, d) => sum + (number(d.completedWorkouts) ?? 0), 0),
      daysWithLoggedCompletion: records.filter(d => d.workoutCompleted === true).length,
    },
    weight: {
      loggedDays: weights.length,
      firstKg: first?.weight ?? null,
      lastKg: last?.weight ?? null,
      firstDate: first?.date ?? null,
      lastDate: last?.date ?? null,
      changeKg: weights.length >= 2 ? round(last.weight - first.weight) : null,
    },
  };
}
export function buildTrendSummary(history = [], now = new Date()) {
  const today = localDateKey(now);
  if (!today) return {};
  // Defensively deduplicate by date, even when called separately from the builder.
  const records = [...new Map(array(history).filter(d => d && localDateKey(d.date) === d.date).map(d => [d.date, d])).values()]
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    version: 2,
    asOfLocalDate: today,
    definitions: {
      period: "Completed local calendar days only; today excluded.",
      missing: "Null means unknown; unlogged days are not zero intake. Logged days may be incomplete.",
      targets: "Historical targets captured at archive; unknown targets excluded. Calories met within +/-10%; other targets at or above goal.",
      workouts: "Scheduled day adherence counts logged completion on known scheduled days, not actual unrecorded exercise or exact prescribed session completion.",
      weight: "Latest logged measurement each day, in kg; change is first-to-last, not a plateau diagnosis.",
    },
    last7Days: summarizeWindow(records, today, 7),
    last30Days: summarizeWindow(records, today, 30),
  };
}
