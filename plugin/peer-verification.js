import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {fileVeto,veto} from './policy.js'
import {readStamp} from './read-proof.js'
import {checkedOutputs} from './write-proof.js'

const digest=value=>createHash('sha256').update(value).digest('hex')
const maxFiles=16
const testFile=/^(?:[\w.-]+\.(?:test|spec)\.[cm]?js|test_[\w.-]+\.py|[\w.-]+_test\.py)$/
const direct=/^deliverables\/[\w][\w.-]*\.(?:[cm]?js|py)$/
const permitted=(actor,tools)=>tools.every(name=>!veto(actor,name,{}))
const simple=args=>Object.keys(args).every(k=>['command','timeout','description'].includes(k))

// An ordinary test success says nothing about which other member's build
// it verified. Bind only explicit file operands to the executing branch.
// Never persist shell text, paths or copies of the test inputs here.
function snapshot(root,paths,run,record){
  const stamps=paths.map(path=>readStamp(root,{path},fileVeto))
  if(!stamps.every(Boolean))return
  stamps.sort()
  record?.(stamps)
  return digest(JSON.stringify([run,stamps]))
}
export function beginVerification(exec,link,cwd){
  try{
    const cmd=exec.arguments.command
    const match=/^(node --test|pytest|python3? -m (?:pytest|unittest)) (.+)$/.exec(cmd.trim())
    if(!match||!simple(exec.arguments))return
    const paths=match[2].split(' ').map(s=>s.replace(/^\.\//,''))
    if(paths.length>maxFiles||new Set(paths).size!==paths.length||
      !paths.every(path=>direct.test(path)&&path.endsWith('.py')===(match[1]!=='node --test'))||
      !paths.some(path=>testFile.test(path.slice('deliverables/'.length))))return
    const inspect=(current,record)=>{
      if(current.agent!==link.agent||current.root!==link.root||current.run!==link.run||
        current.project?.bindingId!==link.project.bindingId||!simple(exec.arguments)||exec.arguments.command!==cmd||
        exec.host||exec.parent?.host||exec.signal?.aborted||
        !permitted(current.who,['read',exec.name])||!permitted(current.a,['read',exec.name])||
        fileVeto(link.root,cwd(exec.agent.session),{}))return
      return snapshot(link.root,paths,link.run,record)
    }
    const stamp=inspect(link)
    if(stamp)return (current,record)=>{
      try{if(inspect(current,record)===stamp)return stamp}catch{/* Leave unverified. */}
    }
  }catch{/* Evidence collection must not affect the tool call. */}
}

// The caller already checked the public reply, thread and accepted delivery.
// Also require the live binding and the original, approved side branches.
function valid(db,data,p){
  return db.get(`SELECT 1 FROM group_dispatches d JOIN group_leader_reviews r ON r.run=d.run AND r.message=d.message
    JOIN team_session_runs s ON s.run=d.run AND s.session=d.session
    JOIN threads t ON t.id=s.thread AND t.run=s.run AND t.owner=s.team
    WHERE d.run=? AND d.session=? AND d.binding=? AND d.anchor=? AND s.team=? AND s.member=? AND s.thread=?
    AND d.state='done' AND t.status='done' AND r.action='accept' AND r.nextRun IS NULL
    AND NOT EXISTS(SELECT 1 FROM workspace_tool_events e WHERE e.run=d.run AND NOT EXISTS(
      SELECT 1 FROM group_deliveries g JOIN links l ON l.session=g.branch AND l.thread=s.thread AND l.agent=s.member
      WHERE g.run=e.run AND g.request=e.request AND g.accepted<=e.started))`,
  p.run,data.sessionId,data.bindingId,p.anchor,data.team,p.member,p.thread)
}

function publications(db,sid,p,reply){
  return db.all(`SELECT name,bytes,idx,digest FROM group_media WHERE session=? AND run=? AND seq=?
    AND type='file' AND ref IS NULL AND parents='[]'`,sid,p.run,p.receipt.replySeq)
    .filter(f=>direct.test('deliverables/'+f.name)&&reply.fileVersions?.[f.idx]>0)
}

// Require a full explicit read of the exact attachment before copying it.
// Automatic excerpts, same-named uploads and another question's citations
// cannot substitute for the original tool invocation.
function readByPeer(db,sid,peer,reply,ops,files,{scope,allowed}){
  if(files.some(f=>!allowed(reply.key,f.idx,reply.version)))return false
  const reads=db.all(`SELECT p.entry FROM project_references p JOIN workspace_tool_events e
    ON e.run=p.run AND e.agent=p.actor AND json_extract(p.entry,'$.readAt') BETWEEN e.started AND e.ended
    WHERE p.scope=? AND p.run=? AND p.anchor=? AND p.actor=? AND p.read=1 AND e.name='group_read_attachment'
    AND e.state='done' AND e.id<? AND e.ended<=? AND e.started>=?`,
    scope,peer.run,peer.anchor,peer.member,ops.firstWrite,ops.firstWriteAt,reply.time).map(r=>JSON.parse(r.entry))
  return files.every(f=>{
    if(!f.bytes||f.bytes>64000)return false
    const bytes=db.get('SELECT data FROM group_media_data WHERE session=? AND digest=?',sid,f.digest)?.data
    if(!bytes||bytes.length!==f.bytes||digest(bytes)!==f.digest)return false
    const bodyId=digest(JSON.stringify(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
    return reads.some(r=>r.kind==='delivery'&&r.key===reply.key&&r.index===f.idx&&r.name===f.name&&
      r.stamp===reply.version&&r.bodyId===bodyId&&!r.offset&&!r.partial)
  })
}

export function peerVerified(db,data,writer,peer,byRun,operations,references){
  const a=operations.get(writer.run),b=operations.get(peer.run)
  if(writer.anchor!==peer.anchor||writer.member===peer.member||writer.thread===peer.thread||
    writer.execution?.leaderReview?.action!=='accept'||peer.execution?.leaderReview?.action!=='accept'||
    !a?.changes||a.unknown||!b?.changes||b.unknown||!(a.lastWrite<b.firstWrite&&a.written<=b.firstWriteAt&&
      b.lastWrite<b.lastTest&&b.written<=b.tested))return false
  try{
    const tests=db.all(`SELECT e.name,e.id,e.started,e.ended,i.stamp,s.inputs FROM workspace_tool_events e
      JOIN workspace_delivery_operations o ON o.event=e.id AND o.kind='test'
      LEFT JOIN workspace_test_inputs i ON i.event=e.id
      LEFT JOIN workspace_test_scopes s ON s.event=e.id
      WHERE e.run=? AND e.agent=? AND e.state='done' AND e.id>? ORDER BY e.id LIMIT ?`,
      peer.run,peer.member,b.lastWrite,maxFiles+1)
    const test=tests.at(-1)
    const original=byRun.get(writer.run).reply,report=byRun.get(peer.run).reply
    if(!test||test.id!==b.lastTest||tests.length>maxFiles||
      tests.some(t=>!t.stamp||t.started<b.written||t.ended>report.time)||original.edited||report.edited||!(a.written<=original.time&&original.time<=b.firstWriteAt&&test.ended<=report.time)||
      !valid(db,data,writer)||!valid(db,data,peer))return false
    const team=db.snapshot(data.team)
    const member=p=>team.agents.find(m=>m.id===p.member)
    if(!permitted(member(writer),['read','write'])||!permitted(member(peer),['read','write','group_read_attachment',...new Set(tests.map(t=>t.name))]))return false
    const source=publications(db,data.sessionId,writer,original)
    if(!source.length||!readByPeer(db,data.sessionId,peer,original,b,source,references()))return false
    // The verifier may supply an independent test harness. It too must be
    // published, named on the command line and unchanged since the test.
    const files=[...source,...publications(db,data.sessionId,peer,report).filter(f=>testFile.test(f.name)&&
      !source.some(s=>s.name===f.name))]
    if(files.length>maxFiles||new Set(files.map(f=>f.name)).size!==files.length)return false
    const root=p=>join(db.base,'workspaces','teams',data.team,p.thread)
    const paths=files=>files.map(f=>'deliverables/'+f.name)
    const matches=(p,all)=>{
      const copies=checkedOutputs(db,p.run,root(p),paths(all).map((path,i)=>({path,size:all[i].bytes})),fileVeto)
      return copies?.length===all.length&&copies.every((c,i)=>digest(c.data)===all[i].digest)
    }
    if(!matches(writer,source)||!matches(peer,files))return false
    // A frontend and a backend may have separate test runners. Validate
    // every operand against a published, unchanged file and its own receipt.
    // No new authority can be inferred from a suite name or a package script.
    let current
    const all=snapshot(root(peer),paths(files),peer.run,stamps=>{current=new Set(stamps)})
    if(!all)return false
    if(tests.length===1)return test.stamp===all
    const covered=new Set()
    for(const t of tests){
      const parts=JSON.parse(t.inputs)
      if(!Array.isArray(parts)||!parts.length||parts.length>maxFiles||
        digest(JSON.stringify([peer.run,parts]))!==t.stamp||!parts.every(v=>current.has(v)))return false
      for(const stamp of parts)covered.add(stamp)
    }
    return covered.size===files.length
  }catch{return false}
}
