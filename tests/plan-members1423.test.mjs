import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fixture} from './dispatch-fixture.mjs'

for(const n of [16,17,19])test('plan size '+n,async t=>{
 const f=fixture(t,{extras:Array.from({length:17},(_,i)=>'成员'+i)})
 const where={session:'main',team:f.team,bindingId:f.room.workspace.route('main').bindingId,confirmed:true}
 const people=(await f.room.sessionInfo('main')).members.filter(x=>x.enabled&&x.id!==f.leader)
 const members=people.slice(0,n).map(m=>m.id)
 assert.equal(members.length,n)
 const op=()=>f.room.group.workflow.act({...where,op:'draft',goal:'核对导出',tasks:[{id:'A',members,member:'',task:'核对订单',kind:'general',duties:members.map(()=>''),acceptance:[],tools:[],after:[]}]})

 if(n===16)assert.ok((await op()).id)
 else await assert.rejects(op(),/2–16/)
})

// Render the actual plan editor with a minimal element tree. Exercise
// checkbox events and save state without starting a browser for every cycle.
for(const dialog of [false,true])test('单步多人协作 · 前端人数限制 · '+(dialog?'DSH 原生控件':'兼容控件'),()=>{
 const source=name=>readFileSync(new URL('../frontend/'+name+'.js',import.meta.url),'utf8')
 const plan=source('workflow/plan')
 const part=(a,b)=>{assert.ok(plan.indexOf(a)>=0&&plan.indexOf(b)>plan.indexOf(a));return plan.slice(plan.indexOf(a),plan.indexOf(b))}
 const lines=(code,prefixes)=>code.split(String.fromCharCode(10)).filter(x=>prefixes.some(p=>x.trimStart().startsWith('const '+p+'='))).join(String.fromCharCode(10))
 const code=[lines(source('shared/controls'),['btn','box','opts']),lines(source('workflow/rounds'),['phaseOf']),
  lines(plan,['planCapacity','kinds']),part('const people=data.members','const clear=()=>'),part('const blank=used','const step=(t,draft=false)'),
  'form={prior:[],tasks:[{...blank([]),task:"核对订单",members:[],duties:[]}],goal:"核对导出"}',';({editor})'].join(String.fromCharCode(10))
 const env={dialog,teamUi146:{Checkbox:Symbol('Checkbox')},offer:node=>node,glyph:name=>name,expandedSteps:new Set(),plans:[],pending:false,data:{members:Array.from({length:19},(_,i)=>({name:'成员'+i,id:'m'+i,enabled:true,model:'test'}))},
   edit:v=>{env.form=v},h:(type,props,...children)=>({type,props,children})}
 const {editor}=runInNewContext(code,env)
 const all=x=>Array.isArray(x)?x.flatMap(all):x?.type?[x,...x.children.flatMap(all)]:[]
 const control=i=>dialog?all(editor()).find(x=>x.type===env.teamUi146.Checkbox&&x.props.label==='成员'+i):
   all(editor()).find(x=>x.type==='label'&&x.children.includes('成员'+i)).children[0]
 const save=()=>all(editor()).find(x=>x.type==='button'&&x.children.includes('保存草案'))
 const toggle=(i,checked)=>control(i).props.onChange(dialog?checked:{target:{checked}})
 const cycles=Number(process.env.EDITOR_PRESSURE||4)
 assert.ok(Number.isSafeInteger(cycles)&&cycles>0&&cycles<=4096)
 assert.equal(save().props.disabled,true)
 for(let i=0;i<16;i++)toggle(i,true)
 for(let i=0;i<cycles;i++){
  const remove=i%19,add=(i+16)%19
  assert.equal(env.form.tasks[0].members.length,16)
  assert.equal(control(add).props.disabled,true)
  toggle(add,true) // Even a late change event must not bypass the limit.
  assert.equal(env.form.tasks[0].members.length,16)
  assert.equal(control(remove).props.disabled,false)
  assert.equal(!!save().props.disabled,false)
  toggle(remove,false)
  assert.equal(control(add).props.disabled,false)
  toggle(add,true)
  const task=env.form.tasks[0]
  assert.equal(task.duties.length,16)
  assert.equal(new Set(task.members).size,16)
 }
 env.form.tasks[0].members=env.data.members.map(m=>m.id)
 assert.equal(save().props.disabled,true)
 assert.equal(control(0).props.disabled,false)
})
