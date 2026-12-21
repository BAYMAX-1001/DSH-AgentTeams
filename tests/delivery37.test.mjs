import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const begin=source.indexOf('function DeliveryFiles('),end=source.indexOf('function GroupFeed(',begin)
const sid='本群',data={sessionId:sid,team:'内容团队',bindingId:'绑定'}
const name='周报 (第1期).md',body='<script>不执行</script>\n[查看](file:///C:/demo)\n你好，世界！'
const file=(name,content,mediaType)=>({name,index:0,type:mediaType?'image':'file',mediaType,
  bytes:Buffer.byteLength(content),data:Buffer.from(content).toString('base64')})
const identity={key:'m:7',run:'run',version:2}
const flush=()=>new Promise(resolve=>setImmediate(resolve))

// Mount only the shipped components. Neither a real browser download nor
// network access is needed to check what reaches the API and the DOM.
function mount(t,{native=false,payload=file(name,body),duplicate=false,respond=()=>payload}={}){
  assert.ok(begin>0&&end>begin)
  const {data:ignored,...metadata}=payload
  const delivery={...metadata,...identity,author:'甲'}
  const deliveries=[delivery,...duplicate?[{...delivery,key:'m:17',run:'next',author:'乙'}]:[]]
  const item=native?{key:'a:lead',version:0,deliveries}:{...identity,kind:'reply',media:[metadata]}
  const calls=[],downloads=[],blobs=[],revoked=[],hooks=[],nodes=[]
  const doc={body:{},addEventListener(){},removeEventListener(){},createElement(tag){
    assert.equal(tag,'a')
    return {click(){downloads.push([this.download,this.href])}}
  }}
  const step={dataset:{chatTurn:'42'},contains:()=>true,
    addEventListener(type,handler,capture){assert.equal(type,'click');assert.equal(capture,true);this.handler=handler},
    removeEventListener(type,handler){if(this.handler===handler)delete this.handler}}
  const host={dataset:{conversationSession:sid},querySelectorAll:()=>[
    step,{dataset:{chatTurn:'42',chatGroupPart:'reasoning'}},{dataset:{chatTurn:'43'}}]}
  const row=native?{dataset:{chatTurn:'42'},closest:()=>host}:undefined
  const list={ownerDocument:doc,closest:selector=>selector==='.at9-speech'?{querySelector:()=>step}:null}
  let cursor=0,effects
  const h=(type,props,...children)=>({type,props:props||{},children})
  const {DeliveryFiles}=runInNewContext(source.slice(begin,end)+'\n;({DeliveryFiles})',{
    right:null,MarkdownText:undefined,MarkdownDelegateProvider:undefined,AbortController,
    h,React:{Fragment:'fragment'},createPortal:(v,target)=>{assert.equal(target,doc.body);return v},
    btn:(title,onClick,className,disabled)=>h('button',{onClick,className,disabled},title),
    box:(className,...kids)=>h('div',{className},...kids),glyph:()=>null,bytes:n=>n+' B',
    api:async (method,params)=>{calls.push({method,...params});return respond(params)},
    atob,TextDecoder,Blob,URL:{createObjectURL:blob=>{blobs.push(blob);return 'blob:test'},revokeObjectURL:s=>revoked.push(s)},
    setTimeout:fn=>fn(),useRef:value=>hooks[cursor++]??={current:value},
    useState:initial=>{
      const state=hooks[cursor++]??={value:initial}
      return [state.value,next=>state.value=typeof next==='function'?next(state.value):next]
    },
    onLayout:(fn,deps)=>{
      const i=cursor++,prev=hooks[i]
      if(prev&&deps.every((d,j)=>prev.deps[j]===d))return
      effects.push(()=>{prev?.cleanup?.();hooks[i]={deps,cleanup:fn()}})
    }
  })
  const props={sid,data,item,row},app=DeliveryFiles(props)
  const visit=v=>{
    if(typeof v!=='object'||!v)return typeof v==='string'?v:''
    if(v.props.ref)v.props.ref.current=list
    v.text=v.children.map(visit).join('')
    nodes.push(v)
    return v.text
  }
  function render(){
    cursor=0;effects=[];nodes.length=0
    const text=visit(app.type(app.props))
    effects.forEach(fn=>fn())
    return text
  }
  function clickLink(href,options={}){
    const a={getAttribute:()=>href,hasAttribute:()=>false}
    let prevented=false
    step.handler({button:0,target:{closest:()=>a},preventDefault(){prevented=true},stopPropagation(){},...options})
    return prevented
  }
  const unmount=()=>hooks.splice(0).forEach(h=>h.cleanup?.())
  t.after(unmount)
  render()
  return {calls,downloads,blobs,revoked,render,clickLink,unmount,step,
    select:type=>nodes.filter(n=>n.type===type),button:i=>nodes.filter(n=>n.type==='button')[i].props.onClick(),
    outer:patch=>DeliveryFiles({...props,...patch}),props}
}

test('member preview keeps markup inert, revalidates on download and never accepts a path',async t=>{
  const f=mount(t)
  assert.deepEqual(f.calls,[])
  assert.match(f.render(),/周报/)
  assert.equal(f.outer({sid:'其他群'}),null)
  assert.equal(f.outer({item:{...f.props.item,deleted:true}}),null)
  assert.equal(f.outer({item:{...f.props.item,kind:'user'}}),null)
  await f.button(0);f.render()
  assert.equal(f.select('dialog').length,0)
  assert.match(f.select('aside')[0].props.className,/at38-drawer/)
  assert.equal(f.select('pre')[0].text,body)
  assert.equal(f.select('script').length,0)
  const request={method:'groupFile',session:sid,team:data.team,bindingId:data.bindingId,...identity,index:0}
  assert.deepEqual(f.calls,[request])
  await f.button(3)
  assert.deepEqual(f.calls,[request,request])
  assert.equal(f.blobs[0].type,'application/octet-stream')
  assert.equal(await f.blobs[0].text(),body)
  assert.deepEqual(f.downloads,[[name,'blob:test']])
  assert.deepEqual(f.revoked,['blob:test'])
  await f.button(4);f.render()
  assert.equal(f.select('aside').length,0)
})

test('only a unique relative link in this answer can open a confirmed delivery',async t=>{
  const href='.\\deliverables\\'+encodeURIComponent(name)
  for(const native of [true,false]){
    const f=mount(t,{native})
    for(const other of ['https://example.test/deliverables/'+name,'file:///deliverables/'+name,'C:\\deliverables\\'+name,
      '../deliverables/'+name,'deliverables/../'+name,'deliverables/x.md','deliverables/%FF','#top'])
      assert.equal(f.clickLink(other),false)
    assert.equal(f.clickLink(href,{ctrlKey:true}),false)
    assert.equal(f.clickLink(href),true)
    await flush()
    assert.equal(f.calls.length,1)
    assert.equal(f.calls[0].key,identity.key)
    assert.equal(f.calls[0].run,identity.run)
    assert.equal(f.calls[0].version,identity.version)
    assert.equal('path' in f.calls[0],false)
    f.unmount()
    assert.equal(f.step.handler,undefined)
  }
  const f=mount(t,{native:true,duplicate:true})
  assert.equal(f.clickLink(href),false)
  assert.deepEqual(f.calls,[])
  assert.match(f.render(),/甲.*附件 1.*乙.*附件 2/)
  await f.button(3)
  assert.equal(f.calls[0].key,'m:17')
  assert.equal(f.calls[0].run,'next')
})

test('image previews are restricted to raster types, and binary downloads preserve the exact bytes',async t=>{
  const bytes=Buffer.from([0xff,0,1,2,3,4])
  const png=mount(t,{payload:file('图片.png',bytes,'image/png')})
  await png.button(0);png.render()
  assert.equal(png.select('img')[0].props.src,'data:image/png;base64,'+bytes.toString('base64'))
  const svg=mount(t,{payload:file('图.svg','<svg onload="test()"/>','image/svg+xml')})
  await svg.button(0);svg.render()
  assert.equal(svg.select('img').length,0)
  assert.equal(svg.select('pre')[0].text,'<svg onload="test()"/>')
  const bin=mount(t,{payload:file('附件.zip',bytes)})
  await bin.button(0)
  assert.match(bin.render(),/无法预览/)
  await bin.button(3)
  assert.deepEqual(Buffer.from(await bin.blobs[0].arrayBuffer()),bytes)
})

test('text previews respect a multibyte boundary and downloads keep the full file',async t=>{
  const prefix='字'.repeat(87381),content=prefix+'文档末尾'
  const f=mount(t,{payload:file(name,content)})
  await f.button(0)
  assert.match(f.render(),/仅预览前 256 KB/)
  assert.equal(f.select('pre')[0].text,prefix)
  await f.button(3)
  assert.equal(await f.blobs[0].text(),content)
  const empty=mount(t,{payload:file('空.txt','')})
  await empty.button(0)
  assert.match(empty.render(),/空文件/)
})

test('withdrawal, replacement and closing an in-flight preview cannot start a stale download',async t=>{
  let accept
  const f=mount(t,{respond:()=>new Promise(resolve=>{accept=resolve})})
  const job=f.button(1)
  f.unmount()
  accept(file(name,body));await job
  assert.deepEqual(f.downloads,[])
  const pending=mount(t,{respond:()=>new Promise(resolve=>{accept=resolve})})
  const preview=pending.button(0)
  pending.render()
  await pending.button(4)
  accept(file(name,body));await preview
  pending.render()
  assert.equal(pending.select('aside').length,0)
  const bad=mount(t,{respond:()=>file('其他人.md',body)})
  await bad.button(1)
  assert.match(bad.render(),/信息已变化/)
  assert.deepEqual(bad.downloads,[])
  const gone=mount(t,{respond:()=>{throw Error('原消息已撤回')}})
  await gone.button(0)
  assert.match(gone.render(),/原消息已撤回/)
  assert.equal(gone.select('pre').length,0)
})
