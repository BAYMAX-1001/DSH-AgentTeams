// A question is the unit, never a model turn, tool call, or team member.
// Use anonymous allowlisted rows, and keep unknown measurements unknown.
function summarize(rows,unassigned){
  const resolved=rows.filter(r=>r.state==='done'||r.state==='summaryFailed'||r.state==='attention')
  const done=resolved.filter(r=>r.state==='done')
  const durations=done.map(r=>r.elapsedMs).filter(Number.isFinite).sort((a,b)=>a-b)
  const accepted=resolved.filter(r=>r.verdict==='passed').length
  const reviewed=accepted+resolved.filter(r=>r.verdict==='failed').length
  const reworked=resolved.filter(r=>r.reworked===true).length
  const mean=key=>!unassigned&&done.length&&done.every(r=>!r.partial&&Number.isFinite(r[key]))?
    done.reduce((sum,r)=>sum+r[key],0)/done.length:null
  const length=durations.length
  return {total:rows.length,resolved:resolved.length,done:done.length,reviewed,accepted,reworked,
    measured:length,medianMs:length?(durations[(length-1)>>1]+durations[length>>1])/2:null,
    averageTokens:mean('tokens'),averageFee:mean('fee')}
}
export function reviewComparison(rows,unassigned){
  return {single:summarize(rows.filter(r=>r.kind==='leader'&&r.workers===0),unassigned),
    team:summarize(rows.filter(r=>['dispatch','mention','plan'].includes(r.kind)&&r.workers>0),unassigned)}
}
