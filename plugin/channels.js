import {createHash} from 'node:crypto'
import {open} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {active,qqGateways,qqSources,switchQQ,targets,withTitles} from './qq-sessions.js'
import {need} from './store.js'

// Profiles name direct plugins in package.json. Never import their code,
// inspect credentials or assume a matching package implements live routing.
const platforms=new Map([
  ['qq','QQ'],['wechat','微信'],['feishu','飞书'],['wecom','企业微信'],
  ['dingtalk','钉钉'],['telegram','Telegram'],['slack','Slack'],['discord','Discord'],
  ['whatsapp','WhatsApp'],['line','LINE'],['teams','Microsoft Teams']
])
const aliases=new Map([['wx','wechat'],['weixin','wechat'],['lark','feishu'],['wxwork','wecom'],['ding','dingtalk']])
const valid=s=>typeof s==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(s)
function typeOf(value){
  const name=typeof value==='string'?value.toLowerCase():''
  return valid(name)?aliases.get(name)||name:null
}
const tail=id=>Array.from(id.replace(/[^\p{L}\p{N}]/gu,'')).slice(-4).join('')
const token=(...v)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const changed='渠道或会话已变化，请重新扫描后再试'
const inUse='此会话已关联其他消息来源，请选择另一条主会话'
async function manifest(path){
  let fd
  try{
    fd=await open(path,'r')
    const stat=await fd.stat()
    if(!stat.isFile()||stat.size>512*1024)return
    return JSON.parse((await fd.readFile('utf8')).replace(/^\ufeff/,''))
  }catch{}finally{await fd?.close()}
}
export async function installedChannels(dir=join(process.env.DSH_HOME||join(homedir(),'.dsh'),'profiles','web')){
  const pkg=await manifest(join(dir,'package.json'))
  const names=Object.keys({...pkg?.dependencies,...pkg?.optionalDependencies})
    .filter(n=>/^(?:@[\w-][\w.-]*\/)?[\w-][\w.-]*$/.test(n))
  const seen=new Set()
  for(let i=0;i<names.length;i+=10)await Promise.all(names.slice(i,i+10).map(async n=>{
    const m=await manifest(join(dir,'node_modules',n,'package.json'))
    if(!m||typeof m.name!=='string')return
    const hint=m.dsh?.channel
    const declared=typeOf(hint?.type??hint)
    if(declared){seen.add(declared);return}
    const name=m.name.toLowerCase()
    if(!/(?:^|[\/_-])(?:dsh|channel|bot|adapter|gateway)(?:$|[\/_-])/.test(name))return
    // A bare 'teams' or 'line' is ambiguous (e.g. dsh-agent-teams-local).
    for(const part of name.split(/[@/_-]/)){
      const type=typeOf(part.replace(/bot$/,''))
      if(!platforms.has(type)||['teams','line'].includes(type))continue
      seen.add(type)
      return
    }
  }))
  return seen
}

function live(ctx,detected){
  const channels=new Map(),links=[],providers=new Set()
  function entry(type){
    if(!channels.has(type))channels.set(type,{type,label:platforms.get(type)||type,gateways:0,failed:false,connected:0})
    return channels.get(type)
  }
  for(const type of detected)entry(type)
  let incomplete=false
  let routes=[]
  try{
    routes=qqGateways(ctx)
    if(routes.length){
      const info=entry('qq')
      info.gateways=info.connected=routes.length
      for(const item of qqSources(ctx,routes))links.push({...item,type:'qq',writable:true})
    }
  }catch{entry('qq').failed=incomplete=true}
  try{ctx.emit?.(ctx,'agent-teams/channel-routes',provider=>providers.add(provider))}
  catch{incomplete=true}
  // A provider yields an in-process, synchronous snapshot. Its callback
  // owns both transport directions and must perform a durable CAS itself.
  for(const provider of providers){
    let info
    try{
      const type=typeOf(provider?.type)
      if(!type||type==='qq'||provider.version!==1)continue
      info=entry(type)
      info.gateways++
      const {account,connected}=provider
      const sources=provider.sources()
      if(typeof account!=='string'||!account||typeof connected!=='boolean'||!Array.isArray(sources))throw Error()
      if(connected)info.connected++
      for(const s of sources){
        const {id,session,scope,busy}=s
        if(typeof id!=='string'||!id||!['private','group'].includes(scope)||
          typeof session!=='string'||session.length>128||typeof busy!=='boolean')throw Error()
        const group=scope==='group'
        const label=(group?'群聊':'私聊')+' · …'+tail(id)+' · 账号 …'+tail(account)
        links.push({type,provider,id,scope,group,busy,session,label,peer:token(type,account,scope,id),
          writable:connected&&typeof provider.switchSession==='function'})
      }
    }catch{
      if(info)info.failed=true
      incomplete=true
    }
  }
  const peers=new Set()
  for(const l of links){
    if(peers.has(l.peer)){entry(l.type).failed=true;incomplete=true}
    peers.add(l.peer)
  }
  return {routes,links,incomplete,channels:[...channels.values()].sort((a,b)=>b.connected-a.connected||a.label.localeCompare(b.label,'zh'))}
}

function running(db){
  return new Set(db.all("SELECT r.session FROM team_session_runs r JOIN threads t ON t.id=r.thread AND t.run=r.run "+
    "WHERE t.status IN ('running','approval','queued','recovering') UNION SELECT session FROM group_dispatches WHERE state IN ('sent','pending')").map(x=>x.session))
}
export async function channelSessions(env,db,p){
  const {ctx}=env
  const [records,detected]=await Promise.all([ctx.sessionQuery.listSessions(),installedChannels(env.profileDir)])
  const sessions=targets(env,db,records)
  const titles=p?null:await withTitles(ctx,sessions)
  const {routes,links,channels,incomplete}=live(ctx,detected)
  const occupied=running(db)
  const busy=id=>!!id&&(occupied.has(id)||active(ctx.agents.get(id)))
  if(!p){
    const bound=new Set(links.map(l=>l.session))
    return {channels,incomplete,sources:links.map(({type,peer,label,group,session,busy:working,writable,inbound})=>
      ({type,peer,label,group,session,busy:working||busy(session),writable:writable&&!incomplete,...(inbound&&{inbound})})),
      sessions:titles.map(t=>({...t,occupied:bound.has(t.id),busy:busy(t.id)}))}
  }
  // No await between reading the live maps and committing the switch.
  need(!incomplete,'渠道扫描不完整，请检查接入状态后重新扫描')
  const link=links.find(l=>l.type===p.type&&l.peer===p.peer)
  need(link&&link.session===p.previous,changed)
  need(link.writable,'此来源暂不支持切换，请先连接对应网关')
  const id=p.session
  need(id!==link.session&&sessions.some(s=>s.id===id),'请选择可用的 DSH 主会话')
  need(!link.group||p.confirmGroup===true,'请确认群成员可以使用此会话并看到回复')
  need(!links.some(l=>l.session===id),inUse)
  need(!link.busy&&!busy(link.session)&&!busy(id),'会话正在处理消息或团队任务，请结束后再切换')
  if(link.type==='qq')return switchQQ(ctx,routes,sessions,p)
  const {provider}=link
  try{
    if(provider.switchSession.constructor.name==='AsyncFunction')throw Error()
    const written=provider.switchSession({id:link.id,scope:link.scope,previous:link.session,session:id})
    if(written!==true){written?.catch?.(()=>{});throw Error()}
    const after=live(ctx,detected)
    const fresh=after.links.filter(l=>l.session===id)
    if(after.incomplete||fresh.length!==1||fresh[0].peer!==p.peer)throw Error()
  }catch{
    need(false,'渠道未确认切换，请重新扫描并核对当前会话')
  }
  return {session:id}
}
