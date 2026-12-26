import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8').replaceAll('\r','')
const components=source.slice(source.indexOf('function DeliveryFiles('),source.indexOf('function GroupFeed('))
const hostSlot=source.slice(source.indexOf('const hostSlot='),source.indexOf('const cache=new Map()',source.indexOf('const hostSlot=')))
const registration=source.slice(source.indexOf("ctx.inject(['fileActions']"),source.indexOf('    }\n    return {\n      inject:',source.indexOf("ctx.inject(['fileActions']")))
const sid='本群',identity={key:'m:7',run:'run',version:2}
const name='周报 (第1期).MD',body='# 标题\n\n<script>alert(1)</script>\n![链接](https://example.com/path)\n[本地](file:///C:/test)'
const file=(name,content,mediaType)=>({name,index:0,type:mediaType?'image':'file',mediaType,
  bytes:Buffer.byteLength(content),data:Buffer.from(content).toString('base64')})
const flush=()=>new Promise(resolve=>setImmediate(resolve))

// Drive the actual plugin registration, tab navigation and menu callbacks in
// isolated hook scopes, with no network, clipboard, native app or disk writes.
function fixture(t,{payload=file(name,body),leader=false,legacy=false,desktop=false,respond=()=>payload,
  path='C:\\Saved\\报告.md',canOpen=true,original,slowApplications}={}){
  assert.ok(components&&registration)
  const {data:ignored,...metadata}=payload
  const member={...identity,kind:'reply',media:[metadata]}
  const item=leader?{key:'a:lead',version:3,deliveries:[{...metadata,...identity,author:'作者'}]}:member
  const room={sessionId:sid,team:'团队',bindingId:'绑定',group:leader?[member,item]:[member]}
  const files=[],slots=new Map(),tabs=[],menus=[],calls=[],events=[],alerts=[],clipboard=[],downloads=[],effects=[]
  const doc={body:{},defaultView:{innerWidth:800,innerHeight:600,addEventListener(){},removeEventListener(){}},
    addEventListener(){},removeEventListener(){}}
  const list={ownerDocument:doc,closest:()=>null,getBoundingClientRect:()=>({left:31,bottom:61}),
    contains:()=>false,querySelectorAll:()=>[],querySelector:()=>null,style:{}}
  let mounted=sid,active,provider,hook,unsub=()=>{}
  const listeners=new Set()
  const sidebarRight={mounted:{getSnapshot:()=>mounted,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)}},
    openTab:(kind,{params})=>tabs.push({kind,params})}
  if(!legacy)sidebarRight.openContent=(kind,params,opts)=>tabs.push({kind,params,opts})
  const ctx={
    inject:(_deps,fn)=>fn(ctx),effect:fn=>effects.push(fn()),
    slots:{inject:(_,fn)=>fn(),register:(entry,view)=>slots.set(entry.name+':'+entry.key,{entry,view})},
    sidebarRight,sidebarRightTabs:{register:entry=>{files.push(entry.kind);return ()=>{}}},
    remote:{desktopFiles:{open:async opt=>{events.push(opt);return {ok:true}},canOpen:async()=>({ok:true,value:canOpen}),
      applications:async request=>{
        assert.equal(request.path,path)
        if(slowApplications)await slowApplications
        return {ok:true,value:[{name:'编辑器',id:'editor-id',default:true,icon:'data:image/png;base64,QUJD'},
          {name:'无图标',id:'fallback',icon:'https://invalid.example/logo.png'}]}
      }}},
    fileActions:{canSaveAs:desktop,save:async(source,mode)=>{
      const blob=await source.read(new AbortController().signal)
      if(!payload.mediaType)assert.equal(blob.type,'','the DSH filename resolver renames octet-stream files to .bin')
      downloads.push({name:source.name,mode,text:await blob.text()})
      return desktop?{status:'saved',path}:{status:'requested'}
    },copyImage:async source=>clipboard.push((await source.read(new AbortController().signal)).type)},
    contextMenus:legacy?undefined:{active:{getSnapshot:()=>active},register:spec=>{provider=spec;return ()=>{}},
      open:(target,point)=>{
        unsub()
        active=target
        assert.equal(target.kind,provider.target)
        const menu={point,items:provider.resolve(target.value)}
        const [observer]=provider.observe(target.value)
        unsub=observer.subscribe(()=>{menu.items=provider.resolve(target.value)})
        menus.push(menu)
      },
      close:()=>{unsub();active=null},notify:(...args)=>alerts.push(args)}
  }
  t.after(()=>effects.reverse().forEach(off=>off?.()))
  const h=(type,props,...children)=>({type,props:props||{},children})
  const {DeliveryFiles,QaFile,qaRead}=runInNewContext(hostSlot+'\n'+components+'\n'+registration+'\n;({DeliveryFiles,QaFile,qaRead})',{
    parts:{},
    right:null,ctx,sideId:'team',sideKind:'team',React:{Fragment:'fragment'},h,
    MarkdownText:'markdown',MarkdownDelegateProvider:'md-scope',markdownLabels:{},useStyles(){},
    useRoom:id=>({data:id===sid?room:undefined}),createPortal:node=>node,
    btn:(title,onClick,className,disabled)=>h('button',{onClick,className,disabled},title),
    box:(className,...kids)=>h('div',{className},...kids),glyph:()=>null,bytes:n=>n+' B',
    navigator:{clipboard:{writeText:async text=>clipboard.push(text)}},AbortController,Blob,atob,TextDecoder,URL,
    location:original?{hostname:'localhost'}:undefined,
    api:async (method,params,signal)=>{calls.push({method,...params});return method==='groupFileLocation'?original():respond(signal)},
    useRef:value=>hook.state[hook.i++]??={current:value},
    useState:value=>{
      const state=hook.state[hook.i++]??={value}
      return [state.value,next=>state.value=typeof next==='function'?next(state.value):next]
    },
    onLayout:(fn,deps)=>{
      const i=hook.i++,prior=hook.state[i]
      if(prior&&deps.every((d,j)=>d===prior.deps[j]))return
      const next=hook.state[i]={deps}
      hook.mounts.push(()=>{prior?.cleanup?.();next.cleanup=fn()})
    }
  })
  function mount(app){
    const store={state:[],mounts:[]},nodes=[]
    const visit=node=>{
      if(!node||typeof node!=='object')return typeof node==='string'?node:''
      if(typeof node.props.ref==='function')node.props.ref(list)
      else if(node.props.ref)node.props.ref.current=list
      node.label=node.children.map(visit).join('');nodes.push(node)
      return node.label
    }
    function render(){
      hook=store;store.i=nodes.length=0
      const text=visit(app.type(app.props))
      store.mounts.splice(0).forEach(fn=>fn())
      return text
    }
    const unmount=()=>store.state.splice(0).forEach(x=>x.cleanup?.())
    t.after(unmount);render()
    return {nodes,render,unmount,find:type=>nodes.find(node=>node.type===type),
      click:label=>nodes.find(node=>node.type==='button'&&node.label===label).props.onClick()}
  }
  const card=mount(DeliveryFiles({sid,data:room,item}))
  const open=()=>card.nodes.find(n=>n.props.className==='at9-action at37-name').props.onClick()
  const gesture=(keyboard=false)=>{
    let prevented=false
    const e={currentTarget:list,clientX:80,clientY:140,key:'F10',shiftKey:true,preventDefault(){prevented=true},stopPropagation(){}}
    const trigger=card.nodes.find(n=>n.props.className==='at37-file')
    if(keyboard==='more')card.nodes.find(n=>n.props['aria-haspopup']==='menu').props.onClick(e)
    else if(keyboard)trigger.props.onKeyDown(e)
    else trigger.props.onContextMenu(e)
    assert.ok(prevented)
    return original?flush().then(()=>menus.at(-1)):menus.at(-1)
  }
  const tab={visible:true,actions:{close:()=>events.push('close')}}
  function pane(){
    assert.ok(files.includes('agentteams-delivery'))
    const {entry,view}=slots.get('sidebar.right.pane.tab:local-agent-teams.delivery')
    tab.navigation={params:tabs.at(-1).params,revision:tabs.length}
    return mount(h(view,{...entry.inject(sid),useTabInfo:()=>({tab})}))
  }
  const show=async()=>{
    const side=pane(),panel=mount(side.nodes.find(n=>n.type?.name==='DeliveryPanel'))
    await flush();panel.render()
    return {side,panel}
  }
  const qa=props=>mount(h(QaFile,{sid,data:room,...props}))
  return {qa,qaRead,card,room,member,item,calls,alerts,events,downloads,clipboard,tab,tabs,open,gesture,pane,show,sidebarRight,
    menus,closeMenu:()=>ctx.contextMenus.close(),switchTo:id=>{mounted=id;for(const notify of listeners)notify()}}
}

test('QA drafts open by reference only and lose their reader if the reviewed version or team changes',async t=>{
  for(const legacy of [false,true]){
    const f=fixture(t,{legacy,respond:()=>({plan:{hash:'A'},cases:'approved text'})})
    Object.assign(f.room,{active:true,canPost:true,qaDraft:{id:'current',hash:'A'}})
    f.qa({doc:'cases',id:'current',hash:'A',text:'private text'}).click('测试用例.md')
    const {params}=f.tabs[0]
    assert.ok(!JSON.stringify(params).includes('private text'))
    assert.equal(f.calls.length,0)
    const tab=f.pane()
    const hasReader=()=>tab.nodes.some(n=>n.type?.name==='QaReader')
    assert.ok(hasReader())
    assert.equal(await f.qaRead(params),'approved text')
    assert.deepEqual(f.calls[0],{method:'browserCheck',session:sid,team:'团队',bindingId:'绑定',id:'current',op:'generation'})
    for(const change of [{hash:'B'},{revising:true},{id:'new'}]){
      f.room.qaDraft={hash:'A',id:'current',...change}
      tab.render()
      assert.equal(hasReader(),false)
    }
    f.room.qaDraft={id:'current',hash:'A'}
    f.room.bindingId='replacement'
    tab.render()
    assert.equal(hasReader(),false)
  }
})
test('QA preview checks server version, selects the actual previous draft, and refuses unknown report paths',async t=>{
  const f=fixture(t,{respond:()=>({plan:{hash:'version'},cases:'current',design:'design',review:{markdown:'previous'}})})
  const scope={sid,qaId:'draft',qaHash:'version',team:'团队',bindingId:'绑定'}
  for(const [doc,expected] of [['design','design'],['cases','current'],['previous','previous']])
    assert.equal(await f.qaRead({...scope,doc}),expected)
  await assert.rejects(f.qaRead({...scope,doc:'cases',qaHash:'stale'}),/用例版本已变化/)
  await assert.rejects(f.qaRead({...scope,doc:'../report.md'}),/文档已不可用/)
  assert.equal(f.calls.length,4)
})
test('archived QA reports use their exact run and file, independent of current drafts',async t=>{
  const f=fixture(t,{respond:()=>({text:'report body'})})
  Object.assign(f.room,{active:true,canPost:true})
  f.qa({doc:'report.html',id:'historical'}).click('图文报告 · report.html')
  const tab=f.pane()
  assert.ok(tab.nodes.some(n=>n.type?.name==='QaReader'))
  assert.equal(await f.qaRead(f.tabs[0].params),'report body')
  assert.deepEqual(f.calls[0],{method:'browserCheck',session:sid,team:'团队',bindingId:'绑定',id:'historical',op:'report',name:'report.html'})
  f.switchTo('another-session')
  tab.render()
  assert.equal(tab.nodes.some(n=>n.type?.name==='QaReader'),false)
})

test('member and leader both open an ephemeral DSH sidebar bound to the original snapshot',async t=>{
  for(const leader of [false,true]){
    const f=fixture(t,{leader})
    f.open()
    const {kind,params,opts}=f.tabs[0]
    assert.equal(kind,'agentteams-delivery')
    assert.equal(opts.destination,'sidebar')
    assert.equal(opts.key,'preview')
    assert.equal(params.owner,leader?'a:lead':identity.key)
    assert.equal(params.mode,'markdown')
    assert.equal('path' in params||'name' in params||'data' in params,false)
    assert.equal(f.calls.length,0)
    const {side,panel}=await f.show()
    assert.equal(panel.find('dialog'),undefined)
    assert.equal(panel.find('md-scope').props.openFile,undefined)
    assert.equal(panel.find('markdown').props.omitHtml,true)
    assert.ok(!panel.find('markdown').props.text.includes('!['))
    assert.equal(f.calls.length,1)
    assert.deepEqual(f.calls[0],{method:'groupFile',session:sid,team:'团队',bindingId:'绑定',...identity,index:0})
    const bad={protocol:'file:',removeAttribute(key){this.removed=key}},ok={protocol:'https:'}
    panel.nodes.find(n=>n.props.className==='at38-markdown').props.ref({querySelectorAll:()=>[bad,ok]})
    assert.equal(bad.removed,'href')
    assert.equal(ok.rel,'noopener noreferrer')
    panel.click('源码');panel.render()
    assert.equal(panel.find('pre').label,body)
    panel.click('Markdown 阅读');panel.render()
    assert.ok(panel.find('markdown'))
    await panel.click('下载')
    assert.deepEqual(f.downloads,[{name,mode:'download',text:body}])
    assert.equal(f.calls.length,2)
    f.item.deleted=true
    assert.match(side.render(),/已撤回/)
    assert.equal(side.nodes.some(n=>n.type?.name==='DeliveryPanel'),false)
    panel.click('关闭')
    assert.equal(f.events.at(-1),'close')
  }
})

test('right click and ellipsis show quick actions without waiting for paths or system apps',async t=>{
  const path='C:\\Files\\'+name,relativePath='deliverables/'+name
  for(const how of [false,'more',true]){
    let resolvePath,resolveApps
    const pending=new Promise(done=>{resolvePath=done})
    const slowApplications=new Promise(done=>{resolveApps=done})
    const f=fixture(t,{original:()=>pending,path,slowApplications})
    const menu=await f.gesture(how)
    const list=()=>Array.from(menu.items,i=>i.id)
    const quick=['preview','name','copy','download']
    assert.deepEqual(list(),quick)
    resolvePath({path,relativePath})
    await flush()
    assert.deepEqual(list().slice(0,4),quick)
    assert.ok(list().includes('reveal'))
    const apps=()=>menu.items.find(i=>i.id==='openWith').children
    assert.equal(apps().length,1)
    resolveApps()
    await flush()
    assert.equal(apps().length,3)
    assert.equal(f.menus.length,1)
  }
})

test('late responses never reopen or overwrite a dismissed or replaced file menu',async t=>{
  for(const close of ['dismiss','next','unmount','quick']){
    const path='C:\\Files\\'+name,relativePath='deliverables/'+name
    let resolvePath
    const pending=new Promise(done=>{resolvePath=done})
    const f=fixture(t,{original:()=>pending,path})
    const menu=await f.gesture()
    if(close==='dismiss')f.closeMenu()
    if(close==='next')await f.gesture('more')
    if(close==='unmount')f.switchTo('其他会话')
    if(close==='quick')await menu.items.find(i=>i.id==='name').run()
    resolvePath({path,relativePath})
    await flush()
    assert.equal(menu.items.some(i=>i.id==='path'),false)
    assert.equal(f.menus.length,close==='next'?2:1)
    if(close==='next')assert.ok(f.menus[1].items.some(i=>i.id==='path'))
    if(close==='quick')assert.deepEqual(f.clipboard,[name])
  }
})

test('context menu offers applications for verified originals and revalidates on each action',async t=>{
  const path='C:\\Files\\'+name,relativePath='deliverables/'+name
  let loc={path,relativePath}
  const f=fixture(t,{path,original:()=>loc,leader:true})
  const menu=await f.gesture()
  const item=id=>menu.items.find(i=>i.id===id)
  assert.equal(item('openWith').children[1].label,'编辑器')
  const choices=item('openWith').children
  assert.equal(choices[1].icon.key,'open-in-app.application')
  assert.equal(choices[1].icon.src,'data:image/png;base64,QUJD')
  assert.equal(choices[0].icon.src,choices[1].icon.src)
  assert.equal(choices[2].icon.src,undefined)
  assert.equal(f.events.length,0)
  await item('openWith').children[0].run()
  await item('openWith').children[1].run()
  await item('reveal').run()
  assert.deepEqual(f.events.map(e=>({...e})),[{path},{path,application:'editor-id'},{path,action:'reveal'}])
  await item('path').run()
  await item('relative').run()
  assert.deepEqual(f.clipboard,[path,relativePath])
  loc={}
  await item('reveal').run()
  assert.equal(f.events.length,3)
  assert.equal((await f.gesture()).items.some(i=>i.id==='openWith'||i.id==='path'),false)
})

test('SQL source can be previewed and opened only through a verified original or a saved .sql copy',async t=>{
  const filename='迁移.SQL',text='SELECT 1 AS n;'
  const path='C:\\Files\\'+filename,relativePath='deliverables/'+filename
  const payload=file(filename,text)
  let loc={path,relativePath}
  const f=fixture(t,{payload,path,original:()=>loc,desktop:true})
  const menu=await f.gesture()
  const item=id=>menu.items.find(i=>i.id===id)
  item('preview').run()
  assert.equal(f.tabs[0].params.mode,'source')
  const {panel}=await f.show()
  assert.equal(panel.find('pre').label,text)
  await item('copy').run()
  await item('relative').run()
  assert.deepEqual(f.clipboard,[text,relativePath])
  assert.deepEqual(f.events,[])
  await item('openWith').children[1].run()
  await item('reveal').run()
  assert.deepEqual(f.events.map(e=>({...e})),[{path,application:'editor-id'},{path,action:'reveal'}])
  loc={path:path+'.exe',relativePath}
  await item('openWith').children[1].run()
  assert.equal(f.events.length,2)
  assert.ok(!(await f.gesture()).items.some(i=>i.id==='openWith'||i.id==='reveal'))
  const copy=fixture(t,{payload,path:'C:\\Saved\\报告.sql',desktop:true})
  await copy.gesture().items.find(i=>i.id==='saveAs').run()
  copy.card.render()
  assert.ok(copy.gesture().items.some(i=>i.id==='openWith'))
  const renamed=fixture(t,{payload,path:'C:\\Saved\\报告.sql.cmd',desktop:true})
  await renamed.gesture().items.find(i=>i.id==='saveAs').run()
  renamed.card.render()
  assert.ok(!renamed.gesture().items.some(i=>i.id==='openWith'))
})
test('native context menu supports pointer and keyboard, preview controls and save receipts',async t=>{
  const f=fixture(t,{desktop:true})
  const menu=f.gesture()
  assert.equal(menu.point.x,80)
  const item=id=>menu.items.find(i=>i.id===id)
  assert.equal(item('openWith'),undefined)
  item('preview').run()
  assert.equal(f.tabs[0].params.mode,'markdown')
  const {panel}=await f.show()
  panel.click('源码');panel.render()
  assert.equal(panel.find('pre').label,body)
  assert.equal(f.gesture(true).point.y,65)
  await item('name').run()
  await item('copy').run()
  assert.deepEqual(f.clipboard,[name,body])
  await item('saveAs').run()
  assert.deepEqual(f.downloads,[{name,mode:'saveAs',text:body}])
  assert.deepEqual(f.events,[])
  await f.alerts[0][2].run()
  assert.deepEqual({...f.events[0]},{path:'C:\\Saved\\报告.md',action:'reveal'})
  assert.match(f.card.render(),/打开已另存的副本 · 报告\.md/)
  const editor=f.gesture().items.find(i=>i.id==='openWith').children[0]
  assert.match(editor.label,/编辑器/)
  assert.equal(editor.icon.src,'data:image/png;base64,QUJD')
  await f.card.click('编辑器（默认）')
  assert.deepEqual({...f.events[1]},{path:'C:\\Saved\\报告.md',application:'editor-id'})
  f.switchTo('其他群')
  await f.card.click('编辑器（默认）')
  assert.equal(f.events.length,2)
  await item('download').run()
  item('preview').run()
  assert.equal(f.tabs.length,1)
  assert.equal(f.downloads.length,1)
})

test('desktop application handoff rejects unsafe save paths, unsupported clients and non-document formats',async t=>{
  for(const opts of [{path:'..\\文件.md'},{path:'C:\\Saved\\改名.exe'},{path:'\\\\share\\目录\\文件.md'},
    {path:'C:\\Saved\\..\\文件.md'},{path:'C:\\Saved\\文件.md:stream.md'},{canOpen:false},
    {path:'C:\\Saved\\运行.bat',payload:file('运行.bat','echo hello')}]){
    const f=fixture(t,{desktop:true,...opts})
    await f.gesture().items.find(i=>i.id==='saveAs').run()
    assert.equal(f.downloads.length,1)
    assert.doesNotMatch(f.card.render(),/编辑器|打开已另存/)
    assert.deepEqual(f.events,[])
    assert.deepEqual(f.alerts,[])
  }
})

test('hidden, stale or rebound tabs do not expose file contents in another room',async t=>{
  const f=fixture(t,{leader:true})
  f.open()
  const pane=f.pane()
  assert.ok(pane.nodes.some(n=>n.type?.name==='DeliveryPanel'))
  f.tab.visible=false
  assert.equal(pane.render(),'')
  f.tab.visible=true
  f.switchTo('另一个会话')
  assert.match(pane.render(),/失效/)
  f.switchTo(sid)
  f.room.bindingId='新绑定'
  assert.match(pane.render(),/失效/)
  f.room.bindingId='绑定'
  f.member.deleted=true
  assert.match(pane.render(),/失效/)
  f.member.deleted=false
  f.item.deliveries[0].version++
  assert.match(pane.render(),/失效/)
  assert.equal(f.calls.length,0)
})

test('an unavailable native tab falls through to a session-scoped drawer and closes on switch',async t=>{
  const f=fixture(t)
  f.sidebarRight.openContent=()=>{throw Error('no content support')}
  f.open()
  assert.equal(f.tabs.length,1)
  f.sidebarRight.openTab=()=>{throw Error('no sidebar store')}
  await f.open()
  f.card.render()
  assert.ok(f.card.find('aside')&&f.card.find('markdown'))
  f.switchTo('另一个会话')
  f.card.render()
  assert.ok(!f.card.find('aside')&&!f.card.find('markdown'))
})

test('late responses are cancelled when a delivery tab closes, old service errors explain recovery',async t=>{
  let signal,finish
  const f=fixture(t,{respond:s=>{signal=s;return new Promise(resolve=>{finish=resolve})}})
  f.open()
  const {panel}=await f.show()
  assert.match(panel.render(),/读取附件/)
  panel.unmount()
  assert.equal(signal.aborted,true)
  finish(file(name,body));await flush()
  assert.deepEqual(f.downloads,[])
  const bad=fixture(t,{respond:()=>{throw Error('未知操作')}})
  bad.open()
  const view=(await bad.show()).panel
  assert.match(view.render(),/重新启动 DSH Web 后刷新页面/)
  assert.doesNotMatch(view.render(),/未知操作/)
  assert.equal(view.find('markdown'),undefined)
})

test('older hosts keep a keyboard-accessible menu and openTab, CSV stays read-only',async t=>{
  const text='商品,详情\r\n"文,档","两行\n测试"\r\n"=2+2","a""b"'
  const f=fixture(t,{legacy:true,payload:file('清单.csv',text)})
  f.gesture(true)
  assert.match(f.card.render(),/在侧边面板中打开/)
  f.card.click('在侧边面板中打开')
  assert.equal(f.tabs[0].opts,undefined)
  const {panel}=await f.show()
  assert.deepEqual(panel.nodes.filter(n=>n.type==='td').map(n=>n.label),['文,档','两行\n测试','=2+2','a"b'])
  panel.click('纯文本');panel.render()
  assert.equal(panel.find('pre').label,text)
})

test('image controls use only raster data and unsupported formats keep original download',async t=>{
  const image=fixture(t,{payload:file('图.png','pixels','image/png')})
  const menu=image.gesture()
  await menu.items.find(i=>i.id==='copyImage').run()
  assert.deepEqual(image.clipboard,['image/png'])
  image.open()
  const {panel}=await image.show()
  assert.match(panel.find('img').props.src,/^data:image\/png;base64,/)
  panel.click('原始尺寸');panel.render()
  assert.match(panel.find('img').props.className,/at38-original/)
  const bin=fixture(t,{payload:file('合约.pdf','%PDF-1.7')})
  bin.open()
  const other=(await bin.show()).panel
  assert.match(other.render(),/无法预览/)
  assert.ok(!other.find('iframe')&&!other.find('pre'))
  assert.equal(bin.gesture().items.some(i=>i.id==='saveAs'||i.id==='copy'),false)
  await other.click('下载')
  assert.equal(bin.downloads[0].text,'%PDF-1.7')
})
