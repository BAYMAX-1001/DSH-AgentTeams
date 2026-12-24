import {withChrome} from '../plugin/browser-chrome.js'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {cp,mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {demo} from '../examples/browser-tasks/server.mjs'
export async function checkPicker({api,save,lead,a,team,host,cookie,home}){
  await save({kind:'team',name:'界面测试组',leader:lead,members:[lead,a].map(id=>({id}))})
  assert.ok((await api('workspacePairs')).pairs.some(p=>p.preset==='agentteams-team-'+team))
  await withChrome(async({send,listen})=>{
    await send('Runtime.enable')
    listen((key,v)=>{
      if(key==='Runtime.exceptionThrown')console.log(v.exceptionDetails.exception?.description.slice(0,200))
      if(key==='Runtime.consoleAPICalled'&&v.type==='warning'&&v.args[0]?.value?.includes?.('AgentTeams'))console.log(v.args.map(x=>x.description||x.value))
    })
    for(const p of cookie.split('; '))await send('Network.setCookie',{url:host,name:p.split('=')[0],value:p.slice(p.indexOf('=')+1)})
    await send('Page.navigate',{url:host})
    const read=async(expression)=>{
      const res=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if(res.exceptionDetails)throw Error(res.exceptionDetails.exception.description)
      return res.result?.value
    }
    const until=async s=>{
      for(let i=0;i<80;i++){if(await read(s))return;await wait(100)}
      console.log(await read("document.body.innerText.slice(-500)"))
      throw Error('Not visible '+s)
    }
    const ws="document.querySelector('button[aria-label=选择工作区]')"
    const button=text=>"[...document.querySelectorAll('button')].find(e=>e.clientWidth&&e.innerText==="+JSON.stringify(text)+")"
    await until(ws+"?.innerText&&window[Symbol.for('dsh.agent-teams-local.ui')]?.picker==='ready'")
    await wait(600)
    const click=async s=>{
      await until(s+'!=null')
      const point=await read("(()=>{const e="+s+";e.scrollIntoView({block:e.closest('.at58-turn')?'center':'nearest',behavior:'instant'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
      for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
      await wait(370)
    }
    await until("['工作组','界面测试组'].includes("+ws+"?.innerText)")
    if(await read(button('继续')+'!=null'))await click(button('继续'))
    if(process.argv.includes('--agent-draft')){
      const {checkAgentDraft}=await import('./check-agent-draft.mjs')
      return checkAgentDraft({send,read,until,click,button,api})
    }
    const first=await read(ws+".innerText")
    const second=first==='工作组'?'界面测试组':'工作组'
    const edit58="document.querySelector('[data-composer-card] [contenteditable=true]')"
    if(process.argv.includes('--conversation58')){
      await click(edit58)
      await send('Input.insertText',{text:'切换后仍保留的一句需求'})
      await read(`(()=>{
        const data=new DataTransfer(),canvas=document.createElement('canvas')
        canvas.width=4;canvas.height=3
        data.items.add(new File([Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0))],'draft.png',{type:'image/png'}))
        return document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))
      })()`)
      await until("document.querySelector('.ati-draft img')!=null")
    }
    await until(button('团队 · '+first)+'!=null')
    await click(button('团队 · '+first))
    await wait(380)
    const options="[...document.querySelectorAll('[role=menuitem],[role=option],[role=menuitemradio],button')].filter(e=>e.clientWidth&&e.closest('[role=menu],[role=listbox],[role=dialog]'))"
    const option=text=>options+".find(e=>e.innerText.split('\\n')[0]==="+JSON.stringify(text)+")"
    const paired=name=>ws+"?.innerText==="+JSON.stringify(name)+"&&"+button('团队 · '+name)+"!=null"
    if(process.argv.includes('--conversation58')){
      await click(option('标准模式'))
      await until(button('标准模式')+'!=null')
      assert.match(await read(edit58+'.innerText'),/切换后仍保留的一句需求/)
      await click(button('标准模式'))
      await wait(380)
    }
    // A late preset refresh on Windows can close the menu after the first click.
    if(!await read(options+'.length'))await click(button('团队 · '+first))
    await click(option('团队 · '+second))
    await until(paired(second))
    console.log('Preset → workspace OK',second)
    if(process.argv.includes('--conversation58')){
      await until("document.querySelector('.ati-draft img')!=null")
      assert.match(await read(edit58+'.innerText'),/切换后仍保留的一句需求/)
    }
    await click(ws)
    await click(option(first))
    await until(paired(first))
    await wait(800)
    assert.ok(await read(paired(first)))
    console.log('Workspace → preset OK',first)
    if(process.argv.includes('--conversation58')){
      await until("document.querySelectorAll('.ati-draft img').length===1")
      await click("document.querySelector('.ati-draft .ati-remove')")
      await until("document.querySelector('.ati-draft')==null")
      assert.equal((await read(edit58+'.innerText')).trim(),'切换后仍保留的一句需求')
      console.log('Image and text preserved through both workspace and preset changes OK')
      const sid='document.querySelector("[data-conversation-session]").dataset.conversationSession'
      const from=await read(sid)
      await click(edit58)
      await send('Input.insertText',{text:' 请确认收到'})
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      await until("document.querySelector('.at18-native[data-group-message^=\"a:\"]')!=null")
      const fork="[...document.querySelectorAll('[data-actions-reveal] button')].find(b=>b.clientWidth&&!b.disabled&&/分支/.test(b.getAttribute('aria-label')||b.title))"
      await wait(600)
      await click(fork)
      await until(sid+'!=='+JSON.stringify(from))
      const to=await read(sid)
      const parent=await api('sessionInfo',{session:from}),child=await api('sessionInfo',{session:to})
      console.log('Fork',child.kind,child.canPost,child.team===parent.team,child.workspaceId===parent.workspaceId)
      assert.equal(child.kind,'team')
      assert.ok(child.canPost&&child.team===parent.team&&child.workspaceId===parent.workspaceId&&child.bindingId!==parent.bindingId)
      await click("document.querySelector('button[aria-label=团队面板]')")
      await until("document.querySelector('.at26-members button[aria-label=\"点名 看图\"]')!=null")
      const more="document.querySelector('.at9-side .at26-toggle')"
      await click("document.querySelector('.at60-mode button')")
      await until("document.querySelector('.at60-today')!=null")
      await click("document.querySelector('.at60-mode button:last-child')")
      await until("!document.querySelector('.at60-today')")
      const browser="[...document.querySelectorAll('.at9-side .at26-tool')].find(b=>b.innerText.includes('浏览器验收'))"
      await click(browser)
      await until("document.querySelector('.at61-profile summary')!=null")
      await click("document.querySelector('.at61-profile summary')")
      await until("document.querySelector('.at61-role')?.getClientRects().length>0")
      await click(browser)
      console.log('Daily and full view, acceptance environment and role controls OK')
      await click(more)
      await click("document.querySelector('.at60-lean')")
      await until("document.querySelector('.at60-lean')?.checked")
      assert.equal((await api('sessionInfo',{session:to})).leanContext,true)
      await click("document.querySelector('.at59-enable')")
      await click(more)
      const profiles=(await api('list')).profiles
      await save({...profiles.find(p=>p.id===a),name:'报告作者'})
      await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
      const {finishFirst41}=await import('./mock.mjs')
      for(const model of ['coder','vision'])await api('price',{provider:'lab',model,inRate:1,outRate:1})
      const post=tag=>api('sessionPost',{session:to,team:child.team,bindingId:child.bindingId,target:lead,
        text:'请让报告作者执行 ASK41-'+tag,requestId:'async58-'+tag})
      const waitFor=async text=>{
        for(let i=0;i<100;i++){
          const result=await api('sessionInfo',{session:to})
          if(result.group.some(m=>m.key.startsWith('a:')&&m.text?.includes(text)))return result
          await wait(120)
        }
        throw Error('Not answered '+text+' '+JSON.stringify((await api('sessionInfo',{session:to})).group.map(m=>m.text?.slice(0,60))))
      }
      try{
        await post('A')
        await waitFor('ACK41-A')
        const merged="document.querySelectorAll('[data-at58-anchor]')"
        await until(merged+".length===1")
        const live=merged+"[0]?.querySelector('.at61-progress')"
        await until(live+"?.innerText.includes('正在处理')")
        await until(merged+"[0]?.innerText.includes('ACK41-A')")
        assert.match(await read(live+'.innerText'),/已委派给 报告作者/)
        assert.equal(await read("getComputedStyle("+live+".querySelector('.at61-target')).fontSize"),'16px')
        assert.equal(await read(live+".scrollWidth<="+live+".clientWidth+1"),true)
        assert.match(await read(live+'.innerText'),/展开查看/)
        assert.doesNotMatch(await read(merged+'[0].innerText'),/WORK41-A/)
        if(process.argv.includes('--screenshots')){
          await read(live+".scrollIntoView({block:'center'})")
          const shot=await send('Page.captureScreenshot',{format:'png'})
          await writeFile('.sandbox/processing61.png',Buffer.from(shot.data,'base64'))
        }
        // Use the exact same screen position twice. Re-selecting by DOM node
        // would hide a control that shifts when the detail rows arrive.
        const doubleToggle=async selector=>{
          const point=await read("(()=>{const e="+selector+";e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
          for(const clickCount of [1,2]){
            for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount})
            await wait(150)
            assert.equal(await read(selector+".getAttribute('aria-expanded')"),clickCount===1?'true':'false')
            assert.equal(await read("!!document.querySelector('.at43c-clear')"),false)
            assert.doesNotMatch(await read(merged+"[0].innerText"),/只看此问题|筛选此问题及回复/)
          }
        }
        await doubleToggle(live+".querySelector('.at61-toggle')")
        console.log('Same-location double click toggles the active chain without filtering OK')
        await click(live)
        await until(merged+"[0].innerText.includes('WORK41-A')")
        assert.equal(await read("getComputedStyle("+merged+"[0].querySelector('.at18-order')).fontSize"),'16px')
        await post('B')
        await waitFor('SUMMARY41-B')
        await until("document.body.innerText.includes('SUMMARY41-B')")
        assert.equal(await read(live+".querySelector('button').getAttribute('aria-expanded')"),'true')
        assert.match(await read(merged+'[0].innerText'),/WORK41-A/)
        await click(live+".querySelector('button')")
        await until(live+"?.innerText.includes('展开查看')")
        console.log('Live delegation notice, preview and per-request expansion OK')
      }finally{finishFirst41()}
      const result=await waitFor('SUMMARY41-A')
      const turns="document.querySelectorAll('[data-at58-anchor]')"
      await until("document.body.innerText.includes('SUMMARY41-A')")
      await until("!document.querySelector('.at61-progress')")
      await until("document.body.innerText.includes('有新结果')")
      await send('Page.reload',{ignoreCache:true})
      await wait(850)
      await until("document.querySelector('.at62-notice')?.innerText.includes('有新结果')")
      await click("document.querySelector('.at62-notice button')")
      await until("!document.querySelector('.at62-notice')")
      await until("document.body.innerText.includes('SUMMARY41-A')")
      console.log('Unread result survived reload and was acknowledged OK')
      assert.equal(await read(turns+'.length'),2)
      assert.ok(await read("document.body.innerText.indexOf('SUMMARY41-A')>document.body.innerText.indexOf('SUMMARY41-B')"))
      await wait(300)
      if(process.argv.includes('--screenshots')){
        const shot=await send('Page.captureScreenshot',{format:'png'})
        await mkdir('.sandbox',{recursive:true})
        await writeFile('.sandbox/merged58.png',Buffer.from(shot.data,'base64'))
      }
      for(const [n,tag] of ['A','B'].entries()){
        const block=turns+'['+n+']'
        const answer='SUMMARY41-'+tag
        const origin=result.group.find(m=>m.text?.includes(answer)).replyTo
        assert.equal(await read(block+'.dataset.at58Anchor'),origin)
        assert.equal(await read('document.body.innerText.split("'+answer+'").length'),2)
        assert.doesNotMatch(await read(block+'.innerText'),/SUMMARY41|WORK41|收到委派/)
        assert.match(await read(block+'.innerText'),new RegExp('ACK41-'+tag))
        assert.equal(await read('document.body.innerText.split("ACK41-'+tag+'").length'),2)
        const toggle=block+".querySelector('button[aria-expanded]')"
        const where=await read("(()=>{const e="+toggle+";e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
        await click(toggle)
        await until(block+'.innerText.includes("WORK41-'+tag+'")')
        assert.match(await read(block+'.innerText'),new RegExp('ACK41-'+tag))
        assert.equal(await read("document.elementFromPoint("+where.x+","+where.y+")?.closest('button')==="+toggle),true)
        await click(toggle)
      }
      assert.equal(await read("document.body.innerText.includes('团队任务回执')"),false)
      const review=info=>api('projectReview',{op:'read',session:info.sessionId,team:info.team,
        bindingId:info.bindingId,workspaceId:info.workspaceId,details:true})
      const direct=await review(parent)
      assert.deepEqual(direct.rows.map(r=>r.kind),['leader'])
      assert.equal(direct.rows[0].state,'done')
      assert.equal(direct.rows[0].fee,null)
      assert.ok(direct.rows[0].answer.startsWith('a:'))
      assert.ok((await api('projectReview',{op:'list'})).sessions.some(s=>s.session===to))
      const report=await review(child)
      assert.equal(report.rows.length,2)
      assert.equal(report.preview.orphanCalls,0)
      for(const row of report.rows){
        assert.equal(row.state,'done')
        assert.equal(row.tokens,66)
        assert.equal(row.elapsedMs,row.workerMs+row.summaryMs)
        assert.ok(Math.abs(row.fee-66/1000000)<1e-10,'priced main + worker + receipt, got '+row.fee)
      }
      assert.doesNotMatch(JSON.stringify(report.preview),/ASK41|WORK41|session-/)
      assert.equal(report.preview.items.length,2)
      await until("document.querySelectorAll('[data-at58-anchor] .at59-summary').length===2")
      const summary=turns+"[0].querySelector('.at59-summary summary')"
      await click(summary)
      await until("document.querySelector('.at59-worker')!=null")
      await click(summary)
      const answerKey=result.group.find(m=>m.text==='SUMMARY41-B').key
      const tail="[...document.querySelectorAll('.at18-native')].find(el=>el.dataset.groupMessage==="+JSON.stringify(answerKey)+").closest('[data-chat-flow-kind]')"
      const late="[..."+tail+".querySelectorAll('[data-actions-reveal] button')].find(b=>/分支/.test(b.getAttribute('aria-label')||b.title))"
      await until(late+'?.disabled===false')
      await read(late+'.scrollIntoView({block:"center",behavior:"instant"})')
      await wait(380)
      await click(late)
      await until(sid+'!=='+JSON.stringify(to))
      const branch=await api('sessionInfo',{session:await read(sid)})
      assert.ok(branch.canPost&&branch.kind==='team'&&branch.team===child.team&&branch.workspaceId===child.workspaceId)
      assert.equal(branch.projects.length,0)
      assert.equal((await review(branch)).rows.length,0)
      assert.ok(branch.group.some(m=>m.text==='SUMMARY41-B')&&!branch.group.some(m=>m.text==='SUMMARY41-A'))
      console.log('Reverse completion, dispatch details, exact branch cutoff OK')
      const {finishLookup62}=await import('./mock.mjs')
      const issue=async(text,requestId)=>api('sessionPost',{session:branch.sessionId,bindingId:branch.bindingId,
        team:branch.team,target:lead,text,requestId})
      try{
        await issue('ASK62 排查订单漏导','lookup62')
        await until("document.body.innerText.includes('ACK62')&&!!document.querySelector('.at62-append')")
        await issue('你查到对应问题之后，直接启动修复工作流去修复。顺便告诉我，历史订单也受影响吗？','extra62')
        await until("document.querySelector('.at62-follow')?.innerText.includes('已登记')")
        await until("document.body.innerText.includes('ADDED62')")
      }finally{finishLookup62()}
      await until("document.body.innerText.includes('DONE62')")
      await until("document.querySelector('.at62-follow')?.innerText.includes('修复与验证')")
      const updated=await api('sessionInfo',{session:branch.sessionId})
      assert.equal(updated.projects.length,2)
      assert.equal(updated.projects[0].anchor,updated.projects[1].anchor)
      assert.ok(updated.group.some(m=>m.followup?.state==='started'))
      assert.equal(updated.group.find(m=>m.followup?.state==='started').followup.question,true)
      assert.equal(await read(sid),branch.sessionId)
      // Wait for the receipt and the sticky notice to settle before clicking a chat action.
      const clickReceipt=async selector=>{
        await until(`(async()=>{
          const e=${selector}
          if(!e)return false
          e.scrollIntoView({block:'center',behavior:'instant'})
          const b=e.getBoundingClientRect()
          await new Promise(resolve=>setTimeout(resolve,180))
          return e.isConnected&&e.getBoundingClientRect().y===b.y&&e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
        })()`)
        await click(selector)
      }
      await clickReceipt("[...document.querySelectorAll('.at41-reply button')].find(b=>b.innerText==='查看本题全部消息'&&b.parentElement.innerText.includes('ASK62'))")
      if(await read("document.body.innerText.includes('SUMMARY41-B')"))
        console.log('Filtered rows',await read("Array.from(document.querySelectorAll('[data-chat-flow-kind]')).filter(e=>e.offsetHeight).map(e=>[e.dataset.chatFlowKind,e.dataset.chatTurn,e.innerText.slice(0,18)])"))
      await until("!document.body.innerText.includes('SUMMARY41-B')&&document.body.innerText.includes('ADDED62')&&document.body.innerText.includes('DONE62')")
      await click("document.querySelector('.at43c-clear')")
      await until("document.body.innerText.includes('SUMMARY41-B')")
      console.log('Same team: conditional repair, separate question and repair receipt OK')
      // Convert an ordinary assignment to a plan in place. An existing run
      // must not be executed again or counted as a second chain.
      if(!await read("!!document.querySelector('.at19-tree')"))await click("document.querySelector('button[aria-label=团队面板]')")
      await until("!!document.querySelector('.at19-tree')")
      assert.equal(await read("document.querySelector('.at9-side [aria-label=多步计划]')===null"),true)
      const direct63=await api('sessionPost',{session:branch.sessionId,bindingId:branch.bindingId,team:branch.team,
        target:a,text:'浏览器联调 63 · 排查分页问题',requestId:'chain63'})
      const trace63="[...document.querySelectorAll('.at19-chain')].find(c=>c.innerText.includes('浏览器联调 63'))"
      const cmd63=name=>"[...("+trace63+"?.querySelectorAll('button')||[])].find(b=>b.clientWidth&&b.innerText.trim()==="+JSON.stringify(name)+")"
      const memberNode=trace63+"?.querySelector('[data-diagram=dispatch] [data-call-run]')"
      const memberDetail=trace63+"?.querySelector('[data-diagram=dispatch] .at65-detail')"
      await until(memberNode+"?.dataset.callState==='done'")
      assert.equal(await read(memberNode+".dataset.callRun"),direct63.run)
      assert.ok(await read("!"+trace63+".querySelector('.at19-call,.at65-detail,.at19-info,.at55-log')"))
      await click(memberNode)
      await until(memberDetail+"?.querySelector('.at55-toggle')!=null")
      assert.equal(await read(memberDetail+".querySelectorAll('.at37-original,.at37-actions,.at55-toggle').length"),3)
      assert.ok(await read("!"+memberDetail+".querySelector('.at42-call,.at55-head strong')"))
      assert.ok(await read("!"+trace63+".querySelector('.at19-info,.at19-call')"))
      assert.equal(await read(memberDetail+".querySelector('.at55-log').dataset.logRun"),direct63.run)
      assert.ok(await read(memberDetail+".scrollWidth<="+memberDetail+".clientWidth+1"))
      assert.ok(await read("!"+memberDetail+".innerText.includes('排查分页问题')"))
      if(process.argv.includes('--screenshots')){
        await read(trace63+".scrollIntoView({block:'center'})")
        const clip=await read("(()=>{const b="+trace63+".getBoundingClientRect();return {x:b.x-6,y:b.y-6,width:b.width+12,height:b.height+12,scale:1.5}})()")
        await writeFile('.sandbox/node66.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
      }
      const ordinary=trace63+".querySelector('.at65-ordinary')"
      await read(ordinary+".style.width='284px'")
      await until(memberNode+".offsetTop>140")
      assert.ok(await read(ordinary+".scrollWidth<="+ordinary+".clientWidth+1"))
      assert.ok(await read(memberDetail+".scrollWidth<="+memberDetail+".clientWidth+1"))
      await read(ordinary+".style.removeProperty('width')")
      await until(memberNode+".offsetTop<140")
      await click(memberDetail+".querySelector('.at55-toggle')")
      await until(memberDetail+"?.querySelector('.at55-history')!=null")
      await click(memberNode)
      await until("!"+memberDetail)
      await click(trace63+".querySelector('[data-diagram=dispatch] .at50-open')")
      await until(trace63+".querySelector('dialog[open]')!=null")
      await click(memberNode)
      await until(memberDetail+"?.closest('dialog[open]')!=null")
      await click(memberDetail+".querySelector('.at37-actions')")
      await until(trace63+".querySelector('.at19-info')!=null&&!"+trace63+".querySelector('dialog[open]')")
      await click(trace63+".querySelector('[aria-label=关闭分工操作]')")
      await click(memberNode)
      await until("!"+memberDetail)
      console.log('Single dispatch node, compact details, scoped worker log and explicit management OK')
      assert.ok(await read("!"+cmd63('＋ 安排后续')))
      await click(button('＋ 新建计划'))
      await click("[...document.querySelectorAll('.at63-plan summary')].find(b=>b.innerText==='沿用已有交付')")
      await click("[...document.querySelectorAll('.at63-plan button')].find(b=>b.clientWidth&&b.innerText.includes('浏览器联调 63'))")
      await click(button('修复并验证'))
      await until(cmd63('确认后续 2 步')+"!=null")
      const before63=await api('sessionInfo',{session:branch.sessionId})
      assert.equal(before63.projects.length,3)
      assert.equal(before63.workflows[0].basis.run,direct63.run)
      assert.equal(before63.workflows[0].tasks.length,0)
      assert.equal(await read(trace63+".querySelectorAll('[data-diagram=plan] [data-workflow-pick]').length"),2)
      assert.ok(await read("!"+trace63+".querySelector('[data-diagram=step]')"))
      await click(trace63+".querySelector('[data-diagram=plan] [data-workflow-pick=Fix]')")
      assert.equal(await read(trace63+".querySelectorAll('[data-diagram=step] [data-workflow-pick]').length"),1)
      await click(cmd63('调整分工'))
      await click(cmd63('保存草案'))
      await until(cmd63('确认后续 2 步')+"!=null")
      if(process.argv.includes('--screenshots')){
        await read(trace63+".scrollIntoView({block:'center'})")
        await writeFile('.sandbox/chain63.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      }
      await click(cmd63('确认后续 2 步'))
      await until(trace63+"?.innerText.includes('已完成 · 2 / 2')")
      const after63=await api('sessionInfo',{session:branch.sessionId})
      assert.equal(after63.projects.length,5)
      assert.equal(after63.callChains.find(c=>c.key===after63.workflows[0].anchor).nodes.length,3)
      assert.equal(await read(trace63+".querySelectorAll('[data-call-run]').length"),1)
      assert.ok(await read(trace63+".scrollWidth<="+trace63+".clientWidth+1"))
      await until("document.querySelector('.at62-notice')?.innerText.includes('计划已完成')")
      await click(trace63+".querySelector('[data-diagram=plan] [data-workflow-pick=Verify]')")
      await until(trace63+".querySelector('[data-stage=Verify] [data-diagram=step]')!=null")
      assert.ok(await read(trace63+".querySelector('[data-workflow-node=Verify] .at37-original')!=null"))
      await click(trace63+".querySelector('[data-diagram=plan] .at50-open')")
      await until("document.querySelector('dialog.at50-dialog[open] .at50-player')!=null")
      await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      console.log('Plan inside original chain: draft, adjust, approve, verify, graph, no duplicate runs OK')
      const settings="document.querySelector('.at64-policy')"
      await click(settings+".querySelector('summary')")
      const auto=settings+".querySelector('input')"
      await click(settings+".querySelectorAll('.at64-options button')[1]")
      await until(settings+".querySelector('summary').innerText.includes('委派前确认')")
      await click(auto)
      await until("!"+settings+".querySelector('.at64-options')")
      assert.doesNotMatch(await read(settings+".innerText"),/计划委派方式|委派前确认|直接委派/)
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/off64.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await click(auto)
      await until(settings+".querySelector('summary').innerText.includes('委派前确认')")
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/on64.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      console.log('Plan mode is hidden when disabled and restored on re-enable OK')
      await click("document.querySelector('.at19-tree .at26-fold')")
      await issue('PLAN63 先定位再验证','leader63')
      const plan63="[...document.querySelectorAll('button')].find(e=>e.clientWidth&&e.innerText.includes('查看并确认计划')&&e.innerText.includes('核对页面跳转'))"
      await until("document.body.innerText.includes('PLAN63 草案已拟好')")
      await until("document.querySelector('.at62-notice')?.innerText.includes('计划待确认')")
      await clickReceipt(plan63)
      await until(button('确认并启动')+'!=null')
      assert.equal(await read("document.querySelector('.at19-tree .at26-fold').getAttribute('aria-expanded')"),'true')
      const draft63=await api('sessionInfo',{session:branch.sessionId})
      assert.equal(draft63.workflows.find(w=>w.goal==='核对页面跳转').draft.length,2)
      assert.equal(draft63.projects.length,5)
      console.log('Leader draft visible before first run, chat links directly to folded chain OK')
      await click(button('本次跳过计划'))
      await until("document.querySelector('[aria-label=本次完整要求]')?.value.includes('核对跳转结果')")
      await click(button('返回计划'))
      await click(button('本次跳过计划'))
      await click(button('确认委派'))
      await until("!"+plan63)
      const skip64=await api('sessionInfo',{session:branch.sessionId})
      assert.equal(skip64.workflows.some(w=>w.goal==='核对页面跳转'),false)
      assert.equal(skip64.projects.length,6)
      assert.equal(skip64.dispatchPolicy.mode,'confirm')
      await click(button('恢复团队默认'))
      await until(settings+".querySelector('summary').innerText.includes('跟随团队')")
      console.log('One-off direct assignment, original anchor and reset to team defaults OK')
      await issue('AUTO64 核对两个入口','direct64')
      await until("document.body.innerText.includes('AUTO64 已安排')")
      await until("[...document.querySelectorAll('.at19-chain')].some(el=>el.innerText.includes('两个入口')&&el.innerText.includes('已完成 · 2 / 2'))")
      const live64=await api('sessionInfo',{session:branch.sessionId})
      const automatic=live64.workflows.find(w=>w.goal==='核对两个入口')
      assert.equal(automatic.draft.length,0)
      assert.equal(automatic.state,'done')
      assert.equal(automatic.tasks.length,2)
      assert.deepEqual(automatic.tasks[1].after,['A'])
      assert.equal(live64.projects.length,8)
      console.log('Direct planning runs both dependent steps without an extra prompt OK')
      const coop=await api('groupWorkflow',{op:'draft',session:branch.sessionId,bindingId:branch.bindingId,team:branch.team,
        goal:'订单导出 · 排查与回归',tasks:[
          {id:'A',task:'核对导出范围',member:a},
          {id:'B',after:['A'],task:'并行排查导出差异',members:[lead,a],duties:['核对分页请求','检查筛选条件']},
          {id:'C',after:['B'],task:'汇总并验证修复结果',member:a}]})
      const joint="document.querySelector('[data-plan-id=\""+coop.id+"\"]')"
      const inside=s=>joint+"?.querySelector("+JSON.stringify(s)+")"
      const action65=name=>"[...("+joint+"?.querySelectorAll('button')||[])].find(b=>b.clientWidth&&b.innerText.trim()==="+JSON.stringify(name)+")"
      const photo=async name=>{
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      }
      await click(action65('调整分工'))
      assert.equal(await read(joint+".querySelectorAll('.at65-assign input:checked').length"),2)
      await click(action65('保存草案'))
      await until(inside('[data-diagram=plan]')+'!=null')
      if(!await read(inside('[data-stage=B]')+'!=null'))await click(inside('[data-diagram=plan] [data-workflow-pick=B]'))
      await until(inside('[data-stage=B]')+'!=null')
      assert.equal(await read(joint+".querySelectorAll('[data-diagram=step] [data-workflow-pick]').length"),2)
      assert.equal(await read(joint+".querySelectorAll('[data-diagram=plan] [data-from]').length"),2)
      const wiresOk="el=>el.clientWidth===el.parentElement.clientWidth&&el.clientHeight===el.parentElement.clientHeight&&el.clientWidth>100&&[...el.querySelectorAll('.at50-trace')].every(g=>g.firstChild.getTotalLength()>10&&getComputedStyle(g.firstChild).stroke!=='none')"
      assert.equal(await read("[..."+joint+".querySelectorAll('svg.at50-wires')].every("+wiresOk+")"),true)
      assert.ok(await read(joint+".scrollWidth<="+joint+".clientWidth+1"))
      await photo('joint65')
      await click(action65('确认并启动'))
      const {finishParallel65}=await import('./mock.mjs')
      try{
        await until(joint+"?.querySelectorAll('[data-diagram=step] button[data-tone=running]').length===2")
        assert.equal(await read(joint+".querySelectorAll('[data-diagram=plan] [data-current=true]').length"),1)
        await click(inside('[data-diagram=plan] .at50-open'))
        await until("document.querySelector('dialog.at50-dialog [data-workflow-pick=C][data-tone=wait]')!=null")
        assert.equal(await read("document.querySelectorAll('dialog.at50-dialog .at50-stream').length"),1)
        await wait(300)
        await photo('running65')
        await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      }finally{finishParallel65()}
      await until(joint+"?.querySelectorAll('[data-diagram=plan] button[data-tone=done]').length===3")
      if(await read(inside('[data-stage=B]')+'!=null'))await click(inside('[data-diagram=plan] [data-workflow-pick=B]'))
      await click(inside('[data-diagram=plan] .at50-open'))
      await until("document.querySelector('dialog.at50-dialog[open]')!=null")
      assert.ok(await read("("+wiresOk+")(document.querySelector('dialog.at50-dialog .at50-wires'))"))
      await wait(300)
      await photo('total66')
      await click("document.querySelector('dialog.at50-dialog [data-workflow-pick=B]')")
      await click("document.querySelector('dialog.at50-dialog [aria-label=展开本步协作图]')")
      await until(inside('[data-stage=B] dialog[open]')+'!=null')
      await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      await until(inside('[data-stage=B] [data-workflow-pick=B__2]')+'!=null')
      await click(inside('[data-diagram=step] [data-workflow-pick=B__2]'))
      await until(inside('[data-stage=B]')+'!=null')
      await click(inside('[data-diagram=step] .at50-open'))
      await until("document.querySelector('dialog.at50-dialog[open]')!=null")
      await wait(300)
      await photo('stage66')
      await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      const final65=(await api('sessionInfo',{session:branch.sessionId})).workflows.find(w=>w.id===coop.id)
      assert.deepEqual(final65.tasks.at(-1).after,['B','B__2'])
      assert.equal(new Set(final65.tasks.map(t=>t.run)).size,4)
      console.log('Parallel step, joined deliveries and both interactive diagrams OK')
      await click(inside('.at66-proposal textarea'))
      await send('Input.insertText',{text:'汇总时增加双人复核并列出差异'})
      await click(action65('根据建议生成预览'))
      await until(inside('.at66-proposal [data-diagram=step]')+'!=null')
      assert.equal(await read(joint+".querySelectorAll('.at66-proposal [data-diagram=step] [data-workflow-pick]').length"),4)
      assert.equal((await api('sessionInfo',{session:branch.sessionId})).workflows.find(w=>w.id===coop.id).tasks.length,4)
      await click(action65('确认调整并执行'))
      await until(joint+"?.querySelectorAll('[data-diagram=plan] button[data-tone=done]').length===3&&!"+inside('.at66-proposal [data-diagram=step]'))
      await click(inside('[data-diagram=plan] [data-workflow-pick=C]'))
      const versions=inside('select[aria-label=切换协作图版本]')
      await until(versions+'?.options.length>=2')
      await until(inside('[data-diagram=step] [data-workflow-pick=C3][data-tone=done]')+'!=null')
      await click(inside('[data-diagram=step] .at50-open'))
      await until("document.querySelector('dialog.at50-dialog[open]')!=null")
      await wait(300)
      await photo('revised66')
      await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      await read("(()=>{const el="+versions+";el.selectedIndex=1;el.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await until(joint+"?.querySelectorAll('[data-diagram=step] [data-workflow-pick]').length===1")
      assert.ok(await read(joint+".innerText.includes('历史协作图')"))
      await click(inside('[data-diagram=step] [data-workflow-pick=C]'))
      await until(inside('[data-stage=C] .at37-original')+'!=null')
      const final66=(await api('sessionInfo',{session:branch.sessionId})).workflows.find(w=>w.id===coop.id)
      assert.equal(final66.tasks.length,7)
      assert.deepEqual(final66.tasks.slice(0,4).map(t=>t.run),final65.tasks.map(t=>t.run))
      console.log('Suggested plan preview, confirmed revision, joint verification and historical session OK')
      await click('[...document.querySelectorAll("button,a,[role=button]")].find(e=>e.clientWidth&&e.innerText.trim()==="智能体与团队")')
      await click("[...document.querySelectorAll('.at-nav button')].find(e=>e.innerText.includes('我的团队'))")
      await click(button('＋ 新建团队'))
      const teamToggle="[...document.querySelectorAll('.at-form label')].find(e=>e.innerText.trim()==='自动多步计划').querySelector('input')"
      const teamMode="document.querySelector('.at-form select[aria-label=计划委派方式]')"
      await until(teamMode+"?.value==='direct'")
      await click(teamToggle)
      await until("!"+teamMode)
      assert.doesNotMatch(await read("document.querySelector('.at-form').innerText"),/计划委派方式|委派前确认/)
      await click(teamToggle)
      await until(teamMode+"?.value==='direct'")
      await click(button('取消'))
      console.log('Team editor hides plan-only controls in ordinary mode OK')
      await click(button('用量与审计'))
      await click("document.querySelector('.at59-open')")
      const target="document.querySelector('.at59-review select')"
      await until(target+'?.options.length>1')
      await read('(()=>{const el='+target+';el.value='+JSON.stringify(to)+';el.dispatchEvent(new Event("change",{bubbles:true}))})()')
      await until("document.querySelector('.at59-review')?.innerText.includes('2 项需求')")
      await click("document.querySelector('.at59-preview')")
      const json="document.querySelector('.at59-json').textContent"
      assert.equal(JSON.parse(await read(json)).groups[0].tokens,132)
      assert.doesNotMatch(await read(json),/ASK41|WORK41|session-|items/)
      if(process.argv.includes('--screenshots')){
        await read('document.querySelector(".at59-review").scrollIntoView()')
        const shot=await send('Page.captureScreenshot',{format:'png'})
        await writeFile('.sandbox/review59.png',Buffer.from(shot.data,'base64'))
      }
      await click("document.querySelector('.at59-review input[type=checkbox]')")
      assert.equal(await read("document.querySelector('.at59-json')==null"),true)
      await click("document.querySelector('.at59-preview')")
      assert.equal(JSON.parse(await read(json)).items.length,2)
      assert.doesNotMatch(await read(json),/ASK41|WORK41|session-/)
      console.log('Review totals and anonymous preview OK')
      return
    }
    if(process.argv.includes('--worker-monitor')){
      const {checkWorkerMonitor}=await import('./check-worker-monitor.mjs')
      return checkWorkerMonitor({send,read,click,until,api,save,a})
    }
    if(process.argv.includes('--leader-progress')){
      const {checkLeaderProgress}=await import('./check-leader-progress.mjs')
      return checkLeaderProgress({send,read,click,until,button})
    }
    if(process.argv.includes('--clipboard')){
      const {checkClipboard}=await import('./check-clipboard.mjs')
      return checkClipboard({send,read,click,until,home,api,editor:"document.querySelector('[data-composer-card] [contenteditable=true]')"})
    }
    await click("document.querySelector('button[aria-label=团队面板]')")
    await until("document.body.innerText.includes('浏览器验收')")
    if(process.argv.includes('--repositories')){
      const {checkRepositories}=await import('./check-repositories.mjs')
      return checkRepositories({home,click,read,until,send,button,api,first})
    }
    await click("[...document.querySelectorAll('button')].find(e=>e.innerText.includes('浏览器验收'))")
    await until("document.body.innerText.includes('AI 生成测试用例')")
    console.log('Actual browser panel opens')
    const visibility=await read(`(()=>{
      const root=document.createElement('div')
      root.setAttribute('data-conversation-content','')
      root.innerHTML='<div data-actions-reveal="hover"><div data-clock="end" style="opacity:0"><span class="at18-native" data-group-message="a:test"></span></div><div data-clock="end" style="opacity:0"></div></div>'
      document.body.appendChild(root)
      const result=Array.from(root.querySelectorAll('[data-clock]'),e=>getComputedStyle(e).opacity)
      root.remove()
      return result
    })()`)
    assert.deepEqual(visibility,['1','0'])
    const external=resolve(home,'外部代码仓 local')
    for(const folder of ['文档','前端','后端'])await mkdir(resolve(external,folder),{recursive:true})
    await cp(resolve('examples/browser-tasks/index.html'),resolve(external,'前端/index.html'))
    await cp(resolve('examples/browser-tasks/server.mjs'),resolve(external,'后端/server.mjs'))
    await writeFile(resolve(external,'文档/项目说明.md'),'测试项目。')
    const before=(await api('workspaceInfo')).workspaces
    assert.ok(!before.some(w=>resolve(w.path)===external))
    const d=await demo()
    try{
      const within="document.querySelector('section[aria-label=浏览器验收] .at-qa')"
      await until(within+"?.querySelector('input[type=url]')!=null")
      const resources="document.querySelector('section[aria-label=项目资源]')"
      await click(resources+".querySelector('button')")
      await until(resources+".querySelector('summary')!=null")
      await click(resources+".querySelector('summary')")
      await read("(()=>{const el="+resources+".querySelector('input[type=url]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(d.url)+");el.dispatchEvent(new Event('input',{bubbles:true}))})()")
      await until(button('保存项目资源')+"?.disabled===false")
      await click(button('保存项目资源'))
      await until(resources+".innerText.includes('已保存到当前工作区')")
      await click(resources+".querySelector('button')")
      await click(button('本地'))
      await until(within+"?.querySelector('input[type=url]')?.value==="+JSON.stringify(d.url))
      console.log('Workspace resource environment persisted and applied')
      await click(button('＋ 选择其他目录'))
      const fillRepo="document.querySelector('input[aria-label=代码仓库绝对路径]')"
      await until(fillRepo+"!=null")
      await read("(()=>{const el="+fillRepo+";Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(external)+");el.dispatchEvent(new Event('input',{bubbles:true}))})()")
      await until(button('保存项目设置')+"?.disabled===false")
      await click(button('保存项目设置'))
      await until(within+".innerText.includes('已保存到当前工作区')")
      await until(within+".innerText.includes('识别到 2 份源码')")
      const toggle="[...document.querySelectorAll('button')].find(e=>e.innerText.includes('浏览器验收'))"
      await click(toggle)
      await until(within+"===null")
      await click(toggle)
      await until(within+"?.querySelector('input[type=url]')?.value==="+JSON.stringify(d.url))
      await until(within+"?.querySelector('.at53-location select')?.selectedOptions[0].innerText.includes('外部代码仓 local')")
      await until(within+".innerText.includes('识别到 2 份源码')")
      assert.deepEqual((await api('workspaceInfo')).workspaces,before)
      console.log('External project + homepage restored without DSH workspace registration')
      assert.equal(await read(button('AI 生成测试用例')+'.disabled'),false,'源码可单独生成用例')
      const index67=within+".querySelector('.at67-index')"
      await until(index67+"?.innerText.includes('源码 2')")
      const scope67="[..."+index67+".querySelectorAll('summary')].find(el=>el.innerText.includes('验收源码'))"
      await click(scope67)
      assert.equal(await read(index67+".querySelectorAll('input[type=checkbox]').length"),2)
      for(const name of ['前端','后端','文档'])assert.ok(await read(index67+".innerText.includes('"+name+"')"))
      if(process.argv.includes('--screenshots')){
        const clip=await read("(()=>{const el="+index67+";el.scrollIntoView({block:'center',behavior:'instant'});const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height,scale:1.5}})()")
        await mkdir('.sandbox',{recursive:true})
        await writeFile('.sandbox/project-index67.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
      }
      await click(button('不选源码'))
      await click(button('保存范围'))
      await until(within+".innerText.includes('首页可见性检查')")
      await click(scope67)
      await click(button('全部模块'))
      await click(button('保存范围'))
      await until(within+".innerText.includes('按所选模块分析')")
      console.log('Module scope saved, homepage-only mode verified and source selection restored')
      const tester="[..."+within+".querySelectorAll('select')].find(el=>el.closest('label')?.innerText.includes('测试智能体'))"
      await until(tester+"?.options.length===2")
      await read("(()=>{const el="+tester+";el.selectedIndex=1;el.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await until(within+".innerText.includes('@看图')")
      await read("(()=>{const el="+within+".querySelector('input[type=file]');const d=new DataTransfer();d.items.add(new File(['INVALID-SCENARIO-53 验证任务列表增删改查及分页'],'错误样例.md'));d.items.add(new File(['业务范围'],'业务范围.txt'));el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await until(button('AI 生成测试用例')+'.disabled===false')
      await click(button('AI 生成测试用例'))
      await until(within+".innerText.includes('cases[0].steps')")
      console.log('Validation message',await read(within+".querySelector('.at53-diagnostic').innerText"))
      for(const msg of ['生成失败','校验用例字段','已自动纠错 1 次','错误样例.md','保留选择并重试'])
        assert.ok(await read(within+".innerText.includes("+JSON.stringify(msg)+")"),msg)
      await click(button('保留选择并重试'))
      await until(within+".querySelector('.at53-diagnostic')==null")
      console.log('Generation failure displays batch, phase and invalid field after one correction')
      await until(within+".innerText.includes('接口验证')&&"+within+".innerText.includes('页面操作')")
      assert.match(await read(within+'.innerText'),/已自动细分并合并用例/)
      assert.doesNotMatch(await read(within+'.innerText'),/INCOMPLETE-531|输出上限|生成失败/)
      const parts="[..."+within+".querySelectorAll('details')].find(d=>d.querySelector('summary')?.innerText.includes('分文件下载'))"
      await click(parts+".querySelector('summary')")
      assert.deepEqual(await read("[..."+parts+".querySelectorAll('button')].map(b=>b.innerText)"),['API','UI'])
      console.log('Provider length limit recovered automatically with separate API and UI downloads')
      assert.equal(await read(within+".innerText.includes('集合接口')"),false)
      assert.ok(await read(within+".querySelector('progress').value===100"))
      assert.ok(await read(within+".innerText.includes('2 份文档')"))
      await until(within+".innerText.includes('翻页并核对')")
      for(const text of ['代码稳定且服务就绪','确认此测试项目'])
        await click("[..."+within+".querySelectorAll('label')].find(el=>el.innerText.includes('"+text+"')).querySelector('input[type=checkbox]')")
      await until(button('确认并保存')+'?.disabled===false')
      await click(button('确认并保存'))
      await until(button('立即验收')+"?.disabled===false")
      await until(button('调整配置与资料')+"!=null")
      assert.equal(await read(within+".querySelectorAll('input[type=file]').length"),0)
      await click(button('立即验收'))
      await until(within+".innerText.includes('已完成断言与清理')")
      assert.deepEqual(d.rows.map(x=>x.id),['1','2'])
      console.log('DSH user interface scan → confirm → run → report OK')
      const trace=within+".querySelector('.at72-trace')"
      await click(trace+".querySelector('.at72-heading')")
      await until(trace+".querySelectorAll('.at72-flow button').length>=6")
      await click(trace+".querySelector('.at72-flow button')")
      await until(trace+".innerText.includes('接口请求与响应')")
      await click("[..."+trace+".querySelectorAll('.at72-flow button')].find(b=>b.innerText.includes('UI'))")
      await click(button('查看截图'))
      await until(trace+".querySelector('img')?.naturalWidth>0")
      await click(toggle)
      const delivery="document.querySelector('section[aria-label=交付中心]')"
      await click(delivery+".querySelector('button')")
      await click(delivery+".querySelector('.at72-library summary')")
      await until(delivery+".innerText.includes('report.html')")
      await click(delivery+".querySelector('button')")
      console.log('Tester member, trace steps, screenshot and delivery verified')
      const knowledge="document.querySelector('section[aria-label=知识库]')"
      await click(knowledge+".querySelector('.at26-knowledge')")
      await until(knowledge+"?.querySelector('input[type=file]')?.disabled===false")
      await read("(()=>{const el="+knowledge+".querySelector('input[type=file]');const d=new DataTransfer();for(const name of ['规范.md','项目笔记.txt'])d.items.add(new File(['项目使用'+name+'记录单位'],name));el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await until(button('确认导入 · 2')+'?.disabled===false')
      assert.ok(await read(knowledge+".innerText.includes('项目使用规范.md记录单位')"))
      await click(button('确认导入 · 2'))
      await until(knowledge+".innerText.includes('上传文档 · 2')")
      await click(knowledge+".querySelector('details summary')")
      await until(button('下载原文件')+'!=null')
      console.log('Two knowledge files previewed and imported in DSH')
      const editor="[...document.querySelectorAll('[contenteditable=true],textarea')].find(e=>e.clientWidth&&!e.closest('section[aria-label=知识库]')&&!e.readOnly)"
      await click(editor)
      await send('Input.insertText',{text:'计量单位按万显示'})
      await wait(220)
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      const meter="document.querySelector('section[aria-label=本群成员用量]')"
      await until(meter+"?.innerText.includes('万 Token')")
      await click(meter+".querySelector('button')")
      await until(meter+".innerText.includes('负责人 · 主会话')")
      assert.ok(await read(meter+".innerText.includes('<0.01 万 Token')"))
      console.log('Live DSH usage from the mock provider is counted in the main session')
      if(!await read(button('从主会话总结')+'!=null'))await click(knowledge+".querySelector('.at26-knowledge')")
      await click(button('从主会话总结'))
      const summary="[...document.querySelectorAll('button')].find(e=>e.innerText.startsWith('生成知识草稿')&&!e.disabled)"
      await click(summary)
      await until(knowledge+".querySelector('input[aria-label=知识标题]')?.value==='计量约定'")
      await click(knowledge+".querySelector('.at26-save')")
      await until(knowledge+".innerText.includes('主会话总结 · 1')")
      console.log('Markdown draft reviewed and saved in DSH')
    }finally{d.server.close()}
  })
}
