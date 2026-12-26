const taskRecord=(t,item)=>(!item.thread||item.thread===t.thread)&&(!item.run||item.run===t.run)
const stageKey=s=>s.stageSlot||s.slot
const stageName=s=>s.claimed===false?'待认领':s.name||s.phase||'成员'
const stageStatus=(s,paused=false)=>{
  const hold=(paused&&s.state==='pending'||s.held)&&!['stopping','stopped'].includes(s.state)
  const label=s.archived?'已归档':s.state==='stopping'?'停止中':s.state==='stopped'?'已停止':s.state==='cancelled'?'已取消':
    paused&&s.state==='pending'&&s.claimed!==false?'已暂停':stepState(s)
  return span('at14-status '+(hold?'hold':s.state),label)
}
// Dependencies use stable assignment slots, never a mutable assignee or
// an attempt id. Old plans only have labels, so reject ambiguous matches.
function taskLayers(rows){
  const entries=rows.map(s=>({s,parents:[],children:[]}))
  const slots=new Map(entries.map(e=>[e.s.slot,e]))
  const labels=new Map(),levels=[],pending=new Set(entries)
  let missing=0
  for(const e of entries){
    const name=e.s.claimed===false?'待认领（原 '+e.s.name+'）':e.s.name
    if(name)labels.set(name,labels.has(name)?null:e)
  }
  for(const e of entries){
    const stable=Array.isArray(e.s.depends)
    for(const id of new Set(stable?e.s.depends:e.s.after||[])){
      const parent=(stable?slots:labels).get(id)
      if(!parent||parent===e){missing++;continue}
      e.parents.push(parent)
    }
  }
  while(pending.size){
    const next=[...pending].filter(e=>e.parents.every(p=>!pending.has(p)))
    // Keep broken legacy plans readable without inventing an order.
    if(!next.length)for(const e of pending){
      missing+=e.parents.filter(p=>pending.has(p)).length
      e.parents=e.parents.filter(p=>!pending.has(p))
      next.push(e)
    }
    for(const e of next){
      pending.delete(e);e.level=levels.length+1
      for(const p of e.parents)p.children.push(e)
    }
    levels.push(next)
  }
  return {levels,slots,missing}
}
function taskLayout(rows,width){
  const {levels,slots,missing}=taskLayers(rows)
  const nodes=levels.flat(),cols=Math.max(1,Math.floor((width-14)/119)),height=52
  let y=10,row=0
  for(const layer of levels){
    // Balance rows of wide parallel levels. Overflow stays vertical even
    // inside a narrow DSH split, with a rail reserved on each side.
    const size=Math.ceil(layer.length/Math.ceil(layer.length/cols))
    for(let pos=0;pos<layer.length;pos+=size){
      const group=layer.slice(pos,pos+size),cell=(width-18)/group.length
      for(const [i,e] of group.entries())Object.assign(e,{row,x:9+(i+.5)*cell,y,w:Math.min(308,cell-8),h:height})
      row++;y+=height+(pos+size<layer.length?14:26)
    }
  }
  const edges=[]
  for(const to of nodes)for(const from of to.parents){
    const x=from.x,top=from.y+height,tx=to.x,end=to.y-2
    let path='M'+x+' '+top
    if(to.row===from.row+1)path+=' C'+x+' '+(top+15)+' '+tx+' '+(end-15)+' '+tx+' '+end
    else{
      // Route long edges outside the boxes in intervening rows.
      const rail=x+tx<=width?6:width-6,dir=rail<x?1:-1
      path+=' v2 q0 5 '+(-5*dir)+' 5 H'+(rail+5*dir)+' q'+(-5*dir)+' 0 '+(-5*dir)+' 5 V'+(end-13)+
        ' q0 5 '+(5*dir)+' 5 H'+(tx-5*dir)+' q'+(5*dir)+' 0 '+(5*dir)+' 5 V'+end
    }
    edges.push({from,to,d:path+' m-3 -4 3 4 3 -4'})
  }
  return {nodes,slots,edges,missing,width,height:y-16,depth:levels.length}
}
const clockTime=v=>v?new Date(v).toLocaleTimeString('zh-CN',{hour12:false}):''
const recordDate=v=>v?stamp(v)+' '+clockTime(v):''
const stageFields=items=>h('dl',{className:'at14-stats'},...items.filter(([,v])=>!!v).map(([name,v])=>
  h(React.Fragment,{key:name},h('dt',null,name),h('dd',null,v))))
const fold=(key,title,count,...children)=>h('details',{className:'at14-fold at14-'+key},
  h('summary',null,title,count!=null&&span('at9-count',count)),...children)
const reportOf=s=>h(React.Fragment,null,
  s.result&&box('at14-record',s.result),s.resultTruncated&&box('at9-subtle','正文仅显示部分内容，可到成员会话查看完整结果。'))
const toolLabels={running:'调用中',done:'已完成',failed:'调用失败',denied:'已拒绝',interrupted:'已中断'}
const readTools=['read','read_image','glob','grep'],writeTools=['write','edit']
const safeLocalPath=path=>typeof path==='string'&&!!path&&!/^(?:[\\/]|~)|[:\u0000-\u001f]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)
function stageCalls(t,d,s){
  const calls=(d.tools||[]).filter(e=>taskRecord(t,e)&&e.agent===s.agent&&e.slot===stageKey(s))
  if(calls.length)return calls
  // Unversioned audits can span multiple runs in the same task. Only
  // attribute a tool inside this exact, recorded execution interval.
  const {started,ended,elapsedMs}=s.stats||{},end=ended??(started+elapsedMs)
  if(!started||!Number.isFinite(end))return []
  const actions={'调用工具':'已调用','工具完成':'已完成','拒绝工具':'已拒绝','工具未成功':'调用失败'}
  return (d.audit||[]).flatMap(e=>{
    if(!taskRecord(t,e)||e.ts<started||e.ts>end||!e.ts||!Object.hasOwn(actions,e.action)||
      ![s.agent,s.name].includes(e.actor)||!e.actor)return []
    const name=String(e.detail||'').match(/^[a-zA-Z_][\w.-]{0,119}(?=\s|$)/)?.[0]
    return name?[{name,started:e.ts,audit:actions[e.action]}]:[]
  })
}
function callLog(calls){
  if(!calls.length)return box('at9-subtle','这个步骤暂无工具记录。')
  return h('ol',{className:'at14-calls'},...calls.map((e,i)=>h('li',{key:i},
    box('at9-row',h('time',null,clockTime(e.started)),h('code',{className:'at9-fill'},e.name),
      span(['failed','denied','interrupted'].includes(e.state)?'at9-error':'at9-subtle',e.audit||toolLabels[e.state]||'待核对')),
    e.started&&e.ended&&span('at9-subtle',elapsed(e.ended-e.started)),
    e.state!=='denied'&&(readTools.includes(e.name)||writeTools.includes(e.name))&&safeLocalPath(e.path)&&box('at9-subtle',e.path))))
}
function stageRecord(t,d,s){
  const calls=stageCalls(t,d,s)
  return h('details',{className:'at14-fold',key:s.slot,'data-stage':s.slot},
    h('summary',null,[s.round&&'第 '+s.round+' 轮',s.version&&'第 '+s.version+' 版',s.name,s.phase].filter(Boolean).join(' · '),' ',stageStatus(s)),
    box('at9-subtle',[recordDate(s.stats?.started||s.ts),metrics(s),s.attempt&&'尝试 '+s.attempt+' 次'].filter(Boolean).join(' · ')),
    s.todo&&box('at9-plain',s.todo),failureOf(s)&&box('at9-error',failureOf(s)),reportOf(s),
    calls.length>0&&fold('tools','工具记录',calls.length,callLog(calls)))
}
const mailKinds={support:'求助',question:'提问',followup:'追问',answer:'答复'}
function taskDialogues(letters){
  const groups=new Map()
  for(const m of letters){
    const key=JSON.stringify([m.round,m.dialogId||m.replyTo||m.mailId||m.seq||m.time])
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(m)
  }
  return [...groups.entries()].reverse().map(([key,items])=>{
    const first=items[0],last=items.at(-1)
    const turns=Math.max(0,...items.map(m=>m.turn||0))
    return h('details',{key,className:'at14-thread','data-dialog':first.dialogId},
      h('summary',null,[first.round&&'第 '+first.round+' 轮',
        (first.name||'成员')+' → '+(first.to||'成员'),first.intent==='support'?'求助':'讨论',turns>1&&turns+' 轮问答',
        last.delivery].filter(Boolean).join(' · ')),
      h('ol',{className:'at14-letters'},...items.map((m,i)=>{
        const type=m.intent||(m.replyTo?'answer':'question')
        return h('li',{className:type,key:m.seq||m.mailId||i},
          box('at14-by',span('at9-role',(m.turn?'第 '+m.turn+' 问 · ':'')+(mailKinds[type]||'消息')),
            h('strong',null,m.name||'成员',m.to&&' → '+m.to),h('time',null,tick(m.time))),
          box('at9-plain',m.text),m.delivery&&box('at9-subtle',m.delivery,m.deliveryReason&&' · '+m.deliveryReason))
      })))
  })
}
function stageDetails({data:tdata,files,letters,download},entry,select,controls,heading){
  const t=tdata.currentTask,d=tdata.detail,s=entry.s,stats=s.stats||{}
  const calls=stageCalls(t,d,s)
  const observed=names=>[...new Set(calls.filter(e=>e.state==='done'&&names.includes(e.name)&&safeLocalPath(e.path))
    .map(e=>e.path))].join('\n')
  const directory=safeLocalPath(s.outputPath)&&s.outputPath.replace(/\/+$/,'')
  const artifacts=directory?files.filter(f=>f.path.startsWith(directory+'/')):[]
  // A stable assignment may pass through several people. A replacement
  // only inherits the earlier evidence, never the previous worker's mail.
  const history=(d.stageHistory||[]).filter(r=>taskRecord(t,r)&&r.slot!==stageKey(s)&&
    r.phase==='执行任务'&&(r.assignmentSlot?r.assignmentSlot===s.slot:
      r.slot===s.slot||r.version&&r.slot===s.slot.replace(/-\d+$/,'-'+r.version))).reverse()
  const matches=(id,slot,version)=>!!id&&s.agent===id&&(!slot||s.slot===slot)&&(!version||s.version===version)
  const mail=letters.filter(m=>matches(m.agentId,m.fromSlot,m.fromVersion)||matches(m.toId,m.toSlot,m.toVersion))
  const peers=mail.filter(m=>m.kind==='peer'),other=mail.filter(m=>m.kind!=='peer'&&m.text!==s.result)
  const route=(title,items)=>items.length>0&&box('at14-route',span('at9-subtle',title),
    ...items.map(e=>h('button',{type:'button',className:'at9-link',key:e.s.slot,title:e.s.todo||e.s.phase,
      onClick:()=>select(e)},stageName(e.s))))
  return h('section',{className:'at14-inspector','aria-label':'步骤详情',key:stageKey(s)},
    h('div',{className:'at14-title',ref:heading},
      h('strong',null,s.claimed===false?'待认领 · 原 '+s.name:stageName(s)),stageStatus(s,d.collab?.paused),
      h('button',{type:'button',className:'at9-icon at14-close',title:'收起步骤','aria-label':'收起步骤',onClick:()=>select(null)},glyph('x'))),
    box('at9-plain',s.todo||s.phase),
    failureOf(s)&&box('at9-error',failureOf(s)),
    s.archived&&box('at9-subtle','前一轮的交付，仅供查阅。'),
    s.state==='stopping'&&box('at9-subtle','正在等待原请求退出。其他独立步骤继续执行。'),
    s.state==='stopped'&&box('at9-subtle','此步骤已停止，依赖它的步骤将等待重试或改派。'),
    s.held&&box('at9-subtle','当前请求会正常结束，恢复后再安排后续工作。'),
    controls,
    route('依赖',entry.parents),route('下游',entry.children),
    stageFields([['执行记录',[s.round&&'第 '+s.round+' 轮',s.version&&'第 '+s.version+' 版',s.attempt&&'尝试 '+s.attempt+' 次'].filter(Boolean).join(' · ')],
      ['模型',[s.provider,s.model].filter(Boolean).join(' / ')],['开始',recordDate(stats.started)],['结束',recordDate(stats.ended)],
      ['耗时',elapsed(stats.elapsedMs)],['用量',tokensLabel(stats.tokens)]]),
    (s.result||s.resultTruncated)&&fold('result','执行结果',null,reportOf(s)),
    fold('tools','工具记录',calls.length,callLog(calls),
      calls.some(e=>e.audit)&&box('at9-subtle','旧记录来自执行时段内的审计事件。'),
      d.tools?.length>=100&&box('at9-subtle','仅包含本次运行最近 100 条工具记录。')),
    fold('scopes','读写范围',null,
      stageFields([['计划写入',s.writeScopes?.join('\n')||'未声明'],['读取记录',observed(readTools)||'暂无记录'],
        ['写入记录',observed(writeTools)||'暂无记录'],['交付目录',directory]]),
      s.conflicts?.length>0&&box('at9-error','写入范围重叠，将错开执行。',...s.conflicts.map((v,i)=>h('div',{key:i},v))),
      box('at9-subtle','计划范围仅用于排期。读写记录只列出已成功调用的本地文件工具路径。')),
    fold('files','交付文件',artifacts.length,artifacts.length?box('at10-files',...artifacts.map(download)):
      box('at9-subtle',directory?'本版交付目录内尚无文件。':'未记录专属目录，请查看下方的任务文件。')),
    fold('history','历史版本',history.length,history.length?history.map(r=>stageRecord(t,d,r)):box('at9-subtle','暂无更早版本。')),
    fold('dialogs','成员消息',peers.length+other.length,...taskDialogues(peers),
      ...other.map((m,i)=>h('details',{key:m.seq||i,className:'at14-thread'},h('summary',null,
        [m.kind==='user'?'我':m.name||'成员',m.to&&'→ '+m.to,m.delivery||m.phase,tick(m.time)].filter(Boolean).join(' ')),
        box('at9-plain',m.text),m.deliveryReason&&box('at9-subtle',m.deliveryReason))),
      !peers.length&&!other.length&&box('at9-subtle','暂无成员往来。')))
}
