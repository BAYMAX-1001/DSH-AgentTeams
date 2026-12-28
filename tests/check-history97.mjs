import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

// Force an actual DSH history page boundary, not a hidden DOM node.
export async function checkHistory97({api,send,click,read,until,session,child,lead,from,seed}){
  const post=(text,i)=>api('sessionPost',{session,bindingId:child.bindingId,team:child.team,target:lead,text,requestId:'history97-'+i})
  const room=()=>api('sessionInfo',{session})
  const shot=async name=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/history97-'+name+'.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const q=sel=>'document.querySelector('+JSON.stringify(sel)+')'
  const tab=k=>q('.at88-quick [data-action='+k+']')
  const active=q('.at9-scroll[data-at97-view]')
  const old='请让报告作者执行 ASK41-B，核对历史订单导出的验收报告'
  await post(old,0)
  let first
  for(let i=0;i<100;i++){
    first=await room()
    if(first.group.some(m=>m.text?.includes('SUMMARY41-B')))break
    await wait(150)
  }
  const prompt=first.group.find(m=>m.mine&&m.key.startsWith('u:')&&m.text.includes('ASK41-B'))
  assert.ok(prompt&&Number.isSafeInteger(prompt.hostSeq))
  const original=q('.at18-native[data-group-message="'+prompt.key+'"]')
  const run=first.projects.find(p=>p.anchor===prompt.key)?.run
  assert.ok(run)
  const volume=Number(process.argv.find(arg=>arg.startsWith('--turns138='))?.split('=')[1]||0)
  assert.ok([0,100,500,1000,3000,5000,10000].includes(volume))
  const seeded=process.argv.includes('--seed-history')
  assert.ok(!seeded||volume>0)
  const focusDeadline=volume>=3000?120000:12000
  const newer=await api('sessionPost',{session,bindingId:child.bindingId,team:child.team,
    target:first.projects.find(p=>p.run===run).member,text:'核对后续任务的交付清单',requestId:'history97-newer',
    ...volume&&{file:{name:'历史清单.md',data:Buffer.from('留存旧订单的验收清单').toString('base64')}}})
  assert.notEqual(newer.run,run)
  if(volume){
    let oldFile
    for(let i=0;i<80;i++){
      const view=await room()
      oldFile=view.group.find(m=>m.run===newer.run&&m.media?.some(f=>f.name==='历史清单.md'))
      if(oldFile&&view.projects.some(p=>p.run===newer.run&&p.status==='done'))break
      await wait(100)
    }
    assert.ok(oldFile,'historical attachment must be registered')
  }
  console.log('Delegation and original prompt linked. Preparing historic turns.')
  const extra=volume>0||process.argv.includes('--long134')
  const turns=volume||(extra?84:29)
  console.log('Adding consecutive requests in the same DSH session:',turns)
  // At scale, wait for the local provider instead of serializing the whole
  // growing session several times a turn. Also check the host every 25 turns.
  const replies=data=>data.group.filter(m=>m.key.startsWith('a:')).length
  const mock=!seeded&&volume>=500?(await import('./mock.mjs')).mock:null
  const initial=replies(await room())
  for(let i=1;i<=(seeded?1:turns);i++){
    const before=mock?initial+i-1:replies(await room())
    const ready=Promise.withResolvers()
    const handle=(req,res)=>res.once('finish',()=>ready.resolve())
    if(mock)mock.once('request',handle)
    await post('核对第 '+i+' 份验收资料，不需要再委派。',i)
    if(mock){
      await Promise.race([ready.promise,wait(5000,null,{ref:false})])
      mock.removeListener('request',handle)
      await wait(55)
      if(i%25&&i!==turns)continue
      console.log('Submitted',i,'turns')
    }
    let replied=false
    for(let poll=0;poll<80;poll++){
      if(replies(await room())>before){replied=true;break}
      await wait(100)
    }
    assert.ok(replied,'round '+i)
  }
  const sid=q('[data-conversation-session]')+'?.dataset.conversationSession'
  const sessionRow=id=>q('[data-row-key="session:'+id+'"]')
  if(seeded){
    await wait(400)
    await seed(turns)
    const replay=await room()
    const questions=replay.group.filter(m=>m.mine&&m.key.startsWith('u:')&&m.text.includes('份验收资料，不需要再委派'))
    assert.equal(questions.length,turns)
    assert.equal(new Set(questions.map(m=>m.key)).size,turns)
    assert.equal(replies(replay),initial+turns)
    assert.ok(replay.group.some(m=>m.run===newer.run&&m.media?.some(f=>f.name==='历史清单.md')))
    console.log('DSH replay verified',turns,'turns (1 live +',turns-1,'seeded), historical attachment present')
    await until(sessionRow(from)+'?.clientWidth>0')
    if(await read(sid+'==='+JSON.stringify(from)))await click(sessionRow(session))
    await until(sid+'==='+JSON.stringify(session))
  }
  await click(sessionRow(from))
  await until(sid+'==='+JSON.stringify(from))
  await send('Page.reload',{})
  await wait(1200)
  await until(sessionRow(session)+'?.clientWidth>0')
  await click(sessionRow(session))
  await until(sid+'==='+JSON.stringify(session))
  await until(q('.at18-native')+'!=null')
  await wait(600)
  if(!await read(tab('overview')+'?.clientWidth>0'))await click(q('button[aria-label=团队面板]'))
  await until(tab('overview')+'?.clientWidth>0')
  await click(tab('overview'))
  await click(q('.at35-history'))
  await until(q('.at35-entry')+'?.clientWidth>0')
  const pos=q('[data-conversation-scroll]')
  const bottom="(()=>{const el="+pos+";return el.scrollHeight-el.clientHeight-el.scrollTop})()"
  const composer=q('[data-composer-card] [contenteditable=true]')
  const draft='待发送的补充要求 '+volume
  if(volume){
    await click(composer)
    await until(composer+'?.contains(document.activeElement)')
    await send('Input.insertText',{text:draft})
    await until(composer+'?.innerText.includes('+JSON.stringify(draft)+')')
  }
  const prev=await read(bottom)
  await shot('before')
  assert.equal(await read(original+'==null'),true,'must actually be paged out')
  const pick="[...document.querySelectorAll('.at35-entry')].find(e=>e.innerText.includes('核对订单导出'))"
  await click(pick)
  await shot('attempt')
  if(volume>=100){
    const windowFor=key=>q('[data-history-state="window"][data-history-key="'+key+'"]')
    const win=windowFor(prompt.key),close=q('.at75-return'),choice=q('select[aria-label=筛选问题]')
    const shown=win+'?.querySelector(".at142-text")'
    const exact=async()=>{
      await until(shown+'?.innerText.includes("ASK41-B")')
      assert.equal(await read(original+'==null'),true)
      assert.equal(await read(active+'.dataset.at97View'),'overview')
      assert.ok(await read(win+'.textContent.includes("SUMMARY41-B")'))
      assert.ok(!await read(win+'.textContent.includes("第 1 份验收资料")'))
    }
    await exact()
    await click(win+'.querySelector("summary")')
    await until(win+'.innerText.includes("SUMMARY41-B")')
    await shot('round')
    const more=win+'.querySelector(".at18-more")'
    await click(more)
    await until(more+'.getAttribute("aria-expanded")==="true"&&document.querySelector(".at18-menu [role=menuitem]")!=null')
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await until(more+'.getAttribute("aria-expanded")==="false"&&!document.querySelector(".at18-menu")')
    await click(close)
    await until(win+'==null')
    await wait(200)
    assert.ok(Math.abs(await read(bottom)-prev)<100,'restored position')
    const targets=(await room()).group.filter(m=>m.mine&&m.key.startsWith('u:')&&m.text.includes('份验收资料，不需要再委派')).slice(0,100)
    // Keep the last displayed native page out of the cold-load benchmark.
    if(volume===100)targets.splice(50)
    const rounds=Number(process.argv.find(arg=>arg.startsWith('--cold-samples='))?.split('=')[1]||3)
    for(const cold of [true,false]){
      const times=[]
      for(let i=0;i<(cold?rounds:60);i++){
        if(cold){
          await send('Page.reload',{})
          await wait(1200)
          await until(sid+'==='+JSON.stringify(session))
          await until(choice+'?.options.length>='+volume)
          await until(composer+'?.innerText.includes('+JSON.stringify(draft)+')')
        }
        const item=targets[(i*17)%targets.length],id=JSON.stringify(item.key),selector=windowFor(item.key)
        const ms=await read('(async()=>{const el='+choice+';const t=performance.now();el.value='+id+';el.dispatchEvent(new Event("change",{bubbles:true}));'+
          'while(performance.now()-t<10000){await new Promise(ok=>requestAnimationFrame(ok));const w='+selector+';'+
          'if(w?.clientHeight>0&&el.value==='+id+'&&w.innerText.includes('+JSON.stringify(item.text.trim())+'))return Math.round(performance.now()-t)}return -1})()')
        assert.ok(ms>=0,'missing exact record '+i)
        times.push(ms)
        if(!i)await shot(cold?'cold':'warm')
        assert.ok(await read(original+'==null&&document.querySelectorAll(".at18-native").length<500'))
        await read(close+'.click()')
        await until(choice+'.value===""')
      }
      times.sort((a,b)=>a-b)
      console.log(cold?'Cold window ms':'Warm window ms',JSON.stringify({turns:volume,n:times.length,median:times[Math.floor(times.length/2)],p95:times[Math.ceil(times.length*.95)-1],max:times.at(-1)}))
    }
    await click(sessionRow(from))
    await until(sid+'==='+JSON.stringify(from))
    await wait(650)
    if(!await read(tab('overview')+'?.clientWidth>0'))await click(q('button[aria-label=团队面板]'))
    await until(tab('overview')+'?.clientWidth>0')
    await click(tab('overview'))
    if(!await read(q('.at35-history.at9-action')+'!=null'))await click(q('.at35-history'))
    await until(pick+'?.clientWidth>0')
    await click(pick)
    await until(sid+'==='+JSON.stringify(session))
    await exact()
    await until(pick+'?.clientWidth>0')
    await click(pick+".parentElement.querySelector('.at97-view-progress')")
    await until(q('.at50-node[data-call-run="'+run+'"]')+'?.clientWidth>0')
    const boundary=q('.at50-node[data-call-run="'+run+'"]')+".closest('.at19-chain').querySelector('button[data-boundary]')"
    await read(boundary+".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
    const menu=label=>"[...document.querySelectorAll('.at75-popup .at75-choice')].find(b=>b.innerText.trim()==="+JSON.stringify(label)+")"
    await until(menu('定位主会话')+'?.clientWidth>0')
    await click(menu('定位主会话'))
    await click(menu('定位交付结果'))
    await until(q('.at142-body .at142-text')+'?.innerText.includes("RESULT41-B")')
    assert.equal(await read(active+'.dataset.at97View'),'calls')
    await shot('delivery')
    await click(close)
    await until(q('.at142-body')+'==null')
    await until(composer+'?.innerText.includes('+JSON.stringify(draft)+')')
    const changeTimes={qa:[],plan:[]}
    for(let i=0;i<30;i++){
      for(const mode of ['qa','plan']){
        const control=q('.at-native-dock [data-progress-mode="'+mode+'"]')
        await until(control+'?.clientWidth>0&&!'+control+'.disabled')
        const elapsed=await read('(async()=>{const el='+control+';if(el.getAttribute("aria-pressed")==="true")return null;'+
          'const t=performance.now();el.click();while(performance.now()-t<10000){await new Promise(ok=>requestAnimationFrame(ok));'+
          'const next='+control+';if(next?.getAttribute("aria-pressed")==="true"&&!next.disabled)return Math.round(performance.now()-t)}return -1})()')
        if(elapsed===null)continue
        assert.ok(elapsed>=0,'late mode switch '+mode)
        changeTimes[mode].push(elapsed)
      }
    }
    for(const [mode,times] of Object.entries(changeTimes)){
      assert.ok(times.length>=29)
      times.sort((a,b)=>a-b)
      console.log('Mode switch ms',JSON.stringify({mode,turns:volume,n:times.length,median:times[Math.floor(times.length/2)],p95:times[Math.ceil(times.length*.95)-1],max:times.at(-1)}))
    }
    await wait(1800)
    assert.equal((await room()).dispatchPolicy.progress,'plan')
    if(volume>=500){
      await read('(()=>{const el='+choice+';el.value='+JSON.stringify(prompt.key)+';el.dispatchEvent(new Event("change",{bubbles:true}))})()')
      await until(shown+'?.innerText.includes("ASK41-B")')
      await click(q('.at142-full'))
      const hit=q('[data-history-state="context"] [data-history-target]')
      await until(hit+'?.innerText.includes("ASK41-B")')
      assert.ok(await read('document.querySelectorAll(".at142-history .at142-text").length<=24'))
      assert.equal(await read(original+'==null'),true)
      await click(q('.at142-next'))
      await until(hit+'==null')
      await click(q('.at142-target'))
      await until(hit+'?.innerText.includes("ASK41-B")')
      await click(q('.at142-full'))
      await until(shown+'?.innerText.includes("ASK41-B")')
      await click(close)
      await until(composer+'?.innerText.includes('+JSON.stringify(draft)+')')
    }
    console.log('Exact history window verified: task, summary, menu, Escape, cross-session, delivery, draft and return')
    return
  }
  await until(original+'!=null')
  await until("!!document.querySelector('[data-conversation-content] [data-at43c-focus]:not(.at75-linked)')")
  assert.equal(await read(active+'.dataset.at97View'),'overview')
  assert.equal(await read(q('.at75-linked')+'==null'),true)
  await shot('landed')
  await click(q('.at75-return'))
  await until(q('.at75-back')+'==null')
  const restored=await read(bottom)
  if(volume)assert.ok(await read(composer+'?.innerText.includes('+JSON.stringify(draft)+')'),'retained draft while jumping')
  console.log('Unloaded historic task located, highlighted and returned without leaving the list',prev,restored)
  assert.ok(Math.abs(restored-prev)<100,'reading position')
  const choice=q('select[aria-label=筛选问题]')
  const close=q('.at75-return')
  const reload=async()=>{
    await send('Page.reload',{})
    await wait(1400)
    await until(sid+'==='+JSON.stringify(session))
    await until(choice+"?.options.length>25")
    assert.equal(await read(original+'==null'),true)
  }
  await reload()
  await read("(()=>{const el="+choice+";el.value="+JSON.stringify(prompt.key)+";el.dispatchEvent(new Event('change',{bubbles:true}))})()")
  await until(choice+".value==="+JSON.stringify(prompt.key))
  await until(original+"?.closest('[data-chat-flow-kind]')?.clientHeight>0")
  await shot('filtered')
  if(seeded&&volume>=500){
    const more=original+"?.querySelector('.at18-more')"
    await until(more+"?.getAttribute('aria-expanded')==='false'")
    await read(more+'.click()')
    await until(more+"?.getAttribute('aria-expanded')==='true'&&document.querySelector('.at18-menu [role=menuitem]')!=null")
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await until(more+"?.getAttribute('aria-expanded')==='false'&&!document.querySelector('.at18-menu')")
    console.log('Historical native message menu opens on first activation and restores after Escape')
  }
  await click(close)
  await until(choice+".value===''")
  if(volume&&process.argv.includes('--deep142')){
    // Thirty distinct, early, already-loaded turns. This deliberately uses
    // the native question selector and checks the actual focused row. Do
    // not confuse cold loadThrough latency with a warm history lookup.
    const list=(await room()).group.filter(m=>m.mine&&!m.deleted&&m.key.startsWith('u:')&&m.text.includes('份验收资料，不需要再委派'))
    const targets=list.slice(0,30)
    assert.equal(targets.length,30)
    const count=Number(process.argv.find(arg=>arg.startsWith('--cold-samples='))?.split('=')[1]||0)
    if(count){
      assert.ok(Number.isInteger(count)&&count>0&&count<=100)
      const elapsed=[],firstContent=[]
      for(let n=0;n<count;n++){
        const item=targets[(n*13)%30],id=JSON.stringify(item.key)
        const focus=q('.at18-native[data-group-message="'+item.key+'"]')+"?.closest('[data-chat-flow-kind]')?.querySelector('[data-at43c-focus]')"
        console.log('Reload for cold sample',n+1)
        await reload()
        await until(composer+'?.innerText.includes('+JSON.stringify(draft)+')')
        assert.ok(await read(q('.at18-native[data-group-message="'+item.key+'"]')+'==null'))
        const profile=n===0&&process.argv.includes('--profile-jump')
        if(profile){await send('Profiler.enable');await send('Profiler.start')}
        console.log('Request cold history sample',n+1)
        const measured=await read('(async()=>{const frame=()=>new Promise(ok=>requestAnimationFrame(ok));'+
          'const el='+choice+';el.value='+id+';if(el.value!=='+id+')return "option";'+
          'const start=performance.now();el.dispatchEvent(new Event("change",{bubbles:true}));'+
          'let last,seen=0;window.__firstContent=null;while(performance.now()-start<'+focusDeadline+'){await frame();'+
          'const r0='+q('[data-history-state=loading]')+';if(r0?.dataset.historyKey==='+id+'&&r0.clientHeight>0&&r0.innerText.includes('+JSON.stringify(item.text.trim())+'))window.__firstContent??=Math.round(performance.now()-start);'+
          'const f='+focus+';if(!f?.clientHeight)continue;'+
          'const r=f.getBoundingClientRect(),p='+pos+'.getBoundingClientRect();seen++;last=[r.top,r.bottom,p.top,p.bottom];'+
          'if(r.top<p.bottom&&r.bottom>p.top&&'+choice+'.value==='+id+')return Math.round(performance.now()-start)}'+
          'return {last,seen,value:el.value,id:'+id+',slots:document.querySelectorAll("[data-at43c-focus]").length}})()')
        if(profile){
          const {profile:cpu}=await send('Profiler.stop')
          const frames=cpu.nodes.map(({callFrame:f,id,hitCount,children})=>({id,hits:hitCount,children,name:f.functionName,row:f.lineNumber,file:f.url.split('?')[0].split('/').pop().slice(-55)}))
          await writeFile('.sandbox/cold-history.json',JSON.stringify(frames))
          await send('Profiler.disable')
        }
        if(typeof measured!=='number')console.log('Unresolved',await read("({id:"+choice+".value,visible:"+focus+"?.clientHeight, back:"+close+"?.parentElement?.innerText})"))
        assert.equal(typeof measured,'number','cold lookup '+(n+1)+' '+JSON.stringify(measured))
        console.log('Cold history sample',n+1,measured)
        elapsed.push(measured)
        firstContent.push(await read('window.__firstContent')??measured)
        assert.ok(await read(focus+'?.textContent.includes('+JSON.stringify(item.text.slice(-16))+')'))
        await read(q('.at75-return')+'.click()')
        await until(choice+".value===''")
        await read('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))')
      }
      elapsed.sort((a,b)=>a-b)
      firstContent.sort((a,b)=>a-b)
      console.log('Cold first visible text ms',JSON.stringify({turns:volume,n:count,median:firstContent[Math.floor(count/2)],p95:firstContent[Math.ceil(count*.95)-1],max:firstContent.at(-1)}))
      console.log('Cold early-history focus in ms',JSON.stringify({turns:volume,n:count,median:elapsed[Math.floor(count/2)],p95:elapsed[Math.ceil(count*.95)-1],max:elapsed.at(-1)}))
    }
    const elapsed=[]
    for(let n=0;n<30;n++){
      const item=targets[(n*13)%30],id=JSON.stringify(item.key)
      const focus=q('.at18-native[data-group-message="'+item.key+'"]')+"?.closest('[data-chat-flow-kind]')?.querySelector('[data-at43c-focus]')"
      const measured=await read('(async()=>{const frame=()=>new Promise(ok=>requestAnimationFrame(ok));'+
        'const el='+choice+';el.value='+id+';if(el.value!=='+id+')return "option";'+
        'const start=performance.now();el.dispatchEvent(new Event("change",{bubbles:true}));'+
        'while(performance.now()-start<12000){await frame();const f='+focus+';if(!f?.clientHeight)continue;'+
        'const r=f.getBoundingClientRect(),p='+pos+'.getBoundingClientRect();'+
        'if(r.top<p.bottom&&r.bottom>p.top&&'+choice+'.value==='+id+')return Math.round(performance.now()-start)}return "timeout"})()')
      assert.equal(typeof measured,'number','history lookup '+(n+1)+' '+measured)
      elapsed.push(measured)
      assert.ok(await read(focus+'?.textContent.includes('+JSON.stringify(item.text.slice(-16))+')'))
      await read(q('.at75-return')+'.click()')
      await until(choice+".value===''")
      await read('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))')
    }
    elapsed.sort((a,b)=>a-b)
    console.log('Warm early-history focus in ms',JSON.stringify({turns:volume,n:elapsed.length,median:(elapsed[14]+elapsed[15])/2,p95:elapsed[28],max:elapsed[29]}))
    assert.ok(await read(composer+'?.innerText.includes('+JSON.stringify(draft)+')'))
  }
  console.log('Early question filter and restoration OK')
  await click(sessionRow(from))
  await until(sid+'==='+JSON.stringify(from))
  await wait(650)
  if(!await read(tab('overview')+'?.clientWidth>0'))await click(q('button[aria-label=团队面板]'))
  await until(tab('overview')+'?.clientWidth>0')
  await click(tab('overview'))
  if(!await read(q('.at35-history.at9-action')+'!=null'))await click(q('.at35-history'))
  await until(pick+'?.clientWidth>0')
  await click(pick)
  await until(sid+'==='+JSON.stringify(session))
  await wait(550)
  await shot('other')
  await until(active+'?.dataset.at97View==="overview"')
  await until(original+"?.closest('[data-chat-flow-kind]')?.clientHeight>0")
  await until(close+'?.clientWidth>0')
  assert.ok(await read(q('.at35-history.at9-action')+'?.clientWidth>0'))
  console.log('Cross-session history selection preserved the list and reached the original question')
  assert.ok(await read("document.querySelectorAll('.at97-task-row').length>=2"))
  await click(pick+".parentElement.querySelector('.at97-view-progress')")
  await until(q('.at50-node[data-call-run="'+run+'"]')+'?.clientWidth>0')
  const boundary=q('.at50-node[data-call-run="'+run+'"]')+".closest('.at19-chain').querySelector('button[data-boundary]')"
  await click(boundary)
  await click(boundary)
  await click(boundary)
  await until(q('.at97-source')+'?.clientWidth>0')
  await read(boundary+".closest('.at19-chain').scrollIntoView({block:'center',behavior:'instant'})")
  await shot('flow')
  await read(boundary+".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
  const menu=label=>"[...document.querySelectorAll('.at75-popup .at75-choice')].find(b=>b.innerText.trim()==="+JSON.stringify(label)+")"
  await until(menu('定位主会话')+'?.clientWidth>0')
  await click(menu('定位主会话'))
  await click(menu('定位交付结果'))
  await until("!!document.querySelector('[data-group-message][data-at43c-focus]:not(.at75-linked)')")
  assert.equal(await read(active+'.dataset.at97View'),'calls')
  const trail=q('.at58-events[data-at78-trail="'+run+'"]')
  assert.ok(await read(trail+"?.querySelector('[data-at43c-focus]')?.innerText.includes('RESULT41-B')"))
  await shot('delivery')
  await click(close)
  await until(trail+'==null')
  assert.equal(await read(active+'.dataset.at97View'),'calls')
  console.log('Boundary context menu locates the exact inline result and restores its closed member row')
  if(volume){
    await until(composer+'?.innerText.includes('+JSON.stringify(draft)+')')
    console.log('Retained historical attachment and draft across jumps, refresh and session switch')
  }
  if(process.argv.includes('--metrics115')){
    // Both navigations and toggles must remain attributable when leaving
    // the conversation and selecting the same binding in project review.
    const mode=k=>q('.at-native-dock [data-progress-mode="'+k+'"]')
    for(let i=0;i<(extra?12:5);i++){
      for(const k of ['qa','plan']){
        await until(mode(k)+'?.clientWidth>0&&!'+mode(k)+'.disabled')
        if(await read(mode(k)+".getAttribute('aria-pressed')==='true'"))continue
        await click(mode(k))
        try{
          await until(mode(k)+".getAttribute('aria-pressed')==='true'&&!"+mode(k)+".disabled")
        }catch(e){
          console.log('Failed switch',i,k,'confirmed server policy',(await room()).dispatchPolicy,
            'switch state',await read(mode(k)+".closest('.at97-progress')?.innerText"))
          throw e
        }
      }
    }
    const label=k=>"[...document.querySelectorAll('button,a,[role=button]')].find(e=>e.clientWidth&&e.innerText.trim()==="+JSON.stringify(k)+")"
    // Manager tabs are visible but disabled until the initial load finishes.
    const selectPage=async title=>{
      const button=label(title)
      await until(button+'!=null&&!'+button+'.disabled')
      await click(button)
    }
    await selectPage('智能体与团队')
    await selectPage('用量与审计')
    await until(q('.at59-open')+'?.clientWidth>0')
    await click(q('.at59-open'))
    const select=q('.at59-review select')
    await until(select+'?.options.length>1')
    await read('(()=>{const el='+select+';el.value='+JSON.stringify(session)+';el.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await until(q('.at115-insights')+'?.clientWidth>0')
    await click(q('.at115-insights summary'))
    await until(q('.at115-insights')+".innerText.includes('首次结果')")
    await shot('metrics115')
    await click(q('.at59-preview'))
    const {interfaceMs}=JSON.parse(await read(q('.at59-json')+'.textContent'))
    console.log('UI timestamps with paged history',JSON.stringify(interfaceMs))
    assert.equal(interfaceMs.jump.attempts,interfaceMs.jump.n+interfaceMs.jump.fallbacks)
    assert.ok(interfaceMs.jump.history?.n>=1,'expected a successful paged jump')
    if(process.argv.includes('--deep142')){
      assert.equal(interfaceMs.jump.fallbacks,0)
      assert.ok(interfaceMs.jump.warm?.n>=30)
      for(const scope of [interfaceMs.jump.warm,interfaceMs.jump.history]){
        for(const key of ['lookup','restore'])assert.ok(scope[key]?.n>0&&scope[key].median>=0,key)
      }
    }
    if(extra){
      assert.ok(interfaceMs.jump.history.loading?.n>=1)
      assert.ok(interfaceMs.jump.history.other.median>=0)
    }
    for(const k of ['qa','plan','jump']){
      assert.ok(interfaceMs[k]?.n>=(k==='jump'?2:extra?11:4),k)
      assert.ok(interfaceMs[k].median>=0&&interfaceMs[k].p95>=interfaceMs[k].median,k)
      if(volume&&k!=='jump'){
        assert.equal(interfaceMs[k].request.n,interfaceMs[k].n)
        assert.ok(interfaceMs[k].after.median>=0)
      }
    }
  }
}
