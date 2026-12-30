import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'

// The temporary Web profile uses a loopback adapter with deliberately bulky,
// synthetic prior answers. The host decides when and what to summarize.
export async function checkCompaction17({api,click,until,send,read,button}){
  const editor="document.querySelector('[data-composer-card] [contenteditable=true]')"
  await until(editor+'?.clientWidth>0')
  const session=await read('document.querySelector("[data-conversation-session]").dataset.conversationSession')
  const info=()=>api('sessionInfo',{session})
  const first=await info()
  assert.equal(first.mainContext.policy.percent,80)
  let m
  for(let i=0;i<10;i++){
    const text='WINDOW-17 请单独核对样本第 '+(i+1)+' 组。'
    const before=(await info()).group.length
    await click(editor)
    await send('Input.insertText',{text})
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
    for(let j=0;j<100;j++){
      await wait(180)
      const data=await info()
      m=data.mainContext
      if(data.group.length>=before+2&&data.group.some(x=>x.mine&&x.text===text))break
      assert.ok(j<99,'missing public question or reply for round '+i)
    }
    console.log('Web pressure',i+1,m.capacity,m.compression||'-')
    if(m.compression?.completed>=2)break
    await wait(240)
  }
  const v=m.compression
  assert.ok(v?.completed>=2)
  assert.equal(v.attempts,v.completed)
  assert.ok(v.beforeTokens>v.afterTokens&&v.afterTokens>0)
  await click("document.querySelector('button[aria-label=团队面板]')")
  await click("document.querySelector('.at88-quick [data-action=tools]')")
  const panel="document.querySelector('.at55-answers')"
  await until(panel+'?.innerText.includes("历史整理成功")')
  await click(panel+'.querySelector("details summary")')
  await click(button('70%'))
  await until(panel+'?.innerText.includes("已设 70%")')
  const saved=(await info()).mainContext.policy
  assert.equal(saved.percent,70)
  assert.equal(saved.revision,1)
  console.log('DSH Web automatic compaction, token meter and model settings OK')
}
