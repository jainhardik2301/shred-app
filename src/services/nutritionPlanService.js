import apiFetch from "./apiFetch";
import API_BASE_URL from "../config/api";
export async function generateNutritionPlan(
  profile,
  assessment
) {
  const response = await apiFetch(
    `${API_BASE_URL}/api/nutrition-plan/generate`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        profile,
        assessment,
      }),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error ||
        "Unable to generate nutrition plan."
    );
  }

  if (!data.nutritionPlan) {
    throw new Error(
      "No nutrition plan was returned."
    );
  }

  return data.nutritionPlan;
}