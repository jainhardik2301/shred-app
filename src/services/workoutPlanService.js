import apiFetch from "./apiFetch";
import API_BASE_URL from "../config/api";
export async function generateWorkoutPlan(profile) {
  const response = await apiFetch(
    `${API_BASE_URL}/api/workout-plan/generate`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(profile),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error ||
        "Unable to generate workout plan."
    );
  }

  if (!data.plan) {
    throw new Error(
      "No workout plan was returned."
    );
  }

  return data.plan;
}