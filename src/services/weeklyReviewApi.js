import apiFetch from './apiFetch';

export async function generateWeeklyReview(report, { signal } = {}) {
  const { version, current, previous, scoreChange, achievement, priority } = report;
  const response = await apiFetch('/api/weekly-review/generate', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, current, previous, scoreChange, achievement, priority }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Unable to generate weekly review.');
  if (!data.review || typeof data.review.summary !== 'string' || !Array.isArray(data.review.actions)) {
    throw new Error('Invalid weekly review response. Please retry.');
  }
  return data.review;
}
