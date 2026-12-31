import {randomUUID} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {basename,dirname,isAbsolute,join,resolve,sep} from 'node:path'
import {need,Notice} from './notice.js'
import {cacheSlot,foldPath,observe} from './skill-cache-store.js'
import {currentDeadline} from './deadline.js'

const invalid='请核对本机 skill-cache.json 的版本、授权范围及独立文件路径。'
const denied='当前成员没有该技能缓存的有效授权，请先在本轮加载已登记的技能。'
const stale='缓存更新资格或文件版本已变化。请先重新读取，勿强制写入。'
const protectedPath='技能缓存登记和协调记录仅允许本机管理员维护。'
const message=e=>e instanceof Notice?e.message:'无法核验技能缓存状态，已暂停本次操作。'
const label=x=>typeof x==='string'&&x.length>0&&x.length<=160&&x.trim()===x&&!/[\x00-\x1f]/.test(x)
const validSeconds=x=>Number.isSafeInteger(x)&&x>0&&x<=2592000
const inside=(root,p)=>p===root||p.startsWith(root+sep)
const local=path=>isAbsolute(path)&&!/^[/\\]{2}/.test(path)&&!/[. ](?:[/\\]|$)|:/.test(path.slice(process.platform==='win32'?2:0))
function canonical(path){
  try{return realpathSync.native(path)}catch{
    try{return join(realpathSync.native(dirname(path)),basename(path))}catch{return path}
  }
}

// Legacy skills have no registered lifetime or authoritative result. Only
// stagger overlapping reads of explicitly cache-shaped data files. Never
// return another agent's data, infer a hit, or skip an ordinary write guard.
export function skillReadQueue(ctx,db,authorize){
  const loaded=new WeakMap(),leaders=new Map(),reads=new WeakMap()
  function pathOf(exec){
    const file=exec.arguments?.file_path
    if(typeof file!=='string'||!file||file.includes('\0'))return
    const dir=isAbsolute(file)?'':ctx.workingDirectory?.get?.(exec.agent.session)
    if(!isAbsolute(file)&&!dir)return
    const path=resolve(dir,file)
    if(local(path)&&/(?:^|[\\/.@_-])cache(?:[._-][^\\/]+)?\.(?:json|txt|dat)$|[\\/]\.?cache[\\/][^\\/]+\.(?:json|txt|dat)$/iu.test(path))
      return foldPath(path)
  }
  function finish(entry){
    if(!entry||leaders.get(entry.key)!==entry)return
    leaders.delete(entry.key)
    clearTimeout(entry.timer)
    entry.owner.entry=null
    for(const wake of entry.waiters)wake()
  }
  function close(session){
    finish(loaded.get(session)?.entry)
    loaded.delete(session)
  }
  // A second step following an observed read is evidence the skill is still
  // doing work. Extend once, not on every token, retry or background poll.
  function extend(entry){
    if(entry.extended)return
    entry.extended=true
    clearTimeout(entry.timer)
    entry.timer=setTimeout(finish,45000,entry).unref()
  }
  return {
    progress(session,link){
      const who=loaded.get(session)
      if(!who?.entry?.observed)return
      if(link?.denied||who.run!==link?.run||who.agent!==link.agent)return close(session)
      extend(who.entry)
    },
    async prepare(exec){
      const session=exec.agent?.session,who=loaded.get(session)
      if(!who||exec.host||exec.parent?.host||exec.signal?.aborted)return
      const file=pathOf(exec)
      if(!file)return
      if(exec.name!=='read'){
        // Approval may be slow. A concurrent reader should normally see the
        // outcome, without granting a legacy writer a durable reservation.
        const entry=who.entry
        if(entry?.file===file)extend(entry)
        return
      }
      if(who.entry||who.paths.has(file))return
      const link=authorize(exec,{...exec,name:'skill',arguments:{name:who.skill}})
      if(!link||who.run!==link.run||who.agent!==link.agent||!link.owner)return
      who.paths.add(file)
      const key=JSON.stringify([link.owner,who.skill,who.provider,file])
      const other=leaders.get(key)
      if(other){
        const rpc=db.get("SELECT request FROM stages WHERE run=? AND agent=? AND state='running'",link.run,link.agent)
        const deadline=rpc&&currentDeadline(link.run,rpc.request)
        // Leave time for the follower's own native read. An expiring caller
        // cannot infer cache validity or take over somebody else's request.
        const budget=deadline?Math.max(0,deadline.deadline-Date.now()-1500):45000
        await new Promise(resolve=>{
          const timer=setTimeout(wake,Math.min(45000,budget))
          function wake(){
            clearTimeout(timer)
            other.waiters.delete(wake)
            exec.signal?.removeEventListener('abort',wake)
            resolve()
          }
          other.waiters.add(wake)
          exec.signal?.addEventListener('abort',wake,{once:true})
        })
        const current=authorize(exec,{...exec,name:'skill',arguments:{name:who.skill}})
        if(loaded.get(session)!==who||current?.owner!==link.owner||current.run!==who.run||current.agent!==who.agent)
          return '本次技能读取已失效，请在当前分工重新加载。'
        return
      }
      const entry={key,file,owner:who,waiters:new Set()}
      // No write is required on a hit. Even a stalled skill cannot hold
      // other readers for the duration of a long task.
      entry.timer=setTimeout(finish,4000,entry).unref()
      who.entry=entry
      leaders.set(key,entry)
      reads.set(exec,entry)
    },
    end(exec,result,link){
      const session=exec.agent?.session
      if(!session||exec.host||exec.parent?.host)return
      if(exec.name==='skill'){
        close(session)
        const skill=exec.arguments?.name,provider=result.value?.provider
        if(!result.isError&&skill&&provider&&result.value.name===skill&&link?.run&&!link.denied&&
            (link.project?.kind==='team'||link.scope==='ws-team'))
          loaded.set(session,{run:link.run,agent:link.agent,skill,provider,paths:new Set()})
      }else if(exec.name==='read'){
        const entry=reads.get(exec)
        if(entry){
          if(result.isError&&!/ENOENT|not found|does not exist|不存在/i.test(result.error?.message))finish(entry)
          else entry.observed=true
        }
      }else if(exec.name==='write'||exec.name==='edit'){
        const entry=loaded.get(session)?.entry
        if(entry&&pathOf(exec)===entry.file)finish(entry)
      }
    },
    close
  }
}

export function cacheRules(base){
  const file=join(base,'skill-cache.json')
  const info=lstatSync(file)
  need(info.isFile()&&info.nlink===1&&info.size<=131072,invalid)
  const data=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
  need(data?.version===1&&Array.isArray(data.entries)&&data.entries.length<=128,invalid)
  const byName=new Map(),byPath=new Map()
  const home=foldPath(realpathSync.native(base))
  const blocked=p=>p===join(home,'skill-cache.json')||inside(join(home,'skill-cache-state'),p)
  for(const entry of data.entries){
    const {name,team,skill,provider,scope,path,mode='read',ttlSeconds,leaseSeconds=120,
      members=[],idempotent=false}=entry
    need([name,team,skill,provider,scope].every(label)&&Array.isArray(members)&&members.every(label)&&
      ['read','explicit'].includes(mode)&&typeof idempotent==='boolean'&&validSeconds(ttlSeconds)&&
      validSeconds(leaseSeconds)&&leaseSeconds<=3600&&typeof path==='string'&&local(path),invalid)
    const target=resolve(path),key=foldPath(target)
    need(!byName.has(name)&&!byPath.has(key)&&!blocked(key)&&dirname(key)!==home,invalid)
    const rule={name,team,skill,provider,scope,path:target,mode,ttl:ttlSeconds*1000,
      lease:leaseSeconds*1000,members:[...members].sort(),idempotent}
    rule.slot=cacheSlot(realpathSync.native(base),rule)
    byName.set(name,rule)
    byPath.set(key,rule)
  }
  return {byName,byPath,blocked}
}

// The only opt-in is a local administrator's path + identity binding. No model
// argument, guessed filename or "last skill" can register a cache or grant I/O.
export function installSkillCache(ctx,db,authorize,checkWriter){
  const base=db.base
  // Configuration is immutable for this backend lifetime. Never turn a bad
  // opt-in into a veto on every unrelated file in every conversation.
  let rules
  try{rules=cacheRules(base)}catch{
    ctx.logger?.warn?.(invalid+' 本次未启用技能缓存协调，原生文件保护继续生效。')
    return
  }
  const sessions=new WeakMap(),calls=new WeakMap()
  function state(session){
    let value=sessions.get(session)
    if(!value)sessions.set(session,value={id:randomUUID(),skills:new Map(),tickets:new Map(),reads:new Map(),holds:new Map()})
    return value
  }
  function pathOf(exec){
    const input=exec.arguments?.file_path
    if(typeof input!=='string'||!input)return
    if(isAbsolute(input))return resolve(input)
    const cwd=exec.agent?.session&&ctx.workingDirectory?.get?.(exec.agent.session)
    if(cwd)return resolve(cwd,input)
  }
  function resolveRule(exec){
    const p=pathOf(exec)
    if(!p)return
    const {byPath,blocked}=rules,key=foldPath(p)
    const actual=foldPath(canonical(p))
    need(!blocked(key)&&!blocked(actual),protectedPath)
    const rule=byPath.get(key)||byPath.get(actual)
    if(rule)need(key===actual&&key===foldPath(rule.path)&&local(p),stale)
    return rule
  }
  function verify(exec,rule,who){
    const session=exec.agent?.session
    need(!exec.signal?.aborted,'本次缓存操作已取消，请重新核对。')
    need(session&&sessions.get(session)===who&&!exec.host&&!exec.parent?.host&&
      who.skills.get(rule.skill)===rule.provider,denied)
    const link=authorize(exec,{...exec,name:'skill',arguments:{name:rule.skill}},
      {...exec,name:'read',arguments:{file_path:rule.path}})
    need(link?.owner===rule.team&&link.agent===who.agent&&who.run===link.run&&
      (link.project?.kind==='team'||link.scope==='ws-team')&&
      (!rule.members.length||rule.members.includes(link.agent)),denied)
    if(exec.name!=='skill_cache')need(foldPath(pathOf(exec))===foldPath(rule.path),stale)
    return link
  }
  function context(exec,rule){
    const who=state(exec.agent.session)
    const check=()=>verify(exec,rule,who)
    check()
    return {rule,who,check}
  }
  function canRefresh(exec,{rule,check},ticket){
    const link=check()
    if(!['write','edit'].some(name=>authorize({...exec,name,arguments:{file_path:rule.path}})))return false
    return checkWriter?.(link,exec,rule.path,false,ticket)??true
  }
  function release(who,ticket){
    const drop=who.holds.get(ticket.generation)
    if(!drop)return
    who.holds.delete(ticket.generation)
    drop()
  }
  async function begin(exec,c,ticket){
    let drop
    try{
      const started=await c.rule.slot.begin(ticket,exec.signal,next=>{
        const allowed=canRefresh(exec,c,next)
        need(allowed,denied)
        if(typeof allowed==='function')drop=allowed
      })
      if(drop)c.who.holds.set(started.generation,drop)
      c.check()
      return started
    }catch(error){
      if(drop){
        c.who.holds.delete(ticket.generation)
        drop()
      }
      // A second begin may already have started this generation.
      if(ticket.phase==='reserved'&&c.who.tickets.get(c.rule)===ticket){
        c.who.tickets.delete(c.rule)
        await c.rule.slot.abandon(ticket,true).catch(()=>{})
      }
      throw error
    }
  }
  async function reserve(exec,c,readOnly){
    const {rule,who,check}=c
    const ticket=await rule.slot.acquire(who.id,exec.signal,check,{readOnly,canRefresh:()=>canRefresh(exec,c),
      onWait:()=>checkWriter?.(check(),exec,rule.path,true)})
    check()
    const previous=who.tickets.get(rule)
    if(previous&&previous.generation!==ticket.generation)release(who,previous)
    if(ticket.phase!=='ready')who.tickets.set(rule,ticket)
    else who.tickets.delete(rule)
    return ticket
  }
  async function operation(args,exec){
    try{
      const rule=rules.byName.get(args.name)
      need(rule,denied)
      const c=context(exec,rule),{who,check}=c
      let ticket=who.tickets.get(rule)
      if(args.op==='acquire'){
        ticket=await reserve(exec,c,false)
        if(ticket.phase==='ready')return 'ready · 使用原生 read 重新核实，无需刷新。'
        if(ticket.phase==='refreshing')return 'pending · 本次刷新已开始，勿重复发起。'
        return 'reserved · 先调用 begin，成功后才可发起刷新。操作标识 '+ticket.operation
      }
      need(ticket&&ticket.operation===args.operation,stale)
      if(args.op==='begin'){
        need(ticket.phase==='reserved',stale)
        const started=await begin(exec,c,ticket)
        who.tickets.set(rule,started)
        return 'refresh · 仅执行一次，使用原生 read 和一次 write 或 edit 更新完整记录。操作标识 '+started.operation
      }
      need(args.op==='abort',stale)
      await rule.slot.abandon(ticket)
      release(who,ticket)
      who.tickets.delete(rule)
      return ticket.phase==='reserved'?'已取消预留。':'已停止等待，请核对已发出的刷新，勿重复执行。'
    }catch(e){throw new Notice(message(e))}
  }
  ctx.tools.register({
    name:'skill_cache',
    description:'仅限已登记的团队技能缓存。先加载技能，再用 acquire 获取状态。ready 时自行读取。reserved 时携带 operation 调用 begin，只有返回 refresh 才可获取并用原生文件工具更新一次。pending 禁止重放。放弃时调用 abort。不要传入凭据或文件内容。',
    parameters:{type:'object',additionalProperties:false,required:['name','op'],properties:{
      name:{type:'string'},op:{type:'string',enum:['acquire','begin','abort']},operation:{type:'string'}}},
    output:{schema:{type:'string'},render:(_,value)=>[{type:'text',text:value}]},
    execute:operation
  })
  return {
    async prepare(exec){
      try{
        const rule=resolveRule(exec)
        if(!rule)return
        const c=context(exec,rule)
        if(exec.name==='read'){
          c.ticket=await reserve(exec,c,rule.mode==='explicit')
        }else{
          const ticket=c.who.tickets.get(rule)
          need(ticket?.phase==='refreshing'&&ticket.until>Date.now()&&ticket.version===observe(rule.path).version,stale)
          need(ticket.version==='-'||c.who.reads.get(rule)===ticket.generation,'请先在本次刷新中用 read 核对最新缓存。')
          c.ticket=ticket
        }
        calls.set(exec,c)
      }catch(e){return message(e)}
    },
    managed:exec=>calls.has(exec),
    ticket:exec=>calls.get(exec)?.ticket,
    async execute(exec,next){
      const c=calls.get(exec)
      if(!c)return next()
      const {rule,who,ticket,check}=c
      try{
        check()
        need(observe(rule.path).version===ticket.version,stale)
        if(exec.name!=='read'){
          const result=await rule.slot.publish(ticket,exec.signal,check,next)
          if(!result.isError){
            if(who.tickets.get(rule)?.generation===ticket.generation)who.tickets.delete(rule)
            release(who,ticket)
          }
          return result
        }
        const result=await next()
        check()
        need(observe(rule.path).version===ticket.version,stale)
        if(rule.mode==='read'&&ticket.phase==='reserved'&&(!result.isError||ticket.version==='-'&&
            /ENOENT|not found|does not exist|不存在/i.test(result.error?.message))){
          who.tickets.set(rule,await begin(exec,c,ticket))
        }
        return result
      }catch(e){throw new Notice(message(e))}
    },
    end(exec,result,link){
      const session=exec.agent?.session
      if(!session)return
      if(exec.name==='skill'&&!exec.host&&!exec.parent?.host){
        const name=exec.arguments?.name
        const who=state(session)
        who.skills.delete(name)
        if(!result.isError&&link&&!link.denied&&result.value?.name===name){
          if(who.run!==link.run||who.agent!==link.agent)who.skills.clear()
          who.agent=link.agent
          who.run=link.run
          who.skills.set(name,result.value.provider)
        }
      }
      const c=calls.get(exec)
      if(c&&exec.name==='read'&&!result.isError&&!exec.signal?.aborted&&c.ticket.generation)
        c.who.reads.set(c.rule,c.ticket.generation)
      if(c&&result.isError&&!c.ticket.joined&&c.who.tickets.get(c.rule)===c.ticket&&c.ticket.phase==='reserved'){
        c.who.tickets.delete(c.rule)
        c.rule.slot.abandon(c.ticket,true).catch(()=>{})
      }
    },
    close(session){
      const who=sessions.get(session)
      sessions.delete(session)
      for(const drop of who?.holds.values()||[])drop()
      for(const [rule,ticket] of who?.tickets||[])rule.slot.abandon(ticket).catch(()=>{})
    }
  }
}
