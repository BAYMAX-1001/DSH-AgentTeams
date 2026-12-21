import {randomBytes,createHash} from 'node:crypto'
import {readFile,realpath,stat} from 'node:fs/promises'
import {join,relative,isAbsolute,extname,basename} from 'node:path'
import {homedir} from 'node:os'
import {download} from './files.js'
import {audit} from './policy.js'
import {field,need,Notice} from './store.js'

const hash=s=>createHash('sha256').update(s).digest('hex')
const statuses={done:'已完成',running:'执行中',approval:'等待审批',blocked:'待处理',interrupted:'已停止',rejected:'已拒绝',recovering:'恢复中'}
export function recognize(content) {return /^[!！](?:团队|team)(?:\s|$)/i.test(content.trim())}
const help='!团队 配对｜列表｜使用 档案名｜新建 内容｜继续 内容｜讨论 内容｜@成员 内容｜补充 内容｜进度｜批准 编号｜拒绝 编号｜停止｜恢复｜解绑'
export class QQ {
  constructor(db,flow,runtime,getSender=()=>null){
    this.db=db;this.flow=flow;this.runtime=runtime;this.getSender=getSender
    this.targets=new Map()
    this.pending=new Map()
    flow.notify=(id,run,phase)=>{this.push(id,run,phase).catch(()=>{})}
  }
  list(){
    return this.db.all('SELECT peer,alias,scope,updated,owner,thread,EXISTS(SELECT 1 FROM qq_targets t WHERE t.peer=peers.peer) AS reachable FROM peers ORDER BY updated DESC').map(r=>({...r,owners:this.db.all('SELECT owner FROM shares WHERE peer=?',r.peer).map(x=>x.owner)}))
  }
  bind(code,owner){
    const db=this.db
    return db.tx(()=>{
      const pin=db.get('SELECT * FROM pins WHERE code=? AND expires>?',hash(field(code,16).toUpperCase()),Date.now())
      need(pin,'配对码无效或已过期，请在 QQ 发送 !团队 配对')
      const p=db.profiles().find(a=>a.id===owner)
      need(p&&p.enabled!==false,'请选择一个可用档案')
      const {peer,scope,alias}=JSON.parse(pin.owner)
      db.sql('DELETE FROM pins WHERE code=?',pin.code)
      db.sql('INSERT OR IGNORE INTO shares VALUES(?,?)',peer,owner)
      db.sql('INSERT OR REPLACE INTO peers VALUES(?,?,NULL,?,?,?)',peer,owner,alias,scope,Date.now())
      audit(db,'','Web','授权 QQ',alias+' · '+p.name)
      return {alias,scope}
    })
  }
  unlink(peer){
    this.db.tx(()=>{
      this.db.sql('DELETE FROM shares WHERE peer=?',peer)
      this.db.sql('DELETE FROM peers WHERE peer=?',peer)
      this.db.sql('DELETE FROM qq_accounts WHERE peer=?',peer)
      this.db.sql('DELETE FROM qq_targets WHERE peer=?',peer)
      this.db.sql('DELETE FROM pins WHERE json_extract(owner,\'$.peer\')=?',peer)
      audit(this.db,'','授权管理','解除 QQ 绑定',peer.slice(0,8))
    })
    this.targets.delete(peer)
    for(const [id,d] of this.pending)if(d.peer===peer)this.pending.delete(id)
  }
  status(d){
    const msg=d.messages.filter(m=>m.run===d.run&&['step','reply'].includes(m.kind)).at(-1)
    const code=d.run.slice(0,6)+'-'+(d.waiting?.slot||'')
    const last=d.messages.at(-1)
    const reply=d.waiting?d.waiting.title+'\n'+d.waiting.details.slice(0,1400)+(d.waiting.details.length>1400?'…（详情见 Web）':'')+'\n请发送 !团队 批准 '+code+' 或 !团队 拒绝 '+code:
      d.status==='done'?msg?.text:last?.kind==='notice'?last.text:''
    return [d.snapshot.name+' · '+statuses[d.status],d.stages.filter(s=>s.state==='done').length+' / '+d.stages.length+' 步已完成',msg?.name&&msg.name+' · '+msg.phase,reply].filter(Boolean).join('\n')
  }
  async push(id,run,phase){
    const d=this.db.detail(id)
    const job=this.db.get('SELECT origin FROM jobs WHERE run=?',run)
    const peer=job?.origin, target=this.targets.get(peer)
    if(!peer||!target||target.expires<Date.now()||run!==d.run||!this.db.get('SELECT 1 FROM peers WHERE peer=? AND thread=?',peer,id))return
    const key='qq-'+run+'-'+(phase||d.waiting?.slot||d.status)
    if(!audit(this.db,id,'QQ','进度通知',phase||d.status,key))return
    await target.send(phase?'当前步骤耗时较长，请查看 DSH 原会话或发送 !团队 进度':this.status(d))
      .catch(()=>audit(this.db,id,'QQ','通知未送达','请使用进度命令查询'))
  }
  async picture(msg,downloaded){
    if(!msg.attachments?.length)return
    need(msg.attachments.length===1,'每次请发送一张图片')
    const f=downloaded?.find(x=>x.contentType==='image')
    need(f,'未获得图片，请检查 QQ 机器人的媒体下载设置')
    const path=await realpath(f.localPath)
    const rel=relative(await realpath(join(process.env.QQBOT_DATA_DIR||join(homedir(),'.dsh-qqbot'),'media')),path)
    need(!isAbsolute(rel)&&!rel.startsWith('..')&&(await stat(path)).size<=6291456,'图片路径无效或文件超过 6 MB')
    const data=await readFile(path)
    const mediaType=({'89504e47':'image/png','47494638':'image/gif','52494646':'image/webp'})[data.subarray(0,4).toString('hex')]|| (data[0]===255&&data[1]===216?'image/jpeg':null)
    need(mediaType,'图片格式不支持')
    return {mediaType,data:data.toString('base64'),name:basename(path)}
  }
  recipient(owner,peer){
    const a=this.db.profiles().find(p=>p.id===owner)
    need(a&&(a.kind==='team'||a.enabled),'档案已删除或停用')
    const dest=this.db.get(`SELECT p.alias,p.scope,p.updated,p.thread,t.scope kind,t.targetId,b.account
      FROM peers p JOIN shares s ON s.peer=p.peer AND s.owner=p.owner
      JOIN qq_targets t ON t.peer=p.peer JOIN qq_accounts b ON b.peer=p.peer WHERE p.owner=? AND p.peer=?`,owner,peer)
    need(dest,'收件人不可用，请先在 QQ 向已绑定的机器人发送消息')
    return dest
  }
  preview(owner,peer,text,thread,path){
    const dest=this.recipient(owner,peer)
    const d=this.db.detail(thread)
    need(d.owner===owner&&(!this.db.get('SELECT 1 FROM jobs WHERE thread=? AND origin IS NOT NULL',thread)||dest.thread===thread),'QQ 线程与收件人不匹配')
    const ticket=randomBytes(24).toString('hex')
    let digest=null
    if(path){
      need(d.status==='done','请在任务成功交付后发送文件')
      path=field(path,500)
      const file=download(this.db,thread,path)
      digest=hash(file.data)
      text='文件 '+path+' · '+Buffer.byteLength(file.data,'base64')+' 字节 · 校验值 '+digest.slice(0,12)
    }else text=field(text,1700)
    for(const [k,v] of this.pending)if(v.expires<=Date.now()||v.thread===thread)this.pending.delete(k)
    this.pending.set(ticket,{owner,peer,thread,text,digest,path,run:d.run,expires:Date.now()+120000,dest:JSON.stringify(dest)})
    const label=dest.alias+' · '+dest.targetId.slice(-6)
    return {ticket,label,text,from:this.db.profiles().find(p=>p.id===owner).name,group:dest.kind==='group'}
  }
  async confirm(ticket){
    const p=this.pending.get(ticket)
    this.pending.delete(ticket)
    need(p&&p.expires>Date.now(),'本次确认无效或已过期，请重新预览')
    const dest=this.recipient(p.owner,p.peer)
    need(JSON.stringify(dest)===p.dest,'会话已变化，请重新确认')
    const sender=this.getSender()
    need(typeof sender?.send==='function'&&hash(String(sender.account))===dest.account,'QQ 机器人已变更或转接未更新')
    const d=this.db.detail(p.thread)
    need(d.run===p.run,'任务已变化，请重新确认')
    let file
    if(p.digest){
      need(d.status==='done'&&typeof sender.file==='function','交付状态或转接已变更')
      file=download(this.db,p.thread,p.path)
      need(hash(file.data)===p.digest,'文件内容已变化，请重新预览')
    }
    const summary=dest.alias+' · '+hash(p.text).slice(0,12)
    audit(this.db,p.thread,'Web','确认外发',summary)
    try{
      const target={scope:dest.kind,targetId:dest.targetId}
      if(file){
        const result=await sender.file(target,Buffer.from(file.data,'base64'),file.name)
        if(!result?.message)throw Error('no receipt')
      }else await sender.send(target,p.text)
    }catch{
      audit(this.db,p.thread,'Web','QQ 结果待核对',summary)
      throw new Notice('无法确认 QQ 是否已发送，请在 QQ 核对。系统不会自动重发。')
    }
    audit(this.db,p.thread,'Web','QQ 已提交',summary)
    return {sent:1}
  }
  async receive({message:msg,downloaded,send,account,nativeSession=false}){
    const content=(msg.content||'').trim()
    const command=recognize(content)
    if(!msg.senderId||!msg.messageId||!account||!['group','c2c'].includes(msg.kind))return command
    const scope=msg.kind==='group'?'群聊':'私聊'
    if(msg.kind==='group'&&!msg.groupOpenid)return command
    const peer=hash(JSON.stringify([account,msg.kind,msg.groupOpenid||'',msg.senderId]))
    const db=this.db
    const reply=async s=>send(String(s).slice(0,1700))
    const bound=db.get('SELECT * FROM peers WHERE peer=?',peer)
    if(nativeSession&&command&&(!bound||/^[!！](?:团队|team)\s+配对(?:\s|$)/i.test(content))){
      await reply('请直接发送普通消息。要选择已有会话，请由 DSH 所有者打开「设置 → 消息渠道」并选择 QQ。')
      return true
    }
    const owner=bound?db.profiles().find(p=>p.id===bound.owner):null
    const chat=!command&&owner?.kind==='agent'&&owner.channel==='qq'
    if(!command&&!chat)return false
    try{
      if(!db.sql('INSERT OR IGNORE INTO received VALUES(?,?,?)',peer,msg.messageId,Date.now()).changes)return true
      if(bound)db.sql('INSERT OR REPLACE INTO qq_accounts VALUES(?,?)',peer,hash(String(account)))
      if(bound)db.sql('INSERT OR REPLACE INTO qq_targets VALUES(?,?,?,?)',peer,msg.kind,msg.kind==='group'?msg.groupOpenid:msg.senderId,Date.now())
      const alias=scope+' · '+peer.slice(0,8)
      const remember=()=>{
        const target={send:reply,expires:Date.now()+(scope==='群聊'?240000:1500000)}
        this.targets.set(peer,target)
        setTimeout(()=>{if(this.targets.get(peer)===target)this.targets.delete(peer)},target.expires-Date.now()).unref()
      }
      if(chat){
        const d=bound.thread&&db.get('SELECT 1 FROM threads WHERE id=?',bound.thread)?db.detail(bound.thread):null
        need(!d||!['running','approval','recovering'].includes(d.status),'上一条消息还在处理中，请稍候，或发送 !团队 进度 查看。')
        const [image,models]=await Promise.all([this.picture(msg,downloaded),this.runtime.catalog()])
        const current=db.get('SELECT * FROM peers WHERE peer=?',peer)
        need(current?.owner===bound.owner&&current.thread===bound.thread&&current.updated===bound.updated,'授权或绑定任务已变更')
        const id=this.flow.start({owner:bound.owner,thread:d&&!db.get("SELECT 1 FROM jobs WHERE thread=? AND (origin IS NULL OR origin<>?)",d.id,peer)?d.id:null,text:content||(image?'分析图片':''),mode:'work',image},models,peer)
        db.sql('UPDATE peers SET thread=?,updated=? WHERE peer=?',id,Date.now(),peer)
        remember()
        return true
      }
      const input=content.replace(/^[!！](?:团队|team)\s*/i,'')
      const cmd=input.split(/\s+/)[0], arg=input.slice(cmd.length).trim()
      if(cmd==='配对'){
        const pin=randomBytes(5).toString('hex').toUpperCase()
        db.sql('DELETE FROM pins WHERE expires<? OR json_extract(owner,\'$.peer\')=?',Date.now(),peer)
        db.sql('INSERT INTO pins VALUES(?,?,?)',hash(pin),JSON.stringify({scope,peer,alias}),Date.now()+5*60*1000)
        await reply(alias+' 的配对码 '+pin+'，5 分钟有效。请在 DSH 智能体与团队的 QQ 页面输入并指定可使用的档案。')
        return true
      }
      need(bound,'请先发送 !团队 配对，由 Web 所有者授权')
      const shared=db.all('SELECT owner FROM shares WHERE peer=?',peer).map(x=>x.owner)
      const profiles=db.profiles().filter(p=>shared.includes(p.id))
      need(owner,'当前授权已失效，请重新配对')
      if(cmd==='解绑'){this.unlink(peer);await reply('已解除本会话全部授权');return true}
      if(cmd==='列表'){
        await reply(profiles.map(p=>(p.kind==='team'?'团队 ':(p.channel==='qq'?'QQ 机器人 ':'智能体 '))+p.name+' #'+p.id.slice(0,8)).join('\n'))
        return true
      }
      if(cmd==='使用'){
        const matches=profiles.filter(p=>p.name===arg||'#'+p.id.slice(0,8)===arg)
        need(matches.length===1,'名称不唯一或未授权。发送 !团队 列表 后使用 #编号 选择')
        db.sql('UPDATE peers SET owner=?,thread=NULL WHERE peer=?',matches[0].id,peer)
        await reply('已切换至 '+matches[0].name+'，发送 !团队 新建 任务内容')
        return true
      }
      const d=bound.thread&&db.get('SELECT 1 FROM threads WHERE id=?',bound.thread)?db.detail(bound.thread):null
      if(['进度','停止','批准','拒绝','补充','恢复'].includes(cmd)){
        need(d&&d.owner===owner.id,'当前没有绑定任务')
        const source=db.get('SELECT origin FROM jobs WHERE run=?',d.run)
        need(source?.origin===peer,'任务已在 Web 另起一轮，请新建 QQ 任务')
        remember()
        if(cmd==='进度')await reply(this.status(d))
        if(cmd==='停止')this.flow.stop(d.id)
        if(cmd==='恢复'){this.flow.resume(d.id);await reply('正在恢复已保存的执行步骤')}
        if(cmd==='补充'){this.flow.intervene(d.id,arg,alias);await reply('已记录，将在后续步骤中使用')}
        if(cmd==='批准'||cmd==='拒绝'){
          need(d.waiting&&arg===d.run.slice(0,6)+'-'+d.waiting.slot,'审批编号不符，请查询进度')
          this.flow.approve(d.id,d.run,d.waiting.slot,cmd==='批准','',alias)
          if(cmd==='批准')await reply('已批准')
        }
        return true
      }
      if(!['新建','继续','讨论'].includes(cmd)&&!cmd.startsWith('@')){await reply(help);return true}
      const thread=cmd==='新建'?null:bound.thread
      need(!d||!['running','approval','recovering'].includes(d.status),'当前任务尚未结束，请先查看进度或停止')
      if(thread)need(db.get('SELECT origin FROM jobs WHERE run=?',d.run)?.origin===peer,'上一轮来自 Web，请新建任务')
      let target
      if(cmd.startsWith('@')){
        const snap=thread?d.snapshot:db.snapshot(owner.id)
        target=snap.agents.find(a=>a.name===cmd.slice(1))?.id
        need(target,'成员不在名单中')
      }
      const [image,models]=await Promise.all([this.picture(msg,downloaded),this.runtime.catalog()])
      const current=db.get('SELECT * FROM peers WHERE peer=?',peer)
      need(current?.owner===owner.id&&current.thread===bound.thread&&current.updated===bound.updated,'授权或绑定任务已变更')
      const id=this.flow.start({owner:owner.id,thread,text:arg||(image?'分析图片':''),mode:cmd==='讨论'?'room':'work',image,target},models,peer)
      db.sql('UPDATE peers SET thread=?,updated=? WHERE peer=?',id,Date.now(),peer)
      remember()
      await reply(owner.name+' 已接收任务，可发送 !团队 进度')
    }catch(e){await reply(e instanceof Notice?e.message:'无法处理本次命令，请在 DSH 检查设置。').catch(()=>{})}
    return true
  }
}
