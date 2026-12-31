import {randomUUID} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {basename,dirname,isAbsolute,join,resolve,sep} from 'node:path'
import {need,Notice} from './notice.js'
import {cacheSlot,foldPath,observe} from './skill-cache-store.js'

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
    if(!value)sessions.set(session,value={id:randomUUID(),skills:new Map(),tickets:new Map(),reads:new Map()})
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
  function canRefresh(exec,{rule,check}){
    const link=check()
    if(!['write','edit'].some(name=>authorize({...exec,name,arguments:{file_path:rule.path}})))return false
    checkWriter?.(link,exec,rule.path,false)
    return true
  }
  async function begin(exec,c,ticket){
    try{
      return await c.rule.slot.begin(ticket,exec.signal,()=>need(canRefresh(exec,c),denied))
    }catch(error){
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
    async execute(exec,next){
      const c=calls.get(exec)
      if(!c)return next()
      const {rule,who,ticket,check}=c
      try{
        check()
        need(observe(rule.path).version===ticket.version,stale)
        if(exec.name!=='read'){
          const result=await rule.slot.publish(ticket,exec.signal,check,next)
          if(!result.isError)who.tickets.delete(rule)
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
      for(const [rule,ticket] of who?.tickets||[])rule.slot.abandon(ticket).catch(()=>{})
    }
  }
}
