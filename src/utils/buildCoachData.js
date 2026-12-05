import { buildCoachMemory } from "../services/ai/AICoachMemory.js";

export default function buildCoachData({
  appData,
  nutritionPlan,
  activeWorkoutPlan,
  todayWorkout,
  caloriesConsumed,
  calorieTarget,
  proteinConsumed,
  proteinTarget,
  waterConsumed,
  waterTarget,
  steps,
  stepTarget,
  activeWorkout,
  workoutCompletedToday,
}) {
  const now = new Date();
  const memory = buildCoachMemory(appData, now);
  const profile = appData?.onboardingProfile || {};
  const weight = Number(appData?.profile?.weight);
  return {
    onboardingProfile: Number.isFinite(weight) && weight > 0
      ? { ...profile, weight }
      : profile,

    assessment: appData?.assessment || {},

    nutritionPlan,

    activeWorkoutPlan,

    todayWorkout,

    todayProgress: {
      caloriesConsumed,
      calorieTarget,

      proteinConsumed,
      proteinTarget,

      waterConsumed,
      waterTarget,

      steps,
      stepTarget,

      workoutInProgress: Boolean(activeWorkout),
    },

    workoutCompletedToday: Boolean(workoutCompletedToday),

    ...memory,

    currentDateTime: now.toISOString(),
  };
}
