// Only for attributing public replies, dispatch warnings and review statistics.
// Never treat summary text as an input, delivery, approval or replay credential.
const injected=new Set(['runtime-context','time-context','skill-catalog'])
export function checkpoint(e){
  const s=e.data?.source
  return e.type==='user/message'&&e.surfaceOp?.op==='replace'&&s?.kind==='compact-checkpoint'&&
    typeof s.compactionId==='string'&&s.compactionId.length>0
}
export function isBackground(e){
  return e.type==='user/message'&&(injected.has(e.data?.source?.kind)||checkpoint(e))
}

// The full journal survives replacement. Use the exact source seqs, never the
// numeric interval between surface endpoints, which may be in reverse order.
export function compactedTask(task,events){
  if(!task?.original?.key)return false
  const last=events.findLastIndex(checkpoint)
  if(last<0)return false
  const sources=new Set([task.original.key,...(task.sources||[]).map(m=>m.key)])
  const seqs=new Set()
  for(let i=0;i<=last;i++){
    const e=events[i]
    if(e.type!=='user/message')continue
    if(e.data?.source?.kind==='user'&&sources.has('u:'+e.data.id)&&Number.isSafeInteger(e.seq))seqs.add(e.seq)
    if(seqs.size&&checkpoint(e)&&e.sourceEventSeqs?.some(seq=>seqs.has(seq)))return true
  }
  return false
}

// Count only the current, verified runs resolved by currentTask. The receipt
// for accepting a dispatch is not the user's acceptance of the work.
const labels=new Map(Object.entries({
  queued:'排队',running:'执行中',approval:'待审批',recovering:'恢复中',done:'执行结束',
  failed:'失败',interrupted:'中断',cancelled:'已取消',rejected:'已拒绝',blocked:'受阻'
}))
export function runOverview(runs){
  const counts=new Map()
  for(const {status} of runs.values()){
    const name=labels.get(status)||'待核对'
    counts.set(name,(counts.get(name)||0)+1)
  }
  return [...counts].map(([k,n])=>k+' '+n+' 项').join('，')+
    '。此处只统计执行状态，验收结果以实际记录为准。'
}
