import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

// Use native DSH rows for two real team sessions. Every follow toggle is a
// pointer click in the left sidebar, including the inactive session.
export async function checkManual143({api,send,click,read,until,from,to,child,target,lead}){
  const scope={session:to,team:child.team,bindingId:child.bindingId}
  const info=session=>api('sessionInfo',{session})
  const activity=async session=>(await api('sessionActivity',{sessions:[from,to],includeIdle:true})).entries.find(r=>r.session===session)
  const query=selector=>'document.querySelector('+JSON.stringify(selector)+')'
  const row=id=>'[data-row-key="session:'+id+'"]'
  const badge=id=>query(row(id)+' [data-at56-status]')
  const title=id=>query(row(id)+' > span:nth-child(2)')
  const action=label=>"Array.from(document.querySelectorAll('[role=menuitem]')).find(b=>b.innerText.trim()==="+JSON.stringify(label)+")"
  const current=query('[data-conversation-session]')+'?.dataset.conversationSession'
  const moveAway=async()=>{await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:700,y:20});await wait(120)}
  const capture=async name=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/manual-'+name+'.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const open=async id=>{
    await click(query(row(id)+' > span:nth-child(2)'))
    await until(current+'==='+JSON.stringify(id))
  }
  const expect=async(id,follow,state,pending=0)=>{
    await moveAway()
    const marker=badge(id)
    await until(marker+'?.dataset.at56Status==='+JSON.stringify(state)+'&&'+
      marker+'.hasAttribute("data-at143-follow")==='+follow)
    assert.equal(await read(marker+'.closest("button")!=null'),false)
    const label=await read(marker+'.innerText')
    assert.doesNotMatch(label,/\n|标进度/)
    if(state==='done')assert.equal(label,'已完成')
    if(pending)assert.ok(label.includes(String(pending)),label)
    const geometry=await read("(()=>{const el="+title(id)+",b="+marker+",r=el.parentElement;return [getComputedStyle(el.firstElementChild).color,getComputedStyle(b).color,el.offsetWidth,r.offsetHeight,b.offsetHeight,el.getBoundingClientRect().right<=b.getBoundingClientRect().left+1]})()")
    if(geometry[5]!==true||geometry[4]>20||geometry[4]===0)await capture('layout')
    assert.ok(geometry[5]&&geometry[4]>0&&geometry[4]<=20,JSON.stringify(geometry))
    if(follow&&geometry[0]!=='rgb(105, 64, 188)')await capture('color')
    assert.equal(geometry[0]==='rgb(105, 64, 188)',follow,JSON.stringify(geometry))
    const saved=follow?'ongoing':undefined
    assert.equal((await info(id)).manualProgress,saved)
    const item=await activity(id)
    assert.equal(item.manualProgress,saved)
    assert.equal(item.state,state)
    assert.equal(item.pending||0,pending)
    return geometry
  }
  const toggle=async(id,follow,state='done',pending=0,more=false)=>{
    const active=await read(current)
    const before=await expect(id,!follow,state,pending)
    const point=await read("(()=>{const b="+title(id)+".getBoundingClientRect();return {x:b.left+10,y:b.top+b.height/2}})()")
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point})
    await wait(200)
    const actions=await read("Array.from("+query(row(id))+".querySelectorAll('button'),b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&b.getAttribute('aria-label')})")
    assert.ok(actions.includes('归档会话')&&actions.includes('置顶会话')&&actions.some(a=>a&&a.endsWith('的操作')),JSON.stringify(actions))
    if(more)await click(query(row(id)+' button[aria-label$="的操作"]'))
    else for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,button:'right',clickCount:1,...point})
    const entry=action(follow?'持续关注':'取消关注')
    await wait(320)
    if(!await read(entry+'?.clientWidth>0'))await capture('missing')
    await until(entry+'?.clientWidth>0')
    if(follow&&!pending)await capture('menu')
    await click(entry)
    await until('!'+entry)
    assert.equal(await read(current),active,'changing a title color must not open that session')
    const after=await expect(id,follow,state,pending)
    assert.deepEqual(after.slice(1),before.slice(1),'follow must leave status color, title width and row height alone')
  }
  const plan=async(goal,tasks,done)=>{
    const act=(op,params)=>api('groupWorkflow',{...scope,op,...params})
    const {id,version}=await act('draft',{goal,tasks})
    await act('confirm',{id,version,confirmed:true})
    for(let n=0;n<70;n++){
      const w=(await info(to)).workflows.find(w=>w.id===id)
      if(w&&done(w))return w
      await wait(150)
    }
    assert.fail('Workflow did not reach the expected state: '+goal)
  }

  // A native turn gives the fork a normal DSH trailing slot. Finish just
  // one assignment while the user still considers the overall work active.
  await api('sessionPost',{...scope,target:lead,text:'先核对订单，后续安排另行确认。',requestId:'manual143'})
  await until(badge(to)+'!=null')
  const complete=await plan('核对订单编号',[{id:'A',task:'核对订单编号列',member:target}],w=>w.state==='done')
  assert.equal(complete.tasks[0].status,'done')
  await expect(to,false,'done')
  await toggle(to,true)
  await expect(from,false,'done')
  await toggle(from,true,'done',0,true)
  const next=await plan('核对订单日期',[{id:'A',task:'核对订单日期列',member:target}],w=>w.state==='done')
  assert.notEqual(next.tasks[0].run,complete.tasks[0].run)
  await expect(to,true,'done')
  await open(from)
  await open(to)
  await send('Page.reload',{ignoreCache:true})
  await until(current+'==='+JSON.stringify(to))
  await expect(from,true,'done')
  await expect(to,true,'done')
  await capture('reloaded')
  await toggle(to,false,'done',0,true)
  await expect(from,true,'done')
  await capture('one-followed')
  const scheme=value=>send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value}]})
  await scheme('dark')
  await until("getComputedStyle("+title(from)+".firstElementChild).color==='rgb(195, 167, 255)'")
  assert.notEqual(await read("getComputedStyle("+title(to)+".firstElementChild).color"),'rgb(195, 167, 255)')
  await capture('dark')
  await scheme('light')
  await until("getComputedStyle("+title(from)+".firstElementChild).color==='rgb(105, 64, 188)'")
  await toggle(from,false)
  const {workflows}=await info(to)
  for(const original of [complete,next]){
    const result=workflows.find(w=>w.id===original.id)
    assert.equal(result.state,'done')
    assert.equal(result.tasks[0].run,original.tasks[0].run)
    assert.equal(result.tasks[0].versions.length,1)
  }
  console.log('Native context menu and ellipsis follow survived navigation and reload, siblings isolated, status unchanged')

  // Highlighting the title must never accept a failed check, dispose
  // of its inbox item, or start the dependent assignment.
  const failed=await plan('核对导出列数',[
    {id:'A',task:'检查导出列数 FAIL143',member:target,kind:'verify',acceptance:['实际读到七列']},
    {id:'B',task:'汇总列数',after:['A'],member:target}
  ],w=>w.tasks[0]?.quality?.status==='failed')
  const auto=await activity(to)
  assert.equal(auto.pending,1)
  await expect(to,false,auto.state,1)
  await toggle(to,true,auto.state,1)
  await capture('pending')
  await toggle(to,false,auto.state,1)
  const after=(await info(to)).workflows.find(w=>w.id===failed.id)
  assert.equal(after.tasks[0].run,failed.tasks[0].run)
  assert.equal(after.tasks[0].quality.status,'failed')
  assert.ok(!after.tasks[1].run)
  assert.deepEqual(await activity(to),auto)
  await expect(from,false,'done')
  console.log('Failed check retained its visible pending count through follow and unfollow, downstream still blocked')
}
