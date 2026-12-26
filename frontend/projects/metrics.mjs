// Measured input size is separate from usage reported by the model provider.
function referenceSummary85(info){
  if(!info)return
  const {beforeChars,afterChars,savedChars,duplicates,cacheHits,cacheMisses,lean}=info
  if(![beforeChars,afterChars,savedChars,duplicates,cacheHits,cacheMisses].every(n=>Number.isSafeInteger(n)&&n>=0)||
    !beforeChars||beforeChars-afterChars!==savedChars)return
  const label=savedChars?'本次资料减少 '+savedChars+' 字符':'本次资料 '+afterChars+' 字符'
  const detail=[
    lean?'精简模式':'',
    savedChars?beforeChars+' → '+afterChars+' 字符':'',
    duplicates?'合并 '+duplicates+' 处重复摘录':'',
    cacheHits+cacheMisses?'检索缓存命中 '+cacheHits+' / '+(cacheHits+cacheMisses):''
  ].filter(Boolean).join(' · ')
  if(detail)return {label,detail}
}

export { referenceSummary85 }
