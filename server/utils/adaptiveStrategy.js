const IDS = new Set(['recovery','calories','protein','training','water','steps','weight','performance','progression','logging','monitor']);
const exact = (x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const int=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
export function validateStrategyPayload(p){
  if(!exact(p,['version','daysWithLogs','weeklyScore','scoreChange','coverage','recommendations'])||p.version!==1||!int(p.daysWithLogs,3,14)||!(p.weeklyScore===null||int(p.weeklyScore,0,100))||!(p.scoreChange===null||(p.weeklyScore!==null&&int(p.scoreChange,-100,100)&&int(p.weeklyScore-p.scoreChange,0,100)))||!['limited','partial','substantial'].includes(p.coverage)||!Array.isArray(p.recommendations)||p.recommendations.length<1||p.recommendations.length>4)return false;
  const ids=new Set();
  for(const r of p.recommendations){
    if(!exact(r,['id','compared','hits'])||!IDS.has(r.id)||ids.has(r.id)||!(r.compared===null||int(r.compared,0,30))||!(r.hits===null||(r.compared!==null&&int(r.hits,0,r.compared))))return false;
    ids.add(r.id);
  }
  if(ids.has('progression')&&['recovery','calories','protein','training','weight','performance','water','steps'].some(id=>ids.has(id)))return false;
  return true;
}
export function parseStrategyInterpretation(text,payload){
  if(typeof text!=='string'||text.length>4096)throw new Error('Invalid model response');
  const result=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
  if(!exact(result,['framing','choices'])||!['focused','checkin'].includes(result.framing)||!Array.isArray(result.choices)||result.choices.length!==payload.recommendations.length)throw new Error('Invalid model choices');
  const ids=new Set();
  for(const c of result.choices){if(!exact(c,['id','style'])||!payload.recommendations.some(r=>r.id===c.id)||ids.has(c.id)||!['review','routine'].includes(c.style))throw new Error('Invalid model choice');ids.add(c.id);}
  return {framing:result.framing,choices:payload.recommendations.map(r=>result.choices.find(c=>c.id===r.id))};
}
export function createAdaptiveStrategyHandler(ai,safeApiError=()=>{}){
  return async(req,res)=>{
    if(!req.authUserId)return res.status(401).json({error:'Authentication required.'});
    const payload=req.body;
    if(!validateStrategyPayload(payload))return res.status(400).json({error:'Invalid adaptive strategy evidence.'});
    try{
      const response=await ai.models.generateContent({model:'gemini-3.1-flash-lite',contents:`You interpret SHRED fitness review signals. The supplied recommendation IDs are already ranked and cannot be changed. Choose a framing: focused (one step first) or checkin (review at next check-in). For each ID choose review (inspect existing evidence) or routine (a practical routine-oriented implementation). Prefer review for limited coverage and recovery concerns. Do not supply any additional text, medical advice, numbers, new actions or targets. Output only JSON with exactly {"framing":"focused","choices":[{"id":"one supplied ID","style":"review"}]}, one choice per supplied ID. Evidence: ${JSON.stringify(payload)}`});
      return res.json({interpretation:parseStrategyInterpretation(response.text,payload)});
    }catch(error){safeApiError('Adaptive Strategy Generation Error',error);return res.status(502).json({error:'AI strategy is temporarily unavailable. Your local recommendations are still available.'});}
  };
}
