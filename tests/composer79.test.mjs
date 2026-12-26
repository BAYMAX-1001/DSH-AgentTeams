import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {test} from 'node:test'
import assert from 'node:assert/strict'

const client=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const piece=(start,end)=>client.slice(client.indexOf(start),client.indexOf(end,client.indexOf(start)))
const methods=piece('const issueSource79=',"registerSource('topic79'")+
  piece('function ambiguous79(','function TopicDock79(')+
  '\n;({topics79,chooseTarget79,topicCodec79,resolve79,gate79,ambiguous79})'
const sid='chat-one',A='u:one',B='u:two'
const room=()=>({
  sessionId:sid,bindingId:'binding',team:'order-team',kind:'team',active:true,canPost:true,
  group:[{key:A,text:'分析订单导出',issueCode:'1111111111'},{key:B,text:'增加订单导出测试',issueCode:'2222222222'}],
  projects:[{anchor:A,dispatchState:'pending',name:'开发',status:'running'},
    {anchor:A,dispatchState:'sent',name:'评审'},
    {anchor:B,dispatchState:'pending',name:'开发',status:'running'}]
})
function fixture(){
  const data=room(),host={sessionId:sid}
  const state={draft:'先补充一个例子',phase:'plain',draftRev:1,attachmentIds:[],occurrences:[]}
  const calls=[]
  class Field{
    state={getSnapshot:()=>state}
    editor={isComposing:()=>false}
    draftSnapshot={quotes:[]}
    canInsertReferences(){return true}
    focus(){}
    submit(...args){calls.push(args)}
    insertText(text,span){
      if(state.draftRev!==span.draftRev)return false
      const tail=span.end&&state.occurrences.length
        ?state.draft.slice(state.occurrences[0].length+span.end-1):state.draft
      state.draft=text+tail
      state.occurrences=[]
      state.draftRev++
      return true
    }
    insertReference(ref,span){
      if(!this.insertText('',span))return false
      state.draft=ref.label+(state.draft.startsWith(' ')?'':' ')+state.draft
      state.occurrences=[{...ref,offset:0,length:ref.label.length}]
      return true
    }
  }
  const field=new Field(),control={current:data},parts={topic79:true}
  const attachments=new Map()
  const api=runInNewContext(methods,{disposed:false,parts,isPicture:o=>o.source==='agentteams-image',latest:id=>id===sid&&control.current,facade:id=>id===sid&&field,
    ctx:{conversation:{resolveDraftAttachments:ids=>ids.map(id=>attachments.get(id)).filter(Boolean)},sessions:{binding:id=>id===sid&&{session:{getSnapshot:()=>host}}}},tick:()=>'',mayPost:d=>d.canPost,roundExcerpt37:s=>s})
  const select=key=>api.chooseTarget79(sid,key,data)
  const serialize=async(ref=state.occurrences[0].ref)=>{
    const promise=api.topicCodec79.serialize(ref)
    state.phase='sending'
    try{return await promise}finally{state.phase='plain'}
  }
  return {...api,attachments,host,parts,data,state,calls,field,control,select,serialize}
}
test('one target per question, not per agent, and the selected question survives reordering',async()=>{
  const f=fixture(),d=f.data
  assert.equal(f.topics79(sid,d).length,2)
  assert.equal(f.topics79(sid,d)[0].names,'开发、评审')
  const body=f.state.draft
  f.select(A)
  f.control.current={...d,projects:[...d.projects].reverse(),group:[...d.group].reverse()}
  assert.equal(await f.serialize(),'【追加 #1111111111】')
  f.select(B)
  assert.equal(f.state.occurrences.length,1)
  assert.equal(await f.serialize(),'【追加 #2222222222】')
  f.select('')
  assert.equal(await f.serialize(),'新问题：')
  f.select(null)
  assert.equal(f.state.draft,body)
  assert.equal(f.state.occurrences.length,0)
  f.state.draft='    '+body
  f.select(A)
  f.select(B)
  f.select(null)
  assert.equal(f.state.draft,'    '+body)
})
test('target is bound to session, binding, original and live posting rights, never the latest active job',async()=>{
  const f=fixture(),d=f.data
  f.select(A)
  const pin=f.state.occurrences[0].ref
  assert.equal(f.resolve79('elsewhere',d,pin),undefined)
  for(const change of [{bindingId:'another'},{team:'another'},{canPost:false},{active:false},{pending:true},{kind:'task'},
    {projects:d.projects.slice(-1)},{group:[{...d.group[0],deleted:true}]},{workControls:[{anchor:A,mode:'halt'}]},
    {group:[d.group[0],{...d.group[1],issueCode:d.group[0].issueCode}]}]){
    f.control.current={...d,...change}
    await assert.rejects(f.serialize(),/原任务已结束/)
    assert.equal(f.state.occurrences[0].ref,pin)
  }
  f.control.current=d
  f.host.removed=true
  await assert.rejects(f.serialize(),/原任务已结束/)
  assert.throws(()=>f.select(B),/原任务已结束/)
})
test('guard pauses ambiguous Enter and steering, preserving ordinary conversation, commands, mentions, quotes and IME',()=>{
  const f=fixture(),field=f.field,prior=field.submit
  const a=[],b=[]
  const left=f.gate79(sid,field,attempt=>a.push(attempt)),right=f.gate79(sid,field,attempt=>b.push(attempt))
  f.state.draft='刚才那个问题再检查一下。'
  field.submit('queue','enter')
  assert.equal(a[0].rev,f.state.draftRev)
  assert.equal(b[0].args[0],'queue')
  left()
  field.submit('steer','click')
  assert.equal(a.length,1)
  assert.equal(b[1].args[0],'steer')
  assert.equal(f.calls.length,0)
  f.state.phase='claimed';field.submit()
  f.state.phase='plain'
  f.state.attachmentIds=['file'];field.submit()
  f.state.attachmentIds=[]
  field.draftSnapshot.quotes=['quote'];field.submit()
  field.draftSnapshot.quotes=[]
  field.editor.isComposing=()=>true;field.submit()
  field.editor.isComposing=()=>false
  for(const text of ['给订单模块新增统计','@开发 查询订单','/test','#搜索','新问题：那个问题','取消刚才的指令','刚才那个问题先别修']){
    f.state.draft=text
    field.submit()
  }
  assert.equal(f.calls.length,11)
  assert.equal(b.length,2)
  right()
  assert.equal(field.submit,prior)
  assert.equal(Object.hasOwn(field,'submit'),false)
  const detach=f.gate79(sid,field,()=>{}),other=()=>{}
  field.submit=other
  detach()
  assert.equal(field.submit,other)
})
test('ordinary commands and attachments never become text-only supplements, and failed attempts leave drafts intact',async()=>{
  const f=fixture()
  for(const draft of ['@开发 已点名','/cmd','【追加 #1111111111】 已有']){
    f.state.draft=draft
    assert.throws(()=>f.select(A),/已有指令/)
    assert.equal(f.state.draft,draft)
  }
  f.state.draft='附图'
  f.state.attachmentIds=['image']
  assert.throws(()=>f.select(A),/附件/)
  f.select('')
  assert.equal(await f.serialize(),'新问题：')
  f.state.attachmentIds=[]
  f.select(B)
  const prefix=f.state.occurrences[0].label+' '
  for(const text of ['','新问题：换个话题','@开发 请跟进','一\n\n二','字'.repeat(2000)]){
    f.state.draft=prefix+text
    await assert.rejects(f.serialize())
    assert.equal(f.state.draft,prefix+text)
  }
})

test('a pinned follow-up retains images and ordinary uploads and stops if one is no longer available',async()=>{
  const f=fixture()
  f.attachments.set('image',{kind:'image'})
  f.attachments.set('file',{kind:'file'})
  f.state.attachmentIds=['image','file']
  f.state.draft=''
  f.select(B)
  assert.match(await f.serialize(),/^【追加 #2222222222】 请核对补充的附件。/)
  f.state.draft+='截图见附件'
  assert.equal(await f.serialize(),'【追加 #2222222222】')
  f.attachments.delete('file')
  await assert.rejects(f.serialize(),/附件/)
  assert.match(f.state.draft,/截图见附件/)
  assert.deepEqual(f.state.attachmentIds,['image','file'])
})
