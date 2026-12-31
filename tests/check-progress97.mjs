import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

// Two team roots share the same team defaults but have independent bindings.
// Create each external fixture while the other room is on screen so the first
// visible snapshot includes the pending approval without opening the sidebar.
export async function checkSession143({api,send,click,read,until,from,to,parent,child,target}){
  const original={session:from,team:parent.team,bindingId:parent.bindingId}
  const branch={session:to,team:child.team,bindingId:child.bindingId}
  const base={...branch,workspaceId:child.workspaceId,scope:'team',patch:{approval:true}}
  const settings=()=>api('teamSettings',{...base,op:'status'})
  const {version}=await settings()
  const {confirmation}=await api('teamSettings',{...base,op:'preview',version})
  await api('teamSettings',{...base,op:'save',version,confirmation,confirmed:true})
  assert.equal((await settings()).approval,true)

  const query=selector=>'document.querySelector('+JSON.stringify(selector)+')'
  const card=query('.at-native-dock > .at143-approval')
  const option=selector=>card+'?.querySelector('+JSON.stringify(selector)+')'
  const once=option('[data-approval-key] button:last-child'),allow=option('.at143-session')
  const grantBanner=query('.at-native-dock :is(.at143-permission,.at143-granted,.at143-revoke)')
  const capture=async name=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/session143-'+name+'.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const open=async session=>{
    const row=query('[data-row-key="session:'+session+'"]')
    await until(row+'?.clientWidth>0')
    await click(row)
    // The dock itself is hidden by :empty when the original room has no cards.
    await until(query('[data-conversation-session="'+session+'"] .at-native-dock[data-at37-team]')+'!=null')
    assert.equal(await read(query('[data-conversation-session]')+'.dataset.conversationSession'),session)
  }
  const empty=async()=>{
    assert.equal(await read("document.querySelector('.at143-approval,.at143-reopen,.at143-revoke')===null"),true)
  }
  const expectCard=async(session,final=false)=>{
    const title=final?'是否接受成员交付？':'是否允许负责人委派？'
    await until(card+'?.innerText.includes('+JSON.stringify(title)+')&&'+once+'?.clientWidth>0&&'+once+'.disabled===false')
    assert.equal(await read("document.querySelectorAll('.at143-approval').length"),1)
    assert.equal(await read(card+".querySelectorAll('[data-approval-key]').length"),1)
    assert.equal(await read(card+".querySelector('.at143-option')"),null)
    assert.equal(await read("document.querySelector('dialog[open]')===null"),true)
    assert.equal(await read(card+".closest('[data-conversation-content]')?.dataset.conversationSession"),session)
    assert.ok(await read(card+'.getBoundingClientRect().top>innerHeight*.35&&'+card+'.getBoundingClientRect().bottom<=innerHeight'))
    if(final)assert.equal(await read(allow+'==null'),true)
    else await until(allow+"?.innerText.includes('本会话默认允许')&&"+allow+'.disabled===false')
  }
  const start=async(scope,goal)=>{
    const act=(op,params)=>api('groupWorkflow',{...scope,op,...params})
    const {id,version}=await act('draft',{goal,tasks:[{id:'A',member:target,task:goal}]})
    await act('confirm',{id,version,confirmed:true})
    const current=async()=> (await api('sessionInfo',{session:scope.session})).workflows.find(w=>w.id===id)
    for(let i=0;i<60;i++){
      const task=(await current()).tasks[0]
      if(task.status==='approval')return {current,run:task.run}
      assert.notEqual(task.status,'done',goal+' skipped final approval')
      await wait(150)
    }
    assert.fail(goal+' did not reach an approval')
  }
  const finish=async(session,{current,run},name)=>{
    await expectCard(session,true)
    const pending=await current()
    assert.equal(pending.tasks[0].status,'approval')
    assert.equal(pending.tasks[0].run,run)
    await capture(name)
    await click(once)
    await until('!'+card)
    for(let i=0;i<50;i++){
      const w=await current()
      if(w.state==='done'){
        assert.equal(w.tasks[0].run,run)
        assert.equal(w.tasks[0].versions.length,1)
        return
      }
      await wait(150)
    }
    assert.fail(name+' did not complete after accepting delivery')
  }

  await open(from)
  const first=await start(branch,'核对分支会话订单列数')
  await empty()
  await open(to)
  await expectCard(to)
  await open(from)
  await empty()
  await capture('other-room')
  await open(to)
  await expectCard(to)
  assert.equal((await first.current()).tasks[0].run,first.run)
  await capture('grant')
  await click(allow)
  await finish(to,first,'first-delivery')
  assert.equal((await settings()).sessionGrant,true)
  assert.equal(await read(grantBanner),null)
  assert.equal((await settings()).approval,true)

  const other=await start(original,'核对原会话订单编号')
  assert.equal(await read(card+'===null'),true)
  await open(from)
  await expectCard(from)
  assert.equal(await read(grantBanner),null)
  await click(option('.at143-note[data-team-control]'))
  const note=option('input[aria-label="审批备注"]')
  await click(note)
  await send('Input.insertText',{text:'仅检查本次订单编号'})
  await until(note+"?.value==='仅检查本次订单编号'")
  assert.equal(await read("getComputedStyle("+note+").borderTopWidth"),'0px','Only the DSH input wrapper owns the focus border')
  assert.ok(await read(note+".offsetHeight<="+note+".parentElement.clientHeight"))
  assert.equal(await read(card+".querySelectorAll('[data-approval-key]').length"),1)
  assert.equal(await read(card+".scrollWidth<="+card+".clientWidth"),true)
  assert.equal((await other.current()).tasks[0].status,'approval')
  await capture('other-approval')
  await click(once)
  await finish(from,other,'other-delivery')
  await empty()

  const next=await start(branch,'复核分支会话订单数量')
  await open(to)
  // No click between dispatch and delivery. The grant only covers delegation.
  await finish(to,next,'next-delivery')
  assert.equal(await read(grantBanner),null)
  if(!await read(query('.at9-side .at88-quick')+'?.clientWidth>0'))await click(query('button[aria-label=团队面板]'))
  await click(query('.at9-side [data-action=tools]'))
  await click(query('.at9-side .at90-open'))
  const field=s=>query('dialog.at90-center[open] '+s)
  await until(field('[data-scope=session]')+'?.disabled===false')
  await click(field('[data-scope=session]'))
  const permit=field('[data-setting=sessionGrant]')
  await until(permit+'?.checked===true')
  await capture('revoke')
  await click(permit)
  await until(field('.at90-save')+'?.disabled===false')
  await click(field('.at90-save'))
  await until(field('.at90-save')+"?.closest('dialog').innerText.includes('已保存')")
  await click(field('[aria-label=关闭配置中心]'))
  assert.equal((await settings()).sessionGrant,false)
  await empty()
  await open(from)
  const after=await start(branch,'撤销授权后核对订单日期')
  await open(to)
  await expectCard(to)
  await capture('ask-again')
  await click(once)
  await finish(to,after,'last-delivery')
  await empty()
  assert.equal((await settings()).approval,true)
  console.log('Session grant survived navigation, isolated sibling, preserved final approvals and asked again after revocation')
}

export async function openPlan144({click,until}){
  await click("document.querySelector('button[aria-label=添加文件或调用指令]')")
  const option="[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.includes('制定计划'))"
  await click(option)
  await until("document.querySelector('.at143-chat-review .at63-plan')?.clientWidth>0")
}
export async function checkPlanSettings({api,send,click,read,until,session,edit58}){
  const before=await api('sessionInfo',{session})
  const text=await read(edit58+'.innerText')
  assert.equal(await read("document.querySelector('.at144-author,.at143-approval,.at143-transcript,.at143-controls')===null"),true)
  if(process.argv.includes('--screenshots'))await writeFile('.sandbox/plan144-empty.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  await click("document.querySelector('button[aria-label=添加文件或调用指令]')")
  await until("document.querySelector('[role=option]')?.clientWidth>0")
  assert.equal(await read("[...document.querySelectorAll('[role=option]')].some(e=>e.textContent.includes('制定计划'))"),false)
  if(process.argv.includes('--screenshots'))await writeFile('.sandbox/plan144-plus.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await until("!document.querySelector('[role=option]')")
  assert.equal(await read(edit58+'.innerText'),text)
  const after=await api('sessionInfo',{session})
  assert.deepEqual(after.dispatchPolicy,before.dispatchPolicy)
  assert.deepEqual(after.workflows,before.workflows)
  console.log('Native plus command: draft text preserved, no writes, no persistent controls')
}
export async function checkPlanConversion({api,send,click,read,until,session}){
  const before=await api('sessionInfo',{session})
  await openPlan144({click,until})
  await click("document.querySelector('.at144-close')")
  await until("document.querySelector('.at144-author,.at143-approval,.at143-transcript,.at143-controls')===null")
  assert.deepEqual((await api('sessionInfo',{session})).workflows,before.workflows)
  await click("document.querySelector('[data-group-message^=\"u:\"] .at18-more')")
  await click("[...document.querySelectorAll('.at18-menu [role=menuitem]')].find(e=>e.textContent.includes('转为计划'))")
  await until("document.querySelector('.at143-chat-review .at63-plan')?.clientWidth>0")
  const pick=selector=>'document.querySelector('+JSON.stringify('.at144-author '+selector)+')'
  const goal=pick('[aria-label="本次总目标"]'),step=pick('[aria-label="T1 要求"]')
  const prompt=before.group.find(row=>row.mine&&row.key.startsWith('u:'))
  assert.equal(await read(goal+'.value'),prompt.text)
  await click(step)
  await send('Input.insertText',{text:'核对页面状态，记录操作结果'})
  if(await read(pick('.at144-grant')+'!=null')){
    await click(pick('.at144-grant'))
    const field=s=>"document.querySelector('dialog.at90-center[open] "+s+"')"
    await click(field('[data-setting=sessionGrant]'))
    await until(field('.at90-save')+'?.disabled===false')
    await click(field('.at90-save'))
    await click(field('.at95-grant'))
    await until(field('.at90-save')+'?.disabled===true&&'+field('.at90-save')+".closest('dialog').innerText.includes('已保存')")
    await click(field('[aria-label=关闭配置中心]'))
    await until(pick('.at144-grant')+'===null')
  }
  assert.equal(await read(step+'.value'),'核对页面状态，记录操作结果')
  const save=pick('.at144-foot .at9-primary')
  await until(save+"?.innerText==='保存草案'&&"+save+".disabled===false")
  for(const width of [1258,720]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:802,deviceScaleFactor:1,mobile:false})
    await wait(400)
    await read(goal+".closest('article').scrollIntoView({block:'center',behavior:'instant'})")
    await wait(150)
    assert.equal(await read("document.querySelectorAll('.at144-author').length===1&&!document.querySelector('.at143-approval')"),true)
    assert.ok(await read("Array.from(document.querySelectorAll('.at144-author,.at144-editor,.at144-foot,.at144-assignment')).every(e=>e.scrollWidth<=e.clientWidth+1)"))
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/plan144-'+(width===720?'narrow':'convert')+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  await click(save)
  await until("document.querySelector('.at143-approval')?.innerText.includes('确认并启动')")
  const after=await api('sessionInfo',{session})
  assert.equal(after.workflows.length,before.workflows.length+1)
  const created=after.workflows.find(w=>w.anchor===prompt.key)
  assert.equal(created.goal,prompt.text)
  assert.equal(created.draft[0].task,'核对页面状态，记录操作结果')
  assert.equal(created.tasks.length,0)
  assert.equal(after.projects.length,before.projects.length)
  assert.equal(after.dispatchPolicy.mode,before.dispatchPolicy.mode)
  console.log('Native composer clean until first message; converted, authorized and saved an anchored draft without dispatch')

}

// Runs inside the isolated DSH browser. Measure the time between dispatch
// and a verified DOM change plus synchronous layout, excluding frame wait.
async function measureAnswers144(modal){
  const list=modal.querySelector('.at143-body')
  const samples={fold:[],reopen:[],input:[],scroll:[]}
  const frame=()=>new Promise(ok=>requestAnimationFrame(ok))
  const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set
  const measure=async(kind,act,check)=>{
    await frame()
    const start=performance.now()
    act()
    await Promise.resolve()
    if(!check())await frame()
    if(!check())throw Error(kind+' did not take effect')
    list.getBoundingClientRect()
    samples[kind].push(performance.now()-start)
  }
  const rows=[...list.querySelectorAll('.at144-item')]
  const first=rows[0],get=selector=>first.querySelector(selector)
  for(let i=0;i<30;i++){
    await measure('reopen',()=>get('.at144-summary').click(),()=>get('textarea'))
    const area=get('textarea')
    const text=i%2?'核对金额':'按原表核对金额'
    await measure('input',()=>{
      setter.call(area,text)
      area.dispatchEvent(new Event('input',{bubbles:true}))
    },()=>area.value===text)
    await measure('fold',()=>get('.at144-done').click(),()=>get('.at144-preview')?.textContent.includes(text))
    const end=i%2===0
    await measure('scroll',()=>{list.scrollTop=end?list.scrollHeight:0},()=>end?list.scrollTop>0:list.scrollTop===0)
  }
  // Measure sustained scrolling separately, including frames between paints.
  samples.scrollFrame=[]
  let last=await frame()
  for(let n=1;n<=90;n++){
    list.scrollTop=(list.scrollHeight-list.clientHeight)*(1-Math.cos(n*Math.PI/15))/2
    const now=await frame()
    samples.scrollFrame.push(now-last)
    last=now
  }
  list.scrollTop=0
  return Object.fromEntries(Object.entries(samples).map(([kind,values])=>{
    const sorted=values.sort((a,b)=>a-b)
    const ms=n=>Math.round(n*100)/100
    return [kind,{n:values.length,p95:ms(sorted[Math.ceil(.95*values.length)-1]),max:ms(sorted.at(-1))}]
  }))
}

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
  const nativePlan="document.querySelector('[data-plan-review-key]')"
  const nativeButton=index=>"Array.from("+nativePlan+".querySelectorAll('section button')).at("+index+")"
  const showPlan=async()=>{
    await until(nativePlan+'?.innerText.includes("核对订单字段")')
    assert.equal(await read("!!document.querySelector('.at143-approval')?.clientWidth"),false)
    // Check again after the session and sidebar projections have polled.
    const badge="document.querySelector('[data-at56-status=approval]')"
    await until(badge+"?.closest('[data-row-key]')?.dataset.rowKey==="+JSON.stringify('session:'+session))
    await wait(450)
    const status=await api('sessionActivity',{sessions:[session],includeIdle:true})
    assert.equal(status.entries[0]?.state,'approval')
    assert.equal(await read("document.querySelectorAll('[data-plan-review-key]').length"),1)
    assert.equal(await read("[...document.querySelectorAll('.at143-approval')].some(el=>el.getClientRects().length>0)"),false)
    assert.equal(await read("!!document.querySelector('.at78-footer .at143-open')?.clientWidth"),false)
    const view=await data()
    assert.equal(view.nativePlanReview?.state,'asking')
    assert.ok(view.workflows.some(w=>w.id===view.nativePlanReview.id&&w.draft.length&&!w.tasks.length))
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/native-plan.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    return view.nativePlanReview
  }
  if(process.argv.includes('--operation30')){
    const reject=process.argv.includes('--reject30')
    await api('sessionPost',{...scope,target:lead,text:'OPS30 请让看图修复订单',requestId:'operation30'})
    const question="document.querySelector('[data-question-key]')"
    try{await until(question+"?.innerText.includes('提交、推送、发布、外发')")}
    catch(error){const v=await data();console.log(v.group.map(m=>m.text),v.dispatchAlerts,v.projects.length);throw error}
    assert.equal((await data()).projects.length,0)
    const text=await read(question+'.innerText')
    for(const label of ['本次允许','本会话默认允许，之后不再提醒','本团队默认允许，之后不再提醒','拒绝'])assert.ok(text.includes(label),text)
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/operation30.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click(question+".querySelectorAll('[role=radio]')["+(reject?3:1)+"]")
    if(process.argv.includes('--env30')){
      if(!await read(question+"?.innerText.includes('发布目标')"))
        await click(question+".querySelector('footer button:last-child:not(:disabled)')")
      await until(question+"?.innerText.includes('预发环境')")
      await click(question+".querySelectorAll('[role=radio]')[2]")
    }
    await click(question+".querySelector('footer button:last-child:not(:disabled)')")
    await until('!'+question)
    for(let i=0;i<50&&!reject&&!(await data()).projects.length;i++)await wait(100)
    await wait(800)
    const settings=await api('teamSettings',{...scope,workspaceId:child.workspaceId,op:'status',scope:'session'})
    assert.equal(settings.operationDefaults.entries.length,reject?0:4)
    if(!reject)assert.equal(settings.operationDefaults.entries.find(e=>e.action==='publish').target,
      process.argv.includes('--env30')?'staging':'test')
    if(process.argv.includes('--intent37')){
      const view=await data()
      const intent=view.group.find(m=>m.mine&&m.text?.includes('OPS30'))?.intent
      console.log('Native questions answered · environment',settings.operationDefaults.entries.find(e=>e.action==='publish')?.target,
        'intent',intent?.state,'jobs',view.projects.length,'alerts',view.dispatchAlerts?.map(a=>a.code))
      assert.equal(intent?.state,'started')
      assert.equal(intent.requiresConfirmation,false)
      assert.equal(view.dispatchAlerts?.length||0,0)
    }
    if(process.argv.includes('--plan30'))assert.ok((await data()).workflows[0].tasks[0].run)
    else assert.equal((await data()).projects.length,reject?0:1)
    const extra=await read(question+'?.innerText')||''
    if(extra)console.log('Follow-up question',extra)
    assert.doesNotMatch(extra,/操作授权|本团队默认允许|该操作涉及/)
    if(process.argv.includes('--plan30')){
      await click("document.querySelector('.at9-side .at88-quick [data-action=tools]')")
      await click("document.querySelector('.at90-open')")
      const revoke="document.querySelector('dialog.at90-center[open] [aria-label=撤销推送默认授权]')"
      await until(revoke+'?.clientWidth>0')
      await click(revoke)
      await until('!'+revoke)
      const after=await api('teamSettings',{...scope,workspaceId:child.workspaceId,op:'status'})
      assert.deepEqual(after.operationDefaults.entries.map(e=>e.action).sort(),['commit','publish','share'])
    }
    return
  }
  if(process.argv.includes('--dispatch152')){
    const once=process.argv.includes('--once152'),decline=process.argv.includes('--decline152')
    assert.equal((await data()).groupDelegate,false)
    await api('sessionPost',{...scope,target:lead,text:'PERMIT152 请让看图核对订单列数',requestId:'dispatch152'})
    const question="document.querySelector('[data-question-key]')"
    try{await until(question+"?.innerText.includes('本会话默认允许')")}
    catch(error){const v=await data();console.log(v.group.map(m=>m.text),v.dispatchAlerts,v.projects.length);throw error}
    assert.equal(await read("!!document.querySelector('.at143-approval')?.clientWidth"),false)
    assert.equal((await data()).projects.length,0)
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/dispatch152.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click(question+".querySelectorAll('[role=radio]')["+(decline?2:once?0:1)+"]")
    await click(question+".querySelector('footer button:last-child:not(:disabled)')")
    await until('!'+question)
    if(decline){
      await until("document.querySelector('[data-dispatch-check=rejected]')?.innerText.includes('拒绝')")
      const v=await data()
      assert.equal(v.sessionGrant,false)
      assert.equal(v.projects.length,0)
      assert.equal(v.dispatchAlerts?.length||0,0)
      return
    }
    let v
    for(let i=0;i<100;i++){
      v=await data()
      if(v.projects.length&&v.projects[0].receipt?.accepted)break
      await wait(100)
    }
    if(process.argv.includes('--retry152')){
      await wait(900)
      v=await data()
      assert.equal(await read('!!'+question),false)
    }
    assert.equal(v.sessionGrant,!once)
    assert.equal(v.dispatchAlerts?.length||0,0)
    assert.equal(v.projects.length,1)
    assert.equal(v.projects[0].receipt?.accepted,true,JSON.stringify(v.projects[0].receipt))
    return
  }
  if(process.argv.includes('--proof144')){
    await api('sessionPost',{...scope,target:lead,text:'PROOF144 请让看图补齐文件并修改订单',requestId:'proof144'})
    const element="document.querySelector('[data-dispatch-check=misrouted]')"
    await until(element+'?.clientWidth>0')
    const view=await data()
    const answer=view.group.find(m=>m.text?.includes('已按用户要求派发下去修改。'))
    assert.equal(answer?.dispatchCheck?.state,'misrouted')
    assert.equal(view.projects.filter(p=>p.anchor===answer.originKey).length,0)
    assert.equal(await read("document.querySelectorAll('[data-dispatch-check=misrouted]').length"),1)
    assert.equal(await read(element+".scrollWidth<="+element+".clientWidth"),true)
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/dispatch-proof.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    return
  }
  if(process.argv.includes('--nativePlan144')){
    const dual=process.argv.includes('--dual145')
    if(dual){
      const base={...scope,workspaceId:(await data()).workspaceId,scope:'team',patch:{approval:true}}
      const {version}=await api('teamSettings',{...base,op:'status'})
      const {confirmation}=await api('teamSettings',{...base,version,op:'preview'})
      await api('teamSettings',{...base,op:'save',version,confirmed:true,confirmation})
      await read(`(()=>{
        window.approvalFrames=[]
        function tick(){
          const visible=el=>el.clientWidth>0&&el.clientHeight>0&&getComputedStyle(el).visibility!=='hidden'
          const surfaces=[...document.querySelectorAll('[data-question-key],[data-plan-review-key],[data-approval-key],.at143-approval:not(:has([data-approval-key]))')]
            .filter(visible).map(el=>el.hasAttribute('data-plan-review-key')?'plan':el.hasAttribute('data-question-key')?'question':el.hasAttribute('data-approval-key')?'approval':'plugin')
          if(surfaces.length&&window.approvalFrames.at(-1)!==surfaces.join('+'))window.approvalFrames.push(surfaces.join('+'))
          window.approvalTick=requestAnimationFrame(tick)
        }
        tick()
      })()`)
    }
    await api('sessionPost',{...scope,target:lead,text:'PLANREC144 先给我制定核对订单的计划，等我确认',requestId:'nativePlan144'})
    const review=await showPlan()
    await click(nativeButton(-1))
    await until('!'+nativePlan)
    for(let i=0;i<55;i++){
      const w=(await data()).workflows.find(w=>w.id===review.id)
      if(w?.tasks[0]?.run){
        assert.equal(w.draft.length,0)
        assert.equal(w.tasks[0].versions.length,1)
        if(dual){
          const current=async()=> (await data()).workflows.find(plan=>plan.id===review.id)
          const card="document.querySelector('.at-native-dock [data-approval-key]')"
          for(const label of ['批准修复','仅允许本次','确认接受交付']){
            await until(card+"?.innerText.includes("+JSON.stringify(label)+")&&"+card+"?.getAttribute('aria-busy')==='false'")
            await wait(150)
            assert.equal(await read("document.querySelectorAll('[data-approval-key]').length"),1)
            assert.equal(await read(card+".scrollWidth<="+card+".clientWidth"),true)
            assert.equal((await current()).tasks[0].versions.length,1)
            if(label==='确认接受交付'){
              const frames=await read('cancelAnimationFrame(window.approvalTick);window.approvalFrames')
              console.log('Approval frame transitions',frames)
              assert.deepEqual(frames,['plan','approval'])
              // Also force each overlay marker to exist one paint before
              // the pending store publishes. Keep this probe separate
              // from the real DSH transitions measured above.
              const race=await read(`(()=>{
                const card=document.querySelector('.at-native-dock [data-approval-key]')
                const seat=card.closest('[data-composer-seat]'),shown=()=>!!card.getClientRects().length
                const controls=document.createElement('div')
                controls.className='at143-controls'
                controls.textContent='待你处理'
                card.closest('.at-native-dock').appendChild(controls)
                const results=['question','plan-review','approval'].map(kind=>{
                  const marker=document.createElement('div')
                  marker.setAttribute('data-'+kind+'-key','late-notification')
                  marker.textContent='probe'
                  seat.append(marker)
                  const yielded=!shown()&&!controls.getClientRects().length
                  marker.remove()
                  return yielded&&shown()&&!!controls.getClientRects().length
                })
                controls.remove()
                return results
              })()`)
              assert.deepEqual(race,[true,true,true])
              console.log('Same-seat overlay precedence',race)
            }
            await click(card+".querySelector('button:last-child')")
          }
          await until("!"+card)
          assert.equal((await current()).tasks[0].versions.length,1)
        }
        console.log('Native DSH review starts one member once')
        return
      }
      await wait(150)
    }
    assert.fail('native review did not start the approved plan')
  }
  if(process.argv.includes('--batch1441')){
    const modal="document.querySelector('.at-native-dock > .at143-approval')"
    const el=selector=>modal+'?.querySelector('+JSON.stringify(selector)+')'
    const advice=process.argv.includes('--advice144'),grouped=process.argv.includes('--groups144')
    const screenshot=async name=>{
      if(!process.argv.includes('--screenshots'))return
      await wait(200)
      const clip=await read("(()=>{const b="+modal+".getBoundingClientRect();return {x:b.x-4,y:b.y-4,width:b.width+8,height:b.height+8,scale:1.5}})()")
      await writeFile('.sandbox/choice-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
    }
    const messages=async()=> (await data()).group.filter(m=>m.mine&&m.text?.includes('【答复 #'))
    await api('sessionPost',{...scope,target:lead,text:'BATCH1441 核对订单并汇总',requestId:'batch1441'})
    await until(el('.at144-answer')+'?.clientWidth>0')
    assert.ok(await read('!document.activeElement.closest(".at144-batch")'),'Opening all editors must not steal focus')
    assert.ok(await read(el('.at144-submit-all')+".dataset.teamControl==='primary'"))
    assert.ok(await read(el('.at146-choice')+".classList.length>2"))
    const checkAlignment=async()=>{
      const aligned=await read(`Array.from(${modal}.querySelectorAll('.at144-item')).every(item=>{
        const field=item.querySelector('.at143-input').getBoundingClientRect()
        const options=Array.from(item.querySelectorAll('.at144-answer'),b=>b.getBoundingClientRect())
        return options.length>0&&options.every(b=>Math.abs(b.width-options[0].width)<1&&b.top===options[0].top)&&
          Math.abs(options[0].left-field.left)<1&&Math.abs(options.at(-1).right-field.right)<1&&
          item.scrollWidth<=item.clientWidth+1
      })`)
      assert.ok(aligned,'The choices must be equal in width and line up with their own input')
    }
    await checkAlignment()
    if(advice){
      assert.equal(await read(el('.at144-recommended')+"?.closest('button').innerText.includes('CSV')"),true)
      assert.equal(await read(el('.at144-recommended')+'.dataset.tone'),'success')
      assert.equal(await read(el('.at144-option-reason')+'?.textContent'),'可直接导入表格。')
      assert.equal(await read(el('[aria-pressed=true]')+'===null'),true)
      await screenshot('recommended')
      for(const width of [300,350]){
        await read(modal+".style.maxWidth='"+width+"px'")
        await checkAlignment()
        await screenshot('width-'+width)
      }
      await read(modal+".style.removeProperty('max-width')")
    }
    const editor="document.querySelector('[data-composer-card] [contenteditable=true]')"
    const extra="document.querySelector('.at-native-dock .at40-busy,.at40-focus,.at40-steer')"
    assert.equal(await read(extra+'===null'),true)
    await click(editor)
    await send('Input.insertText',{text:'保留给 DSH 的普通消息'})
    await until(editor+"?.innerText.includes('保留给 DSH 的普通消息')")
    assert.equal(await read(extra+'===null'),true)
    assert.equal(await read(el('.at144-submit-all')+'?.disabled'),true)
    const row=(i,selector)=>el('[data-answer-index="'+i+'"] '+selector)
    const count=process.argv.includes('--answers20')?20:process.argv.includes('--answers10')?10:grouped?5:2
    assert.equal(await read(modal+".querySelectorAll('.at144-item textarea').length"),count)
    assert.equal(await read(modal+".querySelectorAll('.at146-answer-field textarea[maxlength=\"4000\"]:enabled').length"),count)
    assert.ok(await read(el('.at144-pages')+'===null'))
    assert.ok(await read(el('.at143-input .at144-submit-all')+'===null'))
    assert.ok(await read(el('.at144-bottom .at144-submit-all')+'?.disabled'))
    assert.ok(await read(row(1,'.at144-question')+"?.textContent.includes('整理汇总')"))
    if(advice)assert.equal(await read(row(1,'.at144-recommended')+'===null'),true)
    if(count>2){
      await screenshot('start')
      const footerTop=await read(el('.at144-footer')+'.getBoundingClientRect().top')
      const body=el('.at143-body')
      assert.ok(await read(body+'.scrollHeight>'+body+'.clientHeight'))
      await read(body+'.scrollTo(0,100000)')
      assert.equal(await read(el('.at144-footer')+'.getBoundingClientRect().top'),footerTop)
      await screenshot('end')
      await read(modal+".style.maxWidth='300px'")
      await checkAlignment()
      await screenshot('narrow')
      await read(modal+".style.removeProperty('max-width')")
      await click(el('.at144-locate'))
      await until(row(0,'textarea')+'===document.activeElement')
    }
    await click(row(0,'.at144-answer'))
    await until(row(0,'.at144-summary')+'?.clientHeight>0')
    assert.equal(await read(row(0,'.at144-summary[data-disclosure-row]')+"?.getAttribute('aria-expanded')"),'false')
    assert.equal((await messages()).length,0)
    assert.equal(await read(row(0,'textarea')+'===null'),true)
    await click(row(0,'.at144-summary'))
    await until(row(0,'textarea')+'===document.activeElement')
    assert.equal(await read(row(0,'.at144-answer')+".getAttribute('aria-pressed')"),'true')
    for(const [i,text] of ['核对金额','汇总按月'].entries()){
      assert.equal(await read(row(i,'textarea')+'.placeholder'),'请输入第 '+(i+1)+' 题的回答')
      await click(row(i,'textarea'))
      await send('Input.insertText',{text})
      await until(row(i,'textarea')+'.value==='+JSON.stringify(text))
      if(!i){
        assert.equal(await read(el('.at144-submit-all')+'?.disabled'),true)
        for(const key of [{key:'Enter',isComposing:true},{key:'Enter',keyCode:229},{key:'Enter',shiftKey:true},{key:' '}]){
          await read(row(0,'textarea')+".dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,..."+JSON.stringify(key)+"}))")
          assert.ok(await read(row(0,'textarea')+'===document.activeElement'))
        }
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
        await until(row(1,'textarea')+'===document.activeElement')
        assert.equal((await messages()).length,0)
      }
    }
    await click(row(1,'.at144-answer'))
    await until(row(1,'.at144-summary')+'?.clientHeight>0')
    assert.ok(await read(row(0,'.at144-preview')+".textContent.includes('核对金额')"))
    assert.ok(await read(row(1,'.at144-preview')+".textContent.includes('汇总按月')"))
    await click(row(1,'.at144-summary'))
    await until(row(1,'textarea')+'===document.activeElement')
    assert.equal(await read(row(1,'textarea')+'.value'),'汇总按月')
    const pasteAnswer=async(i,width,color)=>{
      await read(`(()=>{
      const d=new DataTransfer(),c=document.createElement('canvas')
      c.width=${width};c.height=56
      const ctx=c.getContext('2d')
      ctx.fillStyle=${JSON.stringify(color)};ctx.fillRect(0,0,c.width,c.height)
      ctx.fillStyle='white';ctx.font='18px sans-serif';ctx.fillText('Q${i+1}',12,34)
      const bytes=Uint8Array.from(atob(c.toDataURL().split(',')[1]),v=>v.charCodeAt(0))
      d.items.add(new File([bytes],'b.png',{type:'image/png'}))
      return ${row(i,'textarea')}.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))
    })()`)
      const img=row(i,'.at143-thumbs img')
      await until(img+'?.naturalWidth==='+width)
      return read(img+'.src')
    }
    const removed=await pasteAnswer(1,82,'#7857a4')
    assert.equal(await read(row(0,'.at143-thumbs img')+'===null'),true)
    await click(row(1,'.at143-thumbs button[data-variant=thumbnail]'))
    const preview='document.querySelector(\'[role="dialog"][aria-modal="true"] img[alt="回答图片 1"]\')'
    await until(preview+'?.naturalWidth>0')
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await until('!'+preview)
    assert.equal(await read(row(1,'textarea')+'?.value'),'汇总按月')
    await screenshot('thumbnail')
    await click(row(1,'.at143-remove'))
    await until(row(1,'.at143-thumbs img')+'===null')
    assert.equal((await messages()).length,0)
    const expected=[]
    if(count>2)expected[1]=await pasteAnswer(1,112,'#295490')
    await click(row(1,'.at144-done'))
    await until(row(1,'.at144-summary')+'?.clientHeight>0')
    if(count>2){
      // Paste in reverse order. A real host question should temporarily
      // cover this list without taking ownership of any team drafts.
      await click(row(0,'.at144-summary'))
      await until(row(0,'textarea')+'===document.activeElement')
      await read(row(0,'textarea')+'.select()')
      await send('Input.insertText',{text:'阶段核对金额'})
      expected[0]=await pasteAnswer(0,96,'#15645b')
      assert.ok(expected[0]!==expected[1]&&!expected.includes(removed))
      const {askDuringBatch146}=await import('./mock.mjs')
      askDuringBatch146()
      const hostQuestion="document.querySelector('[data-question-key]')"
      await until(hostQuestion+"?.innerText.includes('是否保留当前回答')")
      assert.ok(await read(modal+'?.hidden&&'+modal+'.clientWidth===0'))
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/choice-host.png',
        Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await click(hostQuestion+".querySelector('[role=radio]')")
      await click(hostQuestion+".querySelector('footer button:last-child:not(:disabled)')")
      await until('!'+hostQuestion+'&&'+modal+'?.clientWidth>0')
      for(const [i,text] of ['阶段核对金额','汇总按月'].entries()){
        if(await read('!!'+row(i,'.at144-summary')))await click(row(i,'.at144-summary'))
        await until(row(i,'.at143-thumbs img')+'?.naturalWidth>0')
        assert.ok(await read(row(i,'.at143-thumbs img')+'.src')===expected[i])
        assert.equal(await read(row(i,'textarea')+'.value'),text)
        assert.ok(await read(row(i,'.at144-answer')+".getAttribute('aria-pressed')==='true'"))
        await screenshot('returned-'+i)
        await click(row(i,'.at144-done'))
        await until(row(i,'.at144-summary')+'?.clientHeight>0')
      }
      assert.equal((await messages()).length,0)
      assert.ok(await read(editor+".innerText.includes('保留给 DSH 的普通消息')"))
      await screenshot('partial')
      const performance=await read('('+measureAnswers144.toString()+')('+modal+')')
      console.log('Reply list',count,'questions · dispatch to layout ms',JSON.stringify(performance))
      for(const result of Object.values(performance))assert.ok(result.p95<100,'Slow reply interaction')
      // Leave question 5 blank and scroll all the way past it.
      for(let i=2;i<count;i++)if(i!==4){
        await click(row(i,'.at144-answer'))
        await until(row(i,'.at144-summary')+'?.clientHeight>0')
      }
      await read(el('.at143-body')+'.scrollTo(0,100000)')
      assert.ok(await read(el('.at144-submit-all')+'.disabled'))
      await click(el('.at144-locate'))
      await until(row(4,'textarea')+'===document.activeElement')
      assert.ok(await read(row(4,'textarea')+'.getBoundingClientRect().bottom<='+el('.at144-footer')+'.getBoundingClientRect().top'))
      await screenshot('missing')
      await send('Input.insertText',{text:'存到项目目录'})
      await until(el('.at144-submit-all')+'?.disabled===false')
      await click(row(4,'.at144-done'))
      await until(row(4,'.at144-summary')+'?.clientHeight>0')
      assert.equal(await read(modal+".querySelectorAll('.at144-summary').length"),count)
      assert.equal(await read(el('.at144-locate')+'===null'),true)
      assert.equal((await messages()).length,0)
    }
    await screenshot('filled')
    if(count===10){
      // One click must still reach Send when leaving the last text editor.
      await click(row(4,'.at144-summary'))
      await until(row(4,'textarea')+'===document.activeElement')
      assert.equal(await read(row(4,'textarea')+'.value'),'存到项目目录')
    }
    await click(el('.at144-submit-all'))
    await until("document.body.innerText.includes('BATCH1441-accepted')")
    const sent=await messages()
    assert.equal(sent.length,1)
    assert.equal(sent[0].text.match(/\n答：/g).length,count)
    if(count>2){
      assert.match(sent[0].text,/导出到哪里？\s*答：存到项目目录/)
      const {batchUploads146}=await import('./mock.mjs')
      assert.equal(batchUploads146.length,1)
      assert.equal(batchUploads146[0].length,2)
      // DSH normalizes uploaded JPEGs. Compare full decoded pixels against
      // each final preview in order, allowing a small re-encoding difference.
      const differences=await read(`(async()=>{
        const raster=async src=>{
          const img=new Image();img.src=src;await img.decode()
          const canvas=document.createElement('canvas')
          canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
          const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0)
          return ctx.getImageData(0,0,canvas.width,canvas.height)
        }
        const expected=${JSON.stringify(expected)},actual=${JSON.stringify(batchUploads146[0])}
        return Promise.all(actual.map(async (url,i)=>{
          const [a,b]=await Promise.all([raster(url),raster(expected[i])])
          if(a.width!==b.width||a.height!==b.height)return {width:a.width,height:a.height}
          return a.data.reduce((sum,v,j)=>sum+Math.abs(v-b.data[j]),0)/a.data.length
        }))
      })()`)
      assert.ok(differences.every(delta=>delta<5),'Only the two final previews, in question order '+JSON.stringify(differences))
      assert.match(sent[0].text,/核对金额\n请查看附图 1。\n2\. 如何整理汇总[\s\S]*汇总按月\n请查看附图 2。/)
      assert.doesNotMatch(sent[0].text,/阶段核对金额|保留并返回/)
      console.log('Host question returned both independent drafts, two revised pictures delivered once in question order')
    }
    assert.match(sent[0].text,/检查订单[\s\S]*核对金额[\s\S]*整理汇总[\s\S]*汇总按月/)
    assert.equal((await data()).group.find(m=>m.intent?.goal==='核对订单和汇总')?.intent.state,'answered')
    await until('!'+modal+"&&!document.querySelector('.at143-reopen')")
    assert.ok(await read(editor+".innerText.includes('保留给 DSH 的普通消息')"))
    if(advice){
      assert.match(sent[0].text,/我选择 A「PDF」/)
      assert.doesNotMatch(sent[0].text,/推荐|导入表格/)
      await api('sessionPost',{...scope,target:lead,text:'PLANREC144 先给我制定核对订单的计划，等我确认',requestId:'planrec144'})
      const review=await showPlan()
      await click(nativeButton(-2))
      await until("!"+nativePlan+"&&document.querySelector('.at143-reopen')?.clientWidth>0")
      await until("document.querySelector('.at78-footer .at143-open')?.clientWidth>0")
      assert.ok((await data()).workflows.find(w=>w.id===review.id)?.draft.length)
      await click("document.querySelector('.at143-reopen')")
      await until(el('.at144-plan-options .at144-recommended')+'?.clientWidth>0')
      assert.ok(await read(el('.at144-recommended')+"?.closest('button').innerText.includes('确认并启动')"))
      assert.equal(await read(el('.at144-option-reason')+'?.textContent'),'先查金额能缩小排查范围。')
      assert.ok(await read(el('.at144-recommended')+"?.closest('button').contains("+el('.at144-option-reason')+")"))
      assert.ok(await read(modal+'.scrollWidth<='+modal+'.clientWidth+1'))
      await screenshot('draft')
    }
    console.log('Native composer preserved without extra send controls. One reply to all questions; original prompt resolved, no stale badge.')
    return
  }
  const originalPolicy=(await data()).dispatchPolicy
  await press('calls')
  assert.equal(await read("document.querySelector('[data-progress-mode],.at64-policy,.at143-list')===null"),true)
  assert.equal(await read(button('新建计划')+'!=null'),false)
  await api('sessionPost',{...scope,target,text:'核对本轮交付清单',requestId:'qa97'})
  await until("document.querySelector('.at19-history .at9-count')?.textContent==='2'")
  assert.equal(await read(pick('.at19-tree > .at26-sectionHead')+'===null'),true)
  await until(pick('.at19-active')+'?.clientWidth>0&&'+pick('.at19-history')+'?.clientWidth>0')
  await shot('groups')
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
  assert.deepEqual((await data()).dispatchPolicy,originalPolicy)
  assert.equal((await data()).dispatchPolicy.stepwise,false)
  if(process.argv.includes('--continueMany')){
    const ids=[]
    for(let i=1;i<=3;i++){
      const draft=await act('draft',{stepwise:true,goal:'并行计划 '+i+' · 主会话继续时只恢复选中计划',tasks:[
        {id:'A',task:'第一步核对'+i,member:target},{id:'B',task:'第二步汇总'+i,member:target,after:['A']}]})
      ids.push(draft.id)
      await act('confirm',{...draft,confirmed:true})
      let current
      for(let n=0;n<120;n++){
        current=await data()
        if(current.workflows.find(w=>w.id===draft.id)?.focus?.ready)break
        await wait(180)
      }
      const w=current.workflows.find(w=>w.id===draft.id)
      assert.ok(w.focus.ready)
      const control=current.workControls.find(h=>h.anchor===w.anchor)
      await api('groupWork',{...scope,op:'hold',version:control.version,anchor:w.anchor,confirmed:true})
    }
    const select="document.querySelector('.at-native-dock .at144-resume select')"
    const button="document.querySelector('.at-native-dock .at144-continue')"
    await until(select+'?.options.length===3')
    assert.equal(await read("document.querySelectorAll('.at144-continue').length"),1)
    assert.equal(await read(select+'.parentElement.scrollWidth<='+select+'.parentElement.clientWidth'),true)
    const before=(await data()).workflows
    const id=ids[1]
    await read("(()=>{const s="+select+";s.value="+JSON.stringify(id)+";s.dispatchEvent(new Event('change',{bubbles:true}))})()")
    await until(select+'.value==='+JSON.stringify(id))
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/resume-many.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click(button)
    await until("document.querySelector('.at143-open-review')?.clientWidth>0")
    const after=(await data()).workflows
    for(const key of ids){
      const w=after.find(w=>w.id===key)
      assert.equal(!!w.held,key!==id)
      assert.equal(w.tasks[0].run,before.find(x=>x.id===key).tasks[0].run)
      assert.ok(!w.tasks[1].run&&!w.focus.accepted)
    }
    console.log('3 paused plans, one control, only the selected plan was released, no bypass or duplicate')
    return
  }
  if(process.argv.includes('--unblock143')){
    const dialog="document.querySelector('.at-native-dock > .at143-approval')"
    const chat="document.querySelector('[data-chat-flow] .at143-chat-review')"
    const box=s=>(/^\.at143-(view-|detail|log|checks|more|evidence-images)|^\.at31-/.test(s)?chat:dialog)+'?.querySelector('+JSON.stringify(s)+')'
    const picture=async name=>{
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/recover-'+name+'.png',
        Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    }
    for(const mode of ['review','accept','stop']){
      const draft=await act('draft',{goal:'卡点恢复 '+mode,tasks:[
        {id:'A',task:'检查导出列数 FAIL143',member:target,kind:'verify',acceptance:['实际读到七列']},
        {id:'B',task:'汇总列数',after:['A'],member:target}
      ]})
      const current=async()=> (await data()).workflows.find(w=>w.id===draft.id)
      await act('confirm',{id:draft.id,version:draft.version,confirmed:true})

      const alert="document.querySelector('.at143-check-alert button')"
      await until(alert+'!=null')
      const initial=await current()
      assert.equal(initial.tasks[0].quality.status,'failed')
      assert.ok(!initial.tasks[1].run)
      await until(dialog+'?.clientWidth>0')
      assert.equal(await read(pick('.at143-checks,.at31-halt,.at31-hold,.at97-stage,.at-step-review,.at63-plan textarea')+'===null'),true)
      if(mode==='accept'){
        await click(box('.at143-later'))
        const resume="document.querySelector('.at-native-dock .at144-continue')"
        await until(resume+"?.innerText==='继续计划'")
        await click(resume)
        await until(box('.at143-accept')+'?.clientWidth>0')
        const unchanged=await current()
        assert.ok(!unchanged.tasks[1].run&&unchanged.tasks[0].quality.status==='failed')
      }
      if(mode==='review'){
        const tab=name=>box('.at143-view-'+name)
        await until(tab('log')+'?.clientWidth>0')
        assert.equal(await read(pick('.at143-diagnosis,.at143-checks,.at143-submit')+'===null'),true)
        await picture('choices')
        await click(tab('cause'))
        await until(box('.at143-detail')+"?.innerText.includes('缺少列数证据')")
        assert.ok(await read(box('.at143-detail')+".innerText.includes('实际读到七列')"))
        await click(tab('actual'))
        await until(box('.at143-detail')+"?.innerText.includes('验收依据')")
        await picture('actual')
        await click(tab('advice'))
        await until(box('.at143-detail')+"?.innerText.includes('补充并重验')")
        await picture('advice')
        await click(tab('log'))
        await until(box('.at143-log [role=listitem]')+'?.clientWidth>0')
        await picture('log')
        assert.equal(await read("!!document.querySelector('dialog[open]')"),false)
        await click(tab('log'))
        const answer=box('.at143-reply textarea')
        await until(answer+'?.clientWidth>0')
        assert.equal(await read(answer+'.placeholder'),'请输入回答')
        assert.equal(await read(dialog+".lastElementChild.classList.contains('at143-reply')"),true)
        assert.equal(await read(box('.at143-custom')+'===null'),true)
        const editor="document.querySelector('[data-composer-card] [contenteditable=true]')"
        await click(editor)
        await send('Input.insertText',{text:'请给我导出表头的数据来源'})
        await until(editor+"?.innerText.includes('请给我导出表头的数据来源')")
        await read(answer+'.focus()')
        await send('Input.insertText',{text:'不要覆盖已有草稿'})
        await click(box('.at143-send'))
        // A direct answer has its own host receipt. It leaves a separate
        // composer draft intact and cannot approve the pending verdict.
        await until('!'+dialog)
        await until("document.querySelector('[data-chat-flow]')?.innerText.includes('不要覆盖已有草稿')")
        assert.ok(await read(editor+".innerText.includes('请给我导出表头的数据来源')"))
        assert.equal((await current()).tasks[0].quality.status,'failed')
        await click(alert)
      }
      if(mode==='stop'){
        await click(box('.at143-more'))
        await click(box('.at31-halt'))
        await click(box('.at31-confirm'))
        await until('!'+dialog+'&&!'+alert)
        const stopped=await current()
        assert.equal(stopped.held,'本次工作已停止')
        assert.equal(stopped.tasks[0].quality.status,'failed')
        assert.ok(!stopped.tasks[1].run)
        await until(pick('.at19-history')+'?.clientWidth>0')
        await click(pick('.at19-history'))
        await until(pick('.at19-history-list')+"?.innerText.includes('卡点恢复 stop')")
        console.log('Failed plan moved to history by explicit stop only, no downstream run')
        continue
      }
      assert.equal(await read(dialog+"?.querySelector('.at143-diagnosis,.at143-checks,.at63-plan,.at9-plain')===null"),true)
      const form=''
      await until(box(form+'.at143-'+mode)+'?.clientWidth>0')
      await click(box(form+'.at143-'+mode))
      if(mode==='review'){
        const field=box('.at143-checks .at143-check textarea')
        await until(field+'?.clientWidth>0')
        await read(field+'.focus()')
        await send('Input.insertText',{text:'已核实页面列数等于七'})
        await read(`(()=>{
          const canvas=document.createElement('canvas'),dt=new DataTransfer()
          canvas.width=380;canvas.height=88
          const c=canvas.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,380,88)
          c.font='18px sans-serif';c.fillStyle='#143a55';c.fillText('导出预览　7 列',10,30)
          c.font='14px sans-serif';c.fillText('编号　品名　数量　单价　渠道　日期　备注',10,64)
          dt.items.add(new File([Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),v=>v.charCodeAt(0))],'proof.png',{type:'image/png'}))
          return ${field}.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))
        })()`)
        const img=box('.at143-evidence-images img')
        await until(img+'?.naturalWidth>0')
        await click(img)
        await picture('proof')
        await click(box('.at143-evidence-images img'))
        await click(box('.at143-evidence-images img')+'.parentElement.nextElementSibling')
        await until('!'+img)
        assert.equal(await read(field+'.value'),'已核实页面列数等于七')
      }
      await until(box(form+'.at143-submit')+'?.disabled===false')
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/recover-'+mode+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await click(box(form+'.at143-submit'))
      let final
      for(let n=0;n<60;n++){
        final=await current()
        if(final.state==='done')break
        await wait(150)
      }
      assert.equal(final.state,'done',JSON.stringify(final.tasks.map(t=>[t.id,t.status,t.quality,t.reason]))+await read(box('.at143-checks')+'?.innerText'))
      assert.equal(final.tasks[0].run,initial.tasks[0].run)
      assert.equal(final.tasks[0].quality.previous.status,'failed')
      assert.equal(final.tasks[1].versions.length,1)
      assert.equal(final.tasks[1].status,'done')
      await until('!'+alert)
      if(await read(dialog+'!=null'))await click(box('.at143-later'))
      console.log(mode,'failed verdict retained and B completed once, A never replayed')
    }
    return
  }
  if(process.argv.includes('--consent143')){
    const base={...scope,workspaceId:(await data()).workspaceId,scope:'team',patch:{approval:true}}
    const {version}=await api('teamSettings',{...base,op:'status'})
    const {confirmation}=await api('teamSettings',{...base,version,op:'preview'})
    await api('teamSettings',{...base,op:'save',version,confirmed:true,confirmation})
    const draft=await act('draft',{goal:'授权提醒',tasks:[{id:'A',member:target,task:'核对订单列数'}]})
    await act('confirm',{id:draft.id,version:draft.version,confirmed:true})
    await press('tools')
    await until(pick('.at90-open')+'?.clientWidth>0')
    assert.equal(await read(pick('.at88-tools')+".innerText.includes('负责人默认授权')"),false)
    assert.equal(await read(pick('.at143-default')+'===null'),true)
    await shot('tools')
    const modal="document.querySelector('.at-native-dock > .at143-approval')"
    const approve=modal+"?.querySelector('[data-approval-key] button:last-child')"
    await until(approve+'?.clientWidth>0')
    assert.equal(await read("!!document.querySelector('dialog[open]')"),false)
    assert.equal(await read(modal+".closest('[data-conversation-content]')?.dataset.conversationSession"),session)
    assert.ok(await read(modal+".getBoundingClientRect().height<innerHeight*.29"))
    assert.ok(await read(modal+".getBoundingClientRect().top>innerHeight*.35"))
    await click(modal+".querySelector('.at143-later')")
    await until("document.querySelector('.at143-reopen')?.clientWidth>0")
    assert.equal(await read("document.querySelector('.at143-reopen').innerText"),'继续计划')
    await click("document.querySelector('.at143-reopen')")
    await until(approve+'?.clientWidth>0')
    assert.match(await read(modal+'.innerText'),/是否允许负责人委派？/)
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/approval143.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click(modal+".querySelector('.at143-settings')")
    const config="document.querySelector('dialog[aria-label=配置中心][open]')"
    await until(config+"?.querySelector('.at143-grant')?.clientWidth>0")
    assert.ok(await read(config+".innerText.includes('负责人默认授权')"))
    await click(config+".querySelector('.at143-grant')")
    await until(config+"?.querySelector('.at90-save')?.disabled===false")
    await click(config+".querySelector('.at90-save')")
    await click(config+".querySelector('.at95-grant')")
    await until(config+"?.innerText.includes('已保存团队默认设置')")
    await click(config+".querySelector('[aria-label=关闭配置中心]')")
    await until(approve+'?.clientWidth>0')
    assert.equal((await api('teamSettings',{...base,op:'status'})).approval,false)
    await click(approve)
    await until(modal+"?.innerText.includes('是否接受成员交付？')&&"+approve+'?.clientWidth>0')
    const md="document.querySelector('.at143-chat-review .at144-review-text .at38-markdown')"
    await until(md+"?.querySelector('h2')?.textContent.includes('订单核对结果')")
    for(const tag of ['li','table','pre'])assert.ok(await read(md+".querySelector('"+tag+"')?.clientWidth>0"),tag)
    assert.ok(!await read(md+".innerText.includes('~~~markdown')"))
    if(process.argv.includes('--screenshots')){
      await read(md+".scrollIntoView({block:'center'})")
      await wait(250)
      await writeFile('.sandbox/delivery-markdown.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    }
    await click(approve)
    await until('!'+modal)
    for(let i=0;i<40;i++){
      const w=(await data()).workflows.find(w=>w.id===draft.id)
      if(w.state==='done'){
        const direct=await act('draft',{goal:'后续直接委派',tasks:[{id:'One',member:target,task:'复核订单数量'}]})
        await act('confirm',{id:direct.id,version:direct.version,confirmed:true})
        for(let j=0;j<45;j++){
          const live=(await data()).workflows.find(row=>row.id===direct.id)
          assert.notEqual(live.tasks[0].status,'approval')
          if(live.state==='done'){
            assert.equal(live.tasks[0].versions.length,1)
            console.log('Two approvals handled, default approved with preview, next task executed directly')
            return
          }
          await wait(200)
        }
        assert.fail('default did not allow new work')
      }
      await wait(200)
    }
    assert.fail('plan did not finish')
  }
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
      const history="document.querySelector('[data-chat-flow] .at143-chat-review [data-requirement-history]')"
      assert.equal(await read(pick('[data-requirement-history]')+'===null'),true)
      await until(history+'?.clientWidth>0')
      if(!await read(history+'.open'))await click(history+".querySelector('summary')")
      const live=history+"?.querySelector('[data-current-conditions]')"
      await until(live+"?.dataset.currentConditions==='1'")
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
      await until("document.querySelector('[data-chat-flow] .at143-chat-review [data-requirement-history]')?.clientWidth>0")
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
  assert.equal(await read(pick('[aria-label="整体计划逐步验收"]')+'===null'),true)
  const continuing=process.argv.includes('--continue144')
  const resume="document.querySelector('.at-native-dock .at144-continue')"
  const repeated=process.argv.includes('--confirm1441')
  const titles=repeated?Array.from({length:8},(_,i)=>'核对批次'+(i+1)):['需求确认','开发验证']
  const draft=await act('draft',{stepwise:true,goal:'订单筛选与导出',tasks:titles.map((title,i)=>({
    id:'Task'+i,phase:'P'+i,phaseTitle:title,member:target,task:title+' · 核对订单筛选',after:i?['Task'+(i-1)]:[]
  }))})
  const current=async()=> (await data()).workflows.find(w=>w.id===draft.id)
  const modal="document.querySelector('.at-native-dock > .at143-approval')"
  const transcript="document.querySelector('[data-chat-flow] .at143-chat-review')"
  const inside=s=>transcript+'?.querySelector('+JSON.stringify(s)+')'
  const option=s=>modal+'?.querySelector('+JSON.stringify(s)+')'
  const action=label=>"[...("+modal+"?.querySelectorAll('button')||[])].find(e=>e.clientWidth&&!e.disabled&&e.innerText==="+JSON.stringify(label)+")"
  const stage=inside('.at97-stage')
  const graphOnly=async()=>{
    assert.equal(await read(pick('.at97-stage,.at-step-review,.at-step-preview,.at143-checks,.at31-hold,.at31-halt,.at26-controls,.at63-plan textarea,[data-requirement-history]')+'===null'),true)
  }
  const capture=async name=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/progress97-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  // The external fixture creates a draft while the room is idle. Trigger a fresh
  // room snapshot, then complete the review with the progress tab closed.
  await press('tools')
  await until(action('确认并启动')+'!=null')
  assert.equal(await read(transcript+"?.innerText.includes('订单筛选与导出')"),true)
  assert.equal(await read(modal+"?.textContent.includes('订单筛选与导出')"),false)
  assert.equal(await read(option('.at63-plan,[data-requirement-history],.at-step-preview,.at9-plain')+'===null'),true)
  if(continuing)assert.equal(await read(resume+'===null'),true)
  await capture('draft')
  assert.equal((await current()).tasks.length,0)
  await graphOnly()
  await click(action('确认并启动'))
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
    await until(inside('.at-step-review [data-step-review]')+'?.clientWidth>0')
    await graphOnly()
    assert.equal((await current()).focus.accepted,false)
  }
  const verify=async(only=false)=>{
    const accept=option('[data-step-accept]')
    // The new stage can appear in the transcript before its decision dock
    // mounts. Wait for either action and still reject premature acceptance.
    await until(option('.at143-open-review')+'?.disabled===false||'+accept+'?.disabled===false')
    assert.equal(await read(accept+'===null'),true)
    await until(option('.at143-open-review')+'?.disabled===false')
    await click(option('.at143-open-review'))
    await until(inside('[data-step-review][open] .at-step-preview')+'?.clientWidth>0')
    await until(accept+'?.disabled===false')
    assert.equal(await read(option('[data-step-review],.at-step-preview,.at63-plan')+'===null'),true)
    assert.ok(await read(accept+'.getBoundingClientRect().top>0&&'+accept+'.getBoundingClientRect().bottom<innerHeight'))
    const back=option('.at143-step-back')
    if(await read(back+'!=null')){
      const layout=await read('(()=>{const a='+accept+'.getBoundingClientRect(),b='+back+'.getBoundingClientRect(),p='+modal+'.getBoundingClientRect();return {aligned:Math.abs(a.top-b.top)<2,separated:Math.abs(a.left-b.right-8)<1,compact:p.height<82}})()')
      assert.deepEqual(layout,{aligned:true,separated:true,compact:true})
    }
    assert.equal(await read("document.querySelector('.at-native-dock :is(.at101-standalone,.at-step-focus)')===null"),true)
    await capture('review')
    await click(only?option('[data-step-only]'):accept)
  }
  if(repeated){
    for(const [n,title] of titles.entries()){
      await ready(title)
      const plan=await current()
      assert.equal(plan.tasks.filter(t=>t.run).length,n+1)
      assert.equal(plan.focus.phase,'P'+n)
      console.log('Waiting at',n+1,plan.snapshot?.reason)
      await verify()
    }
    await until('!'+modal)
    const final=await current()
    assert.equal(final.focus.notice,'已归档')
    assert.equal(new Set(final.tasks.map(t=>t.run)).size,titles.length)
    console.log('All repeated acceptances dispatched exactly once and archived')
    return
  }
  await ready('需求确认')
  await badge('review','待验收 1/2')
  await click(option('.at143-later'))
  await until('!'+modal)
  await press('calls')
  await graphOnly()
  await wheelTest('step')
  await click(pick('[data-flow-plan]'))
  await wheelTest('plan')
  await click(pick('[data-flow-live]'))
  await graphOnly()
  await press('tools')
  if(continuing){
    const row=resume+".closest('.at144-resume')"
    const p=await current()
    const hold=(await data()).workControls.find(h=>h.anchor===p.anchor)
    await api('groupWork',{...scope,op:'hold',anchor:p.anchor,version:hold.version,confirmed:true})
    await until(resume+"?.closest('.at144-resume')?.innerText.includes('暂停')")
    await capture('paused')
    await click(resume)
    await until(stage+"?.innerText.includes('待验收')||"+resume+"?.closest('.at144-resume')?.innerText.includes('验收')")
    const resumed=await current()
    assert.ok(!resumed.held&&!resumed.focus.accepted&&!resumed.tasks[1].run)
    assert.equal(resumed.tasks[0].run,p.tasks[0].run)
    if(await read(modal+'!=null'))await click(option('.at143-later'))
    await until('!'+modal)
    assert.equal(await read(row+'.scrollWidth<='+row+'.clientWidth'),true)
    await click(resume)
    await capture('reopened')
  }else await click("document.querySelector('.at143-reopen')")
  await ready('需求确认')
  assert.ok(!(await current()).tasks[1].run)
  await verify(true)
  await until(stage+"?.textContent.includes('待推进')")
  await badge('advance','待推进 1/2')
  await capture('advance')
  if(continuing){
    await until(resume+"?.innerText==='继续计划'")
    assert.equal(await read("document.querySelectorAll('.at-native-dock .at144-continue').length"),1)
    await read("(()=>{const b="+resume+";for(let i=0;i<50;i++)b.click()})()")
  }else await click(option('[data-step-next]'))
  await ready('开发验证')
  if(continuing){
    const before=(await current()).tasks.map(t=>t.run)
    assert.equal(new Set(before).size,2)
    await verify()
    await until('!'+modal+'&&!'+resume)
    const end=await current()
    assert.equal(end.focus.notice,'已归档')
    assert.deepEqual(end.tasks.map(t=>t.run),before)
    assert.deepEqual(end.tasks.map(t=>t.versions.length),[1,1])
    console.log('Unified continuation restored a hold, reopened review, advanced exactly once under 50 clicks and disappeared after archive')
    return
  }
  const runs=(await current()).tasks.map(t=>t.run)
  if(process.argv.includes('--changes109')){
    // A leaf has no completed downstream. The user must explicitly include
    // that step and see a fresh scope before DSH may offer confirmation.
    await click(inside('.at143-more'))
    await click(inside('.at143-flow > summary'))
    await click(inside('[data-workflow-pick="Task1"]'))
    await click(inside('.at42-history > summary'))
    await click(inside('.at42-preview-button'))
    await until(inside('.at42-preview')+"?.innerText.includes('没有已执行的下游')")
    assert.ok(await read(option('.at42-confirm')+'?.disabled'))
    await click(inside('.at42-preview label'))
    await until(action('确认重跑 1 步')+'!=null')
    assert.equal(await read(modal+".querySelectorAll('[data-approval-key]').length"),1)
    assert.equal(await read(option('.at143-step-back,.at143-open-review,[data-step-accept],[data-step-next]')),null)
    assert.ok(await read(inside('.at42-preview')+"?.innerText.includes('保留历史交付')"))
    await capture('rerun')
    const body=option('[data-approval-scroll]')
    await read(body+'.focus()')
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await until('!'+inside('.at42-preview')+'&&'+option('.at143-step-back')+'?.disabled===false')
    assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
    await click(inside('.at143-more'))
    console.log('Rerun scope requires explicit inclusion, Escape cancels without replay')
  }
  await click(action('回退上一步'))
  const confirmBack=action('确认回退')
  const rejectBack=action('拒绝')
  await until(confirmBack+'?.disabled===false')
  assert.equal(await read(modal+".querySelectorAll('[data-approval-key]').length"),1)
  assert.ok(await read(confirmBack+".closest('[data-approval-key]').contains("+rejectBack+")"))
  const style=await read('(()=>{const s=getComputedStyle('+confirmBack+');return [s.backgroundColor,s.opacity,s.cursor]})()')
  assert.notEqual(style[0],'rgba(0, 0, 0, 0)')
  assert.deepEqual(style.slice(1),['1','pointer'])
  assert.equal(await read(option('.at143-reply textarea')+'?.offsetHeight||0'),0)
  await wait(150)
  const spacing=await read('(()=>{const a='+confirmBack+'.getBoundingClientRect(),b='+rejectBack+'.getBoundingClientRect(),p='+modal+'.getBoundingClientRect(),card=document.querySelector("[data-composer-card]").getBoundingClientRect();return {width:p.width,height:p.height,buttonGap:a.left-b.right,delta:a.y+a.height/2-b.y-b.height/2,editorGap:card.top-p.bottom,inside:b.left>=p.left-1&&a.right<=p.right+1&&a.bottom<=p.bottom+1}})()')
  console.log('Back confirmation layout',spacing)
  assert.ok(spacing.inside&&spacing.buttonGap>=0&&spacing.buttonGap<=16&&Math.abs(spacing.delta)<1&&spacing.editorGap>=-1,JSON.stringify(spacing))
  await capture('back')
  await click(rejectBack)
  await until(confirmBack+'==null&&'+option('.at143-step-back')+'?.disabled===false')
  assert.equal((await current()).focus.phase,'P1')
  assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
  await click(action('回退上一步'))
  await click(action('确认回退'))
  await ready('需求确认')
  assert.equal((await current()).focus.phase,'P0')
  assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
  if(process.argv.includes('--changes109')){
    const type=async(label,value)=>{
      const el=inside('[aria-label="'+label+'"]')
      await click(el)
      await send('Input.insertText',{text:value})
      await until(el+'.value==='+JSON.stringify(value))
    }
    const change='订单筛选增加空值边界，仅复核影响，保留原输出'
    await click("[..."+transcript+".querySelectorAll('button')].find(e=>e.innerText==='登记变更')")
    await type('变更内容与原因',change)
    await click(action('保存变更'))
    const impact=state=>inside('[data-change-impact] [data-change-phase="P1"][data-change-state="'+state+'"]')
    const review=impact('recheck')
    await until(review+'?.clientWidth>0')
    const updated=await current(),last=updated.focus.changes.at(-1)
    assert.ok(last.planVersion&&last.seq>0)
    assert.equal(last.source,'user')
    assert.equal(last.note,change)
    assert.deepEqual(updated.tasks.map(t=>t.run),runs)
    await read(review+".scrollIntoView({block:'center'})")
    await capture('change109')
    await click(review+".querySelector('[data-change-keep]')")
    await type('核对依据','现有验收单已覆盖空值，无需重复派发')
    await click(action('确认沿用'))
    await until(impact('kept')+'?.clientWidth>0')
    await send('Page.reload',{ignoreCache:true})
    await until(pane+'?.clientWidth>0')
    await ready('需求确认')
    await until(impact('kept')+'?.clientWidth>0')
    assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
    console.log('Stage change and explicit reuse preserved across reload, no replay OK')
  }
  await verify()
  await ready('开发验证')
  if(process.argv.includes('--stage121')){
    const history=(await current()).requirements
    assert.ok(history.acceptances.some(a=>a.phase==='P0'&&a.runs.includes(runs[0])))
    const details=inside('[data-requirement-history]')
    await until(details+"?.textContent.includes('历史验收')")
    await click(details+".querySelector(':scope > summary')")
    await click(details+".querySelector(':scope details > summary')")
    await until(details+"?.querySelector('details[open] .at63-prior')?.clientWidth>0")
    await read(details+".scrollIntoView({block:'center'})")
    await capture('history121')
    await click(details+".querySelector(':scope > summary')")
    console.log('Stage signoffs retain the execution that was accepted OK')
  }
  assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
  if(process.argv.includes('--separate-finish')){
    await verify(true)
    const native="document.querySelector('[data-question-key]')"
    const advice="document.querySelector('.at25-advice')"
    const choose=async label=>{
      await until(native+"?.innerText.includes('已验收')&&"+native+".innerText.includes('推荐')")
      assert.equal(await read("!!document.querySelector('.at143-chat-review,.at143-approval')?.clientWidth"),false)
      assert.equal(await read(native+".querySelectorAll('[role=radio]').length"),3)
      await click("[..."+native+".querySelectorAll('[role=radio]')].find(el=>el.innerText.includes("+JSON.stringify(label)+"))")
      await click(native+".querySelector('footer button:last-child:not(:disabled)')")
      await until('!'+native)
    }
    await until(native+"?.clientWidth>0")
    await capture('archive-native')
    if(process.argv.includes('--archiveReply25')){
      const reply='请说明最后一步的验证范围，先不要归档。'
      await click(native+".querySelector('textarea')")
      await send('Input.insertText',{text:reply})
      await click(native+".querySelector('footer button:last-child:not(:disabled)')")
      await until('!'+native)
      const answers=async()=> (await data()).group.filter(m=>m.mine&&m.text.includes(reply)).length
      for(let i=0;i<50&&!await answers();i++)await wait(100)
      assert.equal(await answers(),1)
      await send('Page.reload',{ignoreCache:true})
      await until("document.querySelector('.at-native-dock[data-at37-team]')!=null")
      await wait(1400)
      assert.equal(await answers(),1)
      assert.equal(await read(native+'===null'),true)
      assert.notEqual((await current()).focus.notice,'已归档')
      assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
      console.log('Free reply delivered once to the leader. No archive, replay or repeated question after refresh.')
      return
    }
    await choose('稍后处理')
    await until(advice+'?.disabled===false')
    assert.notEqual((await current()).focus.notice,'已归档')
    await click(advice)
    await choose('查看详情')
    await until(stage+"?.textContent.includes('待归档')")
    await badge('archive','待归档 2/2')
    if(process.argv.includes('--archive23')){
      await until(action('完成并归档')+'!=null')
      const summary="document.querySelector('.at143-plan-summary .at101-standalone')"
      const details=option('.at143-locate')
      const dimensions=async(name,max)=>{
        const coords=await read('['+[modal,transcript,summary].join(',')+'].map(n=>[n.offsetWidth,n.offsetHeight,n.clientWidth,n.scrollWidth])')
        console.log('Archive layout',name,coords)
        assert.ok(coords[0][1]>0&&coords[0][1]<=max&&coords[0][3]<=coords[0][2]+1)
        assert.equal(coords[1][1],0)
        assert.ok(coords[2][1]>0&&coords[2][1]<52)
        assert.ok(await read(modal+".innerText.includes('订单筛选与导出')&&!document.querySelector('.at-step-focus')"))
        assert.equal(await read(details+".getAttribute('aria-expanded')"),'false')
        assert.equal(await read("document.body.innerText.includes('开发验证 · 等待你验收当前步骤')"),false)
        await capture('archive-'+name)
      }
      await until(summary+'?.open===false')
      await dimensions('narrow',80)
      await click(summary+".querySelector('summary')")
      await until(summary+"?.querySelector('.at101-stage')?.clientHeight>0")
      await click(summary+".querySelector('summary')")
      await click(details)
      await until(stage+"?.clientWidth>0&&"+details+".getAttribute('aria-expanded')==='true'")
      await capture('archive-expanded')
      await click(details)
      await until(transcript+'?.clientHeight===0')
      await click(action('回退上一步'))
      await until(inside('.at143-back-note')+'?.clientHeight>0')
      await click(rejectBack)
      await until(action('完成并归档')+'!=null')
      await click(action('稍后处理'))
      const reopen="document.querySelector('.at-native-dock .at143-reopen')"
      await until('!'+modal+'&&'+reopen+'?.clientWidth>0')
      await click(reopen)
      await until(advice+'?.disabled===false')
      await click("document.querySelector('.at25-details')")
      await until(action('完成并归档')+'!=null')
      assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
      await send('Emulation.setDeviceMetricsOverride',{width:2000,height:1000,deviceScaleFactor:1,mobile:false})
      await wait(380)
      await dimensions('wide',52)
      await send('Emulation.clearDeviceMetricsOverride')
      await wait(320)
    }
    await click(action('稍后处理'))
    await click("document.querySelector('.at-native-dock .at143-reopen')")
    await until(advice+'?.disabled===false')
    await click(advice)
    await choose('完成并归档')
    await until('!'+advice)
  }else await verify()
  await until('!'+modal+'&&!'+transcript)
  await graphOnly()
  assert.equal((await current()).focus.notice,'已归档')
  if(process.argv.includes('--archive23'))assert.deepEqual((await current()).tasks.map(t=>t.run),runs)
  console.log('Question rounds, step review, manual advance, return, no replay and archive OK')
}
