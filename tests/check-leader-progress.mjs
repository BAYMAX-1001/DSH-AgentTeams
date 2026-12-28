import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {letProjectsFinish} from './mock.mjs'

export async function checkLeaderProgress({send,read,click,until,button}){
  const screenshot=async name=>{
    if(process.argv.includes('--screenshots')){
      const shot=await send('Page.captureScreenshot',{format:'png'})
      await writeFile('.sandbox/'+name+'.png',Buffer.from(shot.data,'base64'))
    }
  }
  const input="document.querySelector('[data-composer-card] [contenteditable=true]')"
  const row="document.querySelector('[data-chat-flow-kind=user] .at55-leader')"
  const sendMessage=async text=>{
    await click(input)
    await send('Input.insertText',{text})
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  }
  try{
    // Hold only the test server's response. This page uses the host's actual
    // SessionBinding eventSource, virtualized message rows and composer.
    await sendMessage('QUEUE-HOLD-11 主会话进度检查')
    await until(row+'?.innerText.includes("等待模型响应")')
    await until('document.querySelector("[data-at56-status=running]")!=null')
    const point=await read(`(()=>{const r=document.querySelector('span[data-at56-status=running]').closest('[data-row-key]').getBoundingClientRect();return {x:r.x+38,y:r.y+r.height/2}})()`)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point})
    await until('document.querySelector("[data-at56-details=running]")?.innerText.includes("负责人")')
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1})
    await click(row+'.querySelector("summary")')
    assert.ok(await read(row+'.open'))
    assert.ok(await read(row+'.innerText.includes("负责人已接收")'))
    assert.equal(await read(row+'.innerText.includes("QUEUE-HOLD")'),false)
    await screenshot('leader-active')
    assert.equal(await read(row+'.dataset.at55Anchor'),await read(row+'.parentElement.querySelector(".at18-native").dataset.groupMessage'))
  }finally{letProjectsFinish()}
  await until(row+'==null')
  await until('document.querySelector("[data-at56-status=done]")?.innerText.includes("已完成")')
  await screenshot('leader-completed')
  console.log('Leader-only answer kept its completed badge')
  await click("document.querySelector('button[aria-label=团队面板]')")
  await until("document.querySelector('.at88-quick [data-action=tools]')!=null")
  assert.equal(await read("document.querySelector('.at35-open,.at35-close,.at28-mail')===null"),true)
  await click("document.querySelector('.at88-quick [data-action=overview]')")
  await until("document.querySelector('.at35-history')!=null")
  await click("document.querySelector('.at35-history')")
  await until("document.querySelector('section[aria-label=全部团队任务]')?.innerText.includes('历史回看')")
  await screenshot('team-overview57')
  await click("document.querySelector('.at35-close')")
  await until("document.querySelector('.at35-history')==null")
  console.log('Team-wide tasks hidden by default. overview → history → close OK')
  await click("document.querySelector('.at88-quick [data-action=tools]')")
  const choices="document.querySelector('.at55-answers [aria-label=负责人回答模式]')"
  const selected=choices+"?.querySelector('button[aria-pressed=true]')?.innerText"
  await until(selected+"==='智能'")
  const organize="[...document.querySelectorAll('.at55-answers button')].find(b=>b.innerText==='整理主会话历史')"
  if(await read('!!('+organize+')')){
    await click(organize)
    await until("document.querySelector('.at55-answers').textContent.includes('确认整理')")
    await click("[...document.querySelectorAll('.at55-answers button')].find(b=>b.innerText==='取消')")
    console.log('Main context preparation and confirmation visible')
  }
  for(const mode of ['快速','深度','智能']){
    await click("[..."+choices+".querySelectorAll('button')].find(b=>b.innerText==="+JSON.stringify(mode)+")")
    await until(selected+'==='+JSON.stringify(mode))
    assert.equal(await read(choices+".querySelectorAll('button[aria-pressed=true]').length"),1)
    assert.ok(await read(choices+'.scrollWidth<='+choices+'.clientWidth'))
  }
  console.log('Answer mode defaults to smart. Switching fast, deep and smart OK')
  assert.equal(await read("document.querySelector('[aria-label=会话显示模式]')==null"),true)
  const replay=async()=>{
    const select="document.querySelector('select[aria-label=筛选问题]')"
    await until(select+"?.options.length>1")
    await read("(()=>{const s="+select+";s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))})()")
  }
  await replay()
  await until(row+'?.innerText.includes("本轮已完成")')
  await click(row+'.querySelector("summary")')
  assert.ok(await read(row+'.innerText.includes("首次正文")'))
  await screenshot('leader-detailed')
  await send('Page.reload')
  await replay()
  await until(row+'?.innerText.includes("本轮已完成")')
  await until('document.querySelector("[data-at56-status=done]")?.innerText.includes("已完成")')
  assert.equal(await read("document.querySelectorAll('.at55-leader').length"),1)
  assert.ok(await read(row+'.textContent.includes("首次正文")'))
  console.log('Leader progress, original prompt, first output, automatic collapse and durable replay OK')
}
