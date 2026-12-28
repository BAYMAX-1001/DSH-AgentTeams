import test from 'node:test'
import assert from 'node:assert/strict'
import {dirname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fixture} from './dispatch-fixture.mjs'

const png={mediaType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}
const proof='重新打开了文档，已确认正文共二十行'
const answer=JSON.stringify({items:[{id:1,passed:true,quote:proof}]})
const block={type:'image',attachment:{attachmentId:'host',bytes:68,width:1,height:1,mediaType:'image/png'}}
async function setup(t,restricted=false){
  const f=fixture(t)
  if(restricted){
    const leader=f.db.profiles().find(v=>v.id===f.leader)
    f.db.save({...leader,policy:'custom',allowDelegate:true,tools:[]},f.models)
  }
  f.user('document','核对文档可读性')
  const plan=await f.call('group_plan',{op:'draft',goal:'核对文档',tasks:[
    {id:'a',task:'核对文档可读性',member:'甲',kind:'verify',acceptance:['可读']}]})
  const [a]=f.room.group.workflow.runs(plan.id)
  await f.pending(1)
  await f.deliver(a,'验收1：未通过 | 无法读取')
  const form={session:'main',bindingId:f.room.workspace.route('main').bindingId,team:f.team,
    run:a.run,version:1,workflow:plan.id,planVersion:plan.version,decision:'recheck',confirmed:true,
    evidence:[proof],images:[png]}
  f.check=opts=>f.room.group.quality.confirm({...form,...opts})
  f.verdict=()=>f.room.group.quality.result(a.run)
  assert.equal(f.verdict().status,'failed')
  f.admitted=[]
  f.requests=[]
  f.ctx.get=name=>name==='attachments'&&{admitPromptContent(parts){f.admitted.push(...parts);return [block]}}
  f.ctx.llm={async *stream(options){
    f.requests.push(options)
    yield {type:'text-delta',text:answer}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  return f
}

test('image recheck requires explicit confirmation and new text, uses host refs and leaves no payload in verdicts or events',async t=>{
  const f=await setup(t)
  for(const p of [{confirmed:false},{decision:'acceptFailed'},{evidence:['']},{evidence:['准备明天再核对']},
    {images:[null]},{images:[{attachment:block.attachment}]},{images:[{mediaType:'image/svg+xml',data:png.data}]},
    {images:[{...png,data:'https://example.org'}]},{images:[{...png,data:'a'.repeat(1398108)}]},{images:Array(4).fill(png)}])
    await assert.rejects(f.check(p))
  f.models[0].image=false
  await assert.rejects(f.check(),/不支持图片/)
  assert.equal(f.admitted.length,0)
  assert.equal(f.requests.length,0)
  f.models[0].image=true
  await f.check({images:[{...png,name:'private-file.png',attachment:{attachmentId:'forged'}}]})
  assert.deepEqual(f.admitted,[{type:'image',...png}])
  const [text,image]=f.requests[0].messages[0].content
  assert.deepEqual(image,block)
  assert.ok(text.text.includes(proof))
  assert.equal(f.requests[0].tools,undefined)
  assert.equal(f.verdict().status,'passed')
  for(const entry of [text,f.verdict(),f.db.all('SELECT * FROM events'),f.db.all('SELECT * FROM group_verdicts')])
    assert.doesNotMatch(JSON.stringify(entry),/iVBORw0KGgo|private-file|attachmentId/)
})

test('read_image permission is required even with a vision model',async t=>{
  const f=await setup(t,true)
  await assert.rejects(f.check(),/读图权限/)
  assert.equal(f.admitted.length,0)
  assert.equal(f.requests.length,0)
})

test('failed attachment admission or a changed model cannot degrade to text-only approval',async t=>{
  const f=await setup(t)
  f.ctx.get=()=>null
  await assert.rejects(f.check(),/不支持复验附图/)
  f.ctx.get=()=>({admitPromptContent(){throw Error(png.data)}})
  await assert.rejects(f.check(),/DSH 未能接收/)
  f.ctx.get=()=>({admitPromptContent(){return []}})
  await assert.rejects(f.check(),/未完整载入/)
  f.ctx.get=()=>({admitPromptContent(){f.main.model.current=()=>f.models[1];return [block]}})
  await assert.rejects(f.check(),/已变化/)
  assert.equal(f.requests.length,0)
  assert.equal(f.verdict().status,'failed')
})

test('DSH image offloading and unsupported adapter content are explicit failures with no text-only retry',async t=>{
  const f=await setup(t)
  let calls=0
  f.ctx.llm={async *stream(){
    calls++
    if(calls===1)yield {type:'finish',reason:{kind:'error',failure:{code:'IMAGE_OFFLOAD_REQUIRED'}}}
    else throw Object.assign(Error(png.data),{code:'UNSUPPORTED_CONTENT'})
  }}
  await assert.rejects(f.check(),/模型未能接收复验图片/)
  await assert.rejects(f.check(),/模型未能接收复验图片/)
  assert.equal(calls,2)
  assert.equal(f.verdict().status,'failed')
})

// Optional installed-host check. Real DSH admission, image projection and
// adapter serialization with a local in-memory provider, no credentials.
test('DSH converts the review attachment to a real pi-ai image',{skip:!process.env.DSH_BIN},async t=>{
  const f=await setup(t)
  const load=name=>import(pathToFileURL(resolve(dirname(process.env.DSH_BIN),'../../',name,'lib/index.js')))
  const {Context}=await load('cordis')
  const {LocalAttachmentStore}=await load('dsh-attachment-local')
  const {PiAiAdapter}=await load('dsh-llm-pi-ai')
  const store=new LocalAttachmentStore(new Context(),{dshHome:f.path})
  f.ctx.get=()=>store
  const model={id:'负责人',name:'负责人',provider:'test',api:'openai-completions',baseUrl:'http://localhost',
    input:['text','image'],reasoning:false,contextWindow:64000,maxTokens:6000}
  let received
  const piProvider={id:'test',name:'test',auth:{apiKey:{resolve:()=>({auth:{apiKey:'local-stub'}})}},getModels:()=>[model],async *streamSimple(_,context){
    received=context.messages[0].content
    yield {type:'text_end',contentIndex:0,content:answer}
    yield {type:'done',message:{...model,model:model.id,stopReason:'stop',usage:{input:1,output:1,totalTokens:2},
      content:[{type:'text',text:answer}]}}
  }}
  const profile={piProvider,modelErrors:new Map(),configuredMaxTokens:new Map(),maxRequestImageBytes:20971520,
    maxRequestImages:3,imageOffloadCountQuantum:1,requestImageBudgetCount:3,requestImagePixelBudget:4194304,streamIdleTimeoutMs:5000}
  const profiles=new Map([['test',profile]])
  f.ctx.llm=new PiAiAdapter({profiles:()=>profiles,resolveApiKey:async()=>'local-stub',resolveAttachments:()=>store})
  await assert.rejects(f.check({images:[{...png,data:png.data.slice(0,16)}]}),/DSH 未能接收/)
  await f.check()
  const images=received.filter(b=>b.type==='image')
  assert.equal(images.length,1)
  // DSH may transcode the raster when it projects the request variant.
  await store.validateImage({mediaType:images[0].mimeType,data:Buffer.from(images[0].data,'base64')})
  assert.equal(f.verdict().status,'passed')
})
