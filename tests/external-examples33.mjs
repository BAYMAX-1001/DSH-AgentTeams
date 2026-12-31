// Run explicitly with DSH_BIN and node --expose-gc --test tests/external-examples33.mjs
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {createScriptEngine,executeScript} from '../plugin/external-script.js'
import test from 'node:test'
import assert from 'node:assert/strict'

const waves=Number(process.env.SCRIPT_ROUNDS||8)
assert.ok(Number.isInteger(waves)&&waves>0&&waves<=64)
const source=name=>readFileSync(new URL('../examples/team-workflows/'+name+'.workflow.js',import.meta.url),'utf8')
const programs=['订单审核','批量交付复核','分区更新与验收','数据质量统计'].map(source)

test('run all four importable scripts under independent DSH parents and validate every checkpoint',
  {skip:!process.env.DSH_BIN&&'Set DSH_BIN',timeout:600000},async t=>{
  const load=createRequire(resolve(process.env.DSH_BIN))
  const {Context}=load('@deepseek-ai/cordis')
  const ctx=new Context(),parents=Array.from({length:12},(_,i)=>{
    const id='external-'+i
    return {id,session:{id,header:{}}}
  })
  t.after(()=>ctx.fiber.dispose())
  ctx.provide('profileContext',{installAnchor:load.resolve('@deepseek-ai/dsh/package.json')})
  ctx.provide('agents',new Map(parents.map(p=>[p.id,p])))
  ctx.provide('sessionProjections',{register:async()=>({stateOf:()=>({})})})
  ctx.provide('workingDirectory',{ensure:async p=>{assert.ok(parents.includes(p));return process.cwd()}})
  ctx.provide('sandboxPolicy',{defaultMode:'read-only',resolve:({session})=>({sessionId:session.id,workspaceRoot:process.cwd(),mode:'read-only'})})
  for(const name of ['fs-local','subprocess-local','sandbox-local','ptc-runtime-node','subagent'])
    await ctx.plugin(load('@deepseek-ai/dsh-'+name).default,{})
  const runtime=createScriptEngine(ctx)
  await tick()
  const engine=runtime.get()
  assert.ok(engine)
  let evaluations=0,calls=0,real=0
  ctx.on('subagent/start',()=>real++)
  async function sample(kind,parent,cycle){
    const scope=parent.id+'-'+cycle
    const members=['订单员','库存员','质检员'].map(name=>name+'_'+scope)
    const n=cycle%3,seen=new Set(),stages=[]
    const params=[null,{files:Array.from({length:12},(_,i)=>scope+'-'+i+'.md')},
      {file:scope+'.md',first:'安装',second:'使用'},
      {rows:[{id:'X',amount:3},{id:'X',amount:32},{id:scope,amount:cycle},{id:'bad',amount:-1}]}][kind]
    const receipts=[]
    let value
    for(let j=0;j<5;j++){
      evaluations++
      const result=await executeScript({engine,parent,source:programs[kind],input:scope,params,members,receipts})
      if(!result.requests.length){value=result.value;break}
      stages.push(result.requests.length)
      for(const step of result.requests){
        assert.ok(!seen.has(step.id)&&members.includes(step.member))
        seen.add(step.id)
        calls++
        let reply=scope+':'+step.id
        if(kind===0){
          if(step.id==='A'&&n===0)reply='无法读取'
          if(step.id==='C')assert.ok(step.task.includes(scope+':A')&&step.task.includes(scope+':B'))
        }
        if(kind===1){
          if(step.id==='read_3')reply='需补充'
          assert.notEqual(step.id,'check_3')
          if(step.id.startsWith('check_'))assert.ok(step.task.includes(scope+':read_'+step.id.slice(6)))
        }
        if(kind===2){
          if(step.id==='inspect')reply=n===0?'章节重叠':'可分区'
          if(step.id==='edit_1'&&n===1)reply='待核对'
          if(step.id==='verify')assert.ok(step.task.includes(scope+':edit_0')&&step.task.includes(scope+':edit_1'))
        }
        receipts.push({...step,result:reply})
      }
    }
    if(kind===0){
      assert.deepEqual(stages,n===0?[2]:[2,1])
      assert.equal(value.status,n===0?'待核对':'已汇总')
      if(n!==0)assert.equal(value.result,scope+':C')
    }else if(kind===1){
      assert.deepEqual(stages,[12,11])
      assert.deepEqual(value.needsInput,[params.files[3]])
      assert.equal(value.results.length,12)
    }else if(kind===2){
      assert.deepEqual(stages,[[1],[1,2],[1,2,1]][n])
      if(n===2)assert.equal(value,scope+':verify')
      else assert.equal(value.status,n===0?'停止修改':'待核对')
    }else{
      assert.equal(receipts.length,0)
      assert.deepEqual(value,{rows:4,invalid:[4],duplicates:['X'],total:cycle})
    }
  }
  const samples=[]
  for(let wave=0;wave<waves;wave++){
    await Promise.all(programs.map((_,i)=>sample(i,parents[(wave*4+i)%12],wave)))
    if(wave%8===7||wave===waves-1){
      global.gc?.()
      const m=process.memoryUsage()
      samples.push({wave:wave+1,heap:Math.round(m.heapUsed/1048576),rss:Math.round(m.rss/1048576)})
    }
    assert.ok(parents.every(p=>ctx.subagents.capacityOf(p).running===0))
  }
  assert.equal(real,0)
  await runtime.close()
  t.diagnostic(JSON.stringify({waves,runs:waves*4,evaluations,declarations:calls,hostMiB:samples}))
})
