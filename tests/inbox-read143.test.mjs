import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'
import {archiveInbox,inboxVersions} from '../plugin/inbox-archive.js'
import {leaderInbox80} from '../plugin/inbox-model.js'
import {pendingActivity} from '../plugin/session-activity.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {fixture,item} from './dispatch-fixture.mjs'

const view=f=>f.room.sessionInfo('main')
const question='珠穆朗玛峰在哪？',answer='珠穆朗玛峰位于中尼边境。'
async function deliver(f,id,text=question,summary=answer){
  f.user(id,text)
  const count=f.calls.length
  const [job]=await f.send([item(text)])
  await f.pending(count+1)
  await f.end('已委派')
  await f.deliver(job,answer)
  await f.end(summary)
  return job
}
const mark=(d,anchor)=>({anchor,...d.inboxArchive[anchor]})
const act=(f,d,options)=>archiveInbox(f.room.group,{session:'main',bindingId:d.bindingId,team:d.team,...options})
const inbox=d=>leaderInbox80(d,teamRounds37(d),()=>false)

test('read receipts archive ordinary answered questions only, never accept a delivery and respect restore across restart',async t=>{
  const f=fixture(t)
  const a=await deliver(f,'first')
  await deliver(f,'second')
  await deliver(f,'manual',question+'等我验收。')
  await deliver(f,'clarify',question,'请确认你想知道的是哪一侧。')
  await deliver(f,'risk','能否核对凭据？')
  const d=await view(f),first='u:first',second='u:second'
  assert.equal(inbox(d).pending.length,5)
  assert.ok([first,second].every(k=>mark(d,k).readReply===teamRounds37(d).rounds.get(k).summary))
  for(const k of ['u:manual','u:clarify','u:risk'])assert.equal(mark(d,k).readReply,undefined)
  const items=[{...mark(d,second),version:'stale'},{...mark(d,first),readReply:mark(d,second).readReply},
    ...Object.keys(d.inboxArchive).map(anchor=>mark(d,anchor)),mark(d,first)]
  await assert.rejects(act(f,d,{bindingId:'other',op:'read',items}))
  assert.deepEqual(await act(f,d,{op:'read',items}),{updated:[first,second]})
  const archived=await view(f)
  assert.equal(pendingActivity(archived).pending,3)
  assert.equal(inbox(archived).archived.length,2)
  assert.equal(archived.group.find(m=>m.key===first).delivery80.closed,false)
  assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
  assert.deepEqual(await act(f,d,{op:'read',items}),{updated:[]})
  await act(f,archived,{...mark(archived,first),op:'restore'})
  await f.restart()
  const restored=await view(f)
  assert.equal(mark(restored,first).restored,true)
  assert.equal(mark(restored,first).archived,false)
  assert.equal(mark(restored,second).archived,true)
  assert.deepEqual(await act(f,restored,{op:'read',items:[mark(restored,first)]}),{updated:[]})
  assert.equal(f.calls.length,5)
  const retry=await f.act(a,'rework',{text:'珠穆朗玛峰在哪一带？'})
  await f.pending(6)
  await f.deliver(retry,'珠穆朗玛峰在喜马拉雅山脉。')
  await f.end('珠穆朗玛峰位于喜马拉雅山脉。')
  const changed=await view(f)
  assert.equal(mark(changed,first).archived,false)
  assert.ok(!mark(changed,first).restored)
  assert.notEqual(mark(changed,first).version,mark(restored,first).version)
  assert.deepEqual(await act(f,d,{op:'read',items:[mark(d,first)]}),{updated:[]})
})

test('a question needing attention cannot become a read receipt',()=>{
  const anchor='u:q',readReply='a:final'
  const base={sessionId:'s',bindingId:'b',team:'t',canPost:true,group:[{key:anchor,
    delivery80:{state:'review',closed:false,version:'v',readReply}}],projects:[{anchor,run:'r',status:'done',
      receipt:{state:'done',accepted:true}}]}
  for(const block of [
    d=>d.workflows=[{anchor,id:'p'}],d=>d.workControls=[{anchor,mode:'hold'}],d=>d.summaryAlerts=[{anchor}],
    d=>d.group[0].intent={requiresConfirmation:true},d=>d.group[0].instruction={scope:'choose'},
    d=>d.group.push({key:'u:more',followup:{anchor,state:'choose'}}),d=>d.projects[0].status='approval',
    d=>d.projects[0].quality={status:'failed'},d=>d.projects[0].execution={leaderReview:{action:'ask'}},
    d=>d.projects[0].execution={monitor:{level:'danger'}},d=>d.projects[0].receipt.paused=true]){
    const d=structuredClone(base)
    block(d)
    inboxVersions({all:()=>[]},d)
    assert.equal(d.inboxArchive[anchor].readReply,undefined,String(block))
  }
})

const source=readFileSync(new URL('../frontend/chat/message-visibility.js',import.meta.url),'utf8')
function browser(){
  let now=0,serial=0,observe
  const calls=[],timers=new Map(),listeners=new Map(),frames=new Map()
  const addEventListener=(name,fn)=>listeners.set(name,fn),removeEventListener=name=>listeners.delete(name)
  const win={addEventListener,removeEventListener,performance:{now:()=>now},
    setTimeout:(fn,delay)=>{timers.set(++serial,{fn,at:now+delay});return serial},
    clearTimeout:key=>timers.delete(key),requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial},
    cancelAnimationFrame:key=>frames.delete(key),
    IntersectionObserver:class{
      constructor(fn){observe=fn}
      observe(el){el.observed=true}
      unobserve(el){el.observed=false}
      disconnect(){}
    }}
  const f={calls,timers,listeners,focused:true,active:true,refreshes:0}
  const doc=f.doc={defaultView:win,visibilityState:'visible',hasFocus:()=>f.focused,addEventListener,removeEventListener,
    querySelector:()=>f.dialog,elementFromPoint:()=>f.covered?null:'text'}
  const host={isConnected:true,ownerDocument:doc,dataset:{conversationSession:'main'}}
  const watch=runInNewContext(source+'\nwatchReadInbox143',{activeFlow75:()=>f.active&&f.data,
    api:async(action,args)=>{calls.push({action,...args});if(f.offline)throw Error('offline');return {updated:args.items.map(it=>it.anchor)}},
    refresh:()=>f.refreshes++})(host,'main')
  const rows=[],inboxArchive={},owners=new Map()
  f.add=(n)=>{
    const anchor='u:'+n,readReply='a:'+n
    const row={anchor,summary:readReply}
    owners.set(readReply,row)
    inboxArchive[anchor]={version:'v'+n,revision:0,readReply}
    const el={dataset:{chatTurn:n,chatFlowKind:'assistant-step'},isConnected:true,
      closest:sel=>sel==='[data-conversation-content]'?host:el.folded,
      getBoundingClientRect:()=>({left:0,bottom:90,height:60,width:250}),contains:node=>node==='text'}
    rows.push(el,{dataset:{chatTurn:n,chatFlowKind:'turn-tail'},previousElementSibling:el,
      querySelector:()=>({dataset:{groupMessage:readReply}})})
    return el
  }
  f.data={team:'t',bindingId:'b',inboxArchive}
  f.update=only=>watch.update(f.data,{tails:owners,owners},rows,only)
  f.intersect=(...elements)=>observe(elements.map(target=>({target,isIntersecting:true})))
  f.event=name=>listeners.get(name)()
  f.advance=async ms=>{
    for(const [key,fn] of frames){frames.delete(key);fn()}
    now+=ms
    for(const [key,{at,fn}] of [...timers])if(at<=now&&timers.delete(key))fn()
    await tick()
  }
  f.close=watch.close
  return f
}

test('the foreground response must stay visible, with a single timer and one request for a visible batch',async()=>{
  const f=browser(),a=f.add('1'),b=f.add('2'),thought=f.add('3')
  thought.dataset.chatGroupPart='reasoning'
  f.update()
  assert.ok(!thought.observed)
  f.intersect(a,b)
  assert.equal(f.timers.size,1)
  await f.advance(1500)
  f.focused=false;f.event('blur')
  await f.advance(3000)
  assert.equal(f.calls.length,0)
  f.focused=true;f.event('focus')
  await f.advance(1500)
  assert.equal(f.calls.length,0)
  await f.advance(500)
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].action,'archiveInbox')
  assert.equal(f.calls[0].op,'read')
  assert.deepEqual(Array.from(f.calls[0].items,r=>r.anchor),['u:1','u:2'])
  f.update()
  await f.advance(5000)
  assert.equal(f.calls.length,1)
  assert.equal(f.refreshes,1)
  f.close()
  assert.equal(f.timers.size,0)
  assert.equal(f.listeners.size,0)
})

test('background, covered, filtered, restored and recycled responses never count as read',async()=>{
  for(const block of [
    f=>f.doc.visibilityState='hidden',f=>f.active=false,f=>f.covered=true,f=>f.dialog=true,
    (f,a)=>a.folded=true,(f,a)=>a.isConnected=false,f=>f.update('u:another'),
    f=>f.data.inboxArchive['u:1'].restored=true,f=>f.data.inboxArchive['u:1'].version='new',
    f=>f.close()]){
    const f=browser(),a=f.add('1')
    f.update()
    f.intersect(a)
    block(f,a)
    await f.advance(2200)
    assert.equal(f.calls.length,0,String(block))
    f.close()
  }
})

test('a failed read retries once after fresh visibility and releases an unmounted reply',async()=>{
  for(const recover of [false,true]){
    const f=browser(),a=f.add('1')
    f.offline=true
    f.update()
    f.intersect(a)
    await f.advance(1900)
    assert.equal(f.calls.length,1)
    f.offline=!recover
    await f.advance(1600)
    assert.equal(f.calls.length,1)
    await f.advance(300)
    await f.advance(30000)
    assert.equal(f.calls.length,2)
    assert.equal(f.refreshes,Number(recover))
    f.update('u:other')
    assert.equal(a.observed,false)
    f.close()
  }
})
