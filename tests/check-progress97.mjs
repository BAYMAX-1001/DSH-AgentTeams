import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

export async function checkProgress97({api,send,click,read,until,session,child,target,lead,button}){
  const pane="document.querySelector('.at10-space')"
  const pick=s=>pane+'.querySelector('+JSON.stringify(s)+')'
  const press=async k=>{
    await click(pick('[data-action="'+k+'"]'))
    await until(pick('.at9-scroll')+'?.dataset.at97View==='+JSON.stringify(k))
  }
  const shot=async name=>{
    if(!process.argv.includes('--screenshots'))return
    await wait(200)
    const clip=await read(`(()=>{const b=${pane}.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:Math.min(900,b.height),scale:1.25}})()`)
    await writeFile('.sandbox/progress97-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
  }
  const wheelTest=async mode=>{
    const graph='[data-diagram='+mode+']'
    const surface=pick(graph+' > .at50-surface')
    const wheel=async(el,deltaY)=>{
      const point=await read("(()=>{const b="+el+".getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
      assert.ok(await read(el+'.contains(document.elementFromPoint('+point.x+','+point.y+'))'))
      await send('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:0,deltaY})
      await wait(220)
    }
    await until(surface+'?.clientWidth>0')
    await read(surface+".scrollIntoView({block:'center'})")
    await wait(200)
    const dims=surface+".querySelector('.at50-area>div').style.transform"
    const original=await read(dims)
    assert.equal(original,'scale(1)')
    await wheel(surface,65)
    assert.equal(await read(dims),original)
    await wheel(surface,-65)
    assert.equal(await read(dims),original)
    await click(pick(graph+' .at50-open'))
    const wide=pick(graph+' dialog[open] .at50-surface')
    await until(wide+'?.clientWidth>0')
    const zoom=wide+".querySelector('.at50-area>div').style.transform"
    const before=await read(zoom)
    await wheel(wide,-100)
    const after=await read(zoom)
    assert.notEqual(before,after)
    await click(pick(graph+' dialog[open] [aria-label=关闭调用链]'))
    await until(surface+"?.querySelector('.at50-area>div')?.style.transform==='scale(1)'")
    console.log(mode,'inline wheel unchanged, expanded wheel',before,after,'closed at 100%')
  }
  const scope={session,bindingId:child.bindingId,team:child.team}
  const act=(op,fields)=>api('groupWorkflow',{...scope,op,...fields})
  const data=()=>api('sessionInfo',{session})
  const set=async mode=>{
    await click(pick('[data-progress-mode='+mode+']'))
    await until(pick('[data-progress-mode='+mode+']')+"?.getAttribute('aria-pressed')==='true'&&!"+pick('[data-progress-mode='+mode+']')+".disabled")
    assert.equal((await data()).dispatchPolicy.progress,mode)
  }
  await press('calls')
  await set('qa')
  assert.equal(await read(button('新建计划')+'!=null'),false)
  await api('sessionPost',{...scope,target,text:'核对本轮交付清单',requestId:'qa97'})
  await until("document.querySelector('.at19-history .at9-count')?.textContent==='2'")
  await click("document.querySelector('.at19-history')")
  const latest="[...document.querySelectorAll('.at19-history-list .at19-root')].find(n=>n.textContent.includes('核对本轮交付清单'))"
  await until(latest+'?.clientWidth>0')
  await click(latest)
  await until(pick('.at19-tree [data-call-run]')+"?.dataset.callState==='done'")
  await until(pick('.at97-round')+'?.clientWidth>0')
  await shot('qa')
  await wheelTest('dispatch')
  await press('home')
  assert.equal(await read(pick('.at19-chain')+'==null'),true)
  await press('calls')
  await until(pick('.at19-history')+'?.clientWidth>0')
  await click(pick('.at19-history'))
  await set('plan')
  assert.equal((await data()).dispatchPolicy.stepwise,false)
  if(process.argv.includes('--change139')){
    const {finishParallel65}=await import('./mock.mjs')
    const draft=await act('draft',{goal:'实现订单导出',tasks:[
      {id:'A',phase:'A',phaseTitle:'核对字段',member:target,task:'核对订单号和订单导出字段 CHECK135',after:[]},
      {id:'B',phase:'B',phaseTitle:'开发',member:target,task:'实现订单导出功能',after:['A']}
    ]})
    await act('confirm',{id:draft.id,version:draft.version,confirmed:true})
    try{
      const updates=['本次导出只能导出最近90天的订单。','将订单导出时间范围从90天改成30天，同时加一列支付渠道，只有管理员能看，普通用户隐藏。','撤销刚才第二条。']
      const receipt="document.querySelectorAll('.at135-receipt')"
      for(const [i,text] of updates.entries()){
        await api('sessionPost',{...scope,target:lead,text,requestId:'revision-'+i})
        await until(receipt+'.length==='+String(i+1))
      }
      const plan=(await data()).workflows.find(w=>w.id===draft.id)
      assert.deepEqual(plan.requirements.current.flatMap(c=>c.items.map(i=>i.id)),['R1'])
      assert.match(await read(receipt+'[0].innerText'),/已更新/)
      assert.match(await read(receipt+'[2].innerText'),/撤销/)
      await click(receipt+"[2].querySelector('button')")
      const history=pick('[data-requirement-history]')
      await until(history+'?.clientWidth>0')
      if(!await read(history+'.open'))await click(history+".querySelector('summary')")
      const live=pick('[data-current-conditions="1"]')
      await until(live+'?.clientHeight>0')
      const value=await read(live+'.innerText')
      assert.match(value,/30天/)
      assert.doesNotMatch(value,/90天|支付渠道/)
      assert.ok(await read(live+".textContent.includes('原话')"))
      await read(live+".scrollIntoView({block:'center'})")
      await shot('current139')
      console.log('Three original receipts preserved. Current requirement retains 30 days only, permission column withdrawn.')
    }finally{finishParallel65()}
    return
  }
  if(process.argv.includes('--change135')){
    const {finishParallel65}=await import('./mock.mjs')
    const draft=await act('draft',{goal:'实现订单导出',tasks:[
      {id:'A',phase:'A',phaseTitle:'核对字段',member:target,task:'核对订单号和订单导出字段 CHECK135',after:[]},
      {id:'B',phase:'B',phaseTitle:'开发',member:target,task:'实现订单导出功能',after:['A']}
    ]})
    const plan=async()=>(await data()).workflows.find(w=>w.id===draft.id)
    await act('confirm',{id:draft.id,version:draft.version,confirmed:true})
    try{
      await api('sessionPost',{...scope,target:lead,text:'订单号改叫交易号，同时新增一列支付渠道。可以本地修，但不要发布。',requestId:'change135'})
      const receipt="document.querySelector('.at135-receipt')"
      const guard="document.querySelector('[data-operation-scope]')"
      await until(receipt+"?.innerText.includes('2 项要求')")
      await until(guard+"?.innerText.includes('发布')")
      assert.equal(await read("document.querySelectorAll('[data-operation-scope]').length"),1)
      const state=await plan()
      assert.equal(state.requirements.changes[0].items.length,2)
      assert.equal(await read("document.querySelectorAll('.at135-receipt').length"),1)
      await read(receipt+".scrollIntoView({block:'center'})")
      await wait(220)
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/change135.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await click(receipt+".querySelector('button')")
      await until(pick('.at19-chain')+'?.clientWidth>0')
      console.log('Main conversation shows one two-item change receipt and a separate scoped operation notice')
    }finally{finishParallel65()}
    for(let i=0;i<100;i++){
      const w=await plan()
      if(w.progress?.blocked&&w.tasks.some(t=>t.id==='B'&&t.status==='done'))break
      await wait(150)
    }
    const done=await plan()
    assert.equal(done.state,'active',JSON.stringify(done.tasks.map(t=>[t.status,t.reason])))
    assert.equal(done.progress.blocked,true,JSON.stringify(done.progress))
    assert.ok(done.progress.issues.some(i=>i.node==='B'&&i.state==='未验证'))
    await until("!!document.querySelector('[data-progress-owner]')")
    assert.equal(done.requirements.changeImpact.find(t=>t.id==='B')?.state,'included')
    const checks="document.querySelector('.at101-standalone [data-stage-result=B] .at138-checks')"
    await until(checks+"?.innerText.includes('通过 · 订单号改叫交易号')")
    assert.ok(await read(checks+".innerText.includes('未验证 · 同时新增一列支付渠道')"))
    assert.equal(await read(checks+".parentElement.querySelector(':scope > span')?.textContent==='…'"),false)
    await read(checks+".scrollIntoView({block:'center'})")
    await click(checks+".querySelector('summary')")
    await until(checks+".innerText.includes('已核对交易号表头')")
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/clauses138.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    console.log('Two signed-for requirements, separate reported outcomes, expanded member evidence')
    return
  }
  if(process.argv.includes('--auto101')){
    const draft=await act('draft',{goal:'主会话自动推进测试',tasks:['需求确认','功能开发','测试验收'].map((title,i)=>({
      id:'Step'+i,phase:'P'+i,phaseTitle:title,member:target,task:title+' · 核对订单筛选',after:i?['Step'+(i-1)]:[]
    }))})
    await act('confirm',{id:draft.id,version:draft.version,confirmed:true})
    await press('tools')
    let plan
    for(let i=0;i<80;i++){
      plan=(await data()).workflows.find(w=>w.id===draft.id)
      if(plan?.state==='done')break
      await wait(150)
    }
    assert.equal(plan?.state,'done',JSON.stringify(plan?.tasks.map(t=>[t.status,t.reason])))
    assert.equal(new Set(plan.tasks.map(t=>t.run)).size,3)
    assert.ok(!plan.focus)
    await until("document.querySelector('.at101-standalone [data-stage-result=P2]')?.clientWidth>0")
    assert.equal(await read("document.querySelector('.at101-standalone .at101-history')?.open"),false)
    await click("document.querySelector('.at101-standalone .at101-history summary')")
    await until("document.querySelector('.at101-standalone [data-stage-result=P0]')?.clientWidth>0")
    assert.equal(await read("document.querySelectorAll('.at101-standalone [data-stage-reply]').length"),3)
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/stages101.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    console.log('All 3 stages completed with no intervening actions. Main chat shows all 3 results with progress tab closed.')
    return
  }
  const manual=pick('[aria-label="整体计划逐步验收"]')
  await read(manual+".closest('details').open=true")
  await click(manual)
  await until(manual+'?.checked===true')
  assert.equal((await data()).dispatchPolicy.stepwise,true)
  const draft=await act('draft',{goal:'订单筛选与导出',tasks:['需求确认','开发验证'].map((title,i)=>({
    id:'Task'+i,phase:'P'+i,phaseTitle:title,member:target,task:title+' · 核对订单筛选',after:i?['Task0']:[]
  }))})
  const current=async()=> (await data()).workflows.find(w=>w.id===draft.id)
  await act('confirm',{id:draft.id,version:draft.version,confirmed:true})
  // The fixture created this plan via RPC, outside this tab.
  await press('tools')
  await press('calls')
  const stage=pick('.at97-stage')
  const badge=async(state,text)=>{
    const el="document.querySelector('[data-at56-status="+state+"]')"
    await until(el+"?.closest('[data-row-key]')?.dataset.rowKey==="+JSON.stringify('session:'+session))
    const label=await read(el+'.dataset.at56Blank||'+el+'.innerText')
    assert.equal(label,text)
    console.log('Session badge:',label)
    if(process.argv.includes('--screenshots')){
      const clip=await read("(()=>{const b="+el+".closest('[data-row-key]').getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,scale:1.5}})()")
      await writeFile('.sandbox/progress97-badge-'+state+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
    }
  }
  const ready=async label=>{
    await until(stage+"?.innerText.includes("+JSON.stringify(label)+")&&"+stage+"?.innerText.includes('待验收')")
    assert.equal((await current()).focus.accepted,false)
  }
  const verify=async()=>{
    await click(pick('[data-step-review] summary'))
    await until(pick('[data-step-accept]')+'?.disabled===false')
    await click(pick('[data-step-accept]'))
  }
  await ready('需求确认')
  await badge('review','待验收 1/2')
  await wheelTest('step')
  await click(pick('[data-flow-plan]'))
  await wheelTest('plan')
  await click(pick('[data-flow-live]'))
  assert.ok(!(await current()).tasks[1].run)
  await verify()
  await until(stage+"?.textContent.includes('待推进')")
  await badge('advance','待推进 1/2')
  await read(pick('.at9-scroll')+'.scrollTop=0')
  await shot('advance')
  await click(pick('[data-step-next]'))
  await ready('开发验证')
  const runs=(await current()).tasks.map(t=>t.run)
  await click(button('回退至需求确认'))
  await read(stage+".scrollIntoView({block:'center'})")
  await shot('back')
  await click(button('确认回退'))
  await ready('需求确认')
  if(process.argv.includes('--changes109')){
    const type=async(label,value)=>{
      const el=pick('[aria-label="'+label+'"]')
      await click(el)
      await send('Input.insertText',{text:value})
      await until(el+'.value==='+JSON.stringify(value))
    }
    const change='订单筛选增加空值边界，仅复核影响，保留原输出'
    await click(button('登记变更'))
    await type('变更内容与原因',change)
    await click(button('保存变更'))
    const impact=state=>pick('[data-change-impact] [data-change-phase="P1"][data-change-state="'+state+'"]')
    const review=impact('recheck')
    await until(review+'?.clientWidth>0')
    const updated=await current(),last=updated.focus.changes.at(-1)
    assert.ok(last.planVersion&&last.seq>0)
    assert.equal(last.source,'user')
    assert.equal(last.note,change)
    assert.deepEqual(updated.tasks.map(t=>t.run),runs)
    await read(review+".scrollIntoView({block:'center'})")
    await shot('change109')
    await click(review+".querySelector('[data-change-keep]')")
    await type('核对依据','现有验收单已覆盖空值，无需重复派发')
    await click(button('确认沿用'))
    await until(impact('kept')+'?.clientWidth>0')
    await send('Page.reload',{ignoreCache:true})
    await until(pane+'?.clientWidth>0')
    await press('calls')
    await until(impact('kept')+'?.clientWidth>0')
    assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
    console.log('Stage change and explicit reuse preserved across reload, no replay OK')
  }
  await verify()
  await click(pick('[data-step-next]'))
  await ready('开发验证')
  if(process.argv.includes('--stage121')){
    const history=(await current()).requirements
    assert.ok(history.acceptances.some(a=>a.phase==='P0'&&a.runs.includes(runs[0])))
    const details=pick('[data-requirement-history]')
    await until(details+"?.textContent.includes('历史验收')")
    await read(details+".open=true")
    await read(details+".querySelector('details').open=true")
    await read(details+".scrollIntoView({block:'center'})")
    await shot('history121')
    await read(details+".open=false")
    console.log('Stage signoffs retain the execution that was accepted OK')
  }
  assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
  await verify()
  await until(stage+"?.textContent.includes('待归档')")
  await badge('archive','待归档 2/2')
  await click(button('完成并归档'))
  assert.equal((await current()).focus.notice,'已归档')
  console.log('Question rounds, step review, manual advance, return, no replay and archive OK')
}
