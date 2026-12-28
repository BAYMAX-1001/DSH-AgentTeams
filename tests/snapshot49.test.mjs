import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runInNewContext} from 'node:vm'
import {Store} from '../plugin/store.js'
import {roomSnapshot} from '../plugin/group-snapshot.js'
const ui=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const start=ui.indexOf('function unpack49(')
const unpack=runInNewContext(ui.slice(start,ui.indexOf('const refresh=async(sid',start))+';unpack49')
const sample=()=>({sessionId:'s',bindingId:'b',team:'t',kind:'team',canPost:true,active:true,
  members:[{name:'作者'}],projects:[{run:'job',status:'running'}],group:Array.from({length:320},(_,i)=>({id:i,text:'日常项目状态'.repeat(75)}))})
const wire=o=>JSON.parse(JSON.stringify(o))
test('unchanged snapshots skip replacement, a changed row or deleted attachment only sends the affected data',()=>{
  const original=sample(),env={},first=roomSnapshot(env,original,{protocol:1})
  assert.equal(first.format,'full')
  const old={revision:first.revision,data:unpack({},wire(first))}
  const next=data=>wire(roomSnapshot(env,data,{protocol:1,revision:old.revision}))
  const same=next(original)
  assert.equal(same.format,'same')
  assert.strictEqual(unpack(old,same),old.data)
  const edited=sample()
  edited.group[7]={id:7,deleted:true}
  edited.group.pop()
  edited.projects[0].status='done'
  edited.unread=2
  const diff=next(edited)
  assert.equal(diff.format,'delta')
  const result=unpack(old,diff)
  assert.strictEqual(result.group[3],old.data.group[3])
  assert.deepEqual(wire(result),edited)
  const size=o=>Buffer.byteLength(JSON.stringify(o))
  assert.ok(size(diff)<size(first)/10)
  console.log('snapshot bytes',size(first),size(same),size(diff))
  assert.throws(()=>unpack({...old,revision:'wrong'},diff),/已失效/)
  assert.throws(()=>unpack({...old,data:{...original,group:[]}},diff),/已失效/)
})
test('no reusing a snapshot across sessions, owner bindings, restarts, denied scopes or evicted revisions',()=>{
  const data=sample(),env={}
  const {revision}=roomSnapshot(env,data,{protocol:1}),request={protocol:1,revision}
  for(const key of ['team','sessionId','bindingId'])assert.equal(roomSnapshot(env,{...data,[key]:'new'},request).format,'full')
  assert.equal(roomSnapshot({},data,request).format,'full')
  for(const values of [{kind:'task'},{pending:true},{archived:true},{canPost:false},{active:false},{denied:'已移除'}]){
    const input={...data,...values}
    assert.equal(roomSnapshot(env,input,request),input)
  }
  for(let i=0;i<33;i++)roomSnapshot(env,{...data,group:[],unread:i},{protocol:1})
  assert.equal(roomSnapshot(env,data,request).format,'full')
  assert.equal(roomSnapshot(env,data,{}),data)
})
test('SQL statement reuse is bounded, current across writes and safe on rollback',t=>{
  const dir=mkdtempSync(join(tmpdir(),'snapshot49-')),db=new Store(dir)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  const q='SELECT ? AS sample'
  assert.equal(db.get(q,'private A').sample,'private A')
  assert.equal(db.all(q,'private B')[0].sample,'private B')
  const sql='SELECT value FROM a49'
  db.db.exec('CREATE TABLE a49(value TEXT)')
  assert.equal(db.get(sql),undefined)
  assert.throws(()=>db.tx(()=>{db.sql('INSERT INTO a49 VALUES(?)','temporary');assert.equal(db.get(sql).value,'temporary');throw Error('undo')}),/undo/)
  assert.equal(db.get(sql),undefined)
  db.sql('INSERT INTO a49 VALUES(?)','confirmed')
  assert.equal(db.get(sql).value,'confirmed')
  for(let i=0;i<300;i++)assert.equal(db.get('SELECT '+i+' n').n,i)
  assert.ok(db.reads.size<=192)
})
test('errors back off and successful polls recover, unchanged snapshots do not redraw',async()=>{
  const delays=[],views=[],sid='s',st={view:{sid},listeners:new Set([v=>views.push(v)])}
  let failing=true
  const env={},data=sample()
  const refresh=runInNewContext(ui.slice(start,ui.indexOf('function useRoom(',start))+';refresh',{
    streams:new Map([[sid,st]]),disposed:false,document:{hidden:false},api:async(_,p)=>{
      if(failing)throw Error('offline')
      return roomSnapshot(env,data,p)
    },currentRun:s=>s==='running',isWorkspace:()=>true,clearTimeout(){},setTimeout:(_,ms)=>delays.push(ms)
  })
  for(let i=0;i<4;i++)await refresh(sid)
  failing=false
  await refresh(sid)
  await refresh(sid)
  assert.deepEqual(delays,[7500,15000,30000,30000,1200,1200])
  assert.equal(views.length,5)
  assert.equal(st.failures,0)
})

test('mode-only snapshots retain task and plan indexes, changes invalidate only their section, legacy tabs remain compatible',()=>{
  const data={...sample(),taskContexts:[{anchor:'A',points:[{text:'original'}]}],workControls:[{mode:'running'}],archivedPlans:['old']}
  const env={},first=roomSnapshot(env,data,{protocol:1,indexSections:true})
  const old={revision:first.revision,data:unpack({},wire(first))}
  const next=(changes,indexSections=true)=>wire(roomSnapshot(env,{...data,mode:'qa',...changes},
    {protocol:1,indexSections,revision:first.revision}))
  const same=unpack(old,next({}))
  for(const k of ['group','members','taskContexts','workControls','archivedPlans'])assert.strictEqual(same[k],old.data[k])
  const edit=unpack(old,next({taskContexts:[{anchor:'A',points:[{text:'changed'}]}],archivedPlans:[]}))
  assert.equal(edit.taskContexts[0].points[0].text,'changed')
  assert.equal(old.data.taskContexts[0].points[0].text,'original')
  assert.equal(edit.archivedPlans.length,0)
  assert.strictEqual(edit.group,old.data.group)
  const legacy=next({},false)
  assert.equal(legacy.delta.taskContexts,undefined)
  assert.deepEqual(legacy.rest.taskContexts,old.data.taskContexts)
})

test('elapsed-only changes never resend message bodies to opt-in clients, edits and removals propagate',()=>{
  const data=sample(),env={},request={protocol:1,indexSections:true,messageRows:true}
  data.messages=Array.from({length:64},(_,seq)=>({seq,text:'unchanged message'.repeat(200)}))
  const first=wire(roomSnapshot(env,data,request))
  const old={revision:first.revision,data:unpack({},first)}
  data.projects[0].elapsedMs=1100
  const diff=wire(roomSnapshot(env,data,{...request,revision:first.revision}))
  assert.equal(diff.format,'delta')
  assert.equal(JSON.stringify(diff).includes('unchanged message'),false)
  assert.equal(unpack(old,diff).messages,old.data.messages)
  data.messages[13]={seq:13,deleted:true}
  data.messages[42].text='updated'
  data.messages.pop()
  const edited=wire(roomSnapshot(env,data,{...request,revision:first.revision}))
  assert.deepEqual(wire(unpack(old,edited)),data)
  const legacy=wire(roomSnapshot(env,data,{protocol:1,revision:first.revision}))
  assert.equal(legacy.delta.messages,undefined)
  assert.deepEqual(wire(unpack(old,legacy)),data)
})

test('sparse deltas round trip archived items, deletions and additions without retaining invalid references',()=>{
  const env={},a=sample(),p={protocol:1,sparseRows:true}
  a.inboxArchive=Object.fromEntries(a.group.map(({id})=>['item-'+id,{stamp:id}]))
  const full=roomSnapshot(env,a,p),old={revision:full.revision,data:unpack({},wire(full))}
  const b=wire(a)
  delete b.inboxArchive['item-319']
  b.inboxArchive['item-42'].stamp=700
  b.group.splice(318)
  b.projects.push({run:'next'})
  const packet=wire(roomSnapshot(env,b,{...p,revision:full.revision}))
  assert.equal(packet.sparse,true)
  assert.equal(packet.delta.inboxArchive.edits.length,1)
  assert.equal(packet.delta.group.edits.length,0)
  const result=unpack(old,packet)
  assert.deepEqual(wire(result),b)
  assert.strictEqual(result.group[2],old.data.group[2])
  assert.strictEqual(result.members,old.data.members)
  assert.equal(roomSnapshot(env,b,{protocol:1,revision:full.revision}).format,'full')
  for(const edits of [[[999,null]],[[2,{}],[2,{}]],[[0,null]],[[3,{}],[1,{}]]]){
    const bad=wire(packet)
    bad.delta.group.edits=edits
    assert.throws(()=>unpack(old,bad),/已失效/)
  }
  assert.deepEqual(wire(old.data),a)
})
