import {withChrome} from '../plugin/browser-chrome.js'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {cp,mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {demo} from '../examples/browser-tasks/server.mjs'
export async function checkPicker({api,save,lead,a,team,host,cookie,home}){
  await save({kind:'team',name:'界面测试组',leader:lead,members:[lead,a].map(id=>({id})),reviewEnabled:process.argv.includes('--focus77')})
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
      console.log(await read("document.querySelector('.at74-project [role=alert]')?.innerText||document.body.innerText.slice(-500)"))
      throw Error('Not visible '+s)
    }
    const ws="document.querySelector('button[aria-label=选择工作区]')"
    const button=text=>"[...document.querySelectorAll('button')].find(e=>e.clientWidth&&e.innerText==="+JSON.stringify(text)+")"
    await until(ws+"?.innerText&&window[Symbol.for('dsh.agent-teams-local.ui')]?.picker==='ready'")
    await wait(600)
    const click=async s=>{
      await until(s+'!=null')
      if(/at97-archive|at77-prefs|at62-notice|at93-|at94-|at90-|at95-|at96-|at88-|data-preset|data-scope|at79-|at64-policy|at80-|at81-|at82-|at-self-chain|at78-person/.test(s)){
        // Wait for native composer reflow or the preceding portal unmount.
        // Do not dispatch a click until the same visible target owns the point.
        await until("(async()=>{const e="+s+";if(!e)return false;e.scrollIntoView({block:e.closest('.at93-contract,.at78-person')?'center':'nearest',behavior:'instant'});const b=e.getBoundingClientRect();await new Promise(ok=>setTimeout(ok,100));const r=e.getBoundingClientRect();return e.isConnected&&b.x===r.x&&b.y===r.y&&b.width===r.width&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()")
      }
      const point=await read("(()=>{const e="+s+";e.scrollIntoView({block:e.closest('.at58-turn,.at-qa-request,.at93-contract')?'center':'nearest',behavior:'instant'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
      for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
      await wait(370)
    }
    const panelView=async key=>{
      const press=action=>click("document.querySelector('.at9-side [data-action="+action+"]')")
      if(!['home','overview','calls','files','tools'].includes(key))await press('tools')
      await press(key)
      await until("document.querySelector('.at9-side .at9-scroll')?.dataset.at97View==="+JSON.stringify(key))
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
      if(process.argv.includes('--delivery96')){
        const {checkDelivery96}=await import('./check-delivery96.mjs')
        return checkDelivery96({api,send,click,read,until,session:from,edit58,button})
      }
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
      if(process.argv.includes('--navigation97')){
        const key=JSON.stringify('agentteams.panel60.'+child.workspaceId)
        await read("localStorage.setItem("+key+",JSON.stringify({daily:false,pins:['plans','members']}))")
      }
      await click("document.querySelector('button[aria-label=团队面板]')")
      await until("document.querySelector('.at26-members button[aria-label=\"点名 看图\"]')!=null")
      await until("document.querySelector('.at60-today')!=null")
      assert.equal(await read("document.querySelector('.at60-mode')==null"),true)
      if(process.argv.includes('--supplement99')){
        const {checkSupplement99}=await import('./check-supplement99.mjs')
        return checkSupplement99({api,save,a,lead,child,to,send,click,read,until,edit58})
      }
      if(process.argv.includes('--closure99')||process.argv.includes('--points99')){
        const points=process.argv.includes('--points99')
        const profiles=(await api('list')).profiles
        await save({...profiles.find(p=>p.id===a),name:'报告作者'})
        await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
        // Release the normal fixture's delayed A response. Both work and
        // the summary must still go through the real DSH dispatcher.
        const {finishFirst41}=await import('./mock.mjs')
        finishFirst41()
        await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,target:lead,
          text:'请让报告作者执行 ASK41-A，介绍一下订单系统的优缺点。'+(points?'\n1. 优势\n2. 局限':''),requestId:'closure99-info'})
        const card="document.querySelector('[data-at58-anchor] .at80-close')"
        const button99=label=>"[..."+card+".querySelectorAll('button')].find(b=>b.innerText==="+JSON.stringify(label)+")"
        const state=async label=>{
          await until(card+"?.innerText.includes("+JSON.stringify(label)+")")
          const live=await api('sessionInfo',{session:to})
          const user=live.group.find(m=>m.mine&&m.key.startsWith('u:')&&m.text.includes('ASK41-A'))
          assert.equal(user.key,await read(card+".closest('[data-at58-anchor]').dataset.at58Anchor"))
          assert.equal(live.projects.filter(p=>p.anchor===user.key).length,1)
          if(points){
            const answers=live.group.filter(m=>m.replyTo===user.key)
            assert.deepEqual(answers.map(m=>m.text.trim()),['1. 支持分页。','1. 支持分页。\n2. 导出时需要等待。'])
            assert.equal(user.leaderTasks.state,'done')
            assert.equal(user.leaderTasks.items.filter(i=>i.id.includes(':point:')).length,2)
          }else assert.equal(live.group.filter(m=>m.text==='SUMMARY41-A').length,1)
          assert.ok(user.delivery80)
          if(process.argv.includes('--screenshots')){
            await read(card+".scrollIntoView({block:'center',behavior:'instant'})")
            await wait(200)
            await writeFile('.sandbox/'+(points?'points':'closure')+'99-'+user.delivery80.revision+'.png',
              Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          }
          return user.delivery80
        }
        const automatic=await state('已自动结束')
        assert.ok(automatic.automatic&&automatic.closed&&!automatic.closedAt)
        assert.equal(automatic.revision,0)
        if(points){
          await click("document.querySelector('.at62-latest')")
          await until("document.querySelector('[data-at43c-focus]')?.innerText.includes('导出时需要等待')")
          await wait(440)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/points99-latest.png',
            Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          await read(card+".scrollIntoView({block:'center',behavior:'instant'})")
          await click("document.querySelector('.at75-return')")
          await until("!document.querySelector('.at75-return')")
          console.log('Latest reply jumps to the corrected two-point summary OK')
        }
        assert.equal(await read(button99('确认并归档')+'==null'),true)
        await click(button99('提出修改'))
        await until(card+".querySelector('textarea[aria-label=修改意见]')!=null")
        await click(button99('取消'))
        await click(button99('重新打开'))
        const reopened=await state('待你验收')
        assert.ok(!reopened.automatic&&!reopened.closed)
        assert.equal(reopened.revision,1)
        await send('Page.reload',{ignoreCache:true})
        await wait(750)
        assert.deepEqual(await state('待你验收'),reopened)
        await click(button99('确认并归档'))
        const accepted=await state('已确认归档')
        assert.ok(accepted.closed&&accepted.closedAt&&!accepted.automatic)
        assert.equal(accepted.revision,2)
        assert.equal(accepted.version,automatic.version)
        console.log('Informational task auto-closed without approval, reopened across refresh and explicitly archived once OK')
        return
      }
      if(process.argv.includes('--history97')){
        const profiles=(await api('list')).profiles
        await save({...profiles.find(p=>p.id===a),name:'报告作者'})
        await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
        const {checkHistory97}=await import('./check-history97.mjs')
        return checkHistory97({api,send,click,read,until,session:to,child,lead,from})
      }
      if(process.argv.includes('--popup97')){
        const {checkPopup97}=await import('./check-popup97.mjs')
        await panelView('calls')
        const job=await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,
          target:a,text:'测试打开成员会话并返回',requestId:'popup97'})
        await until("document.querySelector('.at19-tree [data-call-run]')?.dataset.callState==='done'")
        const data=await api('sessionInfo',{session:to})
        assert.equal(data.projects[0].run,job.run)
        return checkPopup97({click,until,read,send,data,session:to})
      }
      if(process.argv.includes('--progress97')){
        const {checkProgress97}=await import('./check-progress97.mjs')
        const profiles=(await api('list')).profiles
        await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
        return checkProgress97({api,send,click,read,until,session:to,child,target:a,button})
      }
      if(process.argv.includes('--navigation97')){
        const {checkNavigation97}=await import('./check-navigation97.mjs')
        return checkNavigation97({api,send,click,read,until,session:to,child,target:a})
      }
      if(process.argv.includes('--settings95')){
        const {checkSettings95}=await import('./check-settings95.mjs')
        return checkSettings95({api,send,click,read,until,session:to,child,from})
      }
      if(process.argv.includes('--settings90')){
        const {checkSettings}=await import('./check-settings90.mjs')
        return checkSettings({api,send,click,read,until,session:to,child,from})
      }
      await until("document.querySelectorAll('.at80-inbox').length===1&&document.querySelector('.at60-today .at80-inbox[hidden]')!=null&&document.querySelector('.at88-quick')!=null")
      await panelView('browser')
      assert.equal(await read("document.querySelectorAll('.at80-inbox').length"),1)
      const browser="[...document.querySelectorAll('.at9-side .at26-tool')].find(b=>b.innerText.includes('测试与验收'))"
      await until("document.querySelector('.at73-checks')!=null")
      const qaPrefs="document.querySelector('section[aria-label=测试与验收] .at77-prefs')"
      await until(qaPrefs+"?.querySelectorAll(':scope > label [role=switch]').length===5")
      await click(qaPrefs+".querySelector('details summary')")
      await until(qaPrefs+"?.querySelectorAll('details [role=switch]').length===7")
      const editPermission=qaPrefs+"?.querySelector('input[aria-label=修改本轮测试数据]')"
      await click(editPermission)
      await until(editPermission+"?.checked===false")
      assert.equal((await api('acceptanceSettings',{session:to,bindingId:child.bindingId,team:child.team,op:'status'})).allowEdit,false)
      await click(editPermission)
      await until(editPermission+"?.checked===true")
      await click(qaPrefs+".querySelector('details summary')")
      await until(qaPrefs+"?.querySelector('select')?.value==='isolated'")
      assert.equal(await read(qaPrefs+".querySelector('select').value"),'isolated')
      assert.equal(await read(button('一键启动测试智能体')+'!=null'),false)
      const learn="document.querySelector('.at77-prefs input[aria-label=自动沉淀测试经验]')"
      await click(learn)
      await until(learn+"?.checked===false")
      assert.equal((await api('acceptanceSettings',{session:to,bindingId:child.bindingId,team:child.team,op:'status'})).autoLearn,false)
      await click(browser)
      await until("!"+qaPrefs)
      await wait(200)
      await click(browser)
      await until(learn+"?.checked===false")
      await click(learn)
      await until(learn+"?.checked===true")
      await click(browser)
      await panelView('home')
      console.log('Team tools, acceptance readiness panel and return to overview OK')
      await panelView('tools')
      await click("document.querySelector('.at60-lean')")
      await until("document.querySelector('.at60-lean')?.checked")
      assert.equal((await api('sessionInfo',{session:to})).leanContext,true)
      await click("document.querySelector('.at59-enable')")
      await panelView('home')
      const profiles=(await api('list')).profiles
      await save({...profiles.find(p=>p.id===a),name:'报告作者',...((process.argv.includes('--cycle87')||process.argv.includes('--cycle93'))?{policy:'inherit'}:{})})
      await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
      if(process.argv.includes('--cycle87')||process.argv.includes('--cycle93')){
        const {checkCycle}=await import('./check-cycle87.mjs')
        return checkCycle({api,send,click,read,until,session:to,child,lead})
      }
      if(process.argv.includes('--focus77')){
        await panelView('calls')
        const scope={session:to,team:child.team,bindingId:child.bindingId}
        const act=(op,fields)=>api('groupWorkflow',{...scope,op,...fields})
        const p=await act('draft',{goal:'订单筛选缺陷',tasks:['需求确认','开发','测试'].map((name,i)=>({
          id:'Task'+i,phase:'P'+i,phaseTitle:name,member:a,task:name+' · 核对订单筛选',after:i?['Task'+(i-1)]:[]
        }))})
        const root="document.querySelector('[data-plan-id=\""+p.id+"\"]')"
        const inside=selector=>root+"?.querySelector("+JSON.stringify(selector)+")"
        const status=async()=> (await api('sessionInfo',{session:to})).workflows.find(w=>w.id===p.id)
        const check=async test=>{
          for(let i=0;i<95;i++){
            const w=await status()
            if(test(w))return w
            await wait(140)
          }
          const w=await status()
          throw Error('Step mismatch '+JSON.stringify({focus:w.focus,turns:w.turns,tasks:w.tasks.map(t=>[t.id,t.status,t.reason])}))
        }
        const say=async text=>{
          const n=await read("document.querySelectorAll('.at18-native[data-group-message^=\"a:\"]').length")
          await click(edit58);await send('Input.insertText',{text})
          for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
          await until("document.querySelectorAll('.at18-native[data-group-message^=\"a:\"]').length>"+n)
          await wait(450)
        }
        await act('confirm',{id:p.id,version:p.version,confirmed:true})
        const first=await check(w=>w.focus?.ready)
        assert.equal(first.tasks[1].run,undefined)
        await say('开始开发')
        assert.equal((await check(w=>w.focus.notice)).tasks[1].run,undefined)
        const inbox="document.querySelector('.at-review-inbox')"
        await until(inbox+"?.textContent.includes('订单筛选范围待确认')")
        const reviewed=await api('sessionInfo',{session:to})
        assert.equal(reviewed.requirementReviews[0].state,'risk')
        assert.equal(reviewed.requirementReviews[0].count,3)
        assert.ok(!reviewed.group.some(m=>m.text?.includes('订单筛选范围待确认')))
        await click(inbox+".querySelector('summary')")
        await click("[..."+inbox+".querySelectorAll('button')].find(b=>b.innerText==='我已知悉')")
        await until(inbox+"?.textContent.includes('已知悉')")
        console.log('Private review visible to user only, dismissed without changing execution OK')
        await say('补充核对跨页数据')
        await say('还需要看状态筛选')
        await check(w=>w.turns?.length===2)
        await until(inside('[data-stage=P0][data-round="3"]')+'!=null')
        await click(inside('[data-flow-history]'))
        if(process.argv.includes('--screenshots')){
          await read(inside('[data-stage=P0]')+".scrollIntoView({block:'center'})")
          await wait(200)
          await writeFile('.sandbox/step-history77.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        }
        await click(inside('[data-round-open="1"]'))
        await until(inside('[data-stage=P0][data-round="1"]')+'!=null')
        await click(inside('[data-flow-plan]'))
        await click(inside('[data-diagram=plan] [data-workflow-pick=P0]'))
        await until(inside('[data-stage=P0][data-round="3"]')+'!=null')
        const accept=async()=>{
          const details=inside('details[data-step-review]')
          await until(details+'!=null')
          if(!await read(details+'.open'))await click(details+".querySelector('summary')")
          await until(inside('button[data-step-accept]:not(:disabled)')+'!=null')
          await click(inside('button[data-step-accept]'))
          await check(w=>w.focus.accepted)
        }
        await accept()
        await say('开始开发')
        await check(w=>w.focus.phase==='P1'&&w.focus.ready)
        await until(inside('[data-stage=P1]')+'!=null')
        await accept()
        await say('开始测试')
        await check(w=>w.focus.phase==='P2'&&w.focus.ready&&w.state==='done')
        await until(inside('[data-stage=P2]')+'!=null')
        await accept()
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/step-approval77.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        await say('进行归档')
        const finished=await check(w=>w.focus.notice==='已归档')
        await until("!document.querySelector('[data-step-focus]')")
        await click("document.querySelector('.at19-history')")
        await until(root+"?.closest('.at19-chain').innerText.includes('已归档')")
        assert.equal(finished.focus.following,false)
        assert.equal(finished.turns.length,2)
        assert.equal(new Set(finished.tasks.map(t=>t.run)).size,3)
        console.log('Step gate, two human rounds, latest and history, development, testing and explicit archive OK')
        return
      }
      const {finishFirst41}=await import('./mock.mjs')
      for(const model of ['coder','vision'])await api('price',{provider:'lab',model,inRate:1,outRate:1})
      const post=tag=>api('sessionPost',{session:to,team:child.team,bindingId:child.bindingId,target:lead,
        text:'请让报告作者执行 ASK41-'+tag+(tag==='A'&&process.argv.includes('--inbox-layout')?
          '，核对订单系统的网络配置、服务启动顺序以及前端筛选逻辑，并补充订单导出缺失的原因与复测报告。':''),
        requestId:'async58-'+tag})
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
        const member=merged+"[0].querySelector('.at78-person')"
        await until(member+"?.clientWidth>0")
        assert.equal(await read(merged+"[0].querySelectorAll('.at78-stage').length"),4)
        assert.equal(await read(member+".getAttribute('aria-expanded')"),'false')
        await until(merged+"[0]?.innerText.includes('ACK41-A')")
        assert.match(await read(live+'.innerText'),/已委派给 报告作者/)
        assert.equal(await read("getComputedStyle("+live+".querySelector('.at61-target')).fontSize"),'16px')
        assert.equal(await read(live+".scrollWidth<="+live+".clientWidth+1"),true)
        assert.doesNotMatch(await read(live+'.innerText'),/展开查看|收起过程/)
        assert.equal(await read(merged+"[0].querySelector('.at18-order')===null"),true)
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
        await doubleToggle(member)
        console.log('Same-location double click toggles one member without filtering OK')
        await click(member)
        await until(merged+"[0].querySelector('.at18-order')?.innerText.includes('WORK41-A')")
        assert.equal(await read("getComputedStyle("+merged+"[0].querySelector('.at18-order')).fontSize"),'16px')
        const pending97="document.querySelector('.at93-contract .at93-toggle')"
        await until(pending97+"?.innerText.includes('剩余')")
        if(await read(pending97+".getAttribute('aria-expanded')")==='false')await click(pending97)
        const item97="document.querySelector('.at97-remaining .at97-task[data-state=running]')"
        await until(item97+"?.innerText.includes('WORK41-A')")
        assert.match(await read(item97+".innerText"),/查看分工/)
        if(process.argv.includes('--screenshots')){
          await read(item97+".scrollIntoView({block:'center',behavior:'instant'})")
          const shot=await send('Page.captureScreenshot',{format:'png'})
          await writeFile('.sandbox/pending97.png',Buffer.from(shot.data,'base64'))
        }
        await click(pending97)
        console.log('Leader checklist, running member work and action visible OK')
        await post('B')
        await waitFor('SUMMARY41-B')
        await until("document.body.innerText.includes('SUMMARY41-B')")
        assert.equal(await read(member+".getAttribute('aria-expanded')"),'true')
        assert.match(await read(merged+"[0].querySelector('.at18-order').innerText"),/WORK41-A/)
        await click(member)
        await until(member+".getAttribute('aria-expanded')==='false'")
        console.log('Live delegation notice, preview and per-request expansion OK')
      }finally{finishFirst41()}
      const result=await waitFor('SUMMARY41-A')
      const turns="document.querySelectorAll('[data-at58-anchor]')"
      await until("document.body.innerText.includes('SUMMARY41-A')")
      await until("!document.querySelector('.at61-progress')")
      await until("document.body.innerText.includes('有新结果')")
      const previousDisplay='agentteams.chat.mode.'+JSON.stringify([to,child.team,child.bindingId])
      await read("localStorage.setItem("+JSON.stringify(previousDisplay)+",'detail')")
      await send('Page.reload',{ignoreCache:true})
      await wait(850)
      await until("document.querySelector('.at62-notice')?.innerText.includes('有新结果')")
      await click("document.querySelector('.at62-notice button')")
      await until("!document.querySelector('.at62-notice')")
      await until("document.body.innerText.includes('SUMMARY41-A')")
      console.log('Unread result survived reload and was acknowledged OK')
      // Old detailed mode must no longer override compact display. Temporarily
      // revealing one native reply cannot unmerge the next question.
      const ackTail=tag=>{
        const key=result.group.find(m=>m.key.startsWith('a:')&&m.text==='ACK41-'+tag)?.key
        assert.ok(key)
        return "document.querySelector("+JSON.stringify('.at18-native[data-group-message="'+key+'"]')+")?.closest('[data-chat-flow-kind]')"
      }
      const ackA=ackTail('A'),ackB=ackTail('B')
      const hiddenAck=tail=>tail+"?.hasAttribute('data-at58-merged')"
      await until(hiddenAck(ackA)+"&&"+hiddenAck(ackB))
      const tools=turns+"[0].querySelector('.at86-tools')"
      await click(tools+".querySelector('summary')")
      await click("[..."+tools+".querySelectorAll('button')].find(b=>b.innerText==='查看原消息')")
      await until("!"+hiddenAck(ackA)+"&&"+hiddenAck(ackB)+"&&document.querySelector('[data-at43c-focus]')?.innerText.includes('ACK41-A')")
      await click("document.querySelector('.at75-return')")
      await until(hiddenAck(ackA)+"&&"+hiddenAck(ackB))
      await click(tools+".querySelector('summary')")
      console.log('Stored detailed mode ignored, exact native reply and return to compact chat OK')
      // Two jobs use the same member and finish in reverse order. Acceptance must
      // survive refresh and must not consume the other job's receipt.
      const firstCard80=turns+'[0]',secondCard80=turns+'[1]'
      const action80=(card,label)=>"[..."+card+".querySelectorAll('.at80-close button')].find(b=>b.innerText==="+JSON.stringify(label)+")"
      await until(firstCard80+".querySelector('.at80-close')?.innerText.includes('待你验收')")
      await until(secondCard80+".querySelector('.at80-close')?.innerText.includes('待你验收')")
      const badge97=async text=>{
        const selector='[data-row-key="session:'+to+'"]'
        const element="document.querySelector("+JSON.stringify(selector)+")"
        const value="("+element+"?.dataset.at56Blank||"+element+"?.querySelector('[data-at56-status]')?.innerText)"
        await until(value+'==='+JSON.stringify(text))
        console.log('Sidebar badge and owner inbox:',text)
      }
      await badge97('待验收 2')
      const press80=async(label)=>{
        const button=action80(firstCard80,label)
        await until(button+'?.disabled===false')
        await read(button+'.scrollIntoView({block:"center",behavior:"instant"})')
        await wait(300)
        await click(button)
      }
      await press80('确认并归档')
      await until(firstCard80+".querySelector('.at80-close')?.innerText.includes('已确认归档')")
      assert.ok(await read(secondCard80+".querySelector('.at80-close').innerText.includes('待你验收')"))
      await badge97('待验收 1')
      await press80('重新打开')
      await until(firstCard80+".querySelector('.at80-close')?.innerText.includes('待你验收')")
      await badge97('待验收 2')
      const inbox80="document.querySelector('.at80-inbox')"
      await until(inbox80+".querySelector('button[aria-expanded]')?.getAttribute('aria-expanded')==='true'")
      await until(inbox80+".querySelectorAll('.at80-item .at80-close').length===2")
      const pending81=inbox80+".querySelectorAll('[data-at81-list=pending] [data-at81-anchor]')"
      assert.equal(await read(pending81+'.length'),2)
      assert.deepEqual(await read('Array.from('+pending81+',e=>e.dataset.at81Anchor).sort()'),
        await read('Array.from('+turns+',e=>e.dataset.at58Anchor).sort()'))
      assert.ok(await read("Array.from("+pending81+").every(e=>e.innerText.includes('定位原问题'))"))
      assert.ok(await read(inbox80+".scrollWidth<="+inbox80+".clientWidth+1"))
      if(process.argv.includes('--screenshots')){
        await read(inbox80+".scrollIntoView({block:'center',behavior:'instant'})")
        await writeFile('.sandbox/questions81.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      }
      console.log('Leader inbox shows both independent original questions exactly once OK')
      const archived97=inbox80+".querySelector('.at97-archive-list')"
      const subject97=await read(pending81+'[0].dataset.at81Anchor')
      await click(pending81+"[0].querySelector('.at97-archive')")
      await until(pending81+'.length===1&&'+archived97+'!=null')
      await badge97('待验收 1')
      assert.notEqual(await read(pending81+'[0].dataset.at81Anchor'),subject97)
      await click(archived97+".querySelector('summary')")
      const hidden97=archived97+".querySelector('.at97-archived')"
      await until(hidden97+'?.clientWidth>0')
      assert.equal(await read(hidden97+'.dataset.at81Anchor'),subject97)
      const waiting97=inbox80+".querySelector('[data-at81-list=pending]')"
      await click(waiting97+".querySelector('summary')")
      await until('!'+waiting97+'.open&&'+archived97+'.open')
      assert.equal(await read(pending81+'[0].clientWidth'),0)
      await click(waiting97+".querySelector('summary')")
      await until(waiting97+'.open&&'+archived97+'.open')
      assert.ok(await read('Math.abs('+waiting97+'.getBoundingClientRect().left-'+archived97+'.getBoundingClientRect().left)<1'))
      if(process.argv.includes('--screenshots')){
        await read(archived97+".scrollIntoView({block:'center',behavior:'instant'})")
        await writeFile('.sandbox/archive97.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      }
      await click(hidden97+".querySelector('.at97-archive')")
      await until(pending81+'.length===2&&!'+archived97)
      assert.equal(await read(inbox80+".querySelectorAll('.at80-item .at80-close').length"),2)
      await badge97('待验收 2')
      console.log('Archive and restore one inbox question without accepting or losing its sibling OK')
      if(process.argv.includes('--inbox-layout')){
        await click(pending81+"[0].querySelector('.at97-archive')")
        await until(pending81+'.length===1')
        await click(pending81+"[0].querySelector('.at97-archive')")
        await until(pending81+'.length===0&&'+archived97+".querySelectorAll('.at97-archived').length===2")
        await badge97('已完成')
        if(!await read(archived97+'.open'))await click(archived97+".querySelector('summary')")
        for(const width of [660,360,280,216]){
          const clip=await read(`(()=>{
            const list=${archived97}
            const box=${inbox80}
            box.style.cssText='position:fixed;top:15px;left:15px;width:${width}px;max-width:none;z-index:1000;background:white'
            const b=box.getBoundingClientRect()
            return {x:b.x,y:b.y,width:b.width,height:b.height,scale:1.25}
          })()`)
          await wait(200)
          assert.equal(await read(`(()=>{
            const parent=${inbox80},archive=${archived97},summary=archive.querySelector('summary')
            const header=parent.querySelector('.at26-tool')
            return summary.getBoundingClientRect().left>header.getBoundingClientRect().left+12&&
              summary.clientWidth<header.clientWidth&&getComputedStyle(archive).borderLeftWidth!=='0px'&&
              getComputedStyle(summary).backgroundColor!==getComputedStyle(header).backgroundColor
          })()`),true)
          const rows=await read(`Array.from(${archived97}.querySelectorAll('.at97-archived'),row=>{
            const [jump,restore]=row.querySelectorAll('button')
            const left=jump.getBoundingClientRect(),right=restore.getBoundingClientRect()
            return {a:left.left,b:right.left,dy:Math.abs(left.top-right.top),end:row.getBoundingClientRect().right-right.right,
              width:row.clientWidth,overflow:row.scrollWidth-row.clientWidth,chars:row.querySelector('strong').textContent.length}
          })`)
          assert.ok(rows[0].chars!==rows[1].chars)
          for(const row of rows){
            assert.ok(row.dy<1&&row.end>=0&&row.end<=16&&row.overflow<=1,JSON.stringify(row))
            assert.ok(Math.abs(rows[0].a-row.a)<1&&Math.abs(rows[0].b-row.b)<1)
          }
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/inbox-width-'+width+'.png',
            Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
          console.log('Aligned archived controls, width',width,rows[0].width,rows[0].end)
        }
        await read(inbox80+".style.cssText=''")
        await click(hidden97+".querySelector('.at97-archive')")
        await until(pending81+'.length===1')
        await click(hidden97+".querySelector('.at97-archive')")
        await until(pending81+'.length===2&&!'+archived97)
        return
      }
      await click(inbox80+".querySelector('button[aria-expanded]')")
      await press80('提出修改')
      await until(firstCard80+".querySelector('.at80-feedback textarea')!=null")
      await press80('取消')
      await until(firstCard80+".querySelector('.at80-feedback')===null")
      console.log('Independent acceptance and reopening of competing delegations OK')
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
        const toggle=block+".querySelector('.at78-person')"
        assert.equal(await read(block+".querySelectorAll('.at78-stage').length"),4)
        assert.equal(await read(toggle+".getAttribute('aria-expanded')"),'false')
        assert.doesNotMatch(await read(block+".innerText"),/展开协作过程|收起协作过程|RESULT41/)
        const shootCard=async name=>{
          if(!process.argv.includes('--screenshots')||tag!=='A')return
          await send('Emulation.setDeviceMetricsOverride',{width:1850,height:1500,deviceScaleFactor:1,mobile:false})
          try{
            await wait(300)
            const clip=await read("(()=>{const e="+block+".querySelector('.at78-card');e.scrollIntoView({block:'center',behavior:'instant'});const {x,y,width,height}=e.getBoundingClientRect();return {x:x-6,y:y-6,width:width+12,height:height+12,scale:1.5}})()")
            await writeFile('.sandbox/trails97-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
          }finally{
            await send('Emulation.clearDeviceMetricsOverride')
            await wait(400)
          }
        }
        await shootCard('closed')
        const where=await read("(()=>{const e="+toggle+";e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
        await click(toggle)
        await until(block+'.innerText.includes("WORK41-'+tag+'")')
        assert.match(await read(block+'.innerText'),new RegExp('ACK41-'+tag))
        assert.equal(await read("document.elementFromPoint("+where.x+","+where.y+")?.closest('button')==="+toggle),true)
        const trail=block+".querySelector('.at78-person[aria-expanded=true]+[data-at78-trail]')"
        await until(trail+'?.innerText.includes("RESULT41-'+tag+'")')
        assert.ok(await read(trail+".innerText.includes('已收到委派并接单')&&"+trail+".innerText.includes('已执行完毕')"))
        assert.ok(await read(trail+".scrollWidth<="+trail+".clientWidth+1"))
        assert.equal(await read(block+".innerText.split('WORK41-"+tag+"').length"),2)
        await shootCard('open')
        if(tag==='B'){
          const order=block+".querySelector('.at18-order')"
          await until(order+"?.querySelector('table td')!=null")
          const rendered=await read(`(()=>{
            const el=${order},tag=el.querySelector('button.at18-tag')
            return [tag?.textContent,tag?.disabled,el.querySelector('h3')?.textContent,
              el.querySelector('strong')?.textContent,el.querySelectorAll('ol li').length,
              el.querySelector('table td:last-child')?.textContent,el.querySelector('pre')?.textContent.trim(),
              el.scrollWidth<=el.clientWidth+1]
          })()`)
          assert.deepEqual(rendered,['@报告作者',false,'核对订单导出','跨页导出',2,'导出 120 行','SELECT COUNT(*) FROM orders;',true])
          const raw=result.group.find(m=>m.kind==='user'&&m.text?.includes('WORK41-B'))
          assert.match(raw.text,/### 核对订单导出[\s\S]+\*\*跨页导出\*\*[\s\S]+```sql/)
          // Intercept the copy inside this test tab, leaving the OS clipboard intact.
          const copied=await read(`(async()=>{
            const button=${order}.closest('.at18-request').querySelector('.at18-more')
            let value
            const clipboard=navigator.clipboard
            Object.defineProperty(clipboard,'writeText',{configurable:true,value:async text=>{value=text}})
            try{
              button.click()
              await new Promise(r=>setTimeout(r,100))
              ;[...document.querySelectorAll('.at18-menu button')].find(b=>b.innerText==='复制').click()
              await new Promise(r=>setTimeout(r,100))
              return value
            }finally{delete clipboard.writeText}
          })()`)
          assert.equal(copied,(raw.to?'@'+raw.to+' ':'')+raw.text)
          if(process.argv.includes('--screenshots')){
            // The default narrow conversation is covered by the assertions above.
            // Give the entire assignment room above DSH's floating composer.
            await send('Emulation.setDeviceMetricsOverride',{width:1700,height:1220,deviceScaleFactor:1,mobile:false})
            await wait(350)
            const clip=await read(`(()=>{const e=${order}.closest('.at18-request');e.scrollIntoView({block:'center',behavior:'instant'})
              const {x,y,width,height}=e.getBoundingClientRect();return {x:x-6,y:y-6,width:width+12,height:height+12,scale:1.5}})()`)
            await writeFile('.sandbox/delegation-md.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
            await send('Emulation.clearDeviceMetricsOverride')
            await wait(350)
          }
          console.log('Leader assignment Markdown, independent @ button and exact clipboard text after reload OK')
        }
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
      assert.ok(await read("[...document.querySelectorAll('.at59-worker')].every(el=>!el.textContent.includes('管理分工'))"))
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
        const follow79='你查到对应问题之后，直接启动修复工作流去修复。顺便告诉我，历史订单也受影响吗？'
        await click(edit58)
        await send('Input.insertText',{text:follow79})
        await click("document.querySelector('.at62-append')")
        await until(edit58+".innerText.includes('ASK62')&&!!document.querySelector('.at79-clear')")
        await click("document.querySelector('.at79-toggle')")
        await click("document.querySelector('.at79-choice:last-child')")
        await until(edit58+".innerText.includes('独立提问')")
        await click("document.querySelector('.at79-clear')")
        await until("!document.querySelector('.at79-clear')")
        assert.equal(await read(edit58+'.innerText.trim()'),follow79)
        await click("document.querySelector('.at79-toggle')")
        await click("document.querySelector('.at79-choice')")
        await until(edit58+".innerText.includes('ASK62')&&!!document.querySelector('.at79-clear')")
        assert.equal(await read(edit58+'.innerText.includes('+JSON.stringify(follow79)+')'),true)
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
        await until("document.querySelector('.at62-follow')?.innerText.includes('已登记')")
        await until("document.body.innerText.includes('ADDED62')")
        await until("!document.querySelector('.at79-clear')&&document.querySelector('.at79-prompt')?.innerText==='补充要求'")
        console.log('Session-local targeting, independent question, draft preservation and native submit OK')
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
      await panelView('calls')
      assert.equal(await read("document.querySelector('.at9-side [aria-label=多步计划]')===null"),true)
      const direct63=await api('sessionPost',{session:branch.sessionId,bindingId:branch.bindingId,team:branch.team,
        target:a,text:'浏览器联调 63 · 排查分页问题',requestId:'chain63'})
      const trace63="[...document.querySelectorAll('.at19-chain')].find(c=>c.innerText.includes('浏览器联调 63'))"
      const cmd63=name=>"[...("+trace63+"?.querySelectorAll('button')||[])].find(b=>b.clientWidth&&b.innerText.trim()==="+JSON.stringify(name)+")"
      const memberNode=trace63+"?.querySelector('[data-diagram=dispatch] [data-call-run]')"
      const memberDetail=trace63+"?.querySelector('[data-diagram=dispatch] .at65-detail')"
      await until(memberNode+"?.dataset.callState==='done'")
      assert.equal(await read(memberNode+".dataset.callRun"),direct63.run)
      const selfButton=trace63+".querySelector('.at-self-chain')"
      const selfDialog="document.querySelector('dialog.at-self-dialog[open]')"
      const avatarButton=label=>"[...("+selfDialog+"?.querySelectorAll('button')||[])].find(e=>e.innerText==="+JSON.stringify(label)+")"
      const selfSrc=selfButton+".querySelector('img')?.src"
      const myDefault=await read(selfSrc)
      const originalProfiles=(await api('list')).profiles.map(p=>[p.id,p.avatar])
      await clickReceipt(selfButton)
      await until(selfDialog+'!=null')
      await click(selfDialog+".querySelector('.self-options button')")
      await click(avatarButton('取消'))
      assert.equal(await read(selfSrc),myDefault)
      assert.equal(await read(trace63+".querySelector('.at19-root').getAttribute('aria-expanded')"),'true')
      await click(selfButton)
      const uploadMe=async bad=>read(`(async()=>{
        const dialog=document.querySelector('.at-self-dialog[open]'),image=dialog.querySelector('.self-sample img')
        const canvas=document.createElement('canvas')
        canvas.width=240;canvas.height=160
        const g=canvas.getContext('2d')
        const source=document.querySelector('.self-options img')
        await source.decode();g.drawImage(source,40,0,160,160)
        const transfer=new DataTransfer(),file=dialog.querySelector('input[type=file]')
        transfer.items.add(${bad?"new File(['invalid'],'broken.png',{type:'image/png'})":"new File([await new Promise(ok=>canvas.toBlob(ok,'image/png'))],'avatar.png',{type:'image/png'})"})
        file.files=transfer.files;file.dispatchEvent(new Event('change',{bubbles:true}))
      })()`)
      await uploadMe(true)
      await until(selfDialog+"?.querySelector('[role=alert]')!=null")
      assert.equal(await read(selfSrc),myDefault)
      await uploadMe(false)
      await until(selfDialog+"?.querySelector('.self-sample img')?.naturalWidth===160")
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/flow75-avatar.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await click(avatarButton('保存头像'))
      await until(selfSrc+"?.startsWith('data:image/jpeg;base64,')")
      const myPhoto=await read(selfSrc)
      assert.ok(await read("[...document.querySelectorAll('.at-self-chain img')].every(e=>e.src==="+selfSrc+")"))
      assert.deepEqual((await api('list')).profiles.map(p=>[p.id,p.avatar]),originalProfiles)
      console.log('My avatar: cancel, invalid file, preview, save, chain synchronization and unchanged team profiles OK')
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
      await until(memberNode+".parentElement.offsetTop>140")
      assert.ok(await read(ordinary+".scrollWidth<="+ordinary+".clientWidth+1"))
      assert.ok(await read(memberDetail+".scrollWidth<="+memberDetail+".clientWidth+1"))
      await read(ordinary+".style.removeProperty('width')")
      await until(memberNode+".parentElement.offsetTop<140")
      await click(memberDetail+".querySelector('.at55-toggle')")
      await until(memberDetail+"?.querySelector('.at55-history')!=null")
      await click(memberNode)
      await until("!"+memberDetail)
      await click(trace63+".querySelector('[data-diagram=dispatch] .at50-open')")
      await until(trace63+".querySelector('dialog[open]')!=null")
      await click(memberNode)
      await until(memberDetail+"?.closest('dialog[open]')!=null")
      assert.equal(await read(memberDetail+".querySelector('.at37-actions').innerText"),'管理分工')
      await click(memberDetail+".querySelector('.at37-actions')")
      await until(trace63+".querySelector('.at19-info')!=null&&!"+trace63+".querySelector('dialog[open]')")
      await until(memberDetail+"?.querySelector('.at37-actions')?.innerText==='收起管理'")
      await click(memberDetail+".querySelector('.at37-actions')")
      await until("!"+trace63+".querySelector('.at19-info')")
      await click(memberDetail+".querySelector('.at37-actions')")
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
      await until(trace63+"?.querySelectorAll('[data-diagram=step] [data-workflow-pick]').length===1")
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
      assert.equal(await read(trace63+".querySelectorAll('[data-diagram]').length"),1)
      await click(cmd63('查看原始委派'))
      assert.equal(await read(trace63+".querySelectorAll('[data-call-run]').length"),1)
      assert.equal(await read(trace63+".querySelectorAll('[data-diagram]').length"),1)
      await click(cmd63('返回分步计划'))
      assert.ok(await read(trace63+".scrollWidth<="+trace63+".clientWidth+1"))
      await until("document.querySelector('.at62-notice')?.innerText.includes('计划已完成')")
      await click(trace63+".querySelector('[data-flow-plan]')")
      await click(trace63+".querySelector('[data-diagram=plan] [data-workflow-pick=Verify]')")
      await until(trace63+".querySelector('[data-stage=Verify] [data-diagram=step]')!=null")
      await click(trace63+".querySelector('[data-diagram=step] [data-workflow-pick=Verify]')")
      assert.ok(await read(trace63+".querySelector('[data-workflow-node=Verify] .at37-original')!=null"))
      await click(trace63+".querySelector('[data-flow-plan]')")
      await click(trace63+".querySelector('[data-diagram=plan] .at50-open')")
      await until("document.querySelector('dialog.at50-dialog[open] .at50-player')!=null")
      await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      console.log('Plan inside original chain: draft, adjust, approve, verify, graph, no duplicate runs OK')
      const settings="document.querySelector('.at64-policy')"
      await until(settings+"?.querySelector('summary')?.clientWidth>0")
      await click(settings+".querySelector('summary')")
      const auto=settings+".querySelector('input')"
      await click(settings+".querySelectorAll('.at64-options button')[1]")
      await until(settings+"?.querySelector('summary')?.innerText.includes('委派前确认')")
      await click(auto)
      await until(settings+"&&!"+settings+".querySelector('.at64-options')")
      assert.doesNotMatch(await read(settings+".innerText"),/计划委派方式|委派前确认|直接委派/)
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/off64.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await click(auto)
      await until(settings+"?.querySelector('summary')?.innerText.includes('委派前确认')")
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/on64.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      console.log('Plan mode is hidden when disabled and restored on re-enable OK')
      await click("document.querySelector('.at19-tree .at26-fold')")
      await issue('PLAN63 先定位再验证','leader63')
      const plan63="[...document.querySelectorAll('button')].find(e=>e.clientWidth&&e.innerText.includes('查看并确认计划')&&(e.closest('.at78-card')||e).innerText.includes('核对页面跳转'))"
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
      await until(settings+"?.querySelector('summary')?.innerText.includes('跟随团队')")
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
      // A real prompt-backed plan must navigate to the actual transcript row,
      // even when the original answer was collapsed. No preview substitute.
      const autoRoot="document.querySelector('[data-plan-id=\""+automatic.id+"\"]')"
      const autoPick=autoRoot+"?.querySelector('[data-diagram=step] [data-workflow-pick=B]')"
      const lastReply=live64.group.find(m=>m.kind==='reply'&&m.run===automatic.tasks[1].run)
      assert.ok(lastReply&&automatic.anchor.startsWith('u:'))
      await until(autoPick+'!=null')
      await click(autoPick)
      assert.ok(!await read("document.querySelector('.at75-back')!=null"))
      const menuChoice=name=>"[...document.querySelectorAll('.at75-choice')].find(b=>b.innerText.trim()==="+JSON.stringify(name)+")"
      await click(autoPick+".parentElement.querySelector('.at75-more')")
      await click(menuChoice('定位主会话'))
      await click(menuChoice('定位交付结果'))
      const nativeMsg="[...document.querySelectorAll('[data-conversation-content] [data-group-message]')].find(e=>e.dataset.groupMessage==="+JSON.stringify(lastReply.key)+"&&e.clientHeight>0&&!e.closest('.at75-back'))"
      await until(nativeMsg+"?.hasAttribute('data-at43c-focus')")
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/flow75-original.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await click("document.querySelector('.at75-return')")
      await until("!document.querySelector('.at75-return')")
      console.log('Jump to original chat bubble and restore reading position OK')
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
      assert.equal(await read(joint+".querySelectorAll('[data-diagram=plan] [data-from]').length"),2)
      await click(inside('[data-diagram=plan] [data-workflow-pick=B]'))
      await until(inside('[data-stage=B]')+'!=null')
      assert.equal(await read(joint+".querySelectorAll('[data-diagram=step] [data-workflow-pick]').length"),2)
      assert.equal(await read(joint+".querySelectorAll('[data-diagram]').length"),1)
      const wiresOk="el=>el.clientWidth===el.parentElement.clientWidth&&el.clientHeight===el.parentElement.clientHeight&&el.clientWidth>100&&[...el.querySelectorAll('.at50-trace')].every(g=>g.firstChild.getTotalLength()>10&&getComputedStyle(g.firstChild).stroke!=='none')"
      assert.equal(await read("[..."+joint+".querySelectorAll('svg.at50-wires')].every("+wiresOk+")"),true)
      assert.ok(await read(joint+".scrollWidth<="+joint+".clientWidth+1"))
      await photo('joint65')
      await click(action65('确认并启动'))
      const {finishParallel65}=await import('./mock.mjs')
      try{
        await until(joint+"?.querySelectorAll('[data-diagram=step] button[data-tone=running]').length===2")
        const runningNode=inside('[data-diagram=step] [data-workflow-pick=B__2]')
        await click(runningNode+".parentElement.querySelector('.at75-more')")
        await click(menuChoice('追加指令'))
        const form75=joint+".closest('.at19-chain').querySelector('.at19-info .at26-controls')"
        await until(form75+"?.querySelector('textarea[aria-label=补充要求]')!=null")
        assert.ok(await read(form75+".querySelector('.at26-apply').disabled"))
        await click("[..."+form75+".querySelectorAll('button')].find(e=>e.innerText==='取消')")
        await click(joint+".closest('.at19-chain').querySelector('[aria-label=关闭分工操作]')")
        await until(joint+"?.querySelectorAll('[data-diagram=step] button[data-tone=running]').length===2")
        await click(inside('[data-flow-plan]'))
        assert.equal(await read(joint+".querySelectorAll('[data-diagram=plan] [data-current=true]').length"),1)
        await click(inside('[data-diagram=plan] .at50-open'))
        await until("document.querySelector('dialog.at50-dialog [data-workflow-pick=C][data-tone=wait]')!=null")
        assert.equal(await read("document.querySelectorAll('dialog.at50-dialog .at50-stream').length"),1)
        await wait(300)
        await photo('running65')
        await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      }finally{finishParallel65()}
      await until(joint+"?.querySelectorAll('[data-diagram=plan] button[data-tone=done]').length===3")
      await click(inside('[data-diagram=plan] .at50-open'))
      await until("document.querySelector('dialog.at50-dialog[open]')!=null")
      assert.ok(await read("("+wiresOk+")(document.querySelector('dialog.at50-dialog .at50-wires'))"))
      await wait(300)
      await photo('total66')
      await click("document.querySelector('dialog.at50-dialog [data-workflow-pick=B]')")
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
      await click(inside('.at66-proposal [data-diagram=plan] [data-workflow-pick=C]'))
      await until(inside('.at66-proposal [data-diagram=step]')+'!=null')
      assert.equal(await read(joint+".querySelectorAll('.at66-proposal [data-diagram=step] [data-workflow-pick]').length"),4)
      assert.equal((await api('sessionInfo',{session:branch.sessionId})).workflows.find(w=>w.id===coop.id).tasks.length,4)
      await click(action65('确认调整并执行'))
      await until('!'+inside('.at66-proposal [data-diagram=step]'))
      if(await read(inside('[data-flow-plan]')+'!=null'))await click(inside('[data-flow-plan]'))
      await until(joint+"?.querySelectorAll('[data-diagram=plan] button[data-tone=done]').length===3")
      await click(inside('[data-diagram=plan] [data-workflow-pick=C]'))
      await until(inside('[data-stage=C][data-round="2"]')+'!=null')
      await until(inside('[data-diagram=step] [data-workflow-pick=C3][data-tone=done]')+'!=null')
      await click(inside('[data-diagram=step] .at50-open'))
      await until("document.querySelector('dialog.at50-dialog[open]')!=null")
      await wait(300)
      await photo('revised66')
      await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      await click(inside('[data-flow-history]'))
      await click(inside('[data-round-open="1"]'))
      await until(joint+"?.querySelectorAll('[data-diagram=step] [data-workflow-pick]').length===1")
      assert.ok(await read(joint+".innerText.includes('历史协作图')"))
      await click(inside('[data-diagram=step] [data-workflow-pick=C]'))
      await until(inside('[data-stage=C] .at37-original')+'!=null')
      const final66=(await api('sessionInfo',{session:branch.sessionId})).workflows.find(w=>w.id===coop.id)
      assert.equal(final66.tasks.length,7)
      assert.deepEqual(final66.tasks.slice(0,4).map(t=>t.run),final65.tasks.map(t=>t.run))
      console.log('Suggested plan preview, confirmed revision, joint verification and historical session OK')
      const priorRun=final65.tasks.find(t=>t.id==='C').run
      const completed=await api('sessionInfo',{session:branch.sessionId})
      const reply=completed.group.find(m=>m.kind==='reply'&&m.run===priorRun)
      assert.ok(reply,'The old run must retain its original reply')
      const oldNode=inside('[data-stage=C][data-archived] [data-workflow-pick=C]')
      const place=async (expr,offset=0.5)=>read("(()=>{const el="+expr+";el.scrollIntoView({block:'center',behavior:'instant'});const b=el.getBoundingClientRect();return {x:b.x+b.width*"+offset+",y:b.y+b.height/2}})()")
      const contextClick=async expr=>{
        const at=await place(expr)
        for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...at,button:'right',clickCount:1})
        await until("document.querySelector('.at75-popup[aria-label=节点操作]')!=null")
      }
      await until(oldNode+"?.getAttribute('aria-pressed')==='true'")
      await contextClick(oldNode)
      assert.ok(!await read("document.querySelector('.at75-back')!=null"))
      assert.ok(!await read(menuChoice('追加指令')+'||'+menuChoice('停止执行')))
      await click(menuChoice('查看执行日志'))
      await until("document.querySelector('.at75-record [data-log-run]')?.dataset.logRun==="+JSON.stringify(priorRun))
      await click("document.querySelector('.at75-record button')")
      await until("document.querySelector('.at75-record')==null")
      await click(oldNode+"?.parentElement.querySelector('.at75-more')")
      await click(menuChoice('定位主会话'))
      await until(menuChoice('定位交付结果')+'!=null')
      assert.ok(await read("[...document.querySelectorAll('.at75-popup')].every(e=>{const b=e.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight})"))
      await photo('flow75-menu')
      await click(menuChoice('定位交付结果'))
      const message="[...document.querySelectorAll('[data-group-message]')].find(el=>el.dataset.groupMessage==="+JSON.stringify(reply.key)+"&&el.clientHeight>0)"
      await until(message+"?.hasAttribute('data-at43c-focus')")
      await photo('flow75-jump')
      assert.ok(await read(message+".clientWidth>260&&"+message+".scrollWidth<="+message+".clientWidth+2"))
      await click(inside('[data-flow-live]'))
      await until(inside('[data-stage=C][data-round="2"]')+'!=null')
      await click("document.querySelector('.at19-tree .at26-fold')")
      await click(message+".querySelector('.at18-more')")
      await click("document.querySelector('.at18-chain')")
      await photo('flow75-from-message')
      await click("document.querySelector('.at75-flow .at18-route0')")
      await until(oldNode+"?.getAttribute('aria-pressed')==='true'")
      assert.equal(await read(joint+".querySelectorAll('[data-diagram]').length"),1)
      await photo('flow75-history')
      if(await read("!!document.querySelector('.at75-return')"))await click("document.querySelector('.at75-return')")
      await click(inside('[data-flow-live]'))
      await until(inside('[data-stage=C][data-round="2"]')+'!=null')
      const latestNode=inside('[data-diagram=step] [data-workflow-pick=C3]')
      await click(latestNode)
      assert.ok(!await read("document.querySelector('.at75-back')!=null"))
      const zoomSpot=await place(latestNode)
      await send('Input.dispatchMouseEvent',{type:'mouseWheel',...zoomSpot,deltaX:0,deltaY:-100})
      await wait(200)
      assert.equal(await read(inside('[data-diagram=step] .at50-area > div')+'.style.transform'),'scale(1)')
      assert.equal(await read(inside('[aria-label=还原缩放]')+'!=null'),false)
      const surface=inside('[data-diagram=step] .at50-surface')
      const dragPoint=await read("(()=>{const el="+surface+";el.scrollTop=0;const b=el.getBoundingClientRect();return {x:b.left+4,y:b.top+120}})()")
      await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...dragPoint})
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:dragPoint.x,y:dragPoint.y-70})
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,x:dragPoint.x,y:dragPoint.y-70})
      await until(surface+'.scrollTop>0')
      assert.equal(await read(latestNode+".getAttribute('aria-pressed')"),'true')
      for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...dragPoint})
      await until(latestNode+".getAttribute('aria-pressed')==='false'")
      await click(inside('[data-diagram=step] .at50-open'))
      await until(inside('dialog[open]')+'!=null')
      await contextClick(latestNode)
      assert.ok(await read(inside("dialog[open] .at75-popup")+'!=null'))
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
      await until(inside('dialog[open]')+'!=null&&!'+inside('.at75-popup'))
      await click(inside('dialog[open] [aria-label=关闭调用链]'))
      assert.equal((await api('sessionInfo',{session:branch.sessionId})).projects.length,completed.projects.length)
      console.log('Node context menu, logs, exact historical jump and back, message link, zoom and fullscreen OK')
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
      const selfHome="document.querySelector('.at-nav .at-self-home')"
      const openDirectory="[...document.querySelectorAll('button,a,[role=button]')].find(e=>e.clientWidth&&e.innerText.trim()==='智能体与团队')"
      await send('Page.reload',{ignoreCache:true})
      await wait(1100)
      if(!await read(selfHome+'!=null'))await click(openDirectory)
      await until(selfHome+"?.querySelector('img')?.src.startsWith('data:image/jpeg;base64,')")
      assert.equal(await read(selfHome+".querySelector('img').src"),myPhoto)
      await click(selfHome)
      await click(avatarButton('恢复默认'))
      await click(avatarButton('保存头像'))
      assert.equal(await read(selfHome+".querySelector('img').src"),myDefault)
      console.log('Avatar reload, editor from manager, reset to default OK')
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
    await until("document.querySelector('.at88-quick [data-action=home]')?.clientWidth>0")
    if(process.argv.includes('--delivery-search')){
      const session=await read("document.querySelector('[data-conversation-session]').dataset.conversationSession")
      const {bindingId,team}=await api('sessionInfo',{session})
      const scope={session,bindingId,team}
      const graph94=process.argv.includes('--graph94')
      if(graph94){
        const path=resolve(home,'sample94')
        await mkdir(path,{recursive:true})
        await writeFile(resolve(path,'库存预警.ts'),"export const list = () => fetch('/api/stock')")
        if(process.argv.includes('--static94')){
          await writeFile(resolve(path,'StockController.java'),'class StockController { @GetMapping("/api/stock") StockService service; }')
          await writeFile(resolve(path,'StockService.java'),'class StockService { String query = "SELECT amount FROM stock"; }')
          await writeFile(resolve(path,'stock.sql'),'CREATE TABLE stock (amount INT);')
        }
        await writeFile(resolve(path,'库存预警设计.md'),'# 库存预警\n按门店区分')
        await writeFile(resolve(path,'库存预警.spec.ts'),"import {list} from './库存预警'")
        const {revision}=await api('repositoryBinding',{...scope,op:'status'})
        await api('repositoryBinding',{...scope,op:'save',scope:'session',confirmed:true,path,revision})
        const profiles=(await api('list')).profiles
        await save({...profiles.find(p=>p.id===a),policy:'inherit'})
      }
      for(const title of ['库存预警说明','库存预警规范','登录说明']){
        await api('groupMemory',{...scope,op:'save',confirmed:true,title,
          text:title==='登录说明'?'使用通行证登录。':'库存预警按门店区分，按周汇总缺货商品和补货天数，报告中保留每个门店的商品编号与统计周期。'.repeat(3)})
      }
      const job=await api('sessionPost',{...scope,target:a,text:'SEARCH-BUNDLE 按知识库核对库存预警'+(graph94?'，检查库存预警.ts 的接口与测试用例':''),requestId:'delivery-search-bundle',
        file:{name:'门店简报.md',data:Buffer.from('原始草稿82').toString('base64')}})
      for(let n=0;n<60;n++){
        const info=await api('sessionInfo',{session})
        if(info.group.some(m=>m.run===job.run&&m.media?.length===2))break
        await wait(200)
      }
      const view=await api('sessionInfo',{session})
      const attachments=view.group.find(m=>m.run===job.run&&m.kind==='reply')?.media
      assert.equal(attachments?.length,2)
      await panelView('tools')
      await panelView('files')
      const input="document.querySelector('.at46-center input[type=search]')"
      const names="Array.from(document.querySelectorAll('.at46-name'),b=>b.title)"
      await until(names+'.length===1')
      assert.deepEqual(await read(names),['门店简报.md'])
      await click("document.querySelector('.at97-file-switch')")
      await until(names+'.length===2')
      await click(input)
      const find=async(text,expected)=>{
        await read(input+'.select()')
        await send('Input.insertText',{text})
        await wait(250)
        assert.equal(await read(input+'.value'),text)
        assert.deepEqual(await read(names+'.sort()'),expected,text)
      }
      await find('门店',['门店简报.md'])
      const status="document.querySelector('.at46-center [role=status]').innerText"
      assert.match(await read(status),/文件名匹配.*1 个文件/)
      if(process.argv.includes('--screenshots')){
        const clip=await read("(()=>{const el=document.querySelector('.at46-center');el.scrollIntoView({block:'center',behavior:'instant'});const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height,scale:1.5}})()")
        await writeFile('.sandbox/delivery-search.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
      }
      await find('销量.CSV',['销量.csv'])
      const category=label=>"[...document.querySelectorAll('.at46-filters button')].find(e=>e.innerText==="+JSON.stringify(label)+")"
      for(const [label,count] of [['我上传的',0],['多版本',0],['团队交付',1],['全部',1]]){
        await click(category(label))
        assert.equal(await read(names+'.length'),count)
      }
      await click(input)
      await find(' 报 ＭＤ ',['门店简报.md'])
      await find('不存在',[])
      assert.match(await read(status),/没有匹配/)
      await find('看图',['销量.csv','门店简报.md'])
      assert.match(await read(status),/成员匹配/)
      await find('本期材料',['销量.csv','门店简报.md'])
      assert.match(await read(status),/原消息匹配/)
      await read("(()=>{const e=document.querySelector('.at46-search select');e.value='file';e.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await until(names+'.length===0')
      await click(button('清除筛选'))
      assert.equal(await read(input+'.value'),'')
      assert.equal(await read(names+'.length'),2)
      await click(input)
      await find('简报',['门店简报.md'])
      await click("document.querySelector('.at46-toggle')")
      await click("document.querySelector('.at46-toggle')")
      assert.equal(await read(input+'.value'),'简报')
      assert.deepEqual(await read(names),['门店简报.md'])
      console.log('Delivery search in Chrome OK')
      const root82="document.querySelector('.at46-center')"
      const request82=root82+".querySelector('.at82-request')"
      await until(request82+"?.querySelector('.at82-heading')?.innerText.includes('SEARCH-BUNDLE')")
      await click(category('已归档'))
      await until(names+'.length===0')
      await click(category('未归档'))
      await until(names+'.length===1')
      await click(request82+".querySelector('.at46-name')")
      await click(request82+".querySelector('.at82-compare')")
      await until(request82+".querySelector('.at82-diff')!=null")
      assert.match(await read(request82+".querySelector('.at82-remove').textContent"),/原始草稿82/)
      assert.match(await read(request82+".querySelector('.at82-add').textContent"),/门店简报/)
      assert.equal(await read(root82+".scrollWidth<="+root82+".clientWidth+1"),true)
      if(process.argv.includes('--screenshots')){
        await read(request82+".scrollIntoView({block:'center',behavior:'instant'})")
        await writeFile('.sandbox/versions82.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      }
      await click(request82+".querySelector('.at82-compare')")
      await until(request82+".querySelector('.at82-diff')===null")
      console.log('Delivery folder, archive state and comparison of real upload and worker file OK')
      const refs=await api('projectReferences',{...scope,run:job.run})
      const notes=refs.items.filter(v=>v.kind==='knowledge')
      console.log('Member context',refs.items.map(v=>[v.name,v.status]),refs.optimization)
      assert.deepEqual(notes.map(v=>v.name).sort(),['库存预警说明','库存预警规范'].sort())
      assert.ok(notes.every(v=>v.read&&v.reason))
      assert.ok(refs.optimization.duplicates>=1&&refs.optimization.savedChars>0)
      await panelView('calls')
      const chain="[...document.querySelectorAll('.at19-chain')].find(c=>c.innerText.includes('SEARCH-BUNDLE'))"
      if(await read(chain+"?.querySelector('.at19-root')?.getAttribute('aria-expanded')==='false'"))
        await click(chain+".querySelector('.at19-root')")
      const note=chain+"?.querySelector('.at65-detail .at72-references')"
      if(!await read('!!'+note))await click(chain+".querySelector('[data-call-run]')")
      await until(note+"?.querySelector('.at85-stats')!=null")
      await click(note+".querySelector('summary')")
      await until(note+"?.querySelector('.at85-stats')?.offsetHeight>0")
      assert.ok(await read(note+".innerText.includes('库存预警规范')"))
      if(process.argv.includes('--screenshots')){
        await read(note+".scrollIntoView({block:'center',behavior:'instant'})")
        await writeFile('.sandbox/context85.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      }
      console.log('Context, selection reasons, deduplication and savings in Chrome OK')
      if(graph94){
        const {checkGraph}=await import('./check-dependency-ui94.mjs')
        await checkGraph({note,refs,send,read,click,until})
      }
      return
    }
    if(process.argv.includes('--repositories')){
      const {checkRepositories}=await import('./check-repositories.mjs')
      return checkRepositories({home,click,read,until,send,button,api,first,panelView})
    }
    await panelView('browser')
    await until("document.querySelector('.at73-checks')!=null")
    assert.ok(!await read("document.body.innerText.includes('一键启动测试智能体')"))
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
      const within="document.querySelector('section[aria-label=测试与验收] .at-qa')"
      await until(within+"?.querySelectorAll('.at73-check').length>=9")
      await until(within+"?.querySelectorAll('.at77-prefs > label [role=switch]').length===5")
      const mentionQa=async(text,quick=false)=>{
        await panelView('home')
        await click("document.querySelector('.at26-members button[aria-label=\"点名 看图\"]')")
        await click(edit58)
        await send('Input.insertText',{text})
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
        if(quick)return
        await until("document.querySelector('dialog.at75-window[open] textarea[aria-label=验收需求]')?.value==="+JSON.stringify(text))
        await until("document.querySelector('[aria-label=验收启动摘要]')?.clientHeight>0")
        console.log('QA mention opened',text)
      }
      const session=await read("document.querySelector('[data-conversation-session]').dataset.conversationSession")
      const info=await api('sessionInfo',{session})
      const access={session,bindingId:info.bindingId,team:info.team}
      const repo=await api('browserCheck',{...access,op:'saveLocation',locationVersion:'',confirmed:true,path:external})
      assert.deepEqual((await api('workspaceInfo')).workspaces,before)
      if(process.env.DSH_TEST_BROWSER_PLUGIN){
        await writeFile(resolve(external,'前端/vite.config.ts'),'export default {server:{port:'+new URL(d.url).port+'}}')
        await click(button('重新检查'))
        await until(within+"?.innerText.includes('外部代码仓 local')")
        await mentionQa('按上次已批准的用例复测')
        await until("document.querySelector('[data-qa-quick-reason]')?.innerText.trim().length>0")
        assert.equal((await api('acceptanceLibrary',access)).items.length,0)
        console.log('No previous approval → visible reason, no work started OK')
        await click(button('取消本次准备'))
        await until("!document.querySelector('.at74-project')")
        await mentionQa('测试一下任务列表')
        const card="document.querySelector('section.at74-project')"
        await until(card+"?.querySelector('input[type=url]')?.value==="+JSON.stringify(d.url))
        const expand=card+".querySelector('[data-qa-config]')"
        await click(expand)
        await until(card+".querySelector('input[type=url]')?.clientHeight>0")
        assert.equal(await read(card+".innerText.includes('vite.config.ts')"),true)
        await click(expand)
        await until(expand+".getAttribute('aria-expanded')==='false'")
        assert.equal((await api('browserCheck',{...access,op:'status'})).homeUrl,'')
        await click(button('取消本次准备'))
        await until("!"+card)
        console.log('Detected local project and dismissed confirmation without saving')
      }
      const resources="document.querySelector('section[aria-label=项目资源]')"
      await panelView('resources')
      await until(resources+".querySelector('summary')!=null")
      await click(resources+".querySelector('summary')")
      await read("(()=>{const el="+resources+".querySelector('input[type=url]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(d.url)+");el.dispatchEvent(new Event('input',{bubbles:true}))})()")
      await until(button('保存项目资源')+"?.disabled===false")
      await click(button('保存项目资源'))
      await until(resources+".innerText.includes('已保存到当前工作区')")
      await panelView('browser')
      await until(within+"?.innerText.includes("+JSON.stringify(d.url)+")")
      const ready=async()=>{
        for(let i=0;i<65;i++){
          const info=await api('browserCheck',{...access,op:'readiness'})
          if(info.ready)return
          await wait(300)
        }
        assert.fail('验收环境未就绪')
      }
      if(process.env.DSH_TEST_BROWSER_PLUGIN){
        await ready()
        if(process.argv.includes('--screenshots')){
          const clip=await read("(()=>{const el="+within+";el.scrollIntoView({block:'center',behavior:'instant'});const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height,scale:1.5}})()")
          await writeFile('.sandbox/preflight73.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
        }
        await mentionQa('请对任务列表进行完整测试')
        await until(button('下一步 · 审核前置文档')+"?.disabled===false")
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/qa-scope.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        await click(button('下一步 · 审核前置文档'))
        await until("document.querySelector('.at75-list')?.innerText.includes('项目说明.md')")
        await click("document.querySelector('.at75-list input[type=checkbox]')")
        await click(button('修订'))
        await until("document.querySelector('[aria-label=修订内容]')?.value.includes('测试项目')")
        await click(button('使用修订稿'))
        await until("document.querySelector('.at74-project')?.innerText.includes('项目说明-修订.md')")
        const qaButton=doc=>"document.querySelector('[data-qa-open=\""+doc+"\"]')"
        const preview=async(doc,part,expected='')=>{
          await click(qaButton(doc))
          const pane="document.querySelector('aside[data-qa-file=\""+doc+"\"]')"
          try{
            await until(pane+"?.querySelector('"+part+"')!=null")
            if(expected)await until(pane+"?.innerText.includes("+JSON.stringify(expected)+")")
            assert.equal(await read(pane+".closest('dialog')!==null"),doc==='brief')
            assert.equal(await read(pane+".querySelector('.at37-head .at9-primary').disabled"),false)
            if(doc==='report.html'){
              assert.equal(await read(pane+".querySelector('iframe').getAttribute('sandbox')"),'')
              assert.ok(await read(pane+".querySelector('iframe').srcdoc.includes('data:image/jpeg;base64,')"))
            }
            if(doc==='cases'){
              assert.equal((await api('browserCheck',{...access,op:'status'})).version,'')
              assert.ok(await read("document.querySelector('.at73-draft')?.clientWidth>0"))
            }
            if(process.argv.includes('--screenshots')){
              await wait(250)
              await writeFile('.sandbox/qa-side-'+doc+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
            }
            if(doc==='cases'){
              await click(pane+".querySelector('.at38-bar button:nth-child(2)')")
              await until(pane+"?.querySelector('pre.at38-source')?.innerText.includes('# 本次验收用例')")
              const downloaded=await read(`(async()=>{
                const original=HTMLAnchorElement.prototype.click
                let blob,filename
                try{
                  HTMLAnchorElement.prototype.click=function(){filename=this.download;blob=fetch(this.href).then(r=>r.text())}
                  document.querySelector('[data-qa-file=cases] .at37-head .at9-primary').click()
                  return [filename,!!blob&&(await blob)===document.querySelector('[data-qa-file=cases] pre.at38-source').textContent]
                }finally{HTMLAnchorElement.prototype.click=original}
              })()`)
              assert.deepEqual(downloaded,['测试用例.md',true])
            }
            await click(pane+".querySelector('.at37-head .at9-action')")
            await until("!"+pane)
            console.log('Preview and close OK',doc)
          }catch(e){
            console.log('Preview diagnostic',doc,await read("document.querySelector('.at37-preview,.at37-body')?.innerText.slice(0,220)"))
            await writeFile('.sandbox/qa-side-debug.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
            throw e
          }
        }
        const brief="document.querySelector('[aria-label=本轮设计文档]')"
        await click(brief)
        await send('Input.insertText',{text:'# 本次测试设计'})
        await preview('brief','.at38-markdown','本次测试设计')
        assert.equal(await read(brief+".value"),'# 本次测试设计')
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/qa-materials.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        await click(button('发送给 @看图'))
        await until("!document.querySelector('dialog.at75-window[open]')")
        const submission="document.querySelector('.at-qa-request .at-qa-submission')"
        await until(submission+"?.innerText.includes('项目说明-修订.md')")
        assert.ok(await read(submission+".innerText.includes('本轮设计.md')"))
        assert.equal(await read(submission+".innerText.includes('项目说明.md')"),false)
        assert.ok(await read(submission+".closest('article').innerText.includes('@看图')"))
        await until(button('确认并交给测试成员执行')+"?.disabled===false")
        assert.equal(await read("document.querySelectorAll('.at73-draft').length"),1)
        await until(submission+".closest('article').querySelector('.at73-draft')!=null")
        if(process.argv.includes('--screenshots')){
          await read(submission+".closest('article').scrollIntoView({block:'center',behavior:'instant'})")
          await wait(300)
          await writeFile('.sandbox/qa-submission.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        }
        assert.equal((await api('browserCheck',{...access,op:'status'})).version,'')
        await until("document.querySelector('[aria-label=验收任务进度]')!=null")
        await click(button('查看验收计划'))
        await until("document.querySelector('[aria-label=验收计划]')!=null")
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/qa-plan.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        await preview('cases','.at38-markdown','本次验收用例')
        await preview('design','.at38-markdown','本次测试设计')
        await click("document.querySelector('.at73-draft summary')")
        await until("document.querySelectorAll('.at73-draft .at52-case').length>1")
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/qa-cases.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        const opinion="document.querySelector('.at73-draft textarea[aria-label=用例修改意见]')"
        const adjust=async()=>{
          await click(opinion)
          await send('Input.insertText',{text:'请增加跨页导出的检查，核对导出数据不重复。'})
          await until(button('按意见修订')+"?.disabled===false")
          assert.equal(await read('!!'+button('确认并交给测试成员执行')),false)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/qa-opinion.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          await click(button('按意见修订'))
          await until("document.querySelector('.at73-draft')?.innerText.includes('修订完成')")
          assert.equal((await api('browserCheck',{...access,op:'status'})).version,'')
          await click("document.querySelector('.at73-draft .at75-advice summary')")
          await until("document.querySelector('.at75-new')?.innerText.includes('覆盖两页')")
        }
        await click(button('提意见'))
        await until("document.querySelector('.at73-draft')?.innerText.includes('重点修改')")
        await adjust()
        await preview('previous','.at38-markdown','本次验收用例')
        await click(button('恢复上一稿'))
        await until(button('提修改意见')+'!=null&&!document.querySelector(".at73-draft .at75-new")')
        await click(button('提修改意见'))
        await adjust()
        await read("document.querySelector('.at75-new').scrollIntoView({block:'center',behavior:'instant'})")
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/qa-reviewed.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        console.log('Feedback on one case or the full draft, diff, restore and approval gate OK')
        await click(button('恢复上一稿'))
        await until(button('提修改意见')+'!=null&&!document.querySelector(".at73-draft .at75-new")')
        await click(button('确认并交给测试成员执行'))
        await until("!document.querySelector('.at73-draft')")
        for(let i=0;i<70;i++){
          const history=(await api('browserCheck',{...access,op:'status'})).history
          if(history.length&&!history[0].open){assert.equal(history[0].status,'通过',history[0].note);break}
          await wait(320)
        }
        assert.deepEqual(d.rows.map(x=>x.id),['1','2'])
        assert.equal((await api('acceptanceLibrary',access)).items[0]?.status,'通过')
        const delivery="document.querySelector('section[aria-label=交付中心]')"
        await panelView('files')
        await click(delivery+".querySelector('.at72-library summary')")
        await until(delivery+".innerText.includes('report.html')")
        const trace=delivery+".querySelector('.at72-trace')"
        await click(trace+".querySelector('.at72-heading')")
        await until(trace+".querySelectorAll('.at72-flow button').length>=6")
        await click(trace+".querySelector('.at72-flow button')")
        await until(trace+".innerText.includes('接口请求与响应')")
        await click("[..."+trace+".querySelectorAll('.at72-flow button')].find(b=>b.innerText.includes('UI'))")
        await click(button('查看截图'))
        await until(trace+".querySelector('img')?.naturalWidth>0")
        assert.ok(!await read(delivery+".innerText.includes('evidence.json')"))
        for(const name of ['cases.md','report.md','design.md','report.html']){
          if(!await read(delivery+"?.querySelector('.at72-library')?.clientWidth"))await click(delivery+".querySelector('button')")
          await until(delivery+"?.querySelector('.at72-library')!=null")
          await until(delivery+".querySelector('.at72-library')?.open")
          await preview(name,name==='report.html'?'iframe':name==='evidence.json'?'pre.at38-source':'.at38-markdown')
        }
        await click(delivery+".querySelector('button')")
        const finished=(await api('sessionInfo',{session})).qaProgress
        assert.equal(finished.trace?.status,'通过',JSON.stringify(finished))
        assert.equal(finished.tone,'done')
        assert.equal(finished.editions,5)
        console.log('Mention → main conversation → review → member → browser evidence and cleanup OK')
        const previous=(await api('acceptanceLibrary',access)).items[0].id
        await ready()
        await mentionQa('请再次测试任务列表')
        await until("document.querySelector('.at74-project')?.textContent.includes('复跑上次批准')")
        assert.equal((await api('acceptanceLibrary',access)).items.length,1)
        await click("document.querySelectorAll('.at75-route [role=switch]')[0]")
        await click("document.querySelectorAll('.at75-route [role=switch]')[1]")
        await click(button('发送并授权本次自动执行'))
        for(let i=0;i<85;i++){
          if((await api('acceptanceLibrary',access)).items[0]?.id!==previous)break
          await wait(320)
        }
        const latest=(await api('acceptanceLibrary',access)).items[0]
        assert.notEqual(latest.id,previous,await read("document.querySelector('.at74-project [role=alert],.at73-draft')?.innerText"))
        assert.equal(latest.status,'通过')
        for(const name of ['cases.md','design.md','report.md','report.html','evidence.json']){
          const {text}=await api('browserCheck',{...access,op:'report',id:latest.id,name})
          assert.ok(text.length>20)
          if(name==='design.md')assert.match(text,/任务列表设计/)
        }
        assert.deepEqual(d.rows.map(x=>x.id),['1','2'])
        console.log('Automatic design → generated cases → isolated browser → five delivered documents OK')
        await ready()
        const authorized=await api('browserCheck',{...access,op:'status'})
        await mentionQa('按上次已批准的用例复测',true)
        let replay
        for(let i=0;i<95;i++){
          const message=await read("document.querySelector('dialog.at75-window[open]')?.innerText")
          if(message)assert.fail('Unexpected material dialog for an identical project: '+message.slice(0,320))
          replay=(await api('acceptanceLibrary',access)).items[0]
          if(replay?.id&&replay.id!==latest.id&&replay.status==='通过')break
          await wait(320)
        }
        assert.notEqual(replay.id,latest.id)
        assert.equal(replay.status,'通过')
        await ready()
        const approved=await api('browserCheck',{...access,op:'status'})
        assert.equal(approved.version,authorized.version)
        assert.equal(approved.history.length,authorized.history.length+1)
        assert.deepEqual(d.rows.map(x=>x.id),['1','2'])
        console.log('Explicit retest → one approved run, unchanged suite, no repeated form, no leftover data OK')
        if(process.argv.includes('--screenshots')){
          await until("[...document.querySelectorAll('.at-qa-request')].some(e=>e.innerText.includes('按上次已批准的用例复测'))")
          await read("[...document.querySelectorAll('.at-qa-request')].find(e=>e.innerText.includes('按上次已批准的用例复测')).scrollIntoView({block:'center',behavior:'instant'})")
          await wait(400)
          await writeFile('.sandbox/retest89.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        }
        await mentionQa('请只生成任务管理的测试用例')
        await click(button('下一步 · 审核前置文档'))
        await click(button('发送给 @看图'))
        await until(button('确认并交付用例')+'?.disabled===false')
        await until("document.querySelector('.at73-draft')?.closest('.at-qa-request')?.innerText.includes('仅生成用例')")
        assert.equal(await read("document.querySelector('.at73-draft').closest('.at-qa-request').innerText.includes('项目说明-修订.md')"),false)
        assert.equal(await read('!!'+button('确认并交给测试成员执行')),false)
        await click(button('确认并交付用例'))
        await until("!document.querySelector('.at73-draft')")
        await until("[...document.querySelectorAll('[aria-label=验收任务进度]')].some(c=>c.innerText.includes('用例已交付'))")
        const docs=(await api('acceptanceLibrary',access)).items
        assert.equal(docs[0].documentOnly,true)
        assert.equal(docs[1].id,replay.id)
        assert.equal(docs[2].id,latest.id)
        const after=await api('browserCheck',{...access,op:'status'})
        assert.equal(after.version,approved.version)
        assert.equal(after.history.length,approved.history.length)
        assert.equal((await api('sessionInfo',{session})).qaProgress.phase,'complete')
        if(process.argv.includes('--screenshots')){
          await read("[...document.querySelectorAll('[aria-label=验收任务进度]')].find(c=>c.innerText.includes('用例已交付')).scrollIntoView({block:'center',behavior:'instant'})")
          await wait(300)
          await writeFile('.sandbox/qa-document-only.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        }
        console.log('Cases-only → submitted documents, preserved approval, zero extra browser runs OK')
      }else{
        assert.equal((await api('browserCheck',{...access,op:'readiness'})).ready,false)
        assert.ok(await read(within+".innerText.includes('请在 DSH 启用')"))
      }
      const knowledge="document.querySelector('section[aria-label=知识库]')"
      await panelView('notes')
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
      await panelView('usage')
      await until(meter+".innerText.includes('负责人 · 主会话')")
      assert.ok(await read(meter+".innerText.includes('<0.01 万 Token')"))
      console.log('Live DSH usage from the mock provider is counted in the main session')
      await panelView('notes')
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
