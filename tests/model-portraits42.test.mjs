import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store} from '../plugin/store.js'
import {modelPortraits,modelPortrait,fixedPortrait} from '../plugin/model-portraits.js'
import {portraitImage} from '../plugin/index.js'

const examples={
  deepseek:'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',claude:'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
  gemini:'google/gemini-2.5-flash',gpt:'gpt-6.3-astra',qwen:'qwen4-local',glm:'z-ai/GLM-4.5',
  kimi:'moonshotai/Kimi-K2.5',grok:'xai/grok-4-fast',doubao:'Doubao-Seed-1.6',
  minimax:'MiniMaxAI/MiniMax-M2.5',hunyuan:'Tencent/Hunyuan-Large'
}
const models=Object.values(examples).concat('other').map(model=>({provider:'lab',model}))
const agent=(name,model)=>({name,model,kind:'agent',provider:'lab'})

test('model ID matching distinguishes providers, family boundaries and fixed choices',()=>{
  assert.deepEqual(modelPortraits.map(p=>p.id).sort(),Object.keys(examples).sort())
  for(const [id,model] of Object.entries(examples)){
    assert.equal(modelPortrait(model)?.id,id)
    assert.equal(fixedPortrait('model-'+id)?.id,id)
  }
  for(const [model,id] of [['o3-mini','gpt'],['codex-mini-latest','gpt'],['ChatGLM3','glm'],
    ['通义千问3','qwen'],['腾讯混元','hunyuan'],['deepseek-flash','deepseek'],['豆包','doubao'],
    ['moonshot-v1-8k','kimi'],['openai/claude-sonnet-4','claude']])assert.equal(modelPortrait(model)?.id,id)
  for(const value of ['unknown','gptish','customglm','gemini/custom','o11','chatbot','',null])assert.equal(modelPortrait(value),undefined)
})

test('only new agents follow their model, old defaults and uploads survive edits and reopening',t=>{
  const dir=mkdtempSync(join(tmpdir(),'agent-portrait-'))
  let db=new Store(dir)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  // Simulate an actual pre-upgrade schema with both kinds of legacy defaults.
  db.db.exec('DROP TABLE model_portrait_defaults')
  const photo='data:image/jpeg;base64,'+Buffer.from('ffd8ff'+'11'.repeat(40)+'ffd9','hex').toString('base64')
  const old={legacy:'',upload:photo,pinned:'face-8'}
  for(const [id,value] of Object.entries(old)){
    db.sql('INSERT INTO profiles VALUES(?,?,?,?,?)',id,'agent',id,1,JSON.stringify({provider:'lab',model:examples.gpt,enabled:true}))
    if(value)db.setPortrait(id,value)
  }
  const reopen=()=>{db.close();db=new Store(dir)}
  reopen()
  const profile=id=>db.profiles().find(p=>p.id===id)
  const edit=(id,patch)=>db.save({...profile(id),...db.appearance(id),...patch},models)
  for(const [id,value] of Object.entries(old)){
    assert.deepEqual(db.appearance(id),{avatar:value,modelAvatar:false})
    edit(id,{model:examples.kimi,modelAvatar:true})
    assert.equal(db.portrait(id,examples.kimi),value)
  }
  const ids=Object.entries(examples).map(([family,model])=>{
    const key=db.save({...agent(family,model),modelAvatar:false},models)
    assert.equal(db.portrait(key,model),'model-'+family)
    return key
  })
  const id=ids[0]
  edit(id,{model:examples.gpt})
  assert.equal(db.portrait(id,examples.gpt),'model-gpt')
  assert.equal(db.portrait(id,examples.deepseek),'model-deepseek') // frozen task model
  assert.equal(db.portrait(id,'other'),'')
  const uploaded=db.save({...agent('new photo',examples.glm),avatar:photo},models)
  const stale=profile(id)
  edit(id,{avatar:'model-hunyuan'})
  assert.throws(()=>db.save({...stale,avatar:''},models),/档案已变更/)
  edit(id,{model:examples.qwen})
  reopen()
  for(const [key,value] of Object.entries(old))assert.equal(db.portrait(key,examples.kimi),value)
  assert.equal(db.portrait(id,examples.qwen),'model-hunyuan')
  assert.equal(db.portrait(uploaded,examples.glm),photo)
  assert.doesNotMatch(JSON.stringify(db.snapshot(id)),/modelAvatar|model-hunyuan|data:image/)
  for(const bad of ['model-','model-unknown','model-../claude','model-constructor','model-deepseek?x','face-10']){
    assert.throws(()=>edit(id,{avatar:bad}),/头像/)
    assert.equal(db.portrait(id,examples.qwen),'model-hunyuan')
  }
  edit(id,{avatar:''})
  assert.equal(db.portrait(id,examples.qwen),'model-qwen')
  edit('legacy',{avatar:'model-glm'})
  assert.equal(db.portrait('legacy',examples.kimi),'model-glm')
  edit('legacy',{avatar:''})
  assert.equal(db.portrait('legacy',examples.kimi),'')
  edit(uploaded,{avatar:''})
  assert.equal(db.portrait(uploaded,examples.glm),'model-glm')
  const before=db.get('SELECT count(*) AS n FROM model_portrait_defaults').n
  assert.throws(()=>db.save({...agent('bad',examples.gpt),avatar:'model-bad'},models),/头像/)
  assert.equal(db.get('SELECT count(*) AS n FROM model_portrait_defaults').n,before)
  db.remove(profile(uploaded))
  assert.equal(db.get('SELECT count(*) AS n FROM model_portrait_defaults').n,before-1)
})

test('local image handler serves exactly the 11 packaged WebPs, without embedding bytes in client.js',async()=>{
  const get=async(id,kind='owner',method='GET')=>{
    const res={writeHead(status,headers){this.status=status;this.headers=headers},end(data){this.data=data}}
    await portraitImage({method,url:'/plugins/dsh-agent-teams-local/portrait?v=1&id='+encodeURIComponent(id)},res,{principal:{kind}})
    return res
  }
  const client=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
  for(const {id} of modelPortraits){
    const res=await get(id)
    assert.equal(res.status,200)
    assert.equal(res.headers['Content-Type'],'image/webp')
    assert.match(res.headers['Cache-Control'],/private/)
    assert.deepEqual(res.data,readFileSync(new URL('../plugin/avatars/'+id+'.webp',import.meta.url)))
    assert.equal(res.data.toString('ascii',8,12),'WEBP')
    assert.ok(!client.includes(res.data.toString('base64').slice(0,72)))
  }
  assert.equal((await get('gpt','guest')).status,403)
  assert.equal((await get('gpt','owner','POST')).status,405)
  for(const key of ['../index','__proto__','gpt.webp','GPT','', 'LICENSE.md'])assert.equal((await get(key)).status,404)
})
