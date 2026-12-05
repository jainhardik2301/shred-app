// Stable serialization prevents equivalent objects with different key order
// from invalidating the cache. Arrays retain their meaningful order.
function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    if (value instanceof Date) return value.toJSON();
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, stableValue(value[key])])
    );
  }
  return value;
}

export default function createCoachContextHash(data = {}) {
  const time = new Date(data.currentDateTime || Date.now());
  const day = Number.isNaN(time.getTime()) ? null : [
    time.getFullYear(),
    String(time.getMonth() + 1).padStart(2, "0"),
    String(time.getDate()).padStart(2, "0"),
  ].join("-");

  const payload = {
    version: 3,
    localDay: day,
    onboarding: data.onboardingProfile || {},
    assessment: data.assessment || {},
    nutrition: data.nutritionPlan || {},
    workout: data.activeWorkoutPlan || {},
    todayWorkout: data.todayWorkout || {},
    progress: data.todayProgress || {},
    completed: Boolean(data.workoutCompletedToday),
    history: data.coachHistory || [],
    trends: data.coachTrends || {},
  };

  // Memory is now derived from canonical fitness records, not AI output.
  // Include it to invalidate on genuine historical edits; omit exact time and insight.
  return JSON.stringify(stableValue(payload));
}
