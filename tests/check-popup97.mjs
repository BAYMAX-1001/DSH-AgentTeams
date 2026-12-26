import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
export async function checkPopup97({click,until,read,send,data,session}){
  const shot=async id=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/popup97-'+id+'.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const target="[...document.querySelectorAll('.at19-tree [data-call-run]')].find(e=>e.clientWidth>0)"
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
  await until(sid+'==='+JSON.stringify(worker))
  await until(empty)
  await wait(400)
  await shot('worker')
  const parent="[...document.querySelectorAll('body *')].find(e=>e.clientWidth>0&&e.getBoundingClientRect().top<60&&e.getBoundingClientRect().left>240&&e.innerText?.trim()==='coder text received turns 0 (1)')"
  await until(parent+"!=null")
  await click(parent)
  await until(sid+'==='+JSON.stringify(session))
  await wait(550)
  assert.ok(await read(empty))
  await shot('returned')
  console.log('Menu closed by X, Escape, outside, open member, and stayed removed on return OK')
}
