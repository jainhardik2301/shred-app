const keys = ['workout','calories','protein','water','steps','sleep'];
const isObject = v => v && typeof v === 'object' && !Array.isArray(v);
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const count = v => Number.isInteger(v) && v >= 0 && v <= 7;
const numeric = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const nullable = (v, min, max) => v === null || numeric(v,min,max);
const dayMs = 86400000;
function cleanWindow(w) {
  if (!isObject(w) || !isDate(w.startDate) || !isDate(w.endDate) ||
      Date.parse(w.endDate)-Date.parse(w.startDate) !== 6*dayMs ||
      !count(w.daysWithLogs) || !count(w.archivedDays) || !nullable(w.score,0,100) ||
      !Number.isInteger(w.sessions) || !numeric(w.sessions,0,1000) ||
      !Array.isArray(w.dimensions) || w.dimensions.length !== keys.length) return null;
  const dimensions = [];
  for (const key of keys) {
    const matches = w.dimensions.filter(d => d?.key === key);
    const d = matches[0];
    if (matches.length !== 1 || !count(d.known) || !count(d.compared) || !count(d.hits) ||
        d.hits > d.compared || d.compared > d.known || !nullable(d.pct,0,100) ||
        !nullable(d.average,0,1e7) || typeof d.eligible !== 'boolean' ||
        (d.compared === 0 ? d.pct !== null : d.pct === null || Math.abs(d.pct - 100*d.hits/d.compared) > .11)) return null;
    const eligible = key === 'workout' ? d.known >= 4 && d.compared > 0 : d.compared >= 4;
    if (d.eligible !== eligible) return null;
    dimensions.push({ key, known:d.known, compared:d.compared, hits:d.hits, pct:d.pct, average:d.average, eligible });
  }
  const weight = w.weight;
  if (!isObject(weight) || !count(weight.loggedDays) || !nullable(weight.firstKg,0,1000) ||
      !nullable(weight.lastKg,0,1000) || !nullable(weight.changeKg,-1000,1000)) return null;
  const eligible = dimensions.filter(d=>d.eligible);
  const weightOf = d => d.key === 'workout' ? 25 : 15;
  const score = w.daysWithLogs >= 4 && eligible.length >= 3 ? Math.round(eligible.reduce((s,d)=>s+weightOf(d)*d.pct,0)/eligible.reduce((s,d)=>s+weightOf(d),0)) : null;
  if (score !== w.score) return null;
  return { startDate:w.startDate,endDate:w.endDate,daysWithLogs:w.daysWithLogs,archivedDays:w.archivedDays,
    dimensions, score, sessions:w.sessions, weight:{loggedDays:weight.loggedDays, firstKg:weight.firstKg,lastKg:weight.lastKg,changeKg:weight.changeKg} };
}
export function validateWeeklyPayload(body) {
  if (!isObject(body) || body.version !== 1) return null;
  const current = cleanWindow(body.current), previous = cleanWindow(body.previous);
  if (!current || !previous || current.daysWithLogs < 3 || Date.parse(current.startDate)-Date.parse(previous.endDate) !== dayMs) return null;
  const basis = w => w.dimensions.filter(d=>d.eligible).map(d=>d.key).join(',');
  const scoreChange = current.score !== null && previous.score !== null && basis(current) === basis(previous) ? current.score-previous.score : null;
  if (body.scoreChange !== scoreChange) return null;
  return {current,previous,scoreChange};
}
export function parseWeeklyReview(text) {
  const data = JSON.parse(String(text || '').replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'').trim());
  const clean = (value, max) => typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : null;
  const summary = clean(data?.summary,900), win = clean(data?.win,350), priority = clean(data?.priority,350);
  const actions = Array.isArray(data?.actions) && data.actions.length === 3 ? data.actions.map(a=>clean(a,300)) : [];
  if (!summary || !win || !priority || actions.length !== 3 || actions.some(a=>!a)) throw new Error('Invalid weekly AI response.');
  return {summary,win,priority,actions,generatedAt:new Date().toISOString()};
}
export function createWeeklyReviewHandler(ai, safeApiError) {
  return async (req,res) => {
    const stats = validateWeeklyPayload(req.body);
    if (!stats) return res.status(400).json({error:'Invalid weekly statistics or insufficient logged days.'});
    try {
      const prompt = `You are SHRED's weekly fitness coach. Interpret only the supplied descriptive statistics. Do not calculate or override scores. The data is user-reported and may be incomplete. Missing values are unknown, not zero. Known workout days include rest days; adherence refers to logged completions on scheduled days, not exact prescribed sessions. Calories are within +/-10% of historical targets; other targets are at or above the goal. A score uses only eligible dimensions, and a null score/change means insufficient or incomparable data. Do not infer weight loss goals, plateaus, medical conditions or unlogged behaviors. Do not prescribe calorie restriction, supplement use, training intensity, medical treatment or exact nutrition targets; recommend safe, practical logging and consistency actions. Avoid numbers unless directly present in the statistics and qualify incomplete coverage. If there is no clear win, acknowledge logging efforts without inventing achievements. No personal profile was supplied. Return ONLY JSON with exactly these text fields: {"summary":"2-3 concise sentences, <=900 characters", "win":"one observation, <=350 characters", "priority":"one practical focus, <=350 characters", "actions":["action 1","action 2","action 3"]}. Each action <=300 characters.\nSTATISTICS:\n${JSON.stringify(stats)}`;
      const response = await ai.models.generateContent({model:'gemini-3.1-flash-lite',contents:prompt});
      return res.json({review:parseWeeklyReview(response.text)});
    } catch (error) {
      safeApiError('Weekly Review Generation Error:',error);
      return res.status(502).json({error:'Unable to generate weekly coaching right now. Your statistics are still available.'});
    }
  };
}
