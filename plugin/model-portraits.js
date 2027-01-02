// Shared with the Web picker. Only the model ID participates in matching.
// In particular an OpenAI-compatible gateway does not imply a GPT model.
const modelPortraits=[
  ['deepseek','DeepSeek','#daefff',/deep[-_ ]?seek|深度求索/],
  ['claude','Claude','#ffe6d7',/claude/],
  ['gemini','Gemini','#eadfff',/gemini/],
  ['gpt','GPT','#e1e7fc',/(?:chat[-_ ]?)?gpt|codex|o[134](?!\d)/],
  ['qwen','通义千问','#d7f2f1',/qwen|qwq|千问/],
  ['glm','智谱 GLM','#e5e4f4',/(?:chat[-_ ]?)?glm|智谱/],
  ['kimi','Kimi','#f6e2f4',/kimi|moonshot|月之暗面/],
  ['grok','Grok','#fce8d1',/grok/],
  ['doubao','豆包','#dae7ff',/dou[-_ ]?bao|豆包/],
  ['minimax','MiniMax','#ffe0e6',/mini[-_ ]?max/],
  ['hunyuan','腾讯混元','#dfefec',/hun[-_ ]?yuan|混元/]
].map(([id,name,tint,pattern])=>({id,name,tint,match:new RegExp('(?:^|[^a-z0-9])(?:'+pattern.source+')(?![a-z])','i')}))

function modelPortrait(model){
  const id=String(model||'').split('/').pop()
  let first=Infinity,result
  for(const item of modelPortraits){
    const index=id.search(item.match)
    if(index>=0&&index<first){first=index;result=item}
  }
  return result
}

function fixedPortrait(value){
  if(typeof value==='string'&&value.startsWith('model-'))return modelPortraits.find(item=>'model-'+item.id===value)
}

export { modelPortraits, modelPortrait, fixedPortrait }
