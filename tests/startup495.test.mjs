import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {apply} from '../plugin/index.js'
import {setTeamsState,getTeamsState} from '../plugin/state.js'
import {uiCheck} from '../plugin/ui-check.js'

const code=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const manifest=JSON.parse(readFileSync(new URL('../plugin/package.json',import.meta.url),'utf8'))

function frontend(failure){
  const cleanups=[],slots=new Set(),seen=[],errors=[],pending=[]
  let factory,report,channel
  const window={__ModuleLoader__:{load(spec){
    if(factory)throw Error('client-modules: duplicate factory registration for "dsh-agent-teams-local"')
    factory=spec.factory
  }},BroadcastChannel:class {
    constructor(){channel=this}
    postMessage(message){report=message}
    close(){channel=undefined}
  }}
  const exec=()=>runInNewContext(code,{window,console:{warn:(...params)=>errors.push(params)},EventTarget,Event,CustomEvent})
  exec()
  const ctx={
    effect(fn){const off=fn();if(typeof off==='function')cleanups.push(off)},
    locale:{register(){if(failure==='locale')throw Error('locale conflict')},bind:()=>()=>''},
    slots:{
      inject(name,fn){pending.push(()=>ctx.effect(fn))},
      register(options){
        const id=options.name+':'+(options.key??options.id)
        if(failure===id||slots.has(id))throw Error('duplicate slot')
        slots.add(id)
        seen.push(id)
        return ()=>slots.delete(id)
      }
    },
    inject(needs,fn){
      if(needs.length===1&&needs[0]==='uiWorkspace')return fn(ctx)
      if(failure==='native'&&needs.includes('inputTriggers'))throw Error('missing conversation')
    },
    uiWorkspace:{}
  }
  const plugin=factory(()=>({}))
  return {exec,slots,seen,errors,start(){plugin.apply(ctx);pending.splice(0).forEach(f=>f())},
    status(){channel.onmessage({data:'check'});return report},
    stop(){cleanups.splice(0).reverse().forEach(f=>f());assert.equal(channel,undefined)}}
}

test('two script evaluations and two apply calls install one frontend, disposal permits reactivation',()=>{
  const f=frontend()
  f.exec()
  f.start();f.start()
  assert.equal(f.seen.length,8)
  assert.equal(f.slots.size,8)
  assert.ok(f.slots.has('contextMenu.icon:local-team-follow'))
  const state=f.status()
  assert.equal(state.version,manifest.version)
  for(const name of ['manager','sidebar','settings','workspace','rowStatus','rowDetails','followIcon'])assert.equal(state[name],true)
  f.stop()
  assert.equal(f.slots.size,0)
  f.start()
  assert.equal(f.slots.size,8)
  assert.ok(f.slots.has('contextMenu.icon:local-team-follow'))
  f.stop()
})

for(const [name,field] of [['settings.section:message-channels','settings'],['sidebar.panellist:local-agent-teams','sidebar'],
  ['main:local-agent-teams','manager'],['native','native'],['locale','locale']]){
  test('client isolates a failed registration at '+name,()=>{
    const f=frontend(name)
    f.start()
    const state=f.status()
    assert.ok(f.errors.length)
    for(const area of ['manager','sidebar','settings'])assert.equal(state[area],area!==field)
    if(field==='native')assert.equal(state.native,'error')
    f.stop()
  })
}

test('existing instance from an older package keeps ownership without touching storage or services',()=>{
  const previous={version:'0.49.4'}
  setTeamsState(previous)
  try{
    let notice
    apply({logger:{warn:message=>{notice=message}}})
    assert.match(notice,/0\.49\.4/)
    assert.equal(getTeamsState(),previous)
  }finally{setTeamsState(undefined)}
  assert.throws(()=>apply({effect:fn=>fn(),webServer:{register(){throw Error('occupied')}}}),/occupied/)
  assert.equal(getTeamsState(),undefined)
})

test('diagnostics stay owner-only, no-store and independent of the frontend',()=>{
  const run=(kind,method='GET')=>{
    const res={writeHead(status,headers){Object.assign(this,{status,headers})},end(body){this.body=body}}
    uiCheck({method},res,{principal:{kind}})
    return res
  }
  assert.equal(run('guest').status,403)
  assert.equal(run('owner','POST').status,405)
  const page=run('owner')
  assert.equal(page.status,200)
  assert.ok(page.body.includes(manifest.version))
  assert.equal(page.headers['Cache-Control'],'no-store')
  assert.match(page.headers['Content-Security-Policy'],/nonce-/)
  assert.notEqual(page.body,run('owner').body)
  assert.doesNotMatch(page.body,/token=|sessionId|localStorage|innerHTML/)
})
