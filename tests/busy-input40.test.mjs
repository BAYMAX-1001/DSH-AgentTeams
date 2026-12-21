import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const begin=source.indexOf('function BusyTeamInput(')
const end=source.indexOf("ctx.slots.inject('conversation.input.dock'",begin)
assert.ok(begin>0&&end>begin)

// Drive the dock and button callbacks with a frozen host draft. Only DSH can
// replace that draft, accept a submission or change its queue.
function fixture(){
  const sid='root',calls=[],uploads={},files=[]
  const session={sessionId:sid,running:true,subagent:null}
  const data={sessionId:sid,team:'team',kind:'team',active:true,canPost:true,
    members:[{id:'lead',name:'主编',isLeader:true},{id:'a',name:'作者'}],
    projects:[{run:'run',thread:'thread',status:'running',receipt:{actions:['supplement']}}]}
  const state={allowed:true,composing:false,editable:true,session,data,files,uploads,calls}
  state.draft=patch=>state.input=Object.freeze({phase:'plain',draft:'',queue:[],attachmentIds:[],...patch})
  state.draft()
  const field={
    state:{getSnapshot:()=>state.input},canInsertReferences:()=>state.editable,
    editor:{isComposing:()=>state.composing},focus:()=>calls.push('focus'),
    notify:(level,message)=>calls.push([level,message]),
    submit:(...args)=>{calls.push(args);state.draft({...state.input,phase:'sending'})}
  }
  const ctx={sessions:{binding:id=>id===sid&&{session:{getSnapshot:()=>session}}},
    conversation:{resolveDraftAttachments:()=>files,fileUploads:{getSnapshot:()=>uploads}}}
  const h=(type,props,...children)=>type?.name==='BusyTeamInput'?type(props):{type,props,children}
  const nil=()=>null
  let index
  const Dock=runInNewContext(source.slice(begin,end)+';Dock',{
    h,ctx,facade:id=>id===sid&&field,btn:(label,onClick,className)=>h('button',{onClick,className},label),
    span:(className,...content)=>h('span',{className},...content),box:nil,
    openRun:(id,p)=>calls.push([id,p.run]),openPanel:id=>calls.push([id]),
    useState:v=>[index++===0?{sid,team:'team',speaker:data.members[0]}:v,nil],
    useRef:nil,useStyles:nil,useEffect:nil,onLayout:nil,useRoom:()=>({data}),useSeats:()=>({}),
    isWorkspace:d=>['team','task'].includes(d?.kind),teamRoot:()=>true,mayPost:d=>!!d.canPost,
    canFollow:()=>true,taskMember:()=>true,directoryName:nil,routeLabel:nil,toolIcon:nil,Icon:nil,
    currentRun:s=>s==='running'
  })
  state.render=()=>{
    index=0
    const node=Dock({sid,session,input:state.input,useAccess:action=>action==='session/prompt'&&state.allowed})
      .children.find(el=>el?.props?.className==='at40-busy')
    return node&&{hint:node.children[0].children.join(''),manage:node.children[1]?.props?.onClick,
      button:node.children[2]?.children?.[0],act:node.children[2]?.props?.onClick}
  }
  return state
}

test('only the running, writable native team root offers the extra controls',()=>{
  for(const [target,patch] of [
    ['session',{running:false}],['session',{removed:true}],['session',{subagent:{}}],['session',{sessionId:'other'}],
    ['data',{kind:'task'}],['data',{kind:'private'}],['data',{active:false}],['data',{canPost:false}],
    ['data',{team:'other'}],['data',{pending:true}],['data',{denied:'已停用'}]
  ]){
    const f=fixture()
    assert.ok(f.render())
    Object.assign(f[target],patch)
    assert.equal(f.render(),undefined)
  }
  const f=fixture()
  f.allowed=false
  assert.equal(f.render(),undefined)
})

test('empty composer only restores focus and leaves already queued messages alone',()=>{
  const f=fixture(),before=f.draft({draft:'  ',queue:[{id:'one'}]})
  const view=f.render()
  assert.equal(view.button,'继续输入')
  assert.match(view.hint,/1 条消息已排队/)
  view.act()
  assert.equal(f.input,before)
  assert.deepEqual(f.calls,['focus'])
})

test('explicit steer uses the same host draft exactly once and never clears a refused draft',()=>{
  const f=fixture(),original=f.draft({draft:'再核对一遍\n保留原格式'})
  const view=f.render()
  assert.equal(view.button,'插话给负责人')
  assert.match(view.hint,/下一步/)
  view.act()
  view.act()
  assert.equal(f.render(),undefined)
  assert.deepEqual(f.calls,[['steer','click']])
  f.draft({...original}) // Host refusal releases the editor.
  view.act()
  assert.equal(f.calls.length,1)
  assert.equal(f.input.draft,original.draft)
  f.render().act()
  assert.equal(f.calls.length,2)
})

test('old buttons cannot submit a replacement draft, IME composition, blocked or ended session',()=>{
  const f=fixture()
  f.draft({draft:'补充'})
  const {act}=f.render()
  f.composing=true;act()
  f.composing=false;f.editable=false;act()
  f.editable=true;f.session.running=false;act()
  f.session.running=true;f.draft({draft:'刚输入的新消息'});act()
  assert.deepEqual(f.calls,[])
  assert.equal(f.input.draft,'刚输入的新消息')
})

test('uploads wait for host readiness and preserve native image, file and reference order',()=>{
  const f=fixture()
  const input=f.draft({draft:'见附件',attachmentIds:['img','doc'],occurrences:[{source:'agentteams-image',ref:'img'}]})
  f.files.push({id:'img',kind:'image'})
  const {act}=f.render()
  act() // Missing file
  f.files.push({id:'doc',kind:'file'})
  f.uploads.doc={status:'uploading'};act()
  f.uploads.doc={status:'error'};act()
  f.uploads.doc={status:'ready'};f.uploads.img={status:'uploading'};act()
  assert.deepEqual(f.calls.map(call=>call[0]),['error','error','error','error'])
  assert.equal(f.input,input)
  delete f.uploads.img // Images without a separate upload go inline.
  act()
  assert.deepEqual(f.calls.at(-1),['steer','click'])
  assert.equal(f.input.attachmentIds,input.attachmentIds)
  assert.equal(f.input.occurrences,input.occurrences)
})

test('mentions and commands stay native, managing a running branch never dispatches a second job',()=>{
  const f=fixture()
  for(const draft of ['@作者 新任务','  ＠作者 处理','/goal test']){
    f.draft({draft})
    assert.equal(f.render(),undefined)
  }
  f.draft({phase:'claimed',draft:'@作者 请核对',claim:{name:'agentteams-a'}})
  assert.equal(f.render().act,undefined)
  assert.match(f.render().hint,/已点名 作者，发送会新建分工/)
  f.render().manage()
  f.data.projects.push({...f.data.projects[0],run:'other'})
  f.render().manage()
  assert.deepEqual(f.calls,[['root','run'],['root']])
  f.draft({phase:'claimed',draft:'@主编 增补',claim:{name:'agentteams-lead'}})
  assert.equal(f.render().act,undefined)
  assert.doesNotMatch(f.render().hint,/新建分工/)
  f.data.projects.forEach(p=>p.status='done')
  assert.equal(f.render().manage,undefined)
})
