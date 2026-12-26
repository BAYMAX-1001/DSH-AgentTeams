import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'

export async function checkCycle({api,send,click,read,until,session,child,lead}){
  const access={session,team:child.team,bindingId:child.bindingId}
  assert.equal((await api('sessionInfo',{session})).dispatchPolicy.mode,'direct')
  await until("document.querySelector('.at88-quick [data-action=home]')?.getAttribute('aria-pressed')==='true'")
  await api('sessionPost',{...access,target:lead,text:'排查订单导出数据缺失的问题，找到原因后修复并测试',requestId:'order-cycle-87'})
  let data
  for(let i=0;i<160;i++){
    data=await api('sessionInfo',{session})
    if(i===40&&process.argv.includes('--cycle93'))console.log('Schedule',data.group.filter(m=>m.intent||m.scheduler).map(m=>[m.intent,m.scheduler]))
    if(data.group.some(m=>m.key.startsWith('a:')&&m.text?.includes('138 条样例全部导出')))break
    await wait(170)
  }
  console.log('Leader cycle',data.projects.map(p=>[p.status,p.anchor]),data.group.map(m=>[m.text?.slice(0,65),m.followup?.state]))
  assert.equal(data.projects.length,2)
  assert.equal(new Set(data.projects.map(p=>p.anchor)).size,1)
  assert.equal(new Set(data.projects.map(p=>p.member)).size,1)
  assert.equal(new Set(data.projects.map(p=>p.run)).size,2)
  assert.ok(data.projects.every(p=>p.status==='done'))
  assert.equal(data.group.filter(m=>m.key.startsWith('a:')&&m.text?.includes('138 条样例全部导出')).length,1)
  if(process.argv.includes('--cycle93')){
    const original=data.group.find(m=>m.key===data.projects[0].anchor)
    assert.equal(original.intent.origin,'leader')
    assert.equal(original.intent.state,'done')
    assert.equal(original.scheduler?.state,'started')
    assert.ok(data.projects.some(p=>p.run===original.scheduler.run))
    assert.equal(data.taskContexts.find(c=>c.anchor===original.key).runs,2)
    console.log('AI intent, late first dispatch and task-scoped memory OK')
  }
  await until("document.body.innerText.includes('138 条样例全部导出')")
  if(process.argv.includes('--cycle93')){
    const row="document.querySelector('.at93-contract[data-state=done]')"
    await until(row+"?.querySelector('.at93-toggle')?.offsetHeight>0")
    await click(row+".querySelector('.at93-toggle')")
    await until(row+"?.querySelector('.at93-body')?.innerText.includes('恢复订单导出完整性')")
    assert.ok(await read(row+".innerText.includes('分页结果无遗漏')"))
    assert.ok(await read(row+".querySelectorAll('.at93-step').length>=2"))
    assert.ok(await read(row+".scrollWidth<="+row+".clientWidth+2"))
    await read(row+".scrollIntoView({block:'center',behavior:'instant'})")
    console.log('Task agreement, acceptance criteria and both scoped assignments visible in the main conversation OK')
  }
  if(process.argv.includes('--screenshots')){
    await wait(500)
    await writeFile(process.argv.includes('--cycle93')?'.sandbox/order93.png':'.sandbox/leader87.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  console.log('One original question triggered diagnosis, evidence review, same-member repair and final result OK')
  if(process.argv.includes('--cycle93')){
    await api('sessionPost',{...access,target:lead,text:'再处理一下之前的筛选条件',requestId:'confirm-91'})
    const row="document.querySelector('.at93-contract[data-state=confirm]')"
    await until(row+"?.querySelector('.at93-toggle')?.offsetHeight>0&&document.body.innerText.split('需要调整哪个页面的筛选条件？').length>=3")
    await wait(500)
    await click(row+".querySelector('.at93-toggle')")
    await until(row+"?.querySelector('.at93-clarify')!=null")
    await until("document.body.innerText.includes('需要调整哪个页面的筛选条件')")
    const editor="document.querySelector('[data-composer-card] [contenteditable=true]')"
    await click(editor)
    await send('Input.insertText',{text:'这是一条还没发出的草稿'})
    await until(editor+"?.innerText.includes('还没发出的草稿')")
    await click(row+".querySelector('.at93-clarify')")
    await until(row+"?.querySelector('[role=alert]')?.innerText.includes('原内容已保留')")
    assert.ok(await read(editor+".innerText.includes('还没发出的草稿')"))
    if(process.argv.includes('--screenshots')){
      await read(row+".scrollIntoView({block:'center',behavior:'instant'})")
      await wait(400)
      await writeFile('.sandbox/confirm91.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    }
    await click(row+".querySelector('.at93-cancel')")
    await until("document.querySelector('.at93-contract[data-state=cancelled]')!=null")
    assert.equal((await api('sessionInfo',{session})).projects.length,2)
    console.log('Ambiguity, preserving draft and withdrawing a pending contract without another dispatch OK')
  }
}
