import apiFetch from "./apiFetch";
import API_BASE_URL from "../config/api";
export async function generateDailyCoachInsight(
  coachData
) {
  const response = await apiFetch(
    `${API_BASE_URL}/api/daily-coach/generate`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(coachData),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error ||
        "Unable to generate today's coaching insight."
    );
  }

  if (!data.title || !data.insight) {
    throw new Error(
      "Invalid coaching insight received."
    );
  }

  return data;
}