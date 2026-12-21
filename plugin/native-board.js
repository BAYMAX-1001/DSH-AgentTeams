import {randomUUID} from 'node:crypto'
import {audit} from './policy.js'
import {nativeAccess} from './native-access.js'

// DSH 0.3.0-rc.2 publishes agentTeam projection version 7. Read the public
// projection metadata before enabling a tree, never synthesize journal events.
const service=(ctx,key)=>ctx?.get?ctx.get(key):ctx?.[key]
const slot=s=>'native-'+s.index
const reason={
  unavailable:'当前 DSH 未提供兼容的原生任务板，项目仍由固定团队执行。',
  disabled:'原生任务板已关闭，固定团队不会自动重新开启。',
  unauthorized:'项目根或成员身份无法确认，已停止同步原生任务板。',
  conflict:'原生任务已被更改、删除或无法唯一确认，已保留原生记录。',
  uncertain:'原生任务的保存结果未确认，请核对项目根会话。',
  limit:'DSH 原生任务板的任务数量已达上限。',
  blocked:'下级任务未同步，暂不更新该项的原生状态。',
  error:'原生任务板同步未完成，项目仍由固定团队执行。'
}
function check(value,kind='conflict'){
  if(!value)throw Object.assign(new Error(kind),{board:kind})
}
function problem(e){
  if(e?.board)return e.board
  if(['TEAM_TASK_STALE_REVISION','TEAM_TASK_DELETED','TEAM_TASK_NOT_FOUND','TEAM_TASK_ALREADY_CLAIMED'].includes(e?.code))return 'conflict'
  if(['UNAUTHORIZED','TEAM_LEAD_REQUIRED','TEAM_TASK_UNAUTHORIZED'].includes(e?.code))return 'unauthorized'
  if(e?.code==='TEAM_DISABLED')return 'disabled'
  if(e?.code==='TEAM_TASK_LIMIT')return 'limit'
  if(e?.code==='TEAM_TASK_BLOCKED')return 'blocked'
  if(e?.code==='TEAM_TASK_PERSISTENCE_UNCONFIRMED'||e?.name==='TimeoutError')return 'uncertain'
  return 'error'
}
export function hasNativeBoard(ctx){
  try{
    const api=service(ctx,'agentTeams')
    return !!(service(ctx,'sessionProjections')?.getProjections&&service(ctx,'agents')?.get&&
      ['isEnabled','setEnabled','listTasks','getTask','createTask','updateTask'].every(k=>typeof api?.[k]==='function'))
  }catch{return false}
}

// Ownership, expected revision and the next write are durable independently
// from stages.info, which the executor replaces as the activation progresses.
function schema(db){
  db.sql('CREATE TABLE IF NOT EXISTS native_boards(run TEXT PRIMARY KEY,root TEXT UNIQUE,info TEXT NOT NULL)')
  db.sql('CREATE TABLE IF NOT EXISTS native_board_items(run TEXT,slot TEXT,info TEXT NOT NULL,PRIMARY KEY(run,slot))')
}
function readBoard(db,run){
  const row=db.get('SELECT root,info FROM native_boards WHERE run=?',run)
  if(!row)return
  const entries=new Map(db.all('SELECT slot,info FROM native_board_items WHERE run=?',run).map(x=>[x.slot,JSON.parse(x.info)]))
  return {root:row.root,meta:JSON.parse(row.info),entries}
}
export function decorateBoard(db,d,items){
  const requested=items[0]?.boardRequested===true,rootSession=d.native.rootSession
  const view=d.native.board={requested,enabled:false,state:requested?'pending':'off',synced:0,total:items.length,
    conflicts:0,error:null,rootSession}
  if(!requested||!rootSession)return
  try{
    if(!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='native_boards'"))return
    const saved=readBoard(db,d.run)
    if(!saved)return
    check(saved.root===rootSession)
    const {meta,entries}=saved
    Object.assign(view,{enabled:meta.enabled,state:meta.state,error:meta.error||null,updated:meta.updated})
    for(const s of items){
      const entry=entries.get(s.slot)
      if(!entry)continue
      if(entry.updated>view.updated)view.updated=entry.updated
      const {id,status,revision,ownerId,state,error}=entry
      s.board={id,status,revision,ownerId,state,error}
      if(state==='conflict')view.conflicts++
      if(state==='synced')view.synced++
      if(!view.error&&error)view.error=error
    }
    if(meta.state==='active'){
      view.state=view.conflicts?'conflict':view.error?'partial':view.synced===items.length?'synced':'syncing'
    }
  }catch{view.state='unavailable';view.error=reason.unavailable}
}

function taskText(task,s,entry,tag){
  const label=tag==='failed'?'待重试 · ':tag==='interrupted'?'已中断 · ':''
  const subject=('【固定团队】'+label+'#'+s.index+' '+s.name+' · '+s.todo.replace(/\s+/g,' ').slice(0,90)).trim()
  const description=['来源为固定团队工作台，进度由项目单向同步。','上级 '+s.parentName+' · 执行成员 '+s.name,
    '任务 '+s.todo,'项目 '+task.id+' · 运行 '+task.run+' · '+slot(s)+' · '+entry.key].join('\n')
  return {subject,description}
}
function matches(task,s,entry,value,expected){
  const text=taskText(task,s,entry,expected.tag)
  return value&&typeof value.id==='string'&&value.id.length>0&&(!entry.id||value.id===entry.id)&&
    value.subject===text.subject&&value.description===text.description&&value.status===expected.status&&
    value.revision===expected.revision&&value.ownerId===expected.ownerId&&
    Array.isArray(value.writeScopes)&&!value.writeScopes.length&&
    JSON.stringify(value.blockedBy)===JSON.stringify(entry.blockedBy)
}

// Timeouts abandon only the optional mirror. A timed-out operation may have
// appended already, so its durable intent must be checked before another write.
async function bounded(fn,outer){
  outer?.throwIfAborted()
  const controller=new AbortController()
  const signal=outer?AbortSignal.any([controller.signal,outer]):controller.signal
  const timer=setTimeout(()=>controller.abort(new DOMException('Board timeout','TimeoutError')),4000)
  let abort
  const cancelled=new Promise((_,reject)=>{
    abort=()=>reject(signal.reason)
    signal.addEventListener('abort',abort,{once:true})
  })
  try{return await Promise.race([fn(signal),cancelled])}
  finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
}

class Board {
  constructor(ctx,db,task,root,input){
    Object.assign(this,{ctx,db,task,root,input})
    this.api=service(ctx,'agentTeams')
    this.sub=service(ctx,'subagents')
    const saved=readBoard(db,task.run)
    check(!saved||saved.root===root.id,'unauthorized')
    this.entries=saved?.entries||new Map()
    this.meta=saved?.meta||{enabled:false,state:'pending'}
  }
  save(){
    this.meta.updated=Date.now()
    this.db.sql('INSERT INTO native_boards VALUES(?,?,?) ON CONFLICT(run) DO UPDATE SET info=excluded.info WHERE native_boards.root=excluded.root',
      this.task.run,this.root.id,JSON.stringify(this.meta))
  }
  record(s,entry){
    entry.updated=Date.now()
    this.entries.set(slot(s),entry)
    this.db.sql('INSERT OR REPLACE INTO native_board_items VALUES(?,?,?)',this.task.run,slot(s),JSON.stringify(entry))
  }
  warn(kind,s){
    const {task,db}=this
    const error=reason[kind]||reason.error
    const detail=(s?'第 '+s.index+' 项 · ':'')+error
    if(audit(db,task.id,'固定团队','原生任务板提示',detail,task.run+'-native-board-'+kind))
      db.log(task.id,{kind:'notice',run:task.run,text:detail})
  }
  fail(e,s){
    const kind=problem(e)
    const entry=s&&this.entries.get(slot(s))
    if(entry){
      Object.assign(entry,{state:kind,error:reason[kind]})
      this.record(s,entry)
    }
    if(!entry||['disabled','unauthorized','unavailable','uncertain'].includes(kind)){
      Object.assign(this.meta,{state:kind,error:reason[kind]})
      if(kind==='disabled')this.meta.enabled=false
      this.save()
    }
    this.warn(kind,s)
  }
  verify(allowOff=false){
    const {ctx,db,root,task}=this
    const binding=nativeAccess(ctx,db,root.session)
    check(binding&&!binding.denied&&binding.scope==='native-root'&&binding.thread===task.id&&
      binding.owner===task.snap.id&&binding.agent===task.snap.leader&&
      root.session.header.origin==='side'&&service(ctx,'agents').get(root.id)===root&&
      this.sub.rootOf(root)===root,'unauthorized')
    const projection=service(ctx,'sessionProjections').getProjections(root.session,['agentTeam'])
    const meta=projection?.meta?.agentTeam,board=projection?.values?.agentTeam
    check(meta?.stateVersion===7&&meta.registered===true&&!meta.error&&!projection.error&&
      !board?.failure&&Array.isArray(board?.tasks)&&typeof board.enabled==='boolean','unavailable')
    const enabled=this.api.isEnabled(root)
    check(enabled===board.enabled,'unavailable')
    check(allowOff||enabled,'disabled')
    return enabled
  }
  async open(signal){
    const {db,root,task,input}=this
    try{
      const job=db.get('SELECT payload,origin FROM jobs WHERE thread=? AND run=?',task.id,task.run)
      const payload=job&&JSON.parse(job.payload)
      check(job&&job.origin===null&&task.snap.kind==='team'&&payload?.native?.board===true&&
        JSON.stringify(payload.native)===JSON.stringify(input)&&payload.mode===input.mode&&
        ['tree','batch'].includes(input.mode),'unauthorized')
      check(hasNativeBoard(this.ctx),'unavailable')
      const enabled=this.verify(true)
      if(!enabled){
        // Never re-enable a user's subsequent manual opt-out, even on retry.
        check(!this.meta.selected,'disabled')
        this.meta.selected=true
        this.save()
        await bounded(signal=>this.api.setEnabled(root,true,signal),signal)
      }
      this.verify()
      Object.assign(this.meta,{enabled:true,selected:true,state:'active',error:null})
      this.save()
      audit(db,task.id,'固定团队','启用项目原生任务板',root.id,task.run+'-native-board-start')
      // A group leader reviews its direct reports. Create the leaves first
      // so DSH can show real dependency edges, including in logical mode.
      for(const s of [...input.items].sort((a,b)=>b.depth-a.depth||a.index-b.index)){
        if(signal.aborted||this.meta.state!=='active')break
        await this.guard(s,async entry=>{
          await this.ensure(s,entry,signal)
          const row=db.get('SELECT state,info FROM stages WHERE run=? AND slot=?',task.run,slot(s))
          const info=JSON.parse(row.info)
          if(row.state==='done')await this.done(s,entry,info.session,signal)
          else if(row.state==='failed')await this.reset(s,entry,'failed',signal)
          else await this.reset(s,entry,'',signal)
        })
      }
    }catch(e){this.fail(e)}
  }
  async guard(s,fn){
    if(this.meta.state!=='active')return
    const entry=this.entries.get(slot(s))||{key:randomUUID(),state:'pending'}
    if(entry.state==='conflict')return
    this.entries.set(slot(s),entry)
    try{await fn(entry)}
    catch(e){try{this.fail(e,s)}catch{/* Optional board storage must not abort a model turn. */}}
  }
  confirm(s,entry,value,expected){
    check(matches(this.task,s,entry,value,expected))
    Object.assign(entry,expected,{id:value.id,ownerId:value.ownerId,state:'synced',error:null})
    delete entry.intent
    this.record(s,entry)
  }
  async ensure(s,entry,signal){
    const {root,api,input}=this
    this.verify()
    const children=input.mode==='tree'?input.items.filter(x=>x.parent===s.agent):[]
    const blockedBy=children.map(x=>this.entries.get(slot(x))?.id)
    check(blockedBy.every(Boolean),'blocked')
    if(entry.id){
      const current=api.getTask(root,entry.id)
      if(entry.intent&&matches(this.task,s,entry,current,entry.intent))this.confirm(s,entry,current,entry.intent)
      else this.confirm(s,entry,current,entry)
      return
    }
    entry.blockedBy=blockedBy
    const text=taskText(this.task,s,entry,'')
    const initial={revision:1,status:'pending',tag:''}
    if(entry.intent){
      // Only adopt our own exact revision-one write. Missing or duplicated
      // markers after a crash are ambiguous and must not create another task.
      const same=api.listTasks(root).filter(x=>x.description===text.description)
      check(same.length===1)
      this.confirm(s,entry,same[0],initial)
      return
    }
    entry.intent=initial
    entry.state='syncing'
    this.record(s,entry)
    let value
    try{value=await bounded(signal=>api.createTask(root,{...text,blockedBy,writeScopes:[]},signal),signal)}
    catch(e){
      if(e?.code==='TEAM_TASK_PERSISTENCE_UNCONFIRMED'){
        const same=api.listTasks(root).filter(x=>x.description===text.description)
        check(same.length===1&&matches(this.task,s,entry,same[0],initial),'uncertain')
        value=same[0]
        await this.flush()
      }else{
        if(['TEAM_TASK_LIMIT','TEAM_DISABLED','TEAM_TASK_BLOCKED'].includes(e?.code))delete entry.intent
        throw e
      }
    }
    this.confirm(s,entry,value,initial)
  }
  async flush(){
    const sessions=service(this.ctx,'sessions')
    try{check(await bounded(()=>sessions.flush(this.root.session))===true,'uncertain')}
    catch{check(false,'uncertain')}
  }
  async update(s,entry,action,change,signal,caller=this.root){
    this.verify()
    const current=this.api.getTask(this.root,entry.id)
    check(matches(this.task,s,entry,current,entry))
    const expected={revision:entry.revision+1,status:entry.status,ownerId:entry.ownerId,tag:entry.tag,...change}
    const request={taskId:entry.id,expectedRevision:entry.revision,action}
    if(action==='edit')Object.assign(request,taskText(this.task,s,entry,expected.tag))
    if(action==='reassign')request.owner=change.ownerId
    entry.intent=expected
    entry.state='syncing'
    this.record(s,entry)
    let next
    try{next=await bounded(signal=>this.api.updateTask(caller,request,signal),signal)}
    catch(e){
      if(e?.code!=='TEAM_TASK_PERSISTENCE_UNCONFIRMED')throw e
      next=this.api.getTask(this.root,entry.id)
      check(matches(this.task,s,entry,next,expected),'uncertain')
      await this.flush()
    }
    this.confirm(s,entry,next,expected)
  }
  async reset(s,entry,tag,signal){
    if(entry.status==='in_progress')await this.update(s,entry,'release',{status:'pending',ownerId:undefined},signal)
    check(entry.status==='pending')
    if(entry.tag!==tag)await this.update(s,entry,'edit',{tag},signal)
  }
  async claim(s,agent,signal){
    await this.guard(s,async entry=>{
      if(!entry.id||entry.state!=='synced')return
      signal.throwIfAborted()
      const link=nativeAccess(this.ctx,this.db,agent.session)
      check(link&&!link.denied&&link.scope==='native-child'&&link.thread===this.task.id&&link.agent===s.agent&&
        JSON.parse(link.signature).slot===slot(s)&&this.sub.rootOf(agent)===this.root,'unauthorized')
      check(entry.status==='pending')
      await this.update(s,entry,'claim',{status:'in_progress',ownerId:agent.id},signal,agent)
    })
  }
  async done(s,entry,session,signal){
    const binding=this.db.get("SELECT * FROM bindings WHERE session=? AND scope='native-child' AND thread=? AND agent=?",session,this.task.id,s.agent)
    const sig=binding&&JSON.parse(binding.signature)
    check(sig?.run===this.task.run&&sig.slot===slot(s),'unauthorized')
    if(entry.status==='pending')await this.update(s,entry,'reassign',{status:'in_progress',ownerId:session},signal)
    check(entry.ownerId===session)
    if(entry.status==='in_progress')await this.update(s,entry,'complete',{status:'completed'},signal)
    check(entry.status==='completed')
  }
  async settle(s,state,session){
    await this.guard(s,async entry=>{
      if(!entry.id||entry.state!=='synced')return
      if(state==='done')await this.done(s,entry,session)
      else await this.reset(s,entry,state)
    })
  }
}

export async function openNativeBoard(ctx,db,task,root,input,signal){
  if(!input.board)return
  try{
    schema(db)
    const board=new Board(ctx,db,task,root,input)
    await board.open(signal)
    return board
  }catch{
    try{audit(db,task.id,'固定团队','原生任务板未接入',reason.error,task.run+'-native-board-error')}catch{}
  }
}
