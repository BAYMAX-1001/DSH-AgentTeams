import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const src=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const start=src.indexOf('function blankDrafts58(')
const code=src.slice(start,src.indexOf('function linkTeamPicker(',start))

function fixture(t){
  const fields={},byId={},events=[],transfers=[]
  const add=(id,draft='')=>{
    byId[id]={blank:true}
    const s={phase:'plain',draft,attachmentIds:[],draftRev:0}
    const listeners=new Set()
    return fields[id]={
      state:{getSnapshot:()=>s,subscribe:cb=>{listeners.add(cb);return ()=>listeners.delete(cb)}},
      get draftSnapshot(){return this.doc||{text:s.draft,references:[]}},
      setDraft(d){this.written=d;s.draft=typeof d==='string'?d:d.text;s.draftRev++;for(const fn of listeners)fn()},
      addAttachments(ids){s.attachmentIds.push(...ids);return true},
      removeAttachment(key){s.attachmentIds=s.attachmentIds.filter(id=>id!==key)},
      s
    }
  }
  const from=add('a','需求 A'),to=add('b')
  const ctx={sessions:{list:{getSnapshot:()=>({byId})},binding:id=>fields[id]&&{ctx:id,session:{getSnapshot:()=>({subagent:null})}}},
    conversation:{input:{for:id=>fields[id]},rebindDraftFiles:(...args)=>transfers.push(args)}}
  const drafts=runInNewContext(code+';blankDrafts58(ctx)',{ctx,fire:(...args)=>events.push(args),clearTimeout,setTimeout})
  t.after(()=>drafts.close())
  return {from,to,drafts,byId,events,transfers,add}
}

test('transfer the latest editable draft and its files, discarding a previous team command binding',t=>{
  const {from,to,drafts,transfers}=fixture(t)
  drafts.follow({sid:'a',id:'ws1'})
  from.s.phase='claimed'
  from.s.attachmentIds=['photo']
  from.setDraft('@编辑 补充要求 【附图1】')
  from.doc={text:from.s.draft,command:{token:'@编辑'},references:[{source:'agentteams-image',ref:'photo'}],quotes:[{text:'引用'}]}
  drafts.move('a','b')
  assert.equal(to.s.draft,from.doc.text)
  assert.equal(to.written.command,undefined)
  assert.deepEqual(to.written.references,from.doc.references)
  assert.deepEqual(to.written.quotes,from.doc.quotes)
  assert.deepEqual(to.s.attachmentIds,['photo'])
  assert.deepEqual(from.s.attachmentIds,[])
  assert.equal(from.s.draft,'')
  assert.deepEqual(JSON.parse(JSON.stringify(transfers)),[['b',['photo'],true]])
})
test('a busy source or an occupied destination never loses text or combines two requests',t=>{
  const {from,to,drafts,events}=fixture(t)
  for(const phase of ['adjudicating','submitting','sending']){
    from.s.phase=phase
    drafts.move('a','b')
    assert.equal(to.s.draft,'')
  }
  from.s.phase='plain'
  to.setDraft('已有内容')
  drafts.move('a','b')
  assert.equal(to.s.draft,'已有内容')
  assert.equal(from.s.draft,'需求 A')
  assert.deepEqual(events,[['draftConflict58','b']])
})
test('a failed draft restore rolls back attachment ownership and leaves the original intact',t=>{
  const {from,to,drafts,transfers}=fixture(t)
  from.s.attachmentIds=['file']
  to.setDraft=()=>{}
  assert.throws(()=>drafts.move('a','b'),/未能迁移/)
  assert.equal(from.s.draft,'需求 A')
  assert.deepEqual(from.s.attachmentIds,['file'])
  assert.deepEqual(to.s.attachmentIds,[])
  assert.deepEqual(transfers.map(x=>x[0]),['b','a'])
})
test('a remounted preset gets the last keystroke, but clearing a blank or sending a message cancels recovery',t=>{
  const {drafts,from,to,add,byId}=fixture(t)
  drafts.follow({sid:'a',id:'ws',preset:'first'})
  from.setDraft('最新要求')
  const next=add('a')
  drafts.follow({sid:'a',id:'ws',preset:'next'})
  assert.equal(next.s.draft,'最新要求')
  next.setDraft('')
  drafts.follow({sid:'b',id:'ws2',preset:'third'})
  assert.equal(to.s.draft,'')
  to.setDraft('已发送')
  byId.b.blank=false
  drafts.follow(undefined)
  drafts.follow({sid:'a',id:'ws',preset:'next'})
  assert.equal(next.s.draft,'')
})
test('a fresh unrelated blank in the same workspace does not reuse another input',t=>{
  const {drafts,to}=fixture(t)
  drafts.follow({sid:'a',id:'ws'})
  drafts.follow({sid:'b',id:'ws'})
  assert.equal(to.s.draft,'')
})
