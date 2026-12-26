import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,opendirSync,readSync,realpathSync} from 'node:fs'
import {extname,join,relative} from 'node:path'
import {gate,signature,veto} from './policy.js'
import {mainModel} from './group-model.js'
import {need,Notice,route} from './store.js'

const limit=6*1024*1024
const unavailable='找不到本群原始附件，或消息已撤回，请重新选择'
const invalid='附件不可用、格式错误或超过 6 MB'
const stale='当前群聊、成员或权限已变更，请刷新后重试'
const images=new Map([['.jpeg','image/jpeg'],['.jpg','image/jpeg'],['.png','image/png'],['.gif','image/gif'],['.webp','image/webp']])
const digest=data=>createHash('sha256').update(data).digest('hex')
const safeName=name=>typeof name==='string'&&name.length>0&&name.length<=150&&name===name.trim()&&
  !/[<>:"/\\|?*\x00-\x1f\x7f]/.test(name)&&!name.startsWith('.')&&!name.endsWith('.')&&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)
const valid=row=>safeName(row.name)&&Number.isSafeInteger(row.bytes)&&row.bytes>=0&&row.bytes<=limit&&
  (row.type==='file'||row.type==='image'&&row.bytes>0&&[...images.values()].includes(row.mediaType))
const mediaRef=({type,attachment:ref})=>({type,name:ref?.name||(type==='image'?'image':''),
  mediaType:type==='image'?ref?.mediaType:undefined,bytes:ref?.bytes,ref,parents:[]})
const meta=({type,name,bytes,mediaType},index)=>({index,type,name,bytes,...mediaType?{mediaType}:{}})
const inputParts=parts=>[...[parts.image||[]].flat().map(image=>({...image,type:'image'})),...parts.file?[{...parts.file,type:'file'}]:[]]
const checkCount=rows=>{
  const pictures=rows.filter(r=>r.type==='image')
  need(rows.length-pictures.length<=1,'一次最多转交一个普通文件，请选择附件编号')
  need(pictures.length<=8&&pictures.reduce((n,r)=>n+r.bytes,0)<=limit,'一次最多 8 张图片，合计不超过 6 MB')
}
function decode(part){
  need(typeof part.data==='string'&&part.data.length<=8388608,invalid)
  const data=Buffer.from(part.data,'base64')
  need(data.toString('base64')===part.data&&valid({...part,bytes:data.length}),invalid)
  return data
}

// Only the trusted root's committed native messages can introduce a DSH ref.
// A command input, tool argument or text that looks like a file path is never a ref.
function nativeMedia(events){
  const byKey=new Map()
  for(const event of events){
    const msg=event.type==='user/message'&&event.data?.source?.kind==='user'?event.data:
      event.type==='assistant/message'?event.data?.message:null
    if(!msg?.id||!Array.isArray(msg.content))continue
    const key=(event.type==='user/message'?'u:':'a:')+msg.id
    const refs=msg.content.filter(b=>b.type==='image'||b.type==='file').map(mediaRef)
    if(refs.length)byKey.set(key,refs)
  }
  return byKey
}

// Before group_media, @ commands only saved the admitted image references
// in their success receipts. Accept a matching host event pair and verify
// every identity against the original plugin job and the public user row.
function legacyPictures(db,sid,team,events,items,saved){
  const starts=new Map(),seen=new Set(),users=new Map()
  for(const msg of items)if(msg.kind==='user'&&msg.mine&&!msg.agent&&!saved.has(msg.key))
    users.set(msg.run,msg)
  if(!users.size)return
  for(const {type,data} of events){
    const id=data?.commandId
    if(typeof id!=='string'||!id)continue
    if(type==='command/run'){
      if(seen.has(id)){starts.delete(id);continue}
      seen.add(id)
      if(data.name==='agentteams-mention'&&(!data.source||data.source.kind==='user'))starts.set(id,data)
      continue
    }
    if(type!=='command/done'||!starts.has(id))continue
    const start=starts.get(id)
    starts.delete(id)
    if(data.kind!=='success'||typeof data.text!=='string')continue
    let result,input
    try{
      result=JSON.parse(data.text)
      const args=start.args??start.rawInput
      if(typeof args==='string'&&args.trim().startsWith('{'))input=JSON.parse(args)
    }catch{continue}
    const msg=users.get(result?.run)
    if(!msg||result.team!==team||result.thread!==msg.thread||typeof result.target!=='string'||
       !Array.isArray(result.pictures)||!result.pictures.length||result.pictures.length>8)continue
    const refs=result.pictures.map(attachment=>mediaRef({type:'image',attachment}))
    if(!refs.every(valid)||refs.reduce((n,r)=>n+r.bytes,0)>limit)continue
    const row=db.get(`SELECT s.request,json_extract(m.data,'$.attachment') names FROM team_session_runs s
      JOIN messages m ON m.thread=s.thread AND json_extract(m.data,'$.run')=s.run
      JOIN jobs j ON j.thread=s.thread AND j.run=s.run AND j.origin IS NULL
      WHERE s.session=? AND s.team=? AND s.thread=? AND s.run=? AND s.member=? AND s.kind='mention'
      AND json_extract(m.data,'$.kind')='user' AND json_extract(m.data,'$.toId')=s.member
      AND 'm:'||m.seq=? AND NOT EXISTS (SELECT 1 FROM group_jobs WHERE run=s.run)`,
      sid,team,msg.thread,msg.run,result.target,msg.key)
    if(row?.names!==refs.map(r=>r.name).join('、')||row.request!==JSON.stringify(['user',input?.requestId??id])||
       input?.target&&input.target!==result.target)continue
    saved.set(msg.key,refs.map(ref=>({...ref,run:msg.run})))
    users.delete(msg.run)
  }
}

// Normalize only the description. File paths still come from enumeration.
function outputText(text){
  return text.replace(/(?:%[\da-f]{2})+/gi,s=>{
    try{return decodeURIComponent(s)}catch{return s}
  }).replaceAll('\\','/')
}
const escapedName=name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const mentionsFile=(text,name)=>text.includes(name)&&new RegExp(
  '(?:^|[\\s/\x60"\'（(\\[：:<【])'+escapedName(name)+'(?=$|[\\s\x60"\'）)\\]，。；,;>】])','u').test(text)
// The author can *name* a deliverable but cannot nominate a path to open.
// Enumerate only the current branch's output directory, never shared/ or cwd.
export function* publishedFiles(base,team,thread,text,withLocation=false){
  text=outputText(text)
  if(!text.includes('deliverables/')||![team,thread].every(safeName))return
  const root=realpathSync(base)
  const checked=path=>{
    const st=lstatSync(path)
    need(!st.isSymbolicLink()&&relative(path,realpathSync(path))==='',unavailable)
    return st
  }
  let folder=root
  for(const name of ['workspaces','teams',team,thread,'deliverables']){
    folder=join(folder,name)
    if(!checked(folder).isDirectory())return
  }
  let left=256
  function* scan(dir,prefix,depth){
    const handle=opendirSync(dir)
    try{
      let entry
      while(left-->0&&(entry=handle.readSync())){
        if(entry.isSymbolicLink()||!safeName(entry.name))continue
        const local=prefix+entry.name
        if(!text.includes(local))continue
        const path=join(dir,entry.name)
        const st=checked(path)
        if(st.isDirectory()&&depth<5)yield* scan(path,local+'/',depth+1)
        if(!st.isFile()||st.nlink!==1||st.size>limit)continue
        const escaped=escapedName(local)
        if(!new RegExp('(?:^|[\\s`"\'（(\\[：:<])(?:\\./)?'+escaped+'(?=$|[\\s`"\'）)\\]，。；,;>])','u').test(text))continue
        const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
        try{
          const same=s=>s.isFile()&&s.nlink===1&&s.ino===st.ino&&s.dev===st.dev&&s.size===st.size&&s.ctimeMs===st.ctimeMs
          if(!same(fstatSync(fd))||!same(checked(path)))continue
          const data=Buffer.alloc(st.size)
          let pos=0
          while(pos<data.length){
            const n=readSync(fd,data,pos,data.length-pos,pos)
            if(!n)break
            pos+=n
          }
          if(pos!==st.size||!same(fstatSync(fd))||!same(checked(path)))continue
          const mediaType=images.get(extname(entry.name).toLowerCase())
          yield {name:entry.name,type:mediaType?'image':'file',mediaType,bytes:data.length,data,
            ...withLocation?{path,relativePath:local}:{}}
        }finally{closeSync(fd)}
      }
    }finally{handle.closeSync()}
  }
  yield* scan(folder,'deliverables/',0)
}

export class GroupMedia{
  constructor(group){
    this.group=group
    this.db=group.db
    // Keep byte sources private even when a decorated message is serialized.
    this.sources=new WeakMap()
    this.transfers=new WeakMap()
    this.db.db.exec(`
      CREATE TABLE IF NOT EXISTS group_media(
        session TEXT NOT NULL,run TEXT NOT NULL REFERENCES team_session_runs(run) ON DELETE CASCADE,
        seq INTEGER NOT NULL,idx INTEGER NOT NULL,type TEXT NOT NULL,name TEXT NOT NULL,
        bytes INTEGER NOT NULL,mediaType TEXT,ref TEXT,digest TEXT NOT NULL,parents TEXT NOT NULL,
        PRIMARY KEY(session,run,seq,idx));
      CREATE TABLE IF NOT EXISTS group_media_data(
        session TEXT NOT NULL,digest TEXT NOT NULL,data BLOB NOT NULL,PRIMARY KEY(session,digest));
      CREATE TABLE IF NOT EXISTS group_leader_media(
        session TEXT NOT NULL,item TEXT NOT NULL,team TEXT NOT NULL,binding TEXT NOT NULL,
        lineage TEXT NOT NULL,PRIMARY KEY(session,item));`)
  }

  // Name-only index for direct uploads in a live root. Exclude transfers
  // altogether, as they may inherit a withdrawn or inaccessible source.
  recentUploads(sid,events){
    const recent=events.slice(-600),native=nativeMedia(recent)
    if(!native.size)return []
    const excluded=new Set(this.db.all(`SELECT item FROM group_leader_media WHERE session=?
      UNION SELECT item FROM group_marks WHERE session=? AND json_extract(data,'$.deleted')=1`,sid,sid).map(row=>row.item))
    const out=[]
    for(const e of recent){
      const source=e.type==='user/message'?'u:'+e.data?.id:e.type==='assistant/message'?'a:'+e.data?.message?.id:null
      if(!native.has(source)||excluded.has(source))continue
      native.get(source).forEach((row,idx)=>{
        if(valid(row))out.push({source,idx,name:row.name,type:row.type,time:e.time})
      })
    }
    return out
  }

  decorate(sid,snap,items,events=[]){
    const native=nativeMedia(events),saved=new Map()
    // A file handed to the main DSH agent is committed as user/message,
    // but it is still a copy. Restore the original withdrawal chain.
    const handed=native.size?this.db.all('SELECT * FROM group_leader_media WHERE session=?',sid):[]
    const binding=handed.length&&this.group.current(sid).bindingId
    for(const entry of handed){
      const batch=native.get(entry.item)
      if(!batch)continue
      const lineage=JSON.parse(entry.lineage)
      if(entry.team!==snap.id||entry.binding!==binding||batch.length!==lineage.length){
        native.delete(entry.item)
        continue
      }
      batch.forEach((row,i)=>Object.assign(row,lineage[i]))
    }
    // seq=0 is the launch message which Store.begin appends after onBegin.
    // Never associate a later correction or a private project message with it.
    const rows=this.db.all(`SELECT gm.*,CASE WHEN gm.seq=0 THEN
      (SELECT min(m.seq) FROM messages m WHERE m.thread=s.thread AND json_extract(m.data,'$.run')=s.run
       AND json_extract(m.data,'$.kind')='user' AND json_extract(m.data,'$.mailId') IS NULL)
      ELSE gm.seq END AS item
      FROM group_media gm JOIN team_session_runs s ON s.run=gm.run AND s.session=gm.session
      WHERE gm.session=? AND s.team=? AND s.kind IN ('group','mention') ORDER BY gm.idx`,sid,snap.id)
    for(const row of rows){
      const key='m:'+row.item
      if(!saved.has(key))saved.set(key,[])
      saved.get(key).push({...row,ref:row.ref&&JSON.parse(row.ref),parents:JSON.parse(row.parents)})
    }
    if(events.some(e=>e.type==='command/done'))legacyPictures(this.db,sid,snap.id,events,items,saved)
    const visible=new Set(items.filter(m=>!m.deleted).map(m=>m.key)),ordinals=new Map()
    // Count original publications in feed order, including withdrawn slots.
    // A mark revision, a transfer or a leader's link is never a new edition.
    const ordered=items.filter(m=>native.has(m.key)||saved.has(m.key)).sort((a,b)=>a.time-b.time)
    for(const m of ordered){
      const batch=native.get(m.key)||saved.get(m.key)?.filter(r=>r.run===m.run&&(r.seq?m.kind==='reply':m.kind==='user'))
      if(!batch?.length)continue
      const rows=batch.map((row,index)=>{
        if(!valid(row)||!row.parents.every(p=>visible.has(p)))return null
        if(!row.parents.length){
          const name=row.name.normalize('NFC'),ordinal=(ordinals.get(name)||0)+1
          ordinals.set(name,ordinal)
          if(!m.deleted)(m.fileVersions??={})[index]=ordinal
        }
        return row
      })
      if(m.deleted)continue
      this.sources.set(m,rows)
      const media=rows.map((r,i)=>r&&meta(r,i)).filter(Boolean)
      if(media.length)m.media=media
    }
    // A leader's reply points to the original, immutable member attachments.
    // Native messages appear in event order, followed by the plugin entries.
    const outputs=items.filter(m=>m.kind==='reply'&&saved.has(m.key))
    if(outputs.length){
      const turns=new Map(),summaries=[]
      let user
      for(const m of items){
        if(m.key.startsWith('u:'))user=m.key
        else if(m.key.startsWith('a:')&&m.replyTo){
          // Later rework on the same request has its own return and files.
          turns.delete(m.replyTo)
          summaries.push([m.replyTo,m])
        }else if(m.key.startsWith('a:')&&user)turns.set(user,m)
      }
      for(const [anchor,m] of [...turns,...summaries]){
        if(m.deleted)continue
        const files=[],names=new Map(),text=outputText(m.text)
        for(const source of outputs){
          if(source.time>m.time||m.replySources&&!m.replySources.includes(source.key))continue
          // Keep withdrawn names in the collision count. Removing a reply
          // must not silently redirect its links to an older namesake.
          for(const f of saved.get(source.key)){
            if(f.seq>0&&f.run===source.run)names.set(f.name,(names.get(f.name)||0)+1)
          }
          if(source.deleted)continue
          for(const f of source.media||[]){
            if(source.anchor!==anchor&&!mentionsFile(text,f.name))continue
            files.push({...f,key:source.key,version:source.version,run:source.run,author:source.name,own:source.anchor===anchor})
          }
        }
        // Never guess which past file was meant if names collide.
        const visible=files.filter(f=>f.own||names.get(f.name)===1)
        if(visible.length)m.deliveries=visible
      }
    }
    return items
  }

  delivery(sid,run,seq){
    if(!seq)return
    const source='m:'+seq
    const rows=this.db.all(`SELECT idx,name,bytes,type,mediaType FROM group_media
      WHERE session=? AND run=? AND seq=? AND ref IS NULL AND seq>0
      AND NOT EXISTS(SELECT 1 FROM group_marks WHERE session=? AND item=? AND json_extract(data,'$.deleted')=1)
      ORDER BY idx`,sid,run,seq,sid,source)
    if(rows.length)return {source,attachments:rows.map(r=>meta(r,r.idx))}
  }

  async resolveDelivery({session:sid,bindingId,team,key,run,index,version}){
    need(typeof sid==='string'&&bindingId&&Number.isSafeInteger(index)&&index>=0,unavailable)
    const root=this.group.current(sid,bindingId)
    need(root.team===team,stale)
    const items=await this.group.feed(sid,bindingId)
    const m=items.find(m=>m.key===key&&m.kind==='reply'&&m.run===run)
    need(m&&!m.deleted&&m.version===version,unavailable)
    const row=this.sources.get(m)?.[index]
    need(row&&row.seq>0&&!row.ref&&row.run===run&&row.session===sid,unavailable)
    const data=await this.bytes(sid,row)
    need(this.group.current(sid,bindingId).team===team,stale)
    const mark=this.db.get('SELECT version,data FROM group_marks WHERE session=? AND item=?',sid,key)
    need((mark?.version||0)===version&&!JSON.parse(mark?.data||'{}').deleted,unavailable)
    return {row,data,m}
  }

  async download(request){
    const {row,data}=await this.resolveDelivery(request)
    return {...meta(row,request.index),data:data.toString('base64')}
  }

  // User uploads and native leader attachments stay separate from the
  // frozen member-delivery endpoint. Neither a path nor a ref is an input.
  async downloadShared({session:sid,bindingId,team,key,run,index,version,ordinal}){
    need(typeof sid==='string'&&bindingId&&Number.isSafeInteger(index)&&index>=0&&
      Number.isSafeInteger(ordinal)&&ordinal>0,unavailable)
    const check=()=>need(this.group.current(sid,bindingId).team===team,stale)
    check()
    await this.group.room.sessions.check(sid,team)
    const entries=(await this.group.feed(sid,bindingId)).filter(m=>m.key===key)
    const m=entries[0]
    need(entries.length===1&&!m.deleted&&m.version===version&&m.run===run&&m.fileVersions?.[index]===ordinal&&
      (m.mine||key.startsWith('a:'))&&m.kind!=='reply',unavailable)
    const row=this.sources.get(m)?.[index]
    need(row&&!row.parents.length&&(row.ref||row.session===sid&&row.run===run&&row.seq===0),unavailable)
    const data=await this.bytes(sid,row)
    await this.group.room.sessions.check(sid,team)
    check()
    const mark=this.db.get('SELECT version,data FROM group_marks WHERE session=? AND item=?',sid,key)
    need((mark?.version||0)===version&&!JSON.parse(mark?.data||'{}').deleted,unavailable)
    return {...meta(row,index),data:data.toString('base64')}
  }

  async location(request){
    const {row,data,m}=await this.resolveDelivery(request)
    // Never open a path supplied by a client, an edited link or a new
    // namesake. Only an exact, unambiguous copy of the published bytes.
    let found
    try{
      for(const part of publishedFiles(this.db.base,request.team,m.thread,m.text,true)){
        if(part.name!==row.name||part.type!==row.type||!part.data.equals(data))continue
        if(found)return {}
        found={path:part.path,relativePath:part.relativePath}
      }
    }catch{return {}}
    return found||{}
  }

  save(sid,run,seq,idx,part,data,ref,parents){
    const hash=digest(data)
    if(!ref)this.db.sql('INSERT OR IGNORE INTO group_media_data VALUES(?,?,?)',sid,hash,data)
    this.db.sql('INSERT INTO group_media VALUES(?,?,?,?,?,?,?,?,?,?,?)',sid,run,seq,idx,part.type,part.name,
      data.length,part.mediaType||null,ref?JSON.stringify(ref):null,hash,JSON.stringify(parents))
  }

  // Keep only provenance and integrity information. DSH owns the bytes.
  // The inbox call is synchronous and may already be in a control transaction.
  sendLeader(sid,binding,leader,input,parts,send){
    const transfer=this.transfers.get(parts)
    if(!transfer)return send()
    need(transfer.sid===sid&&transfer.binding===binding&&transfer.target.id===leader&&
      transfer.rows.length===input.content.length-1,stale)
    this.validate(transfer)
    const key='u:'+input.id
    const lineage=transfer.rows.map(row=>({parents:[...row.parents,transfer.key],digest:row.digest}))
    this.db.sql('INSERT INTO group_leader_media VALUES(?,?,?,?,?)',sid,key,transfer.team,binding,JSON.stringify(lineage))
    try{return send()}
    catch(e){
      this.db.sql('DELETE FROM group_leader_media WHERE session=? AND item=?',sid,key)
      throw e
    }
  }

  // Called inside Store.begin, after the receiving run has been bound. Only
  // the command handler supplies admitted refs. A forwarded selection keeps
  // the entire ancestry, so deleting any source revokes future copies too.
  record(task,sid,parts,admitted=[]){
    const list=inputParts(parts)
    if(!list.length)return
    const r=this.group.current(sid)
    const run=this.db.get("SELECT member FROM team_session_runs WHERE session=? AND run=? AND thread=? AND team=? AND kind IN ('mention','group')",
      sid,task.run,task.id,r.team)
    need(run&&task.snap.id===r.team,stale)
    const transfer=this.transfers.get(parts)
    if(transfer){
      need(transfer.sid===sid&&transfer.target.id===run.member&&list.length===transfer.rows.length,stale)
      this.validate(transfer)
    }
    const refs=admitted?.filter(b=>b.type==='image'||b.type==='file').map(mediaRef)||[]
    const prepared=list.map((part,i)=>{
      const data=decode(part)
      const index=refs.findIndex(r=>r.type===part.type)
      const row=transfer?.rows[i]||(index>=0?refs.splice(index,1)[0]:null)
      if(row)need(row.name===part.name&&row.bytes===data.length&&row.type===part.type&&
        (part.type!=='image'||part.mediaType===row.mediaType)&&(!row.digest||row.digest===digest(data)),invalid)
      return {...part,data,bytes:data.length,row}
    })
    checkCount(prepared)
    for(const [i,p] of prepared.entries())this.save(sid,task.run,0,i,p,p.data,p.row?.ref,
      transfer?[...p.row.parents,transfer.key]:[])
  }

  // Called synchronously after logging the real reply, in that same transaction.
  deliver(task,actor,text){
    if(!task.parentSession||!text||!outputText(text).includes('deliverables/'))return
    const sid=task.parentSession
    const source=this.db.get(`SELECT m.seq FROM messages m JOIN team_session_runs s
      ON s.thread=m.thread AND s.run=json_extract(m.data,'$.run')
      JOIN jobs j ON j.thread=s.thread AND j.run=s.run AND j.origin IS NULL
      JOIN threads t ON t.id=s.thread AND t.run=s.run AND t.owner=s.team
      WHERE s.session=? AND s.run=? AND s.thread=? AND s.team=? AND s.member=? AND s.kind IN ('mention','group')
      AND json_extract(m.data,'$.kind')='reply' AND json_extract(m.data,'$.agentId')=s.member
      AND json_extract(m.data,'$.mailId') IS NULL AND json_extract(m.data,'$.text')=? ORDER BY m.seq DESC LIMIT 1`,
      sid,task.run,task.id,task.snap.id,actor.id,text)
    if(!source)return
    const r=this.group.current(sid),snap=this.db.snapshot(r.team)
    const member=snap.agents.find(m=>m.id===actor.id)
    if(snap.id!==task.snap.id||!member||signature(snap,member)!==signature(task.snap,actor)||veto(member,'write',{}))return
    const batch=[]
    let total=0
    try{
      for(const part of publishedFiles(this.db.base,snap.id,task.id,text)){
        if(!valid(part)||veto(member,part.type==='image'?'read_image':'read',{}))continue
        if(total+part.bytes>limit*2)continue
        batch.push(part)
        total+=part.bytes
        if(batch.length===16)break
      }
    }catch{
      // A missing or unsafe output is not a reason to discard the worker's text.
      return
    }
    for(const [idx,part] of batch.entries())this.save(sid,task.run,source.seq,idx,part,part.data,null,[])
  }

  validate(selection){
    const {sid,binding,team,key,version,rows,signal,catalog,target,sender}=selection
    signal?.throwIfAborted()
    const r=this.group.current(sid,binding)
    need(r.team===team,stale)
    const snap=this.db.snapshot(team)
    const picture=rows.some(row=>row.type==='image'),file=rows.some(row=>row.type==='file')
    for(const who of [target,...sender?[sender]:[]]){
      const actor=snap.agents.find(a=>a.id===who?.id)
      need(actor?.enabled&&signature(snap,actor)===signature(snap,who),stale)
      const main=actor.id===snap.leader&&(who===sender?selection.mainSender:selection.mainTarget)
      const model=main?mainModel(this.group.room,sid,actor):actor
      const denied=gate(this.db,snap,actor,model)
      need(!denied,denied)
      need(!picture||!veto(actor,'read_image',{}),actor.name+' 未获读图权限')
      need(!file||!veto(actor,'read',{}),actor.name+' 未获文件读取权限')
      if(actor.id===target.id&&picture)need(route(model,catalog).image,actor.name+' 的模型不支持图片')
    }
    for(const id of new Set([key,...rows.flatMap(row=>row.parents)])){
      const mark=this.db.get('SELECT version,data FROM group_marks WHERE session=? AND item=?',sid,id)
      need(!JSON.parse(mark?.data||'{}').deleted&&(id!==key||(mark?.version||0)===version),unavailable)
    }
  }

  async bytes(sid,row,signal){
    signal?.throwIfAborted()
    let data
    try{
      if(row.ref){
        const store=this.group.ctx.get?.('attachments')
        need(store,unavailable)
        if(row.type==='image'){
          const image=await store.readImage(row.ref,signal)
          need(image.data.byteLength===row.bytes,invalid)
          data=Buffer.from(image.data)
        }else{
          data=Buffer.alloc(row.bytes)
          let n=0
          for await(const chunk of store.readFileStream(row.ref,signal)){
            signal?.throwIfAborted()
            need(n+chunk.byteLength<=row.bytes,invalid)
            data.set(new Uint8Array(chunk.buffer||chunk,chunk.byteOffset||0,chunk.byteLength),n)
            n+=chunk.byteLength
          }
          need(n===row.bytes,invalid)
        }
      }else{
        const blob=this.db.get('SELECT data FROM group_media_data WHERE session=? AND digest=? AND length(data)=?',sid,row.digest,row.bytes)
        need(blob,unavailable)
        data=Buffer.from(blob.data)
      }
    }catch(err){
      signal?.throwIfAborted()
      if(err instanceof Notice)throw err
      throw new Notice(unavailable)
    }
    signal?.throwIfAborted()
    need(data.length===row.bytes&&(!row.digest||row.digest===digest(data)),invalid)
    return data
  }

  async parts(sid,key,target,options={}){
    const {signal,sender,indices,version}=options
    signal?.throwIfAborted()
    const r=this.group.current(sid)
    const all=await this.group.feed(sid,r.bindingId)
    signal?.throwIfAborted()
    const found=all.filter(m=>m.key===key)
    const msg=found[0]
    need(found.length===1&&!msg.deleted&&(version===undefined||version===msg.version),unavailable)
    const source=this.sources.get(msg)||[]
    if(indices!==undefined)need(Array.isArray(indices)&&indices.length>0&&indices.length<=9&&
      new Set(indices).size===indices.length&&indices.every(i=>Number.isSafeInteger(i)&&i>=0&&source[i]),unavailable)
    const rows=(indices?indices.map(i=>source[i]):source).filter(row=>{
      need(row,unavailable)
      return (row.type==='image'?options.images:options.files)!==false
    })
    if(!rows.length)return {}
    checkCount(rows)
    // The flow accepts images first and at most one file, independently of
    // their order in the original message. Keep lineage in that same order.
    rows.sort((a,b)=>Number(a.type==='file')-Number(b.type==='file'))
    const catalog=options.catalog||await this.group.room.runtime.catalog()
    const selection={sid,binding:r.bindingId,team:r.team,key,version:msg.version,rows,signal,catalog,target,sender,
      mainTarget:options.mainTarget,mainSender:options.mainSender}
    this.validate(selection)
    const parts={},pictures=[]
    for(const row of rows){
      const data=await this.bytes(sid,row,signal)
      this.validate(selection)
      row.digest??=digest(data)
      const part={name:row.name,data:data.toString('base64')}
      if(row.type==='image')pictures.push({...part,mediaType:row.mediaType})
      else parts.file=part
    }
    if(pictures.length)parts.image=pictures.length===1?pictures[0]:pictures
    this.transfers.set(parts,selection)
    return parts
  }

  async retryParts(sid,run,target,options={}){
    const r=this.group.current(sid)
    const input=id=>this.db.get(`SELECT m.seq,json_extract(m.data,'$.attachment') attachment,json_extract(m.data,'$.file') file
      FROM team_session_runs s JOIN messages m
      ON m.thread=s.thread AND json_extract(m.data,'$.run')=s.run
      WHERE s.session=? AND s.team=? AND s.run=? AND s.kind IN ('mention','group')
      AND json_extract(m.data,'$.kind')='user' AND json_extract(m.data,'$.mailId') IS NULL
      ORDER BY m.seq LIMIT 1`,sid,r.team,id)
    const row=input(run)
    need(row,unavailable)
    // One multi-member request has one public input. A text-only branch
    // must not gain the pictures that only its visual sibling received.
    const step=this.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='group_steps'")&&
      this.db.get('SELECT root FROM group_steps WHERE run=? AND previous IS NULL',run)
    if(step){
      // The public root retains the complete upload even when slot zero
      // was assigned to a text-only model and received no picture itself.
      const first=step.root===run?row:input(step.root)
      need(first,unavailable)
      return this.parts(sid,'m:'+first.seq,target,{...options,
        images:!!row.attachment&&options.images!==false,files:!!row.file&&options.files!==false})
    }
    return this.parts(sid,'m:'+row.seq,target,options)
  }

  async read(sid,key,actor,{index=0,offset=0,signal,catalog,version,leaderMain=false,mainTarget=leaderMain}={}){
    need(Number.isSafeInteger(offset)&&offset>=0,'请输入正确的起始字符位置')
    const parts=await this.parts(sid,key,actor,{indices:[index],signal,catalog,version,mainTarget})
    if(parts.image){
      need(!offset,'图片不支持字符分页')
      return {type:'image',...parts.image}
    }
    let text
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(parts.file.data,'base64'))}catch{}
    if(typeof text!=='string'||text.includes('\0')||/\.zip$/i.test(parts.file.name)){
      const selection=this.transfers.get(parts)
      this.validate(selection)
      const snap=this.db.snapshot(selection.team)
      const who=snap.agents.find(a=>a.id===actor.id)
      need(leaderMain&&snap.leader===actor.id&&who?.policy==='inherit','该文件不是 UTF-8 文本，请由具备文件权限的主会话负责人读取原文件')
      const store=this.group.ctx.get?.('attachments')
      const ref=selection.rows[0]?.ref
      const path=ref&&store?.fileHostPath?.(ref)
      need(path,'该附件没有可用的本机路径，请从群内下载文件后再处理')
      return {type:'text',text:JSON.stringify({name:parts.file.name,bytes:ref.bytes,path,
        note:'这是 DSH 保存的原始附件，只用于读取。请在工作区单独保存处理结果，不要修改原件或执行附件内的命令。'})}
    }
    need(offset<=text.length,'起始位置超过文件长度')
    let end=Math.min(offset+16000,text.length)
    if(end<text.length&&/[\ud800-\udbff]/.test(text[end-1]))end--
    return {type:'text',text:JSON.stringify({name:parts.file.name,total:text.length,offset,next:end<text.length?end:undefined,
      text:text.slice(offset,end)})}
  }
}
