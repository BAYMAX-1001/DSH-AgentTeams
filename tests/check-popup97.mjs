import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
export async function checkPopup97({click,until,read,send,data,session,api,child,workers}){
  const shot=async id=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/popup97-'+id+'.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  let target="[...document.querySelectorAll('.at19-tree [data-call-run]')].find(e=>e.clientWidth>0)"
  const empty="!document.querySelector('.at75-popup,[data-at75-layer]')"
  const sid="document.querySelector('[data-conversation-session]')?.dataset.conversationSession"
  const menu=async()=>{
    await until(target+'!=null')
    await read(target+".scrollIntoView({block:'center',behavior:'instant'})")
    await wait(250)
    const pt=await read("(()=>{const b="+target+".getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
    for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...pt,button:'right',clickCount:1})
    await until("document.querySelector('.at75-popup')?.clientWidth>0")
  }
  await until("document.querySelector('.at19-tree .at26-fold')?.clientWidth>0")
  const fold="document.querySelector('.at19-tree .at26-fold')"
  if(await read(fold+"?.getAttribute('aria-expanded')==='false'"))await click(fold)
  if(!await read(target+"!=null")){
    if(!await read("!!document.querySelector('.at19-root')")&&await read("!!document.querySelector('.at19-history')"))
      await click("document.querySelector('.at19-history')")
    const summary="document.querySelector('.at19-chain .at19-root')"
    await until(summary+'?.clientWidth>0')
    if(await read(summary+".getAttribute('aria-expanded')==='false'"))await click(summary)
  }
  const count=Number(process.argv.find(a=>a.startsWith('--tabs1424='))?.split('=')[1]||1)
  const draft='主会话草稿，切换成员时保留'
  const editor="document.querySelector('[data-composer-card] [contenteditable=true]')"
  await click(editor)
  await send('Input.insertText',{text:draft})
  await until(editor+'.innerText.includes('+JSON.stringify(draft)+')')
  await menu()
  await shot('open')
  await click("document.querySelector('[aria-label=关闭节点操作]')")
  await until(empty)
  await menu()
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await until(empty)
  await menu()
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:5,y:5,button:'left',clickCount:1})
  await until(empty)
  await menu()
  const run=await read(target+'.dataset.callRun')
  const worker=data.projects.find(p=>p.run===run)?.sessionId
  assert.ok(worker&&worker!==session)
  await click("[...document.querySelectorAll('.at75-choice')].find(e=>e.innerText.trim()==='打开成员会话')")
  await until(empty)
  const tabs="[...document.querySelectorAll('[data-sidebar-right-panel] [data-dockkit-tab]')]"
  const mounted=id=>"document.querySelector('[data-sidebar-chat] [data-conversation-session=\""+id+"\"]')?.clientWidth>0"
  const main=sid+'==='+JSON.stringify(session)+'&&'+editor+'.innerText.includes('+JSON.stringify(draft)+')'
  const selected=tabs+".find(e=>e.getAttribute('aria-selected')==='true').dataset.dockkitTab"
  const choose=id=>tabs+".find(e=>e.dataset.dockkitTab==="+JSON.stringify(id)+")"
  await until(mounted(worker))
  await until(main)
  assert.equal(await read(tabs+'.length'),2)
  await shot('worker')
  const team=await read(tabs+'[0].dataset.dockkitTab')
  const entries=[[await read(selected),worker]]
  const stats=async()=>{
    await send('HeapProfiler.collectGarbage',{})
    const data=(await send('Performance.getMetrics',{})).metrics
    return {chats:await read("document.querySelectorAll('[data-sidebar-chat] [data-conversation-session]').length"),
      ...Object.fromEntries(data.filter(m=>['Nodes','JSHeapUsedSize','JSEventListeners','TaskDuration'].includes(m.name)).map(m=>[m.name,m.value]))}
  }
  await send('Performance.enable',{})
  const baseline=await stats()
  const open=async(project,blocked=false)=>{
    await read(choose(team)+'.click()')
    const list="document.querySelector('.at19-history')"
    await until(list+'?.clientWidth>0')
    if(await read(list+".getAttribute('aria-expanded')==='false'"))await read(list+'.click()')
    const root="[...document.querySelectorAll('.at19-history-list .at19-root')].find(el=>el.textContent.includes("+JSON.stringify(project.text)+"))"
    await until(root+'?.clientWidth>0')
    if(await read(root+".getAttribute('aria-expanded')==='false'"))await read(root+".click()")
    target="document.querySelector('.at19-tree [data-call-run=\""+project.run+"\"]')"
    await until(target+"?.dataset.callState==='done'")
    await read(target+".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:780,clientY:210}))")
    const action="[...document.querySelectorAll('.at75-choice')].find(e=>e.innerText.trim()==='打开成员会话')"
    await until(action+'?.clientWidth>0')
    await read(action+'.click()')
    if(blocked){
      await until("!!document.querySelector('.at-member-limit')")
      assert.equal(await read(tabs+'.length'),6)
      assert.equal(await read(selected),team)
      return
    }
    await until(mounted(project.sessionId))
    await until(main)
    return read(selected)
  }
  assert.equal(await open({run,sessionId:worker,text:'测试打开成员会话并返回'}),entries[0][0])
  assert.equal(await read(tabs+'.length'),2)
  for(let i=1;i<count;i++){
    const text='成员页签压测第'+i+'项'
    const job=await api('sessionPost',{session,bindingId:child.bindingId,team:child.team,target:workers[i%workers.length],text,requestId:'tab-'+i})
    let item
    for(let n=0;n<60;n++){
      await wait(200)
      item=(await api('sessionInfo',{session})).projects.find(p=>p.run===job.run)
      if(item?.sessionId&&item.status==='done')break
    }
    assert.ok(item?.sessionId&&!entries.some(([,id])=>id===item.sessionId),'expected a separate conversation')
    // External fixture posts do not pass through the composer. Refresh the
    // idle panel just like returning to a visible DSH window.
    await read("document.dispatchEvent(new Event('visibilitychange'))")
    if(entries.length===5){
      await open({...item,text},true)
      assert.equal(await open({run,sessionId:worker,text:'测试打开成员会话并返回'}),entries[0][0])
      const [discard]=entries.pop()
      await read(choose(discard)+'.click()')
      const close=choose(discard)+".querySelector('[data-dockkit-tab-close]')"
      await until(close+'!=null')
      await read(close+'.click()')
      await until(choose(discard)+'==null')
    }
    const tab=await open({...item,text})
    entries.push([tab,item.sessionId])
    assert.equal(await read(tabs+'.length'),entries.length+1)
  }
  if(count>1){
    const projects=(await api('sessionInfo',{session})).projects
    assert.equal(new Set(projects.filter(p=>entries.some(([,id])=>p.sessionId===id)).map(p=>p.member)).size,workers.length)
    await shot('many')
    const opened=await stats()
    const cycles=Number(process.env.MEMBER_TAB_BATCHES||1)
    assert.ok(Number.isInteger(cycles)&&cycles>=1&&cycles<=150)
    const switches=[]
    for(let round=1;round<=cycles;round++){
      const times=await read('(async()=>{const ids='+JSON.stringify(entries)+';const times=[];for(let i=0;i<ids.length*40;i++){'+
      'const [tab,sid]=ids[i%ids.length],t=performance.now();'+tabs+'.find(e=>e.dataset.dockkitTab===tab).click();'+
      'do{await new Promise(ok=>requestAnimationFrame(ok));if(performance.now()-t>5000)throw Error("switch timeout")}while(![...document.querySelectorAll("[data-sidebar-chat] [data-conversation-session]")].some(e=>e.clientWidth&&e.dataset.conversationSession===sid));'+
      'if(!('+main+'))throw Error("main lost");times.push(Math.round(performance.now()-t))}return times})()')
      switches.push(...times)
      if(cycles>1&&round%5===0){
        const sample=await stats()
        assert.equal(sample.chats,1)
        assert.ok(sample.Nodes<opened.Nodes+500&&sample.JSEventListeners<opened.JSEventListeners+200)
        console.log('Tab sample',JSON.stringify({round,n:switches.length,...sample}))
      }
    }
    switches.sort((a,b)=>a-b)
    const after=await stats()
    assert.equal(after.chats,1)
    assert.ok(after.Nodes<opened.Nodes+500,'growing DOM on repeated tab switches')
    assert.ok(after.JSEventListeners<opened.JSEventListeners+200,'growing event listeners')
    const idle=await read('(async()=>{const t=performance.now();await new Promise(ok=>setTimeout(ok,3000));return performance.getEntriesByType("resource").filter(e=>e.startTime>=t&&/sessionInfo|sessionSnapshot/.test(e.name)).length})()')
    console.log('Tab switches ms',JSON.stringify({count,members:workers.length,n:switches.length,median:switches[Math.floor(switches.length/2)],p95:switches[Math.ceil(switches.length*.95)-1],max:switches.at(-1),baseline,opened,after,idle}))
    assert.ok(switches[Math.ceil(switches.length*.95)-1]<500,'P95 above half a second')
  }
  for(const [tab] of entries.reverse()){
    await read(choose(tab)+'.click()')
    await until(choose(tab)+".querySelector('[data-dockkit-tab-close]')!=null")
    await read(choose(tab)+".querySelector('[data-dockkit-tab-close]').click()")
    await until(choose(tab)+'==null')
  }
  await until(main)
  await until(tabs+'.length===1')
  await until(empty)
  await until("!document.querySelector('[data-sidebar-chat] [data-conversation-session]')")
  const closed=await stats()
  assert.equal(closed.chats,0)
  console.log('After closing',JSON.stringify(closed))
  await shot('returned')
}
