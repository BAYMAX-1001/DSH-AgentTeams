import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {letProjectsFinish} from './mock.mjs'

// Temp DSH + loopback provider. Hold the model beyond the minimum idle
// threshold while the browser watches the same run in the chat and tree.
export async function checkWorkerMonitor({send,read,click,until,api,save,a}){
  const profile=async()=>(await api('list')).profiles.find(p=>p.id===a)
  await save({...await profile(),idleTimeout:15,totalTimeout:60,retries:0})
  const updated=await profile()
  assert.equal(updated.idleTimeout,15)
  assert.equal(updated.totalTimeout,60)
  const chat='document.querySelector(".at18-feed .at55-log")',tree='document.querySelector(".at19-call .at55-log")'
  try{
    await click("document.querySelector('button[aria-label=团队面板]')")
    await click("document.querySelector('.at26-members button[aria-label=\"点名 看图\"]')")
    await click("document.querySelector('[data-composer-card] [contenteditable=true]')")
    await send('Input.insertText',{text:'QUEUE-HOLD-11 等待用户指定资料'})
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
    await until(chat+'?.innerText.includes("执行日志")')
    await until(tree+'!=null')
    const badge=state=>'document.querySelector("[data-at56-status='+state+']")!=null'
    await until(badge('running'))
    const run=await read(chat+'.dataset.logRun')
    assert.ok(run)
    assert.equal(await read(tree+'.dataset.logRun'),run)
    await click(chat+'.querySelector(".at55-toggle")')
    await until(chat+'?.innerText.includes("开始计时")')
    await wait(5500)
    await until(chat+'?.dataset.level==="warning"')
    await until(badge('alert'))
    await until(chat+'?.dataset.level==="danger"')
    await until(chat+'?.innerText.includes("未自动续跑")')
    await until(badge('failed'))
    await click(tree+'.querySelector(".at55-toggle")')
    const history=await read(tree+'.innerText')
    for(const expected of ['无进展超时','时限的 75%','时限的 90%','未自动续跑'])assert.ok(history.includes(expected),history)
    assert.doesNotMatch(history,/QUEUE-HOLD|等待用户指定资料/)
    const alerts='document.querySelector(".at9-side .at16-head")'
    await until(alerts+'?.innerText.includes("1 项分工需关注")')
    await click(alerts)
    await until('document.querySelector(".at9-side .at16-body")?.innerText.includes("无进展超时")')
    if(process.argv.includes('--screenshots')){
      const {writeFile}=await import('node:fs/promises')
      const shot=await send('Page.captureScreenshot',{format:'png'})
      await writeFile('.sandbox/worker-timeout55.png',Buffer.from(shot.data,'base64'))
    }
    await send('Page.reload')
    await until(chat+'?.dataset.level==="danger"')
    await until(badge('failed'))
    assert.equal(await read(chat+'.dataset.logRun'),run)
    assert.equal(await read('document.querySelectorAll(".at18-feed .at55-log").length'),1)
    console.log('Worker monitor in chat & call tree, 75/90% warnings, idle timeout and page reload OK')
  }finally{letProjectsFinish()}
}
