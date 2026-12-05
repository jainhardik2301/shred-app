import apiFetch from './apiFetch';
import { validInterpretation } from './ai/AdaptiveStrategyService.js';
export async function generateAdaptiveStrategy(report,{signal}={}){
  if(!report?.canGenerate)throw new Error('More evidence is needed for AI interpretation.');
  const response=await apiFetch('/api/adaptive-strategy/generate',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(report.payload)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Unable to generate adaptive strategy.');
  if(!validInterpretation(data.interpretation,report))throw new Error('Invalid AI strategy response. Please retry.');
  return data.interpretation;
}
