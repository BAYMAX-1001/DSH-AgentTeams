import {need} from './store.js'

const suggestions=['answer','lookup','collaborate','plan']
const actuals=['answer','single','collaborate','plan']
const num=n=>Number.isSafeInteger(n)&&n>=0

// A prompt can be assembled before the host records the user message. Only
// join its first recommendation to a real, unedited, sampled request later.
export function installRoutes(db){
  db.db.exec('CREATE TABLE IF NOT EXISTS group_review_routes('+
    'session TEXT,binding TEXT,team TEXT,source TEXT,mode TEXT NOT NULL,'+
    'PRIMARY KEY(session,binding,team,source))')
}
export function sampleRoute(db,r,key,mode){
  if(!key?.startsWith('u:')||!r?.bindingId||!r.team||!r.session||!suggestions.includes(mode))return
  db.sql('INSERT OR IGNORE INTO group_review_routes VALUES(?,?,?,?,?)',r.session,r.bindingId,r.team,key,mode)
}

// A normal resume is never evidence of a mistake. Feedback is reversible,
// independent of the control state and scoped to one specific receipt.
export function markHold(db,data,p){
  const row=data.review59.rows.find(r=>r.key===p.anchor)
  const hold=row?.holds?.find(h=>h.source===p.source&&h.revision===p.revision)
  const changed='暂停记录已变化，请刷新复盘后重试。'
  need(hold&&p.confirmed===true&&typeof p.marked==='boolean',changed)
  const args=[data.sessionId,data.bindingId,data.team,p.source]
  return db.tx(()=>{
    need(db.get("SELECT 1 FROM group_work_events WHERE session=? AND binding=? AND team=? AND source=? "+
      "AND revision=? AND anchor=? AND op='hold' AND state='applied'",...args,p.revision,p.anchor),changed)
    // The receipt key namespace is disjoint from recommendations.
    const key=[...args.slice(0,3),'hold:'+p.revision+':'+p.source]
    if(p.marked)db.sql("INSERT OR IGNORE INTO group_review_routes VALUES(?,?,?,?,'misheld')",...key)
    else db.sql("DELETE FROM group_review_routes WHERE session=? AND binding=? AND team=? AND source=? AND mode='misheld'",...key)
    return {marked:p.marked}
  })
}

export function routingRecords(db,data,original,links,events){
  const args=[data.sessionId,data.bindingId,data.team]
  const modes=new Map(db.all('SELECT source,mode FROM group_review_routes WHERE session=? AND binding=? AND team=?',...args)
    .map(r=>[r.source,r.mode]))
  const holds=new Map(),controls=new Set()
  for(const h of db.all("SELECT source,anchor,revision,op,state FROM group_work_events WHERE session=? AND binding=? AND team=? AND source LIKE 'u:%' ORDER BY rowid",...args)){
    controls.add(h.source)
    if(!original.has(h.source)||!original.has(h.anchor)||h.op!=='hold'||h.state!=='applied')continue
    if(!holds.has(h.anchor))holds.set(h.anchor,[])
    holds.get(h.anchor).push({source:h.source,revision:h.revision,marked:modes.get('hold:'+h.revision+':'+h.source)==='misheld'})
  }
  const linked=new Map(),present=new Set(),additions=new Map(),corrections=new Map(),rewrites=new Map()
  // Ordered host events avoid wall-clock ties. Only count a distinct
  // summary-only receipt after an explicitly linked human follow-up.
  for(const e of events||[]){
    if(e.type!=='user/message'||e.data?.source?.kind!=='user')continue
    const source='u:'+e.data.id,anchor=links.get(source)
    present.add(source)
    if(!anchor||controls.has(source))continue
    if(!linked.has(anchor))linked.set(anchor,new Set())
    linked.get(anchor).add(source)
    if(!additions.has(anchor))additions.set(anchor,e)
  }
  if(events?.length){
    // c.message is the original receipt retained for replay. d.message
    // references the correction, which must itself be summary-only.
    const targets=new Map(db.all('SELECT d.message,d.anchor FROM group_receipt_rechecks c JOIN group_dispatches d ON d.run=c.run '+
      'WHERE d.session=? AND d.binding=? AND d.message<>c.message',...args.slice(0,2))
      .map(r=>[r.message,r.anchor]))
    const seen=new Set()
    for(const e of events){
      if(e.type!=='user/message')continue
      const m=e.data,a=links.get('u:'+m?.id)
      if(additions.get(a)===e)corrections.set(a,0)
      if(m?.source?.kind!=='agentteams-group-result'||m.source.summaryOnly!==true||!m.id||seen.has(m.id))continue
      const anchor=targets.get(m.id)
      seen.add(m.id)
      if(anchor)rewrites.set(anchor,(rewrites.get(anchor)||0)+1)
      if(corrections.has(anchor))corrections.set(anchor,corrections.get(anchor)+1)
    }
  }
  return r=>{
    const suggested=modes.get(r.key),list=holds.get(r.key)||[]
    if(controls.has(r.key))return null
    return {summaryCorrections:rewrites.get(r.key)||0,...suggestions.includes(suggested)&&{suggested},
      // Do not treat a paged-out or inherited original as measuring zero.
      ...present.has(r.key)&&{linkedFollowups:linked.get(r.key)?.size||0},
      ...corrections.has(r.key)&&{afterFollowup:corrections.get(r.key)},
      ...list.length&&{holds:list,holdCount:list.length,markedHolds:list.filter(h=>h.marked).length}}
  }
}

export function safeRouting(r){
  return {...suggestions.includes(r.suggested)&&{suggested:r.suggested},
    ...actuals.includes(r.actual)&&{actual:r.actual},
    ...num(r.linkedFollowups)&&{linkedFollowups:r.linkedFollowups},
    ...num(r.afterFollowup)&&{afterFollowup:r.afterFollowup},
    ...num(r.holdCount)&&num(r.markedHolds)&&r.markedHolds<=r.holdCount&&{holdCount:r.holdCount,markedHolds:r.markedHolds}}
}
export function routeStats(items,passed,unassigned){
  const pairs=new Map(),sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0)
  for(const r of items){
    const {suggested,actual}=safeRouting(r)
    if(!suggested||!actual)continue
    const key=suggested+'/'+actual
    if(!pairs.has(key))pairs.set(key,{suggested,actual,count:0})
    pairs.get(key).count++
  }
  const follow=items.filter(r=>num(r.afterFollowup)),holds=items.filter(r=>num(r.holdCount)&&num(r.markedHolds))
  return {pairs:[...pairs.values()],followups:follow.length,corrections:sum(follow,'afterFollowup'),
    holds:sum(holds,'holdCount'),marked:sum(holds,'markedHolds'),
    meanPassedTokens:!unassigned&&passed.length&&passed.every(r=>num(r.tokens)&&r.partial===false)?
      sum(passed,'tokens')/passed.length:null}
}
