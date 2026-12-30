import assert from 'node:assert/strict'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'

const view=readFileSync(new URL('../frontend/chat/delegation.js',import.meta.url),'utf8').split('function dispatchNotice154')[1]
const action=readFileSync(new URL('../frontend/composer/approvals.js',import.meta.url),'utf8')
  .split('function ContinuePlan144')[1].split('function DispatchApprovals')[0]

for(const mode of ['none','other','multiple','stale','ready','closed','noAccess'])
test('dispatch error actions follow this turn only · '+mode,async()=>{
  const sid='main',context={},commands=[],panels=[]
  const workflow=(id,anchor)=>({id,anchor,goal:'目标',version:1,state:'active',draft:[],tasks:[{id:'A',status:'queued',fileTicket:'one'}],
    snapshot:{state:'running',todos:[],reason:'等待调度'}})
  const data={team:'team',bindingId:'b',leader:'lead',canPost:mode!=='noAccess',projects:[],workflows:[workflow('unrelated','u:other')]}
  if(mode==='none')data.workflows=[]
  else if(mode!=='other')data.workflows.push(workflow('desired','u:match'))
  if(mode==='multiple')data.workflows.push(workflow('ambiguous','u:match'))
  if(mode==='closed')data.workflows.at(-1).snapshot.state='done'
  const live=structuredClone(data),gate=Promise.withResolvers()
  const render=runInNewContext('function ContinuePlan144'+action+';function dispatchNotice154'+view+';dispatchNotice154',{
    planContinuations144,continueAction144,useState:v=>[v,()=>{}],useRef:current=>({current}),React:{Fragment:'fragment'},
    TeamButton146:'button',display43:()=>context,activeFlow75:()=>live,planHosts144:new Map([[sid,context]]),
    btn:(name,onClick)=>({name,onClick}),h:(type,props,...children)=>typeof type==='function'?type(props):{type,props,children},
    openPanel:(id,p)=>panels.push(p),api:async(name,body)=>commands.push(body),refresh:()=>gate.promise,facade:()=>({})
  })
  const card=render({state:'rejected',title:'派单未成功',detail:'请核对文件',interruptedFile:true},sid,data,'u:match')
  const control=card.children.at(-1)
  if(mode==='ready'||mode==='stale'){
    const button=control.children.at(-1)
    assert.equal(button.children[0],'继续计划')
    const clicks=Promise.all(Array.from({length:128},()=>button.props.onClick()))
    if(mode==='stale')live.workflows.at(-1).version++
    gate.resolve()
    await clicks
    assert.equal(commands.length,mode==='ready'?1:0)
    if(commands.length){
      assert.equal(commands[0].op,'resumePending')
      assert.equal(commands[0].id,'desired')
    }
  }else if(mode==='noAccess')assert.equal(control,false)
  else{
    assert.equal(control.name,'查看任务记录')
    control.onClick()
    assert.ok(panels[0].taskList)
    assert.equal(commands.length,0)
  }
})
