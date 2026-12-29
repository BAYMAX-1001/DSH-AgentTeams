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
  const chat='document.querySelector(".at18-feed .at55-log")',tree='document.querySelector(".at65-detail .at55-log")'
  const calls='document.querySelector(".at19-tree [data-progress-group=active]")',members='document.querySelector(".at26-members .at26-fold")'
  const folded=section=>section+'?.getAttribute("aria-expanded")==="false"'
  try{
    await click("document.querySelector('button[aria-label=团队面板]')")
    const home="document.querySelector('.at88-quick [data-action=home]')"
    await until(home+"?.getAttribute('aria-pressed')==='true'")
    await click("document.querySelector('.at88-quick [data-action=tools]')")
    await click("document.querySelector('.at59-enable')")
    await click(home)
    await click("document.querySelector('.at26-members button[aria-label=\"点名 看图\"]')")
    await click("document.querySelector('[data-composer-card] [contenteditable=true]')")
    await send('Input.insertText',{text:'QUEUE-HOLD-11 等待用户指定资料'})
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
    await until(chat+'?.innerText.includes("执行日志")')
    const progress="document.querySelector('.at88-quick [data-action=calls]')"
    const showProgress=async()=>{
      await click(progress)
      await until(progress+"?.getAttribute('aria-pressed')==='true'")
    }
    await click('document.querySelector(".at26-members .at26-caret")')
    await until(folded(members))
    await showProgress()
    const node='document.querySelector(".at19-tree [data-call-run]")'
    await until(node+'?.clientWidth>0')
    if(!await read(tree+'!=null'))await click(node)
    await until(tree+'?.clientHeight>0')
    await click(calls)
    await until(folded(calls))
    assert.equal(await read(tree+'?.clientHeight||0'),0)
    await click("document.querySelector('.at18-feed .at18-execution')")
    await until('document.querySelector(".at19-tree .at19-info")?.clientHeight>0')
    await until(tree+'?.clientHeight>0')
    const badge=state=>'document.querySelector("[data-at56-status='+state+']")!=null'
    await until(badge('waiting'))
    const run=await read(chat+'.dataset.logRun')
    assert.ok(run)
    assert.equal(await read(tree+'.dataset.logRun'),run)
    if(process.argv.includes('--extend77')){
      const shot=async name=>{
        if(!process.argv.includes('--screenshots'))return
        const {writeFile}=await import('node:fs/promises')
        const image=await send('Page.captureScreenshot',{format:'png'})
        await writeFile('.sandbox/worker-'+name+'77.png',Buffer.from(image.data,'base64'))
      }
      const deadline='document.querySelector(".at143-approval[data-team-controls=dsh] .at-deadline")'
      const control=deadline+'?.querySelector(\'button[data-team-control][data-extend-minutes="15"]\')'
      await wait(5500)
      await until(chat+'?.dataset.level==="warning"')
      await until(control+'?.clientWidth>0')
      assert.equal(await read(deadline+'.dataset.extendRun'),run)
      assert.deepEqual(await read('Array.from('+deadline+'.querySelectorAll("button[data-team-control]"),b=>+b.dataset.extendMinutes)'),[15,30,60])
      assert.deepEqual(await read('Array.from('+chat+'.querySelectorAll("[data-extend-minutes]"),b=>+b.dataset.extendMinutes)'),[15,30,60])
      await read(control+'.scrollIntoView({block:"center"})')
      await shot('warning')
      await click(control)
      await until('!'+deadline)
      await until(chat+'?.dataset.level==="info"')
      await shot('extended')
      // The two stop scopes share one seat. A refusal must restore the
      // choices, leave the running branch untouched and never send a reply.
      const modal='document.querySelector(".at143-approval")'
      await click('document.querySelector(".at19-info .at143-manage")')
      for(const [selector,label] of [['.at26-stop','确认停止执行'],['.at31-halt','确认停止本次分工']]){
        await click(modal+'?.querySelector("'+selector+'")')
        const approval=modal+'?.querySelector("[data-approval-key]")'
        await until(approval+'?.querySelector("button:last-child")?.innerText==='+JSON.stringify(label))
        assert.equal(await read(modal+'.querySelectorAll("[data-approval-key]").length'),1)
        assert.equal(await read(modal+'.querySelectorAll(".at26-stop,.at31-halt").length'),0)
        await shot(selector==='.at26-stop'?'stop':'halt')
        if(selector==='.at26-stop')await click(approval+'.querySelector("button:first-child")')
        else{
          await read(approval+'.querySelector("[data-approval-scroll]").focus()')
          for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
        }
        await until('!'+approval+'&&'+modal+'?.querySelector(".at26-stop")?.clientWidth>0')
        assert.equal(await read(chat+'.dataset.logRun'),run)
      }
      await click(modal+'.querySelector(".at143-later")')
      // Keep the worker waiting past its original 15 s idle cutoff.
      await wait(5100)
      assert.equal(await read(chat+'.dataset.logRun'),run)
      assert.ok(await read(badge('waiting')))
      await click(chat+'.querySelector(".at55-toggle")')
      await until(chat+'?.innerText.includes("用户延长时限")')
      assert.match(await read(chat+'.innerText'),/15 分钟/)
      letProjectsFinish()
      await until('document.querySelector(".at18-feed")?.innerText.includes("已执行完毕")')
      const done='document.querySelector(\'.at18-feed [data-log-run="'+run+'"]\')'
      await until(done+'?.querySelector(".at55-toggle")!=null')
      if(await read(done+'.querySelector(".at55-toggle").getAttribute("aria-expanded")==="false"'))
        await click(done+'.querySelector(".at55-toggle")')
      await until(done+'?.innerText.includes("收到交付")')
      const history=await read(done+'.innerText')
      assert.equal(history.match(/用户延长时限/g)?.length,1)
      assert.doesNotMatch(history,/已请求中止|自动续跑|执行中断/)
      assert.equal(await read(done+'.querySelectorAll("[data-extend-minutes]").length'),0)
      await shot('delivered')
      console.log('Worker warning → +15 min → held past original deadline → same run delivered OK')
      return
    }
    await click(chat+'.querySelector(".at55-toggle")')
    await until(chat+'?.innerText.includes("开始计时")')
    // From v0.143.0 the graph routes intervention to the main chat.
    assert.equal(await read('document.querySelector(".at19-info .at26-supplement")'),null)
    await click('document.querySelector(".at19-info .at143-manage")')
    const draft='document.querySelector(".at143-chat-review .at26-controls textarea")'
    await click('document.querySelector(".at143-approval .at26-supplement")')
    await click(draft)
    await send('Input.insertText',{text:'待确认的补充说明'})
    await click(calls)
    await wait(5500)
    await until(chat+'?.dataset.level==="warning"')
    assert.ok(await read(folded(calls)))
    await click(calls)
    assert.equal(await read(draft+'?.value'),'待确认的补充说明')
    await click('Array.from(document.querySelectorAll(".at143-approval .at143-options .at9-link")).find(b=>b.innerText==="取消")')
    await until(badge('alert'))
    await until(chat+'?.dataset.level==="danger"')
    await until(chat+'?.innerText.includes("未自动续跑")')
    await until(badge('failed'))
    await click(tree+'.querySelector(".at55-toggle")')
    // The sidebar keeps only the last two events, the full log belongs
    // to the same run in the chat, including warnings and checkpoints.
    const brief=await read(tree+'.innerText')
    assert.match(brief,/无进展超时/)
    assert.doesNotMatch(brief,/执行检查点|QUEUE-HOLD|等待用户指定资料/)
    if(await read(chat+'.querySelector(".at55-toggle").getAttribute("aria-expanded")==="false"'))
      await click(chat+'.querySelector(".at55-toggle")')
    await until(chat+'?.querySelector(".at84-checkpoint")!=null')
    const history=await read(chat+'.innerText')
    assert.match(history,/执行检查点/)
    assert.match(history,/续跑额度剩余 0 次/)
    for(const expected of ['无进展超时','时限的 75%','时限的 90%','未自动续跑'])assert.ok(history.includes(expected),history)
    assert.doesNotMatch(history,/QUEUE-HOLD|等待用户指定资料/)
    const alerts='document.querySelector(".at9-side .at16-head")'
    if(process.argv.includes('--screenshots')){
      const {writeFile}=await import('node:fs/promises')
      await read(chat+'.querySelector(".at84-checkpoint").scrollIntoView({block:"center",behavior:"instant"})')
      const detail=await send('Page.captureScreenshot',{format:'png'})
      await writeFile('.sandbox/checkpoint84.png',Buffer.from(detail.data,'base64'))
    }
    // A first @mention has no native trailing slot. Its title must be
    // markable without clearing the timeout or creating a new prompt.
    const blank='document.querySelector("[data-row-key][data-at56-status=failed]")'
    const follow=async label=>{
      const point=await read("(()=>{const r="+blank+".getBoundingClientRect();return {x:r.left+45,y:r.top+r.height/2}})()")
      for(const type of ['mousePressed','mouseReleased'])
        await send('Input.dispatchMouseEvent',{type,button:'right',clickCount:1,...point})
      await click("Array.from(document.querySelectorAll('[role=menuitem]')).find(b=>b.innerText.trim()==="+JSON.stringify(label)+")")
      await until(blank+'?.hasAttribute("data-at143-follow")==='+(label==='持续关注'))
      assert.equal(await read(chat+'.dataset.logRun'),run)
    }
    await until(blank+'!=null')
    await follow('持续关注')
    await click(home)
    await until(folded(members))
    await until(alerts+'?.innerText.includes("1 项分工需关注")')
    await click(alerts)
    await until('document.querySelector(".at9-side .at16-body")?.innerText.includes("无进展超时")')
    if(process.argv.includes('--screenshots')){
      const {writeFile}=await import('node:fs/promises')
      const shot=await send('Page.captureScreenshot',{format:'png'})
      await writeFile('.sandbox/worker-timeout55.png',Buffer.from(shot.data,'base64'))
    }
    await showProgress()
    await click(calls)
    await until(folded(calls))
    if(process.argv.includes('--screenshots')){
      const {writeFile}=await import('node:fs/promises')
      const shot=await send('Page.captureScreenshot',{format:'png'})
      await writeFile('.sandbox/panel-folded.png',Buffer.from(shot.data,'base64'))
    }
    const loader=async()=>(await send('Page.getFrameTree')).frameTree.frame.loaderId
    const previous=await loader()
    await send('Page.reload')
    for(let i=0;i<80&&await loader()===previous;i++)await wait(100)
    assert.notEqual(await loader(),previous)
    await until(chat+'?.dataset.level==="danger"')
    await until(badge('failed'))
    assert.equal(await read(chat+'.dataset.logRun'),run)
    await until(blank+'?.hasAttribute("data-at143-follow")')
    await follow('取消关注')
    assert.equal(await read('document.querySelectorAll(".at18-feed .at55-log").length'),1)
    await click("document.querySelector('.at18-feed .at59-summary summary')")
    await until('document.querySelector(".at59-worker .at59-warn")?.innerText.length>0')
    assert.equal(await read('document.querySelector(".at59-worker .at55-log").dataset.logRun'),run)
    console.log('Original task and timeout advice linked to the same run OK')
    if(!await read(progress+'?.clientWidth>0'))await click("document.querySelector('button[aria-label=团队面板]')")
    // The dedicated progress tab resets its active group when reopened.
    // The independent members section on overview persists its own fold.
    await until(home+"?.getAttribute('aria-pressed')==='true'")
    const savedFold='Object.keys(localStorage).some(k=>k.startsWith("agentteams.panel.fold.")&&JSON.parse(k.slice("agentteams.panel.fold.".length)).at(-1)==="members"&&localStorage.getItem(k)==="closed")'
    assert.ok(await read(savedFold))
    await until(folded(members))
    await click(members)
    assert.ok(await read('document.querySelector(".at26-members .at9-person")?.clientHeight>0'))
    await showProgress()
    await until(calls+'?.getAttribute("aria-expanded")==="true"')
    console.log('Independent panel folds, task focus, live updates and persistence across reload OK')
    console.log('Worker monitor in chat & call tree, 75/90% warnings, idle timeout and page reload OK')
  }finally{letProjectsFinish()}
}
