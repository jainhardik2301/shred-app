
import API_BASE_URL from "../config/api";
import apiFetch from "./apiFetch";

export async function generateAssessment(onboardingProfile) {
  const response = await apiFetch(
    `${API_BASE_URL}/api/assessment/generate`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(onboardingProfile),
    }
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));

    throw new Error(
      errorData.error ||
        "Unable to generate personalized assessment."
    );
  }

  const data = await response.json();

  return data.assessment;
}
