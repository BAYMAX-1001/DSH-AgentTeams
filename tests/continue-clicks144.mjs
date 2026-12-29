// Run at the repository root. Hold the refresh promise to race clicks and live updates.
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
import {planContinuations144,continueAction144} from '../frontend/composer/continue-plan.mjs'
const code=readFileSync('frontend/composer/approvals.js','utf8').split('function ContinuePlan144')[1].split('function DispatchApprovals')[0]
for(const variation of ['room','leader','version','closed','replaced','newHold','alreadyDone','approval','missing','stable','fileChanged','files']){
 const sid='s',data={sessionId:sid,leader:'l',team:'t',bindingId:'b',canPost:true,projects:[],workflows:[
   {id:'p',anchor:'a',goal:'目标',version:1,state:'active',draft:[],tasks:[{id:'a',status:'queued'}],snapshot:{state:'running',todos:[],reason:'等待调度'}}]}
 if(variation.startsWith('file'))data.workflows[0].tasks=[
   {id:'A',status:'queued',reason:'同一文件已有并行修改，原分工已中断。请先核对原会话和文件，未自动重发。',fileTicket:'one'},
   {id:'B',status:'queued',reason:'同一文件已有并行修改',fileTicket:'two'},
   {id:'C',status:'done',run:'done'}]
 let live=structuredClone(data),calls=0,refreshes=0,request
 const context={}
 const gate=Promise.withResolvers(),hosts=new Map([[sid,context]])
 const plans=planContinuations144(data)
 const component=runInNewContext('function ContinuePlan144'+code+';ContinuePlan144',{
    planContinuations144,continueAction144,useState:v=>[v,()=>{}],useRef:current=>({current}),display43:()=>context,activeFlow75:()=>live,
    planHosts144:hosts,dispatchRequests:()=>[],facade:()=>({}),h:(type,props,...children)=>({type,props,children}),
    decisionButton146:(name,click)=>({name,click}),api:async(name,fields)=>{calls++;request=fields;assert.equal(fields.op,'resumePending')},
    refresh:()=>{refreshes++;return gate.promise}
 })
 const node=component({sid,data,plans}),button=node.children.at(-1)
 const all=Promise.all(Array.from({length:512},()=>button.click()))
 assert.equal(refreshes,1)
 const w=live.workflows[0]
 if(variation==='room')live=null
 if(variation==='closed')hosts.clear()
 if(variation==='replaced')hosts.set(sid,{})
 if(variation==='leader')live.leader='other'
 if(variation==='version')w.version++
 if(variation==='alreadyDone')w.snapshot.state='done'
 if(variation==='newHold')w.held='本次工作已暂停'
 if(variation==='approval')w.snapshot.todos=[{kind:'approval',reason:'审批',actions:['approve']}]
 if(variation==='missing')live.workflows=[]
 if(variation==='fileChanged')w.tasks[1].fileTicket='changed'
 gate.resolve()
 await all
 assert.equal(calls,variation==='stable'||variation==='files'?1:0,variation)
 if(variation==='files')assert.deepEqual(request.fileWaits,[{fileNode:'A',fileTicket:'one'},{fileNode:'B',fileTicket:'two'}])
 console.log(variation+' 512 clicks / '+calls+' commands')
}
