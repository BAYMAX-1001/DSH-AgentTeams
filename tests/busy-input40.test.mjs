import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const begin=source.indexOf('function BusyTeamInput(')
const end=source.indexOf("hostSlot(ctx,'dock'",begin)
assert.ok(begin>0&&end>begin)

// Exercise the built dock without providing any native send or focus API.
function fixture(){
  const sid='root',calls=[]
  const session={sessionId:sid,running:true,subagent:null}
  const data={sessionId:sid,team:'team',kind:'team',active:true,canPost:true,
    members:[{id:'lead',name:'主编',isLeader:true},{id:'a',name:'作者'}],
    projects:[{run:'run',thread:'thread',status:'running',receipt:{actions:['supplement']}}]}
  const state={allowed:true,session,data,calls}
  state.draft=patch=>state.input=Object.freeze({phase:'plain',draft:'',queue:[],attachmentIds:[],...patch})
  state.draft()
  const h=(type,props,...children)=>type?.name==='BusyTeamInput'?type(props):{type,props,children}
  const nil=()=>null
  let index
  const Dock=runInNewContext(source.slice(begin,end)+';Dock',{
    h,ctx:{},btn:(label,onClick,className)=>h('button',{onClick,className},label),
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
    return node
  }
  return state
}


test('running native team composer has no additional send, focus, or queue row',()=>{
  const f=fixture()
  for(const patch of [
    {},{draft:'   ',queue:[{id:'one'}]},{draft:'再核对一遍\n保留原格式'},
    {attachmentIds:['image','file'],occurrences:[{ref:'image'}]},
    {phase:'sending'},{draft:'@作者 新任务'},{draft:'/goal test'},
    {phase:'claimed',draft:'@主编 增补',claim:{name:'agentteams-lead'}}
  ]){
    const before=f.draft(patch)
    assert.equal(f.render(),undefined)
    assert.equal(f.input,before)
  }
  assert.deepEqual(f.calls,[])
  assert.doesNotMatch(source,/at40-(?:steer|focus)|插话给负责人|可继续输入或 @ 成员|执行中补充/)
})

test('only an explicit member claim shows a work hint, with management but no direct send',()=>{
  const f=fixture()
  const input=f.draft({phase:'claimed',draft:'@作者 请核对',claim:{name:'agentteams-a'}})
  const view=f.render()
  assert.match(view.children[0].children.join(''),/已点名 作者，发送会新建分工/)
  assert.equal(view.children.length,2)
  assert.equal(view.children[1].props.className,'at9-link at40-manage')
  view.children[1].props.onClick()
  f.data.projects.push({...f.data.projects[0],run:'other'})
  f.render().children[1].props.onClick()
  assert.equal(f.input,input)
  assert.deepEqual(f.calls,[['root','run'],['root']])
})

test('member hint remains scoped to a writable team root',()=>{
  for(const [target,patch] of [
    ['session',{removed:true}],['session',{subagent:{}}],['session',{sessionId:'other'}],
    ['data',{kind:'task'}],['data',{kind:'private'}],['data',{active:false}],['data',{canPost:false}],
    ['data',{team:'other'}],['data',{pending:true}],['data',{denied:'已停用'}]
  ]){
    const f=fixture()
    f.draft({phase:'claimed',claim:{name:'agentteams-a'}})
    assert.ok(f.render())
    Object.assign(f[target],patch)
    assert.equal(f.render(),undefined)
  }
  const f=fixture()
  f.draft({phase:'claimed',claim:{name:'agentteams-a'}})
  f.allowed=false
  assert.equal(f.render(),undefined)
})
