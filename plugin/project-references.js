import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs'
import {join,relative,resolve} from 'node:path'
import {need,field} from './store.js'
import {gate,veto} from './policy.js'
import {fingerprint,homeKey} from './workspace-knowledge.js'
import {filePathId,resourcesFor} from './workspace-resources.js'
import {bindingInfo,locations,repository} from './browser-locations.js'
import {contextStats} from './project-optimization.js'
import {safeForRecall} from './group-memory.js'
import {projectPath,projectLayer} from './project-locator.js'
import {graphResult,versionLabel} from './project-graph.js'
import {checkedProjectText,projectFileKind,regular,version} from './project-index-files.js'

const stale='项目资料或会话已变化，请刷新后重试'
const clip=(value,n)=>String(value||'').slice(0,n).replace(/[\uD800-\uDBFF]$/,'')
export const referenceScope=r=>fingerprint([homeKey(r),r.bindingId,r.team,r.session])
const scope=referenceScope
const empty={repos:[],include:[],exclude:[]}
export function initReferences(db){
  db.db.exec(`CREATE TABLE IF NOT EXISTS project_references(
    id TEXT PRIMARY KEY,scope TEXT NOT NULL,run TEXT NOT NULL,anchor TEXT NOT NULL,
    actor TEXT NOT NULL,at INTEGER NOT NULL,read INTEGER NOT NULL,entry TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS project_references_task ON project_references(scope,run,anchor,at);
    CREATE TABLE IF NOT EXISTS project_reference_edges(
      src TEXT REFERENCES project_references(id) ON DELETE CASCADE,
      dst TEXT REFERENCES project_references(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,evidence TEXT NOT NULL,confidence TEXT NOT NULL,
      PRIMARY KEY(src,dst)) WITHOUT ROWID;`)
}
export function sourceRepos(room,r,selection){
  const current=bindingInfo(room,r),repos=[]
  if(current?.path)repos.push({name:'当前代码仓',path:current.path,id:locations(room,r).repo,role:'current'})
  for(const item of selection.repos){
    if(!item.path)continue
    // Removed locations and changed links invalidate a saved selection.
    try{if(relative(repository(room,r,item.id),item.path))continue}catch{continue}
    const shared=repos.find(p=>!relative(p.path,item.path))
    if(shared){shared.alias=item.id;shared.role=item.role;continue}
    repos.push(item)
  }
  // A test folder may sit inside the main repository. Resolve a selection
  // against its own configured root to enforce it through either route.
  const rules=sourceRules(selection)
  return repos.map(p=>({...p,rules}))
}
export function sourceRules(selection){
  const rules=new Map()
  for(const entry of selection.include)if(entry.pathId)rules.set(entry.pathId,entry.version)
  for(const entry of selection.exclude)if(entry.pathId)rules.set(entry.pathId,false)
  return rules
}
function match(entry,kind,key,index){
  if(entry.kind!==kind)return false
  if(kind==='knowledge')return entry.id===key
  if(kind==='delivery')return entry.key===key&&entry.index===index
  return (entry.repo===key.id||key.alias&&entry.repo===key.alias)&&entry.name===index
}
export function allowedSource(selection,kind,key,index,stamp){
  if(kind==='file'&&key.rules){
    if(!key.rules.size)return true
    const rule=key.rules.get(filePathId(key.path,index))
    return rule===undefined||rule===stamp
  }
  if(selection.exclude.some(entry=>match(entry,kind,key,index)))return false
  const pinned=selection.include.find(entry=>match(entry,kind,key,index))
  return !pinned||pinned.version===stamp
}

// A synchronous context callback cannot await an index build. Only read
// small, already-located text files from a fully authorized active session.
// Verify the path and descriptor on both sides of the read.
export function sourceFile(root,name,excerpt=false,allowed,ranker,prepareAnalysis){
  if(!projectPath(name)||!projectFileKind(name))return
  const path=join(root,name)
  let fd
  try{
    const inspect=()=>{
      const st=lstatSync(path,{bigint:true})
      if(regular(st)&&!relative(realpathSync.native(path),path)&&resolve(root)===realpathSync.native(root))return st
    }
    const st=inspect()
    if(!st)return
    const stamp=version(st)
    if(allowed&&!allowed(stamp))return
    const analyze=prepareAnalysis?.(stamp)
    if(!excerpt&&!analyze||st.size>65536n||!st.size)return {stamp}
    fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
    const unchanged=()=>version(fstatSync(fd,{bigint:true}))===stamp&&version(inspect())===stamp
    if(!unchanged())return
    const buffer=Buffer.alloc(Number(st.size))
    if(readSync(fd,buffer,0,buffer.length,0)!==buffer.length||!unchanged())return
    try{
      const text=checkedProjectText(new TextDecoder('utf-8',{fatal:true}).decode(buffer))
      analyze?.(text)
      if(excerpt&&safeForRecall(text))return ranker?{stamp,text:ranker.passage(text,550),bodyId:fingerprint(text)}:{stamp,text:clip(text,550)}
    }catch{/* Sensitive or binary files remain name-only hints. */}
    return {stamp}
  }catch{return}
  finally{if(fd!==undefined)closeSync(fd)}
}
export function sourceEntry(repo,name,stamp){
  const type=projectFileKind(name)
  const kind=type==='test'||repo.role==='test'?'test':type==='doc'?'document':'code'
  const layer=kind==='code'&&repo.role==='frontend'&&type==='code'?'frontend':undefined
  return {kind,name,repo:repo.id,root:fingerprint(repo.path),source:safeForRecall(repo.name)?repo.name:'项目仓库',stamp,layer}
}
const layerOf=entry=>entry.layer||(entry.kind==='code'?projectLayer(entry):entry.kind==='document'?'doc':entry.kind)
// This marker is returned only by an explicit lookup. It carries neither
// the location nor a permission to open the source. IDs include the actor,
// binding, run, original request and revision, including attachment index.
export const citation=id=>id&&'【资料#'+id.slice(0,16)+'】'
// A last page, an automatic excerpt or repeated overlapping reads cannot
// prove a complete read. Merge only explicit ranges of this exact version.
function coverage(before,{offset=0,total,partial},length){
  if(before?.complete||!partial&&!offset)return {complete:true}
  if(!Number.isSafeInteger(total)||total<=0||offset<0||offset+length>total)return {}
  const ranges=[]
  for(const [start,end] of [...(before?.ranges||[]),[offset,offset+length]].sort((a,b)=>a[0]-b[0])){
    const last=ranges.at(-1)
    if(last&&last[1]>=start)last[1]=Math.max(end,last[1])
    else ranges.push([start,end])
  }
  return ranges[0][0]===0&&ranges[0][1]===total?{complete:true,ranges:undefined}:{ranges:ranges.slice(0,512)}
}
export function traceSources(group,r,actor,{run='',anchor='',automatic=false,reuse=false,topic}={}){
  const selection=resourcesFor(group.room,r)||empty
  const nodes=new Map(),repeated=new Set(),tracked=new Set()
  const omitted=automatic&&run&&group.workflow?.materials?.omitted?.(r,anchor,run)
  const allowed=(...args)=>!(omitted&&omitted(...args))&&allowedSource(selection,...args)
  const selected=(...args)=>selection.include.some(row=>match(row,...args))
  const record=(entry,text,reason,{row,required,bodyId,offset,partial,total,image}={})=>{
    if(!entry.name||!safeForRecall(entry.name))return
    const home=scope(r)
    // Repeated prompt composition and subsequent tool reads coalesce for
    // the same source version. A different revision gets a separate row.
    const id=fingerprint([home,run,anchor,actor.id,entry.kind,entry.key,entry.index,entry.root,entry.name,entry.stamp])
    nodes.set(id,{id,name:entry.name,repo:entry.repo,layer:layerOf(entry),version:versionLabel(entry.stamp)})
    if(!anchor)return id
    const prior=group.db.get('SELECT entry FROM project_references WHERE id=?',id)
    const before=prior&&JSON.parse(prior.entry)
    const content=typeof text==='string'&&(text.length>0||image===true)
    if(!content&&prior)return id
    const read=content&&!automatic
    const window=content&&automatic?fingerprint([selection.version,actor.revision,topic,text]):undefined
    if(window&&before?.window===window){
      if(row&&!required&&reuse)repeated.add(row)
      return id
    }
    let excerpt=''
    if(content&&safeForRecall(text)){
      try{excerpt=clip(checkedProjectText(text),1000)}catch{/* Keep metadata only. */}
    }
    const now=Date.now()
    if(read&&run&&entry.root&&!tracked.has(entry.root)){
      group.baseline?.observe(r,run,entry.root)
      tracked.add(entry.root)
    }
    const range=read&&fingerprint([offset,partial,text])
    // Before proof fields existed, the old read bit covered both an
    // automatic excerpt and a tool result. Never promote it to a tool read.
    const covered=read&&coverage(before,{offset,total,partial},text.length)
    const value=JSON.stringify({...before,...entry,reason:reason||before?.reason,
      excerpt:before?.readAt&&!read?before.excerpt:excerpt,
      ...bodyId&&{bodyId},...window&&{window},...read&&{readAt:before?.readAt||now,
        range,repeats:(before?.repeats||0)+Number(before?.range===range),
        offset,chars:text.length,partial:!!partial,...covered,
        ...covered.complete&&!before?.complete&&{completeAt:now}}})
    group.db.sql(`INSERT INTO project_references VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET read=excluded.read,entry=excluded.entry,at=excluded.at`,
      id,home,run,anchor,actor.id,now,Number(read||!!before?.readAt),value)
    return id
  }
  function connect(edges){
    if(!anchor)return
    // IDs include task, actor, source identity and version. Only connect
    // sources authorized and observed together in this invocation.
    for(const {from,to,kind,evidence,confidence} of edges){
      if(!nodes.has(from)||!nodes.has(to))continue
      group.db.sql("INSERT INTO project_reference_edges VALUES(?,?,?,?,?) ON CONFLICT(src,dst) DO UPDATE SET kind=excluded.kind,evidence=excluded.evidence,confidence=excluded.confidence WHERE excluded.kind!='topic'",
        from,to,kind,evidence,confidence)
    }
  }
  return {selection,allowed,selected,record,nodes,connect,repeated,citation,
    knowledge(row,text,reason,options){
      return record({kind:'knowledge',key:row.id,name:row.title,stamp:row.version,
        source:row.public?'公共知识':row.scope==='member'?'成员经验':row.scope==='group'?'会话知识':'工作区知识'},text,reason,
        {...options,...row.category==='uploads'&&options?.total==null?{partial:true}:row.text&&row.category!=='uploads'&&{bodyId:fingerprint(row.text)}})
    },
    delivery(key,index,name,stamp,text,reason,options){
      // The message revision alone (often 0) is not a file revision. Pin the
      // original immutable publication, never a forwarded copy or a local path.
      const file=(text||options?.image)&&/^m:\d+$/.test(key)&&group.db.get(
        "SELECT digest FROM group_media WHERE session=? AND seq=? AND seq>0 AND idx=? AND name=? AND ref IS NULL AND parents='[]'",
        r.session,Number(key.slice(2)),index,name)
      const session=key.startsWith('u:')&&(group.ctx?.agents?.get?.(r.session)?.session||group.ctx?.sessions?.get?.(r.session))
      const message=session?.snapshotEvents?.().find(e=>e.type==='user/message'&&e.data?.source?.kind==='user'&&'u:'+e.data.id===key)?.data
      const ref=message?.content?.filter(b=>b.type==='file'||b.type==='image')[index]?.attachment
      return record({kind:'delivery',key,index,name,stamp,...file&&{fileDigest:file.digest},...options?.image&&{image:true},
        ...ref&&{attachmentId:fingerprint(ref)},
        source:'交付中心 · '+key},text,reason,options)
    }}
}

function evidence({entry,read}){
  const explicit=!!read&&!!entry.readAt
  return {provided:!!entry.window,read:explicit,...read&&!explicit?{legacy:true}:{},
    ...explicit&&{chars:entry.chars,offset:entry.offset,partial:entry.partial,repeats:entry.repeats||0}}
}

// Look only at the final public reply from this actor and task. A cited
// passage is not a verification of the conclusion, or proof of a full read.
export function publishedReply(row,feed,finals,db){
  const message=feed.findLast(m=>m.agent===row.actor&&!m.mine&&
    (row.run?m.run===row.run&&m.kind==='reply':m.originKey===row.anchor&&finals.has(m.key)))
  if(!message||message.deleted||message.edited||!Number.isFinite(message.time)||message.time<row.entry.readAt)return false
  if(row.run&&!db.get(`SELECT 1 FROM threads t WHERE t.run=? AND t.id=? AND t.status='done'
    AND EXISTS(SELECT 1 FROM group_deliveries d WHERE d.run=t.run AND d.accepted IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM group_replacements x WHERE x.previousRun=t.run)`,row.run,message.thread))return false
  return message
}

export function* replyLines(text){
  let fence=''
  for(const line of text.split(/\r?\n/)){
    const marker=/^\s*(\x60{3,}|~{3,})/u.exec(line)?.[1]
    if(marker){
      if(!fence)fence=marker
      else if(marker.startsWith(fence)&&line.trim()===marker)fence=''
    }else if(!fence&&!/^(?: {4}|\t|\s*>)/.test(line))yield line
  }
}

function citedIn(row,feed,finals,db){
  const message=publishedReply(row,feed,finals,db)
  if(!message)return false
  const tag=citation(row.id)
  for(const line of replyLines(message.text))if(line.includes(tag))return true
  return false
}

// Compare only verified full-body digests. Equal filenames, differing
// excerpts or different versions of one source cannot prove a conflict.
function annotateConflicts(items,rows){
  const sets=new Map()
  for(const [i,item] of items.entries()){
    const {bodyId}=rows[i].entry
    if(item.status!=='current'||!bodyId)continue
    const key=JSON.stringify([rows[i].actor,rows[i].run,rows[i].anchor,item.kind,item.name])
    if(!sets.has(key))sets.set(key,[])
    sets.get(key).push({item,bodyId})
  }
  for(const group of sets.values())if(new Set(group.map(v=>v.bodyId)).size>1)
    for(const {item} of group)item.conflict='同名资料的正文不同，请核对来源和版本。'
}

function state(group,r,actor,selection,entry,repos,attachments,observe){
  if(veto(actor,'group_history',{}))return 'unavailable'
  const {kind,name,key,index,stamp}=entry
  let current
  if(kind==='knowledge'){
    if(veto(actor,'group_knowledge',{}))return 'unavailable'
    current=group.memory.reference(r,actor.id,key)?.version
    if(!allowedSource(selection,kind,key,undefined,stamp))return 'unavailable'
  }else if(kind==='delivery'){
    if(veto(actor,'group_read_attachment',{})||veto(actor,entry.image?'read_image':'read',{})||!allowedSource(selection,kind,key,index,stamp))return 'unavailable'
    const item=attachments.find(m=>m.key===key&&!m.deleted&&m.media?.some(f=>f.index===index&&f.name===name))
    if(entry.attachmentId){
      const ref=item&&group.media.sources.get(item)?.[index]?.ref
      if(!ref||fingerprint(ref)!==entry.attachmentId)return 'unavailable'
    }
    if(entry.fileDigest){
      const media=item&&group.media.sources.get(item)?.[index]
      if(media?.digest!==entry.fileDigest||media.ref||media.run!==item.run||
         group.db.get('SELECT 1 FROM group_replacements WHERE previousRun=?',item.run))return 'unavailable'
    }
    current=item?.version
  }else{
    if(veto(actor,'group_project',{})||veto(actor,'read',{}))return 'unavailable'
    const repo=repos.find(p=>p.id===entry.repo&&fingerprint(p.path)===entry.root)
    if(!repo||!allowedSource(selection,'file',repo,name,stamp))return 'unavailable'
    current=sourceFile(repo.path,name)?.stamp
  }
  observe?.(current)
  return current==null?'unavailable':current===stamp?'current':'changed'
}

export async function projectReferences(room,p){
  const sid=field(p.session??p.sid,128),binding=field(p.bindingId,128)
  const run=field(p.run||'',160,true),anchor=field(p.anchor||'',220,true),id=field(p.id||'',64,true)
  need(run||anchor,'请选择一个任务或问题')
  const group=room.group,check=()=>{
    const r=group.current(sid,binding)
    need(r.team===p.team,stale)
    return r
  }
  const before=check()
  await room.sessions.check(sid,p.team)
  const rows=room.db.all(`SELECT id,actor,anchor,run,entry,read,at FROM project_references WHERE scope=? AND run=?
    AND (?='' OR anchor=?) AND (?='' OR id=?) ORDER BY read DESC,at DESC,rowid LIMIT 100`,scope(before),run,anchor,anchor,id,id)
    .map(row=>({...row,entry:JSON.parse(row.entry)}))
  const assignment=!id&&run&&group.workflow.materials.assignment(before,run,anchor)
  const deliveries=rows.some(row=>row.entry.kind==='delivery')
  const explicit=rows.some(row=>row.entry.readAt)
  const events=deliveries||explicit?await group.events(sid):[]
  const r=check()
  need(scope(before)===scope(r),stale)
  const selection=resourcesFor(room,r),repos=sourceRepos(room,r,selection),snap=room.db.snapshot(r.team)
  const attachments=deliveries||explicit?group.timeline(sid,snap,events,deliveries||assignment?undefined:run?[run]:[]):[]
  const finals=new Set()
  let last
  for(const e of events){
    if(e.type==='turn/start'||e.type==='user/message'&&e.data.source?.kind==='user')last=undefined
    else if(e.type==='assistant/message'&&!e.data.interrupted&&!e.data.message?.content?.some(b=>b.type==='tool-call'))
      last='a:'+e.data.message?.id
    else if(e.type==='turn/end'){
      if(last&&e.data?.reason?.kind==='completed')finals.add(last)
      last=undefined
    }
  }
  let detail
  const items=rows.map(row=>{
    const actor=snap.agents.find(a=>a.id===row.actor)
    const entry=row.entry
    const status=!actor?.enabled||gate(room.db,snap,actor)||!group.workflow.replay.unchanged(sid,row.anchor)?
      'unavailable':state(group,r,actor,selection,entry,repos,attachments)
    const visible=status!=='unavailable'
    const ordinal=entry.kind==='delivery'&&attachments.find(m=>m.key===entry.key)?.fileVersions?.[entry.index]
    const version=ordinal?'第 '+ordinal+' 版':versionLabel(entry.stamp)
    const proof=evidence(row)
    const item={id:row.id,kind:entry.kind,...visible?proof:{read:false,provided:false},
      cited:status==='current'&&proof.read&&citedIn(row,attachments,finals,room.db),preview:status==='current'&&!!entry.excerpt,
      actor:actor?.name||'原成员',run:row.run,anchor:row.anchor,
      name:visible?entry.name:'资料已不可用',source:visible?entry.source:'',status,at:row.at,
      version:visible?version:'',reason:visible?entry.reason||'手动检索':''}
    if(id===row.id)detail={...item,text:item.preview?entry.excerpt:''}
    return item
  })
  need(!id||detail,stale)
  if(!id)annotateConflicts(items,rows)
  // A detail lookup can hide a withdrawn sibling. Only report totals on a
  // complete, still-current task list, never on an individual excerpt.
  const optimization=!id&&items.length>0&&items.length<100&&items.every(x=>x.status==='current'&&x.anchor===items[0].anchor)&&
    contextStats(room.db,r,items[0].anchor,run)
  let graph
  if(!id){
    const nodes=items.flatMap((item,i)=>{
      if(item.status!=='current')return []
      const entry=rows[i].entry
      return [{id:item.id,name:item.name,version:item.version,layer:layerOf(entry),repo:entry.repo}]
    })
    // Never expose an edge or its evidence after either endpoint has
    // changed, been excluded, withdrawn, or lost the original grant.
    const ids=JSON.stringify(nodes.map(n=>n.id))
    const edges=room.db.all('SELECT src AS "from",dst AS "to",kind,evidence,confidence FROM project_reference_edges WHERE src IN (SELECT value FROM json_each(?)) AND dst IN (SELECT value FROM json_each(?))',ids,ids)
    graph=graphResult(nodes,edges,true)
  }
  const required=assignment&&group.workflow.materials.reviewAssignment(r,assignment,attachments)
  return {items,...required?.length&&{required},...detail&&{detail},...optimization&&{optimization},...graph&&{graph}}
}

// Revalidate on explicit review and dependency transitions, never on UI polls.
// No body, path from withdrawn resources or caller-supplied run is returned.
export function stageReferences(group,r,runs,anchors,attachments,assignments,dependencyAnchor){
  const db=group.db
  const gateCheck=dependencyAnchor!=null
  // The display limit must not hide an older tool read behind recent snippets.
  const filter=gateCheck?"AND read=1 AND json_extract(entry,'$.readAt')>0 ORDER BY json_extract(entry,'$.readAt') DESC,rowid DESC":
    (assignments?"AND ((read=1 AND json_extract(entry,'$.readAt')>0) OR json_extract(entry,'$.window') IS NOT NULL)":'')+
    ' ORDER BY at DESC,rowid DESC LIMIT 201'
  const rows=db.all(`SELECT id,actor,entry,read,run,anchor FROM project_references WHERE scope=? AND
    (run IN (SELECT value FROM json_each(?)) OR (run='' AND anchor IN (SELECT value FROM json_each(?))))
    ${filter}`,scope(r),JSON.stringify(runs),JSON.stringify(anchors))
  if(!rows.length)return {items:[],edges:[],stamp:'',partial:false}
  const selection=resourcesFor(group.room,r)||empty,repos=sourceRepos(group.room,r,selection)
  const snap=db.snapshot(r.team),agents=snap.agents
  const versions=[],live=new Map(),items=[],sources=new Map(),verified=new Map()
  for(const row of gateCheck?rows:rows.slice(0,200)){
    const task=assignments?.get(row.run)
    if(assignments&&task?.member!==row.actor||gateCheck&&row.anchor!==dependencyAnchor)continue
    const entry=JSON.parse(row.entry),actor=agents.find(a=>a.id===row.actor)
    if(entry.kind==='delivery'&&!attachments){
      const session=group.ctx.agents?.get?.(r.session)?.session||group.ctx.sessions?.get?.(r.session)
      attachments=group.timeline(r.session,snap,session?.snapshotEvents?.()||[])
    }
    let current
    let status=!actor?.enabled||gate(db,snap,actor)||!group.workflow.replay.unchanged(r.session,row.anchor)?'unavailable':
      state(group,r,actor,selection,entry,repos,attachments,value=>{current=value})
    const origin=entry.kind==='delivery'&&status!=='unavailable'&&attachments.find(m=>m.key===entry.key&&!m.deleted)
    if(origin&&entry.fileDigest){
      const media=group.media.sources.get(origin)?.[entry.index]
      const digest=entry.fileDigest
      if(media?.digest!==digest||media.ref||media.run!==origin.run)status='unavailable'
      else{
        if(!verified.has(digest)){
          const data=db.get('SELECT data FROM group_media_data WHERE session=? AND digest=? AND length(data)=?',r.session,digest,media.bytes)?.data
          verified.set(digest,!!data&&createHash('sha256').update(data).digest('hex')===digest)
        }
        if(!verified.get(digest))status='unavailable'
      }
    }
    const visible=status!=='unavailable'
    const proof=evidence({...row,entry})
    const item={id:row.id,status,...visible?proof:{provided:false,read:false},run:row.run,kind:entry.kind,
      name:visible?entry.name:'资料已不可用',version:visible?versionLabel(entry.stamp):'',
      current:visible?versionLabel(current):'',source:visible?entry.source:''}
    if(origin&&entry.fileDigest&&status==='current')item.version=item.current=entry.fileDigest.slice(0,10)
    if(task){
      item.node=task.node
      item.dependency=proof.read
      if(visible||gateCheck){
        // Never merge namesakes from different repositories, messages or
        // attachment slots. Keep paths, raw stamps and private IDs server-side.
        const key=entry.kind==='knowledge'?['knowledge',entry.key]:entry.kind==='delivery'?
          ['delivery',entry.key,entry.index]:['file',entry.repo,entry.root,entry.name]
        const identity=JSON.stringify(key)
        if(!sources.has(identity))sources.set(identity,row.id)
        item.material=gateCheck?fingerprint(key):sources.get(identity)
        if(gateCheck)item.proof=fingerprint([row.id,status,current,entry.fileDigest])
        if(origin){
          const ordinal=origin?.fileVersions?.[entry.index]
          if(Number.isSafeInteger(ordinal)&&ordinal>0){
            item.ordinal=ordinal
            if(origin.kind==='reply'&&entry.fileDigest)item.producer=assignments.get(origin.run)?.node
          }
        }
      }
    }
    items.push(item)
    if(status==='current')live.set(row.id,item)
    versions.push([row.id,status,current,proof.read,proof.provided,...entry.fileDigest?[entry.fileDigest]:[]])
  }
  if(assignments)return {items,partial:!gateCheck&&rows.length>200}
  const ids=JSON.stringify([...live.keys()])
  const edges=db.all(`SELECT src,dst,kind,confidence FROM project_reference_edges
    WHERE src IN (SELECT value FROM json_each(?)) AND dst IN (SELECT value FROM json_each(?))
    AND kind!='topic' ORDER BY src,dst LIMIT 40`,ids,ids).map(e=>({
      from:live.get(e.src).name,to:live.get(e.dst).name,kind:e.kind,confidence:e.confidence}))
  return {items,edges,stamp:fingerprint(versions),partial:rows.length>200}
}
