import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

export async function checkNavigation97({api,send,click,read,until,session,child,target}){
  const pane="document.querySelector('.at10-space')"
  const pick=s=>pane+'.querySelector('+JSON.stringify(s)+')'
  const press=k=>click(pick('[data-action="'+k+'"]'))
  const check=async(key,want)=>{
    await until(pick('.at9-scroll')+'?.dataset.at97View==='+JSON.stringify(key))
    const result=await read(`(()=>{
      const p=${pane},scroll=p.querySelector('.at9-scroll')
      const visible=[...p.querySelectorAll('.at60-today,.at97-overview,.at88-tools,[data-at88-tool],.at26-tasks')]
        .filter(e=>e.clientWidth||[...e.children].some(c=>c.clientWidth))
        .map(e=>e.dataset.at88Tool||e.className.split(' ').at(-1))
      return {visible,selected:[...p.querySelectorAll('.at88-quick [aria-pressed=true]')].map(b=>b.dataset.action),overflow:scroll.scrollWidth-scroll.clientWidth}
    })()`)
    assert.deepEqual(result.selected,[['home','overview','calls','files'].includes(key)?key:'tools'])
    if(want)assert.deepEqual(result.visible,[want])
    assert.ok(result.overflow<=1,JSON.stringify(result))
  }
  const shot=async name=>{
    if(!process.argv.includes('--screenshots'))return
    await wait(200)
    const clip=await read(`(()=>{const b=${pane}.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:Math.min(${name==='tools'?1050:520},b.height),scale:1.25}})()`)
    await writeFile('.sandbox/navigation97-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
  }
  await check('home')
  assert.deepEqual(await read("Array.from("+pane+".querySelectorAll('.at88-quick button'),b=>b.innerText.trim())"),
    ['概览','全部任务','任务进度','交付','工具'])
  assert.ok(!await read(pick('.at60-mode')+'!=null'))
  assert.ok(!await read(pick('.at26-toggle,.at26-nav')+'!=null'))
  assert.ok(!await read(pick('.at26-headline')+".innerText.includes('更多')"))
  await shot('home')
  for(const width of [660,410,360,280,216]){
    const result=await read(`(()=>{
      const p=${pane},nav=p.querySelector('.at88-quick')
      p.style.width='${width}px'
      const buttons=[...nav.querySelectorAll('button')].map(b=>b.getBoundingClientRect())
      return {overflow:nav.scrollWidth-nav.clientWidth,overlap:buttons.some((b,i)=>i&&buttons[i-1].right>b.left&&buttons[i-1].bottom>b.top)}
    })()`)
    assert.ok(result.overflow<=1&&!result.overlap,JSON.stringify({width,result}))
  }
  await read(pane+".style.width=''")
  await press('calls')
  await check('calls','calls')
  await api('sessionPost',{session,bindingId:child.bindingId,team:child.team,target,text:'核对本轮交付清单',requestId:'nav97'})
  await until("document.querySelector('.at19-history .at9-count')?.textContent==='1'")
  await click("document.querySelector('.at19-history')")
  await until("document.querySelector('.at19-history-list .at19-root')?.clientWidth>0")
  await click("document.querySelector('.at19-history-list .at19-root')")
  await until(pick('.at19-tree [data-call-run]')+"?.dataset.callState==='done'")
  await shot('calls')
  await press('overview')
  await check('overview','at97-overview')
  await click(pick('.at35-history'))
  await until(pick('.at35-history.at9-action')+'!=null')
  await shot('tasks')
  await press('files')
  await check('files','files')
  await until(pick('.at97-file-mode')+'?.clientWidth>0')
  assert.equal(await read(pick('.at46-toggle')+'==null'),true)
  await shot('files')
  await press('tools')
  await check('tools','at88-tools')
  assert.equal(await read(pick('.at26-settings,.at10-manageWorkspaces,.at35-open,.at26-refresh')+'==null'),true)
  const controls=['.at90-open','.at59-enable','.at60-lean','.at60-options summary','.at55-answers']
  for(const selector of controls)await until(pick('.at26-tools '+selector)+'?.getBoundingClientRect().width>0')
  assert.ok(await read("!"+pick('.at26-tools')+".innerText.includes('会话显示')&&!"+pick('.at26-tools')+".innerText.includes('我的头像')"))
  for(const width of [660,410,360,280,216]){
    await read(pane+".style.width='"+width+"px'")
    await check('tools','at88-tools')
  }
  await read(pane+".style.width=''")
  if(process.argv.includes('--screenshots')){
    await send('Emulation.setDeviceMetricsOverride',{width:1340,height:1120,deviceScaleFactor:1,mobile:false})
    try{
      await wait(300)
      await read(pick('.at9-scroll')+'.scrollTop=0')
      await shot('tools')
    }finally{await send('Emulation.clearDeviceMetricsOverride')}
    await wait(300)
  }
  const escape=async()=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  }
  assert.ok(!await read(pick('.at-self-tools')+'!=null'))
  await click(pick('.at90-open'))
  await until("!!document.querySelector('dialog.at90-center[open] .at90-tabs')")
  await escape()
  await until("!document.querySelector('dialog.at90-center[open]')")
  await check('tools','at88-tools')
  assert.ok(await read('document.activeElement==='+pick('.at90-open')))
  await check('tools','at88-tools')
  console.log('Tools preferences and settings dialog, Escape, focus return and streamlined tools OK')
  assert.ok(!await read(pick('.at88-tools [data-action=browser]')+'!=null'))
  for(const key of ['members','notes','repo','resources','attention','usage']){
    if(key==='usage'&&!await read(pick('.at88-tools [data-action=usage]')+'!=null'))continue
    await press(key)
    await check(key,key)
    await until(pick('[data-at88-tool="'+key+'"] :is(.at26-tool,.at26-fold,.at16-head)')+"?.getAttribute('aria-expanded')==='true'")
    await click(pick('.at97-back-tools'))
    await check('tools','at88-tools')
  }
  await press('files')
  await check('files','files')
  await press('overview')
  await check('overview','at97-overview')
  assert.ok(await read(pick('.at35-history.at9-action')+'!=null'))
  await until(pick('.at35-entry')+'?.clientWidth>0')
  await click(pick('.at35-entry'))
  await until(pick('.at97-task-row[data-picked=true]')+'?.clientWidth>0')
  await check('overview','at97-overview')
  await until("document.querySelector('.at75-return')?.clientWidth>0")
  await shot('location')
  await click("document.querySelector('.at75-return')")
  await click(pick('.at97-view-progress'))
  await check('calls','calls')
  const source=pick('.at19-chain button[data-boundary]')
  const member=pick('.at19-chain button[data-call-run]')
  await until(member+"?.getAttribute('aria-pressed')==='true'")
  for(const node of [source,source,member,member,source]){
    await click(node)
    await check('calls','calls')
    assert.ok(await read(member+'.clientWidth>0'))
  }
  await until(pick('.at97-source')+'?.clientWidth>0')
  await shot('source')
  await click(pick('.at97-back-list'))
  await check('overview','at97-overview')
  assert.ok(await read(pick('.at35-history.at9-action')+'!=null'))
  await click(pick('.at35-close'))
  await check('home')
  assert.equal(await read(pick('.at35-history')+'==null'),true)
  await press('files')
  await press('home')
  await check('home')
  await until(pick('.at26-members')+'?.clientWidth>0')
  await press('tools')
  assert.equal(await read(pick('.at60-options summary')+'.innerText.trim()'),'固定到概览')
  await click(pick('.at60-options summary'))
  const pin=pick('.at60-options input')
  assert.equal(await read(pin+'.checked'),true)
  await click(pin)
  const key=JSON.stringify('agentteams.panel60.'+child.workspaceId)
  assert.deepEqual(await read('JSON.parse(localStorage.getItem('+key+'))'),{pins:['members']})
  await press('home')
  await check('home')
  await press('calls')
  await check('calls','calls')
  const openDirectory="[...document.querySelectorAll('button,a,[role=button]')].find(e=>e.clientWidth&&e.innerText.trim()==='智能体与团队')"
  await click(openDirectory)
  const self="document.querySelector('.at-home .at-nav .at-self-home')"
  await until(self+"?.textContent.trim()==='我的头像'")
  assert.ok(await read(self+".querySelector('img').width>=32&&!!"+self+".querySelector('svg')"))
  const editor="document.querySelector('.at-self-dialog[open]')"
  await click(self)
  await until(editor+'!=null')
  await escape()
  await until(editor+'==null')
  const layout=async()=>read(`(()=>{
    const el=${self},container=el.closest('.at-home'),bar=el.closest('.at-nav')
    const img=el.getBoundingClientRect(),box=container.getBoundingClientRect()
    const title=container.querySelector('.at-library-head h1')
    return title.offsetHeight<55&&img.top>=box.top&&img.bottom<=box.bottom&&img.left>=box.left&&img.right<=box.right+1&&bar.scrollWidth<=bar.clientWidth+1&&img.width>100
  })()`)
  const capture=async tag=>{
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:3})
    await wait(250)
    assert.ok(await layout(),'avatar clipped in '+tag)
    if(!process.argv.includes('--screenshots'))return
    const clip=await read("(()=>{const b="+self+".closest('.at-home').getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:Math.min(b.height,430),scale:1.15}})()")
    await writeFile('.sandbox/navigation97-'+tag+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
  }
  await capture('avatar')
  const width="document.querySelector('.at-home').style.width"
  try{
    for(const w of [620,410,310]){
      await read(width+"='"+w+"px'")
      await capture('avatar-'+w)
    }
  }finally{await read(width+"=''")}
  console.log('Manager avatar label, edit icon, opening and dismissing editor, four widths OK')
  console.log('Single team layout, legacy pins, member tools, history filter and 5 navigation widths OK')
}
