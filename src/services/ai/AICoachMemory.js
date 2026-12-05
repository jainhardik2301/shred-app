import { buildCoachHistory, buildTrendSummary } from "./AIHistoryService.js";

// Derived on demand; never append history when Gemini generates an insight.
export function buildCoachMemory(appData = {}, now = new Date()) {
  const coachHistory = buildCoachHistory(appData, now);
  return { coachHistory, coachTrends: buildTrendSummary(coachHistory, now) };
}

// Compatibility for callers of the original service. The AI response is ignored.
export function updateCoachMemory(appData) {
  return buildCoachMemory(appData);
}
