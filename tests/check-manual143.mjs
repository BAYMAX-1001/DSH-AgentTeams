import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

// Use native DSH rows for two real team sessions. Every status write is a
// pointer click in the left sidebar, including the inactive session.
export async function checkManual143({api,send,click,read,until,from,to,child,target,lead}){
  const scope={session:to,team:child.team,bindingId:child.bindingId}
  const info=session=>api('sessionInfo',{session})
  const activity=async session=>(await api('sessionActivity',{sessions:[from,to],includeIdle:true})).entries.find(r=>r.session===session)
  const query=selector=>'document.querySelector('+JSON.stringify(selector)+')'
  const row=id=>'[data-row-key="session:'+id+'"]'
  const trigger=id=>query(row(id)+' .at143-progress-trigger[data-at143-session="'+id+'"]')
  const badge=id=>query(row(id)+' [data-at56-status][data-at143-manual]')
  const menu=query('.at143-progress-menu')
  const choice=mode=>query('.at143-progress-menu [data-at143-progress="'+mode+'"]')
  const current=query('[data-conversation-session]')+'?.dataset.conversationSession'
  const labels={ongoing:'进行中',paused:'暂缓',done:'已完成'}
  const capture=async name=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/manual-'+name+'.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const open=async id=>{
    await click(query(row(id)+' > span:nth-child(2)'))
    await until(current+'==='+JSON.stringify(id))
  }
  const expect=async(id,mode,state,pending=0)=>{
    const marker=badge(id)
    await until(marker+'?.dataset.at143Manual==='+JSON.stringify(mode)+'&&'+
      marker+'.dataset.at56Status==='+JSON.stringify(state)+'&&Number('+marker+'.dataset.at143Pending)==='+pending)
    const label=await read(marker+'.innerText')
    if(labels[mode])assert.ok(label.includes(labels[mode]),label)
    if(mode==='auto'&&state==='done')assert.ok(label.includes('已完成'),label)
    if(pending)assert.ok(label.includes(String(pending)),label)
    const saved=mode==='auto'?undefined:mode
    assert.equal((await info(id)).manualProgress,saved)
    const item=await activity(id)
    assert.equal(item.manualProgress,saved)
    assert.equal(item.state,state)
    assert.equal(item.pending||0,pending)
  }
  const choose=async(id,previous,mode,state='done',pending=0)=>{
    const active=await read(current)
    const button=trigger(id)
    // DSH reveals archive and pin actions on hover. Ensure the visible
    // progress label remains the hit target after the pointer arrives.
    const point=await read("(()=>{const b="+button+".getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point})
    await wait(200)
    const under="document.elementFromPoint("+point.x+","+point.y+")"
    if(!await read(button+"?.contains("+under+")")){
      await capture('hover')
      assert.fail('Hover replaced progress with '+await read(under+"?.closest('button')?.getAttribute('aria-label')"))
    }
    if(id===to&&previous==='auto'){
      const actions=await read("Array.from("+query(row(id))+".querySelectorAll('button'),b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&b.getAttribute('aria-label')})")
      assert.ok(actions.includes('归档会话')&&actions.includes('置顶会话')&&actions.some(a=>a&&a.endsWith('的操作')),JSON.stringify(actions))
    }
    await click(button)
    await until(menu+'?.clientWidth>0&&'+choice(previous)+"?.getAttribute('aria-checked')==='true'")
    assert.equal(await read("document.querySelectorAll('.at143-progress-menu [data-at143-progress]').length"),4)
    if(mode==='ongoing'&&!pending)await capture('menu')
    await click(choice(mode))
    await until('!'+menu)
    assert.equal(await read(current),active,'changing a sidebar badge must not open that session')
    await expect(id,mode,state,pending)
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
  await until(trigger(to)+'?.clientWidth>0')
  const complete=await plan('核对订单编号',[{id:'A',task:'核对订单编号列',member:target}],w=>w.state==='done')
  assert.equal(complete.tasks[0].status,'done')
  await expect(to,'auto','done')
  await choose(to,'auto','ongoing')
  await expect(from,'auto','done')
  await choose(from,'auto','paused')
  const next=await plan('核对订单日期',[{id:'A',task:'核对订单日期列',member:target}],w=>w.state==='done')
  assert.notEqual(next.tasks[0].run,complete.tasks[0].run)
  await expect(to,'ongoing','done')
  await open(from)
  await open(to)
  await send('Page.reload',{ignoreCache:true})
  await until(current+'==='+JSON.stringify(to))
  await expect(from,'paused','done')
  await expect(to,'ongoing','done')
  await capture('reloaded')
  await choose(to,'ongoing','done')
  await choose(to,'done','auto')
  await choose(from,'paused','auto')
  const {workflows}=await info(to)
  for(const original of [complete,next]){
    const result=workflows.find(w=>w.id===original.id)
    assert.equal(result.state,'done')
    assert.equal(result.tasks[0].run,original.tasks[0].run)
    assert.equal(result.tasks[0].versions.length,1)
  }
  console.log('Completed child stayed complete, manual progress survived navigation and reload, sibling isolated, automatic badge restored')

  // Marking the parent complete must never accept a failed check, dispose
  // of its inbox item, or start the dependent assignment.
  const failed=await plan('核对导出列数',[
    {id:'A',task:'检查导出列数 FAIL143',member:target,kind:'verify',acceptance:['实际读到七列']},
    {id:'B',task:'汇总列数',after:['A'],member:target}
  ],w=>w.tasks[0]?.quality?.status==='failed')
  const auto=await activity(to)
  assert.equal(auto.pending,1)
  await expect(to,'auto',auto.state,1)
  await choose(to,'auto','ongoing',auto.state,1)
  await choose(to,'ongoing','done',auto.state,1)
  await capture('pending')
  await choose(to,'done','auto',auto.state,1)
  const after=(await info(to)).workflows.find(w=>w.id===failed.id)
  assert.equal(after.tasks[0].run,failed.tasks[0].run)
  assert.equal(after.tasks[0].quality.status,'failed')
  assert.ok(!after.tasks[1].run)
  assert.deepEqual(await activity(to),auto)
  await expect(from,'auto','done')
  console.log('Failed check retained its visible pending count through manual completion and automatic mode, downstream still blocked')
}
