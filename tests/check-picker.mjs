import {withChrome} from './chrome.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {cp,mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
export async function checkPicker({api,save,lead,a,b,c,team,host,cookie,home,seedHistory}){
  const workers=process.argv.includes('--branchApproval16')?[a,b]:process.argv.includes('--tabs1424=20')?[a,b,c]:[a]
  await save({kind:'team',dispatchMode:'direct',name:'界面测试组',leader:lead,members:[lead,...workers].map(id=>({id})),reviewEnabled:process.argv.includes('--focus77')})
  assert.ok((await api('workspacePairs')).pairs.some(p=>p.preset==='agentteams-team-'+team))
  await withChrome(async({send,listen})=>{
    await send('Runtime.enable')
    listen((key,v)=>{
      if(key==='Runtime.exceptionThrown')console.log(v.exceptionDetails.exception?.description.slice(0,200))
      if(key==='Runtime.consoleAPICalled'&&v.type==='warning'&&v.args[0]?.value?.includes?.('AgentTeams'))console.log(v.args.map(x=>x.description||x.value))
    })
    const authenticate=async cookie=>{
      for(const p of cookie.split('; '))await send('Network.setCookie',{url:host,name:p.split('=')[0],value:p.slice(p.indexOf('=')+1)})
    }
    await authenticate(cookie)
    await send('Page.navigate',{url:host})
    const read=async(expression)=>{
      const res=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if(res.exceptionDetails)throw Error(res.exceptionDetails.exception.description)
      return res.result?.value
    }
    const until=async s=>{
      const limit=process.argv.includes('--deep142')&&process.argv.some(v=>/^--turns138=(3000|5000|10000)$/.test(v))?1200:80
      for(let i=0;i<limit;i++){if(await read(s))return;await wait(100)}
      if(process.argv.includes('--conversation58'))console.log('Visible plan',await read("[...document.querySelectorAll('[data-plan-id]')].filter(e=>e.clientHeight).map(e=>e.innerText.slice(0,380))"))
      console.log(await read("document.querySelector('.at74-project [role=alert]')?.innerText||document.body.innerText.slice(-500)"))
      throw Error('Not visible '+s)
    }
    const ws="document.querySelector('button[aria-label=选择工作区]')"
    const button=text=>"[...document.querySelectorAll('button')].find(e=>e.clientWidth&&e.innerText==="+JSON.stringify(text)+")"
    await until(ws+"?.innerText&&window[Symbol.for('dsh.agent-teams-local.ui')]?.picker==='ready'")
    await wait(600)
    const click=async s=>{
      await until(s+'!=null')
      if(/标准模式|data-step-review|data-step-accept|data-progress-mode|at19-history|role=menuitem|data-requirement-history|at62-follow|data-action=|at97-archive|at77-prefs|at62-notice|at143-|at144-|at93-|at94-|at90-|at95-|at96-|at88-|data-preset|data-scope|at79-|at64-policy|at80-|at81-|at82-|at-self-chain|at78-person/.test(s)){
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
    // A fresh host can show an empty workspace placeholder until its
    // initial workspace and the welcome dialog finish mounting.
    await wait(1500)
    if(await read(button('继续')+'!=null'))await click(button('继续'))
    await until("['工作组','界面测试组'].includes("+ws+"?.innerText)")
    await wait(450)
    if(await read(button('继续')+'!=null'))await click(button('继续'))
    if(process.argv.includes('--agent-draft')){
      const {checkAgentDraft}=await import('./check-agent-draft.mjs')
      return checkAgentDraft({send,read,until,click,button,api})
    }
    const first=await read(ws+".innerText")
    const second=first==='工作组'?'界面测试组':'工作组'
    const edit58="document.querySelector('[data-composer-card] [contenteditable=true]')"
    if(process.argv.includes('--grant23')){
      const root="document.querySelector('[data-conversation-session]')?.dataset.conversationSession"
      const quiet=async()=>{
        await until("document.querySelector('.at-native-dock[data-at37-team]')!=null&&"+edit58+"?.clientWidth>0")
        assert.equal(await read("document.querySelector('.at143-permission,.at143-controls,.at143-granted,.at143-revoke,.at143-approval')"),null)
        assert.equal(await read("document.body.innerText.includes('本会话已允许委派')"),false)
      }
      await until("document.querySelector('.at-native-dock[data-at37-team]')!=null")
      const id=await read(root)
      const current=()=>api('sessionInfo',{session:id})
      const data=await current()
      console.log('Fresh chat',data.kind,data.canPost,data.groupDelegate,data.sessionGrant)
      assert.equal(data.sessionGrant,true)
      assert.equal(data.groupDelegate,true)
      await quiet()
      await writeFile('.sandbox/grant23-fresh.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      // The host can reuse the same empty composer and set it back to
      // standard. A manual picker change must still leave standard usable.
      const newChat="[...document.querySelectorAll('button,[role=button],a')].find(e=>e.clientWidth&&e.innerText?.trim().startsWith('新会话'))"
      const choice=text=>"[...document.querySelectorAll('[role=menuitem],[role=option],[role=menuitemradio],button')].find(e=>e.clientWidth&&e.closest('[role=menu],[role=listbox],[role=dialog]')&&e.innerText.split('\\n')[0]==="+JSON.stringify(text)+")"
      const original='团队 · '+first
      await click(button(original))
      await click(choice('标准模式'))
      await until(button('标准模式')+'!=null')
      await wait(550)
      assert.ok(await read(button('标准模式')+'!=null'))
      await click(button('标准模式'))
      await click(choice(original))
      await quiet()
      assert.equal((await current()).sessionGrant,true)
      await click(newChat)
      await wait(1100)
      await quiet()
      assert.equal(await read(root),id)
      const reused=await current()
      assert.equal(reused.sessionGrant,true)
      assert.equal(reused.groupDelegate,true)
      assert.notEqual(reused.bindingId,data.bindingId)
      const scope={session:id,bindingId:reused.bindingId,team:reused.team,workspaceId:reused.workspaceId,scope:'session'}
      const {version}=await api('teamSettings',{...scope,op:'status'})
      const input={...scope,version,patch:{sessionGrant:false}}
      await api('teamSettings',{...input,op:'preview'})
      await api('teamSettings',{...input,op:'save',confirmed:true})
      assert.equal((await current()).sessionGrant,false)
      await send('Page.reload',{ignoreCache:true})
      await wait(900)
      await until("document.querySelector('.at-native-dock[data-at37-team]')!=null")
      assert.equal(await read(root),id)
      await quiet()
      assert.equal((await current()).sessionGrant,false)
      await click(edit58)
      await send('Input.insertText',{text:'请确认收到'})
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      await until("document.querySelector('.at18-native[data-group-message^=\"a:\"]')!=null")
      await click("[...document.querySelectorAll('button,[role=button],a')].find(e=>e.clientWidth&&e.innerText?.trim().startsWith('新会话'))")
      await until(root+'&&'+root+'!=='+JSON.stringify(id))
      await quiet()
      const fresh=await api('sessionInfo',{session:await read(root)})
      assert.equal(fresh.sessionGrant,true)
      assert.notEqual(fresh.bindingId,reused.bindingId)
      assert.equal((await current()).sessionGrant,false)
      console.log('Revoke, reload, start another chat and confirm independent defaults OK')
      return
    }
    if(process.argv.includes('--plan-settings')){
      await until("document.querySelector('.at-native-dock[data-at37-team]')!=null&&"+edit58+"?.clientWidth>0")
      assert.equal((await read(edit58+'.innerText')).trim(),'')
      assert.ok(await read("!document.querySelector('.at144-author,.at143-approval,.at143-transcript,.at143-controls,.at143-plan-menu')"))
      if(process.argv.includes('--screenshots'))await writeFile('.sandbox/plan144-new.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    }
    if(process.argv.includes('--conversation58')){
      // Chrome may still be replacing the initial editor when the workspace
      // picker appears. Type only after a real click has focused that editor.
      await click(edit58)
      if(!await read(edit58+'?.contains(document.activeElement)'))await click(edit58)
      await until(edit58+'?.contains(document.activeElement)')
      await send('Input.insertText',{text:'切换后仍保留的一句需求'})
      await until(edit58+"?.innerText.includes('切换后仍保留的一句需求')")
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
      // The preset label updates before the host remounts and restores the editor.
      await until(edit58+"?.innerText.includes('切换后仍保留的一句需求')")
      assert.match(await read(edit58+'.innerText'),/切换后仍保留的一句需求/)
      await click(button('标准模式'))
      await wait(380)
    }
    // A late preset refresh on Windows can close the menu after the first click.
    if(!await read(options+'.length')){
      const trigger=process.argv.includes('--conversation58')?'标准模式':'团队 · '+first
      await click(button(trigger))
    }
    await click(option('团队 · '+second))
    await until(paired(second))
    console.log('Preset → workspace OK',second)
    if(process.argv.includes('--conversation58')){
      await until("document.querySelector('.ati-draft img')!=null")
      // The preset label updates before the host remounts and restores the editor.
      await until(edit58+"?.innerText.includes('切换后仍保留的一句需求')")
      assert.match(await read(edit58+'.innerText'),/切换后仍保留的一句需求/)
    }
    await click(ws)
    await click(option(first))
    await until(paired(first))
    await wait(800)
    assert.ok(await read(paired(first)))
    console.log('Workspace → preset OK',first)
    if(process.argv.includes('--compact17')){
      const {checkCompaction17}=await import('./check-compaction17.mjs')
      return checkCompaction17({api,click,until,send,read,button})
    }
    if(process.argv.includes('--conversation58')){
      await until("document.querySelectorAll('.ati-draft img').length===1")
      await click("document.querySelector('.ati-draft .ati-remove')")
      await until("document.querySelector('.ati-draft')==null")
      assert.equal((await read(edit58+'.innerText')).trim(),'切换后仍保留的一句需求')
      console.log('Image and text preserved through both workspace and preset changes OK')
      const sid='document.querySelector("[data-conversation-session]").dataset.conversationSession'
      const from=await read(sid)
      if(process.argv.includes('--plan-settings')||process.argv.includes('--progress97')){
        await until("document.querySelector('.at-native-dock[data-at37-team]')!=null")
        assert.equal(await read("document.querySelector('.at143-controls,.at143-plan-menu')===null"),true,'unsent draft should not expose planning controls')
      }
      if(process.argv.includes('--plan-settings')){
        const {checkPlanSettings}=await import('./check-progress97.mjs')
        await checkPlanSettings({api,send,click,read,until,session:from,edit58})
      }
      if(process.argv.includes('--delivery96')){
        const {checkDelivery96}=await import('./check-delivery96.mjs')
        return checkDelivery96({api,send,click,read,until,session:from,edit58,button})
      }
      await click(edit58)
      await send('Input.insertText',{text:' 请确认收到'})
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      await until("document.querySelector('.at18-native[data-group-message^=\"a:\"]')!=null")
      if(process.argv.includes('--plan-settings')){
        const {checkPlanConversion}=await import('./check-progress97.mjs')
        return checkPlanConversion({api,send,click,read,until,session:from})
      }
      const fork="[...document.querySelectorAll('[data-actions-reveal] button')].find(b=>b.clientWidth&&!b.disabled&&/分支/.test(b.getAttribute('aria-label')||b.title))"
      await wait(600)
      await click(fork)
      await until(sid+'!=='+JSON.stringify(from))
      const to=await read(sid)
      const parent=await api('sessionInfo',{session:from}),child=await api('sessionInfo',{session:to})
      console.log('Fork',child.kind,child.canPost,child.team===parent.team,child.workspaceId===parent.workspaceId)
      assert.equal(child.kind,'team')
      assert.ok(child.canPost&&child.team===parent.team&&child.workspaceId===parent.workspaceId&&child.bindingId!==parent.bindingId)
      if(process.argv.includes('--archive144')){
        const scope={session:to,team:child.team,bindingId:child.bindingId}
        const status=async()=> (await api('sessionActivity',{sessions:[to],includeIdle:true})).entries[0]
        const info=()=>api('sessionInfo',{session:to})
        const marker="document.querySelector("+JSON.stringify('[data-row-key="session:'+to+'"] [data-at56-status]')+")"
        const job=await api('sessionPost',{...scope,target:a,text:'ARCHIVE-MEMBER-144 核对记录',requestId:'old-failure'})
        await until(marker+"?.dataset.at56Status==='failed'")
        const anchor='r:'+job.run
        await api('archiveInbox',{...scope,anchor,op:'archive',...(await info()).inboxArchive[anchor]})
        await until(marker+"==null")
        assert.equal((await status()).state,'idle')
        await click(edit58)
        await send('Input.insertText',{text:'请直接回答，今天的订单清单有什么变化？'})
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
        const done=async()=>{
          await until(marker+"?.dataset.at56Status==='done'")
          assert.equal(await read(marker+".innerText"),'已完成')
          assert.equal((await status()).state,'done')
          const data=await info()
          assert.ok(data.inboxArchive[anchor].archived)
          assert.equal(data.projects.length,1)
          assert.equal(data.projects[0].status,'blocked')
        }
        await done()
        if(process.argv.includes('--sidebar25')){
          await send('Page.enable')
          await send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
            const fetch0=window.fetch
            window.polls25=[]
            window.labels25=[]
            window.fetch=async function(...args){
              if(args[0]==='/plugins/dsh-agent-teams-local/api'&&args[1]?.body){
                const call=JSON.parse(args[1].body)
                if(call.action==='sessionActivity'){
                  const resp=await fetch0.apply(this,args)
                  const data=await resp.clone().json()
                  polls25.push([call.background,data.background])
                  if(polls25.length===1)await new Promise(resolve=>setTimeout(resolve,1300))
                  return resp
                }
              }
              return fetch0.apply(this,args)
            }
            function observe(){
              const row=document.querySelector('[data-row-key="session:${to}"]')
              if(row){
                const label=row.dataset.at56Blank||row.querySelector('[data-at56-status]')?.textContent||''
                if(labels25.at(-1)!==label)labels25.push(label)
              }
              requestAnimationFrame(observe)
            }
            observe()
          })()`})
        }
        await send('Page.reload',{ignoreCache:true})
        if(process.argv.includes('--sidebar25'))await until("window.polls25?.length>0")
        await until("document.querySelector('[data-conversation-session]')?.dataset.conversationSession==="+JSON.stringify(to))
        await done()
        if(process.argv.includes('--sidebar25')){
          const [polls,labels]=await read('[polls25,labels25]')
          console.log('Real DSH cold mount, delayed response',polls,labels)
          assert.deepEqual(polls[0],[true,true])
          assert.deepEqual(labels,['…','已完成'])
        }
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/archive-after-reload.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        console.log('Archived member failure stayed archived, new direct answer retained its done badge after reload')
        return
      }
      if(process.argv.includes('--session143')){
        const {checkSession143}=await import('./check-progress97.mjs')
        const profiles=(await api('list')).profiles
        await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
        return checkSession143({api,send,click,read,until,from,to,parent,child,target:a})
      }
      if(process.argv.includes('--navigation97')){
        const key=JSON.stringify('agentteams.panel60.'+child.workspaceId)
        await read("localStorage.setItem("+key+",JSON.stringify({daily:false,pins:['plans','members']}))")
      }
      await until("document.querySelector('.at-native-dock[data-at37-team]')!=null")
      if(!await read("document.querySelector('.at9-side .at88-quick')?.clientWidth>0"))
        await click("document.querySelector('button[aria-label=团队面板]')")
      await until("document.querySelector('.at26-members button[aria-label=\"点名 看图\"]')!=null")
      await until("document.querySelector('.at60-today')!=null")
      assert.equal(await read("document.querySelector('.at60-mode')==null"),true)
      if(process.argv.includes('--branchApproval16')){
        const ask=(target,tag)=>api('sessionPost',{session:to,team:child.team,bindingId:child.bindingId,
          target,text:'TICKET16-'+tag+' 需要运行命令输出验证标记',requestId:'branch-test-16-'+tag})
        const card="document.querySelector('[data-member-permission] [data-approval-key]')"
        const picker="document.querySelector('[data-member-permission] select[aria-label=待授权的成员操作]')"
        const verify=async(name,tag)=>{
          await until(card+"?.innerText.includes("+JSON.stringify('TEAM-APPROVAL-TEST-16-'+tag)+")")
          const txt=await read(card+".innerText")
          assert.ok(txt.includes(name+' 申请工具权限')&&txt.includes('pwsh')&&txt.includes('拒绝')&&txt.includes('允许一次'))
          assert.equal(await read("document.querySelectorAll('[data-approval-key]').length"),1)
          assert.equal(await read(sid),to)
        }
        if(process.argv.includes('--branchDefaults')){
          const defaults="document.querySelector('.at16-scope select')"
          const settings=async(session=to,info=child)=>api('teamSettings',
            {session,team:info.team,bindingId:info.bindingId,workspaceId:info.workspaceId,op:'status'})
          const grants=async(...args)=>(await settings(...args)).toolDefaults.entries
          const shot=async label=>{
            if(process.argv.includes('--screenshots')){
              await wait(240)
              await writeFile('.sandbox/'+label+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
            }
          }
          const allow=async(name,tag,choice='once')=>{
            await verify(name,tag)
            await until(defaults+"?.options.length===3")
            assert.equal(await read(defaults+'.value'),'once')
            const press=label=>click("[...("+card+").querySelectorAll('button')].find(b=>b.innerText==='"+label+"')")
            if(choice!=='once'){
              await read("(()=>{const e="+defaults+";e.value="+JSON.stringify(choice)+";e.dispatchEvent(new Event('change',{bubbles:true}))})()")
              await until(card+"?.innerText.includes('允许并记住')")
              await shot('scope-'+choice)
              await press('允许并记住')
            }else await press('允许一次')
            await until(card+"===null")
          }
          const finish=async(job,session=to)=>{
            for(let i=0;i<60;i++){
              const item=(await api('sessionInfo',{session})).projects.find(x=>x.run===job.run)
              if(item?.status==='done')return item.sessionId
              if(i===28)console.log('waiting',item?.status,item?.execution?.label,await read("document.querySelector('[data-member-permission]')?.innerText"))
              await wait(150)
            }
            throw Error('Did not complete '+job.run)
          }
          const navigate=async id=>{
            await click('document.querySelector('+JSON.stringify('[data-row-key="session:'+id+'"]')+')')
            await until(sid+'==='+JSON.stringify(id))
          }
          const revoke=async(name)=>{
            await panelView('tools')
            await click("document.querySelector('.at9-side .at90-open')")
            const list="document.querySelector('dialog.at90-center[open] .at16-grants')"
            await until(list+'?.innerText.includes('+JSON.stringify(name)+')')
            await shot('settings-'+name)
            await click(list+".querySelector('button')")
            await until(list+"?.innerText.includes('暂无默认授权')")
            await click("document.querySelector('button[aria-label=关闭配置中心]')")
            assert.equal((await grants()).length,0)
          }
          const first=await ask(a,'B')
          await allow('看图','B','member')
          const initial=await finish(first)
          const personal=await grants()
          assert.equal(personal.length,1)
          assert.equal(personal[0].member,a)
          assert.equal(personal[0].mode,'danger-full-access')
          assert.notEqual(await finish(await ask(a,'C')),initial)
          const other=await ask(b,'D')
          await allow('开发','D')
          await finish(other)
          assert.equal((await grants()).length,1)
          console.log('Member remembered in new assignment, peer still required consent')
          await revoke('看图')
          const every=await ask(a,'E')
          await allow('看图','E','all')
          await finish(every)
          const all=await grants()
          assert.equal(all.length,1)
          assert.equal(all[0].member,null)
          const more=await Promise.all([ask(a,'F'),ask(b,'G')])
          assert.equal(new Set(await Promise.all(more.map(job=>finish(job)))).size,2)
          assert.equal((await grants(from,parent)).length,0)
          await navigate(from)
          const foreign=await api('sessionPost',{session:from,team:parent.team,bindingId:parent.bindingId,
            target:a,text:'TICKET16-H 需要运行命令输出验证标记',requestId:'branch-test-16-H'})
          await until(card+"?.innerText.includes('TEAM-APPROVAL-TEST-16-H')")
          assert.equal(await read(defaults+'.value'),'once')
          await click("[...("+card+").querySelectorAll('button')].find(b=>b.innerText==='允许一次')")
          await finish(foreign,from)
          await navigate(to)
          await revoke('所有成员')
          const last=await ask(b,'I')
          await allow('开发','I')
          await finish(last)
          assert.equal((await grants()).length,0)
          console.log('All new branches inherited, same-team peer session isolated, both settings revocations effective')
          return
        }
        const first=await ask(a,'A')
        await verify('看图','A')
        const active=async run=>(await api('sessionInfo',{session:to})).projects.find(p=>p.run===run)
        assert.equal((await active(first.run)).execution.label,'待工具授权')
        // Pending permissions must never follow a user into another
        // conversation of the very same team, nor disappear on return.
        const openTeam=async id=>{
          await click('document.querySelector('+JSON.stringify('[data-row-key="session:'+id+'"]')+')')
          await until(sid+'==='+JSON.stringify(id))
        }
        await openTeam(from)
        await wait(350)
        assert.equal(await read(card+'===null'),true)
        await openTeam(to)
        await verify('看图','A')
        const second=await ask(b,'B')
        await until(picker+"?.options.length===2")
        const switchTo=async name=>read("(()=>{const p="+picker+";p.selectedIndex=[...p.options].findIndex(o=>o.text.includes('"+name+"'));p.dispatchEvent(new Event('change',{bubbles:true}))})()")
        await switchTo('开发');await verify('开发','B')
        await switchTo('看图');await verify('看图','A')
        if(process.argv.includes('--screenshots'))await writeFile('.sandbox/approval16.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        const pressDecision=label=>click("[...("+card+").querySelectorAll('button')].find(b=>b.innerText==='"+label+"')")
        await pressDecision('拒绝')
        await verify('开发','B')
        assert.equal(await read(picker+"===null"),true)
        const projects=async()=> (await api('sessionInfo',{session:to})).projects
        assert.equal((await projects()).find(p=>p.run===second.run)?.status,'running')
        await pressDecision('允许一次')
        await until(card+"===null")
        for(let i=0;i<80;i++){
          const rows=await projects()
          if([first,second].every(job=>rows.find(p=>p.run===job.run)?.status==='done'))break
          await wait(150)
        }
        const rows=await projects()
        for(const job of [first,second]){
          const item=rows.find(p=>p.run===job.run)
          assert.equal(item?.status,'done')
          assert.notEqual(item?.execution?.label,'待工具授权')
        }
        console.log('Parent native approval verified with two branches, switching, reject, allow once and dismissal')
        return
      }
      if(process.argv.includes('--direct145')){
        await click(`document.querySelector('.at26-members button[aria-label="点名 看图"]')`)
        await click(edit58)
        await send('Input.insertText',{text:'请核对这份订单 DIRECT145'})
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
        const data=async()=>api('sessionInfo',{session:to})
        const feed="document.querySelector('.at18-feed')"
        const answer=feed+"?.querySelector('.at18-result .at9-answer')"
        const verify=async()=>{
          await until(answer+"?.offsetHeight>0")
          await until(feed+"?.querySelector('.at43c-fold')?.getAttribute('aria-expanded')==='false'")
          const record=await data()
          const source=record.group.find(m=>m.mine&&m.text?.includes('DIRECT145'))
          const reply=record.group.find(m=>m.kind==='reply'&&m.run===source?.run&&m.agent===a)
          assert.ok(reply?.text)
          assert.equal(await read(answer+".innerText.trim()"),reply.text.trim())
          assert.equal(await read(answer+".closest('[data-group-message]').dataset.groupMessage"),reply.key)
          assert.ok(await read(answer+".closest('details,.at58-events')===null"))
          assert.equal(await read(feed+".querySelectorAll('.at37-result,.at37-accepted').length"),0)
        }
        await verify()
        if(process.argv.includes('--screenshots')){
          const clip=await read(`(()=>{const el=${feed};el.scrollIntoView({block:'center',behavior:'instant'})
            const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height,scale:1.35}})()`)
          await mkdir('.sandbox',{recursive:true})
          await writeFile('.sandbox/direct145.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
        }
        await send('Page.reload',{ignoreCache:true})
        await verify()
        console.log('Direct mention shows the exact full answer with assignment history collapsed, including after reload')
        return
      }
      if(process.argv.includes('--read143')){
        const {checkRead143}=await import('./check-read143.mjs')
        return checkRead143({api,save,send,click,read,until,from,to,child,lead,a})
      }
      if(process.argv.includes('--supplement99')){
        const {checkSupplement99}=await import('./check-supplement99.mjs')
        return checkSupplement99({api,save,a,lead,child,to,send,click,read,until,edit58})
      }
      const regional=process.argv.includes('--regional125')
      const measures117=process.argv.includes('--measures117')
      const proof124=process.argv.includes('--proof124')
      if(proof124||measures117||process.argv.includes('--closure99')||process.argv.includes('--points99')){
        const points=process.argv.includes('--points99')
        const profiles=(await api('list')).profiles
        await save({...profiles.find(p=>p.id===a),name:'报告作者'})
        await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
        // Release the normal fixture's delayed A response. Both work and
        // the summary must still go through the real DSH dispatcher.
        const {finishFirst41}=await import('./mock.mjs')
        finishFirst41()
        await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,target:lead,
          text:proof124?'请让报告作者执行 ASK41-A，订单导出漏了多少笔？':measures117?'请解释订单导出原理，说明缺失的订单数量，并给出修复建议（请让报告作者执行 ASK41-A）。': '请让报告作者执行 ASK41-A，介绍一下订单系统的优缺点。'+(points?'\n1. 优势\n2. 局限':''),requestId:'closure99-info'})
        const card="document.querySelector('[data-at58-anchor] .at80-close')"
        if(proof124){
          await until(card+"?.innerText.includes('已自动结束')")
          const live=await api('sessionInfo',{session:to})
          const user=live.group.find(m=>m.mine&&m.key.startsWith('u:')&&m.text.includes('ASK41-A'))
          const jobs=live.projects.filter(p=>p.anchor===user.key)
          assert.equal(jobs.length,2)
          assert.equal(new Set(jobs.map(p=>p.member)).size,1)
          assert.equal(jobs.filter(p=>p.execution.task.includes('只读补证')).length,1)
          assert.ok(user.delivery80.automatic)
          await until("document.body.innerText.includes('漏了 42 笔订单')")
          await read(card+".scrollIntoView({block:'start',behavior:'instant'})")
          await wait(250)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/proof124.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          console.log('DSH proof: one original member, one read-only lookup, evidence supplied and closed OK')
          return
        }
        const button99=label=>"[..."+card+".querySelectorAll('button')].find(b=>b.innerText==="+JSON.stringify(label)+")"
        const state=async label=>{
          await until(card+"?.innerText.includes("+JSON.stringify(label)+")")
          const live=await api('sessionInfo',{session:to})
          const user=live.group.find(m=>m.mine&&m.key.startsWith('u:')&&m.text.includes('ASK41-A'))
          assert.equal(user.key,await read(card+".closest('[data-at58-anchor]').dataset.at58Anchor"))
          assert.equal(live.projects.filter(p=>p.anchor===user.key).length,1)
          if(measures117){
            const answers=live.group.filter(m=>m.replyTo===user.key)
            assert.equal(answers.length,2)
            const stores=process.argv.includes('--stores130')
            assert.match(answers[0].text,stores?/一店漏了 7 笔，二店漏了 42 笔/:regional?/华北漏了 7 笔，华南漏了 42 笔/:/420 笔/)
            assert.match(answers[1].text,stores?/一店漏了 42 笔，二店漏了 7 笔/:regional?/华北漏了 42 笔，华南漏了 7 笔/:/42 笔/)
            assert.equal(answers[0].summaryCheck.length,3,user.text)
            assert.equal(answers[0].summaryCheck[1].mismatch.source,answers[1].replySources[0])
            assert.equal(user.leaderTasks.state,'done')
            assert.equal(user.leaderTasks.items.filter(i=>i.id.includes(':point:')).length,3)
          }else if(points){
            const answers=live.group.filter(m=>m.replyTo===user.key)
            assert.deepEqual(answers.map(m=>m.text.trim()),['1. 支持分页。','1. 支持分页。\n2. 导出时需要等待。'])
            assert.equal(user.leaderTasks.state,'done')
            assert.equal(user.leaderTasks.items.filter(i=>i.id.includes(':point:')).length,2)
          }else assert.equal(live.group.filter(m=>m.text==='SUMMARY41-A').length,1)
          assert.ok(user.delivery80)
          const review=await api('projectReview',{op:'read',session:to,team:child.team,bindingId:child.bindingId,workspaceId:live.workspaceId})
          const found=review.rows.find(r=>r.key===user.key)
          assert.equal(found.closure,user.delivery80.state)
          assert.equal(found.verdict,found.closure==='accepted'?'passed':'unknown')
          assert.equal(review.preview.comparison.team.accepted,Number(found.closure==='accepted'))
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
        if(measures117){
          if(process.argv.includes('--evidence122')){
            const toggle="document.querySelector('.at93-contract .at93-toggle')"
            await until(toggle+'?.clientWidth>0')
            if(await read(toggle+".getAttribute('aria-expanded')")==='false')await click(toggle)
            const evidence="document.querySelector('.at122-evidence')"
            await until(evidence+"?.querySelectorAll('.at122-point').length===3")
            await click(evidence+".querySelector('summary')")
            await until(evidence+"?.innerText.includes('已回答 3 / 3')")
            await until(evidence+"?.querySelectorAll('button').length>=3")
            await read(evidence+".scrollIntoView({block:'center'})")
            await wait(250)
            if(process.argv.includes('--screenshots'))await writeFile('.sandbox/evidence122.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
            await click(toggle)
          }
          await click("document.querySelector('.at62-latest')")
          await until("document.querySelector('[data-at43c-focus]')?.innerText.includes('42 笔')")
          await wait(450)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/measures117.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          console.log(process.argv.includes('--stores130')?'Store attribution corrected without re-dispatch':regional?'125 regions corrected without a second assignment, original source linked OK':'One DSH assignment, 420 corrected to 42 with a read-only summary and matching receipt OK')
          return
        }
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
        if(process.argv.includes('--delivery25')){
          const ask="document.querySelector('.at25-advice')",native="document.querySelector('[data-question-key]')"
          await until(ask+'?.disabled===false')
          assert.equal(await read(native+'===null'),true)
          assert.equal(await read("!!document.querySelector('.at143-chat-review')?.clientWidth"),false)
          await click(ask)
          await until(native+"?.innerText.includes('请先核对交付')")
          await click("[..."+native+".querySelectorAll('[role=radio]')].find(el=>el.innerText.includes('确认并归档'))")
          await click(native+".querySelector('footer button:last-child:not(:disabled)')")
          await until('!'+native+'&&!'+ask)
        }else await click(button99('确认并归档'))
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
        const seed=async turns=>{
          await send('Page.navigate',{url:'about:blank'})
          await authenticate(await seedHistory(to,turns))
          await send('Page.navigate',{url:host})
        }
        return checkHistory97({api,send,click,read,until,session:to,child,lead,from,seed})
      }
      if(process.argv.includes('--popup97')){
        const {checkPopup97}=await import('./check-popup97.mjs')
        await panelView('calls')
        const job=await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,
          target:a,text:'测试打开成员会话并返回',requestId:'popup97'})
        await until("document.querySelector('.at19-history .at9-count')?.textContent==='1'")
        await click("document.querySelector('.at19-history')")
        await until("document.querySelector('.at19-history-list .at19-root')?.clientWidth>0")
        await click("document.querySelector('.at19-history-list .at19-root')")
        await until("document.querySelector('.at19-tree [data-call-run]')?.dataset.callState==='done'")
        const data=await api('sessionInfo',{session:to})
        assert.equal(data.projects[0].run,job.run)
        return checkPopup97({click,until,read,send,data,session:to,api,child,workers})
      }
      if(process.argv.includes('--progress97')){
        const {checkProgress97}=await import('./check-progress97.mjs')
        const profiles=(await api('list')).profiles
        await save({...profiles.find(p=>p.id===lead),allowDelegate:!process.argv.includes('--dispatch152'),policy:'inherit'})
        if(process.argv.includes('--writerResume')){
          const {checkWriterResume}=await import('./check-writer-resume.mjs')
          return checkWriterResume({home,api,send,click,read,until,from,parent,session:to,child,target:a,lead})
        }
        if(process.argv.includes('--manual143')){
          const {checkManual143}=await import('./check-manual143.mjs')
          return checkManual143({api,send,click,read,until,from,to,child,target:a,lead})
        }
        if(process.argv.includes('--timeout143')){
          await save({...profiles.find(p=>p.id===a),idleTimeout:15,totalTimeout:60,retries:0})
          const {checkTimeout143}=await import('./check-timeout143.mjs')
          return checkTimeout143({home,api,send,click,read,until,session:to,child,target:a})
        }
        return checkProgress97({api,send,click,read,until,session:to,child,target:a,lead,button})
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
      await panelView('tools')
      assert.equal(await read("document.querySelector('.at9-side [data-action=browser]')!=null"),false)
      assert.equal(await read("document.querySelector('.at77-prefs')!=null"),false)
      console.log('Team tools contain no browser settings or dedicated QA page')
      await panelView('tools')
      await click("document.querySelector('.at60-lean')")
      await until("document.querySelector('.at60-lean')?.checked")
      assert.equal((await api('sessionInfo',{session:to})).leanContext,true)
      await click("document.querySelector('.at59-enable')")
      await panelView('home')
      const profiles=(await api('list')).profiles
      await save({...profiles.find(p=>p.id===a),name:'报告作者',...((process.argv.includes('--worker-live')||process.argv.includes('--cycle87')||process.argv.includes('--cycle93'))?{policy:'inherit'}:{})})
      await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
      if(process.argv.includes('--approval134')){
        const {finishLookup62,development134}=await import('./mock.mjs')
        const post=(text,requestId)=>api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,target:lead,text,requestId})
        const live=()=>api('sessionInfo',{session:to})
        const receipt="document.querySelector('.at1201-notice')"
        try{
          await post('先排查订单，修复必须经我批准。ASK62','approval134')
          await until("document.body.innerText.includes('ACK62')")
          await until(receipt+"?.querySelector('.at31-release')?.innerText.includes('批准修复')")
          const room=await live()
          assert.equal(room.workControls[0].mode,'hold')
          assert.equal(room.workControls[0].confirmation,true)
          assert.equal(room.projects.length,1)
          const modal="document.querySelector('.at-native-dock > .at143-approval')"
          await until(modal+"?.innerText.includes('批准修复')")
          const card=modal+"?.querySelector('[data-approval-key]')"
          await until(card+"?.innerText.includes('批准修复')")
          assert.equal(await read(modal+".querySelector('.at31-release,.at31-confirm')===null"),true)
          development134.followup=true
          await post('继续','no-release134')
          await until("document.body.innerText.includes('ACK134')")
          assert.equal((await live()).workControls[0].mode,'hold')
          await click(card+".querySelector('button')")
          await until("!"+card)
          assert.equal((await live()).workControls[0].mode,'hold')
          await click(receipt+".querySelector('.at31-release')")
          await until(card+"?.innerText.includes('批准修复')")
          assert.equal(await read(modal+".querySelector('.at143-body').scrollWidth<="+modal+".querySelector('.at143-body').clientWidth"),true)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/approval134.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          await click(card+".querySelector('button:last-child')")
          await until("!"+card)
          const after=await live()
          assert.equal(after.workControls[0].mode,'release')
          assert.equal(after.projects.length,1)
          console.log('Approval is scoped to this work, plain continue did not release, explicit confirmation released once')
        }finally{finishLookup62()}
        return
      }
      if(process.argv.includes('--exclusive130')){
        const {finishLookup62}=await import('./mock.mjs')
        try{
          await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,target:lead,
            text:'本轮只允许报告作者查询订单漏导原因，不能交给其他人。ASK62',requestId:'exclusive130'})
          const notice="document.querySelector('.at130-effective')"
          await until(notice+"?.innerText.includes('报告作者')")
          await until("document.body.innerText.includes('ACK62')")
          const info=await api('sessionInfo',{session:to})
          assert.deepEqual(info.projects.map(p=>p.member),[a])
          await read(notice+".scrollIntoView({block:'center'})")
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/exclusive130.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          console.log('Exclusive assignment receipt shows the same member that was dispatched')
        }finally{finishLookup62()}
        return
      }
      if(process.argv.includes('--pause1201')){
        const {finishLookup62}=await import('./mock.mjs')
        const say=async(text,requestId,ack)=>{
          await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,target:lead,text,requestId})
          await until('document.body.innerText.includes('+JSON.stringify(ack)+')')
        }
        const active=async()=>api('sessionInfo',{session:to})
        try{
          await say('ASK62 排查订单漏导','lookup1201','ACK62')
          await say('暂停整个任务','hold1201','PAUSED1201')
          await until("document.querySelector('.at1201-notice')?.innerText.includes('已暂停本次分工')")
          const room=await active()
          assert.equal(room.projects.length,1)
          assert.equal(room.workControls[0].mode,'hold')
          assert.equal(room.workNotices[0].anchor,room.projects[0].anchor)
          await until("document.querySelector('.at1201-notice .at31-release')?.getBoundingClientRect().width>32")
          await until("document.querySelector('[data-at56-status=paused]')?.closest('[data-row-key]')?.dataset.rowKey==="+JSON.stringify('session:'+to))
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/paused1201.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          if(process.argv.includes('--review127')){
            const review=(op='read',extra={})=>api('projectReview',{op,session:to,team:room.team,
              bindingId:room.bindingId,workspaceId:room.workspaceId,...extra})
            const row=(await review()).rows.find(r=>r.holds?.length)
            assert.equal(row.key,room.projects[0].anchor)
            const {source,revision}=row.holds[0]
            for(const marked of [true,false]){
              await review('markHold',{anchor:row.key,source,revision,marked,confirmed:true})
              const report=await review()
              assert.equal(report.rows.find(r=>r.key===row.key).markedHolds,Number(marked))
              assert.ok(!JSON.stringify(report.preview).includes(source))
              assert.equal((await active()).workControls[0].mode,'hold')
            }
            console.log('127 reversible hold feedback verified while work remains paused')
          }
          await say('继续执行','resume1201','CONTINUE1201')
          await until("document.querySelector('.at1201-notice')?.innerText.includes('已恢复本次分工')")
          assert.equal((await active()).workControls[0].mode,'release')
        }finally{finishLookup62()}
        await until("document.body.innerText.includes('RETURN1201')")
        assert.equal((await active()).projects.length,1)
        console.log('Real DSH controls, active task, chat receipt, resume and no duplicate work OK')
        return
      }
      if(process.argv.includes('--hold116')){
        const {finishLookup62}=await import('./mock.mjs')
        const say=async(text,requestId,ack)=>{
          await api('sessionPost',{session:to,bindingId:child.bindingId,team:child.team,target:lead,text,requestId})
          await until('document.body.innerText.includes('+JSON.stringify(ack)+')')
        }
        try{
          await say('ASK62 排查订单漏导','look116','ACK62')
          await say('定位到问题后直接修复，然后跑一遍测试','fix116','ADDED62')
          await until("document.body.innerText.includes('撤销自动修复')")
          await say(process.argv.includes('--hold130')?'继续排查，修复必须经我批准':process.argv.includes('--hold127')?'定位完发我看一眼，我点头了再修':'查完后先发我看，别直接改','stop116','已暂停修改，等你确认')
          await until("document.body.innerText.includes('当前要求 · 先汇报，等你确认后再改')")
          await until("document.querySelector('.at62-follow') && !document.querySelector('.at1201-notice')")
          const holdRoom=await api('sessionInfo',{session:to})
          assert.ok(holdRoom.workNotices.some(n=>n.message.includes('已暂停后续修改')))
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/hold116.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        }finally{finishLookup62()}
        await until("document.body.innerText.includes('HOLD116')")
        await wait(800)
        const room=await api('sessionInfo',{session:to})
        assert.equal(room.projects.length,1)
        assert.equal(room.projects[0].status,'done')
        assert.equal(room.group.find(m=>m.followup?.kind==='repair')?.followup.state,'held')
        console.log('Late DSH delivery after user hold: only one diagnostic run, no new repair OK')
        return
      }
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
        await act('confirm',{id:p.id,version:p.version,confirmed:true,stepwise:true})
        const first=await check(w=>w.focus?.ready)
        assert.equal(first.tasks[1].run,undefined)
        await say('开始开发')
        assert.equal((await check(w=>w.focus.notice)).tasks[1].run,undefined)
        const reviewed=await api('sessionInfo',{session:to})
        assert.equal(reviewed.requirementReviews,undefined)
        assert.ok(!await read("document.querySelector('.at-review-inbox')!=null"))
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
        const field100=label=>inside('[aria-label="'+label+'"]')
        const command100=label=>"Array.from("+root+"?.querySelectorAll('button')||[]).find(el=>el.clientWidth&&el.innerText.trim()==="+JSON.stringify(label)+")"
        await until(command100('核对资料')+'!=null')
        await click(command100('核对资料'))
        await until(command100('重新核对')+'!=null')
        await click(command100('登记变更'))
        for(const [label,text] of [['变更内容与原因','增加退款口径'],['预期交付物（可选）','字段说明 v2'],['补充验收条件（可选）','跨月退款样例']]){
          await until(field100(label)+'!=null')
          await click(field100(label))
          await send('Input.insertText',{text})
        }
        await click(command100('保存变更'))
        const changed=await check(w=>w.focus.changes?.at(-1)?.condition==='跨月退款样例')
        assert.deepEqual(changed.focus.changes.map(c=>c.note),['用户明确变更（原话）补充核对跨页数据','增加退款口径'])
        assert.equal(changed.focus.changes.at(-1).deliverable,'字段说明 v2')
        assert.equal(changed.tasks[1].run,undefined)
        console.log('Stage materials, dependency impact and change record in DSH UI OK')
        const accept=async()=>{
          const details=inside('details[data-step-review]')
          // The API may already be ready while the renderer still shows
          // a running stage. Its review token is invalidated on delivery.
          // Open the actual ready revision and require a visible preview.
          await until(inside('.at-step-review')+'?.innerText.includes("验收文件 · 待验收")')
          await until(details+'?.clientHeight>0')
          if(!await read(details+'.open')){
            assert.ok(await read(inside('button[data-step-accept]')+'?.disabled'),'no acceptance before inspection')
            await click(details+".querySelector('summary')")
          }
          await until(inside('details[data-step-review][open] .at-step-preview')+'?.clientHeight>0')
          await until(inside('button[data-step-accept]:not(:disabled)')+'!=null')
          await click(inside('button[data-step-accept]'))
          await check(w=>w.focus.accepted)
        }
        await accept()
        if(process.argv.includes('--field134')){
          await say('如果订单号改成交易号，工作量大吗？')
          assert.equal((await status()).focus.accepted,true)
          if(process.argv.includes('--choice134')){
            await say('把这个字段改成交易号')
            const undecided=await check(w=>w.turns?.some(t=>t.decision))
            assert.ok(undecided.focus.accepted)
            const selector=label=>"[...document.querySelectorAll('.at62-follow button')].find(b=>b.innerText==="+JSON.stringify(label)+"&&b.clientWidth)"
            await until(selector('按新要求开发')+'!=null')
            const badge="document.querySelector('[data-row-key=\"session:"+to+"\"]')"
            const state="("+badge+"?.dataset.at56Blank||"+badge+"?.querySelector('[data-at56-status]')?.innerText)"
            await until(state+"?.includes('待确认')")
            const keep=selector('沿用已验收版本')
            await read(keep+".scrollIntoView({block:'center',behavior:'instant'})")
            await wait(200)
            if(process.argv.includes('--screenshots'))await writeFile('.sandbox/choice134.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
            await click(keep)
            const kept=await check(w=>!w.turns?.some(t=>t.decision))
            assert.ok(kept.focus.accepted)
            assert.equal(kept.focus.changes.length,2)
            assert.ok(!kept.tasks[1].run)
            await until(state+"?.includes('待推进')")
            console.log('Session badge confirms decision required and returns to ready for next step only after the owner chooses')
            console.log('An unresolved edit can explicitly retain the accepted version without launching any new work')
          }
          await say('麻烦把订单号的表头改成交易号')
          const next=await check(w=>w.focus.changes.length===3&&!w.focus.accepted)
          assert.ok(!next.tasks[1].run)
          const row="[...document.querySelectorAll('.at62-follow')].find(r=>r.textContent.includes('交易号')&&r.textContent.includes('已纳入本步'))"
          await until(row+'!=null')
          await read(row+".scrollIntoView({block:'center',behavior:'instant'})")
          await wait(260)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/field134.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          await accept()
          await say('开始开发')
          const started=await check(w=>w.focus.phase==='P1'&&w.focus.ready)
          assert.equal(started.tasks[2].run,undefined)
          const {development134}=await import('./mock.mjs')
          assert.ok(development134.received)
          const history=inside('[data-requirement-history]')
          await until(history+'!=null')
          if(!await read(history+'.open'))await click(history+".querySelector('summary')")
          const signed="[..."+history+".querySelectorAll('.at63-prior')].find(el=>el.textContent.includes('麻烦把订单号的表头改成交易号'))?.querySelector('details')"
          await until(signed+'!=null')
          await click(signed+".querySelector('summary')")
          await until(signed+"?.innerText.includes('Task1')&&"+signed+"?.innerText.includes('已签收')")
          await read(signed+".scrollIntoView({block:'center',behavior:'instant'})")
          await wait(220)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/receipt134.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          console.log('Downstream handoff visible in the same requirement history, linked to Task1')
          console.log('Consultation kept signoff, rename reopened the step, new requirement observed at the development provider')
          return
        }
        if(process.argv.includes('--scope130')){
          await say('另外，帮我修改一下登录页面的标题，和订单没关系')
          const isolated=await status()
          assert.equal(isolated.focus.accepted,true)
          assert.equal(isolated.focus.changes.length,2)
          await say('这个步骤把订单号改成交易号')
          const modified=await check(w=>w.focus.changes.length===3&&!w.focus.accepted)
          const row="[...document.querySelectorAll('.at62-follow')].find(r=>r.textContent.includes('交易号')&&r.textContent.includes('已纳入本步'))"
          await until(row+'!=null')
          await read(row+".scrollIntoView({block:'center',behavior:'instant'})")
          await wait(300)
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/scope130.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          await click(row+".querySelector('button')")
          await click("[..."+row+".querySelectorAll('button')].find(b=>b.innerText==='确认移出')")
          const after=await check(w=>w.focus.changes.length===2)
          assert.ok(!after.turns.some(t=>t.source===modified.focus.changes.at(-1).sourceKey))
          assert.ok(!after.tasks[1].run)
          console.log('Separate request leaves signoff untouched, field change can be removed from chat with no dispatch')
          return
        }
        if(process.argv.includes('--include116')){
          for(const q of ['这一步做到哪了','这一步做到哪了？','这一步能把退款金额也导出来吗？']){
            await say(q)
            assert.ok((await status()).focus.accepted,q)
          }
          const add="[...document.querySelectorAll('.at62-follow button')].find(b=>b.innerText==='纳入本步')"
          await until(add+'!=null')
          if(process.argv.includes('--screenshots'))await writeFile('.sandbox/include116.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
          await click(add)
          await check(w=>!w.focus.accepted&&w.focus.changes.some(c=>c.sourceKey))
          await until("document.body.innerText.includes('已纳入本步')")
          console.log('Status questions preserve acceptance, explicit adoption reopens only the current phase OK')
          return
        }
        await say('开始开发')
        const next100=await check(w=>w.focus.phase==='P1'&&w.focus.ready)
        assert.deepEqual(next100.focus.changes.map(c=>c.note),changed.focus.changes.map(c=>c.note))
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
        const historyGroup="document.querySelector('.at19-history')"
        if(await read(historyGroup+".getAttribute('aria-expanded')")==='false')await click(historyGroup)
        // Archive entries are folded by default. Check the badge before
        // opening the entry, then verify that it is the original workflow.
        const archived="[...document.querySelectorAll('.at19-history-list .at19-root')].find(el=>el.innerText.includes('订单筛选缺陷'))"
        await until(archived+"?.querySelector('.at19-status')?.innerText==='已归档'")
        if(await read(archived+".getAttribute('aria-expanded')")==='false')await click(archived)
        await until(root+"?.closest('.at19-chain').innerText.includes('已归档')")
        assert.equal(finished.focus.following,false)
        assert.equal(finished.turns.length,2)
        assert.equal(new Set(finished.tasks.map(t=>t.run)).size,3)
        console.log('Step gate, two human rounds, latest and history, development, testing and explicit archive OK')
        return
      }
      const {finishFirst41}=await import('./mock.mjs')
      const estimate110=process.argv.includes('--estimate110')
      const rates110=async()=>{for(const model of ['coder','vision'])await api('price',{provider:'lab',model,inRate:1,outRate:1})}
      if(!estimate110)await rates110()
      const post=tag=>api('sessionPost',{session:to,team:child.team,bindingId:child.bindingId,target:lead,
        text:'请让报告作者执行 ASK41-'+tag+(estimate110?'，查询并说明订单导出规则，只分析不修改。':tag==='A'&&process.argv.includes('--inbox-layout')?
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
        // A held provider request must advertise the actual wait, not generic execution.
        await until(live+"?.innerText.includes('等待模型响应')")
        const member=merged+"[0].querySelector('.at78-person')"
        await until(member+"?.clientWidth>0")
        if(process.argv.includes('--worker-live')){
          if(process.argv.includes('--screenshots')){
            await send('Emulation.setDeviceMetricsOverride',{width:1960,height:1450,deviceScaleFactor:1,mobile:false})
          }
          const log=merged+"[0].querySelector('.at78-member .at55-log')"
          const snapshot=async(name,el)=>{
            if(!process.argv.includes('--screenshots'))return
            await read(el+".scrollIntoView({block:'center',behavior:'instant'})")
            await wait(200)
            const clip=await read("(()=>{const b="+el+".getBoundingClientRect();return {x:b.x-8,y:b.y,width:b.width+16,height:b.height,scale:1.3}})()")
            await writeFile((estimate110?'.sandbox/v110-':'.sandbox/worker-live-')+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png',clip})).data,'base64'))
          }
          await until(member+"?.querySelector('.at78-current')?.innerText.includes('等待模型响应')")
          await until(member+"?.querySelector('.at78-current')?.innerText.includes('秒')")
          await until(member+"?.querySelector('.at101-focus')?.innerText.includes('比对订单导出规则')")
          if(process.argv.includes('--review120'))
            assert.doesNotMatch(await read(member+'.innerText'),/最近依据|下一步|PRIVATE-LOOKUP/)
          await snapshot('card',merged+"[0].querySelector('.at78-card')")
          const beforeHeight=await read(member+'.offsetHeight')
          await click(member)
          const context=member+"?.nextElementSibling?.querySelector('.at78-context')"
          await until(context+"?.querySelector('.at129-achieved')?.innerText.includes('已完成 1/3 · 核对知识库')")
          await until(context+"?.querySelector('.at119-next')?.innerText.includes('回归验证')")
          assert.equal(await read(member+'.offsetHeight'),beforeHeight)
          if(process.argv.includes('--review120')){
            await until(context+"?.innerText.includes('最近依据')&&"+context+"?.innerText.includes('下一步')")
            assert.match(await read(context+'.innerText'),/目标/)
            assert.doesNotMatch(await read(context+'.innerText'),/PRIVATE-LOOKUP/)
          }
          await click(log+".querySelector('.at55-toggle')")
          await until(log+"?.innerText.includes('成员汇报')&&"+log+"?.innerText.includes('查询知识库 · 完成')")
          assert.doesNotMatch(await read(log+'.innerText'),/PRIVATE-LOOKUP/)
          await until(merged+"[0]?.querySelector('.at101-progress')?.innerText.includes('回归验证')")
          const steps=merged+"[0].querySelector('.at101-progress')"
          assert.equal(await read(steps+".querySelectorAll('.at101-step').length"),3)
          await until(log+"?.querySelector('.at107-receipts')?.innerText.includes('成功 1 次')")
          const run107=(await api('sessionInfo',{session:to})).projects.find(p=>p.status==='running')
          const activity107=run107.execution.monitor.activity
          assert.deepEqual(activity107.operations.map(o=>[o.kind,o.done]),[['query',1]])
          assert.ok(activity107.lastEffectiveAt>0&&activity107.lastReportAt>0)
          await snapshot('steps',steps)
          await snapshot('log',log)
          assert.equal(await read(log+".querySelector('.at55-technical').open"),false)
          await click(log+".querySelector('.at55-technical>summary')")
          await until(log+".querySelector('.at55-technical[open] .at55-history')?.clientHeight>0")
          await panelView('calls')
          const waitingNode="document.querySelector('.at19-live-list .at50-node[data-tone=wait][data-call-run]')"
          await until(waitingNode+"?.querySelector('.at50-id')?.innerText.includes('等待模型响应')")
          await until(waitingNode+"?.querySelector('.at65-action')?.innerText.includes('比对订单导出规则')")
          finishFirst41()
          const settled107=await waitFor('SUMMARY41-A')
          if(estimate110){
            // The assistant text may arrive one event before the durable
            // delivery decision. Require the decision, not just the text.
            const decision=d=>d.group.find(m=>m.mine&&m.text?.includes('ASK41-A')&&m.key.startsWith('u:'))?.delivery80
            let ack=decision(settled107)
            for(let n=0;n<40&&!ack;n++){
              await wait(125)
              ack=decision(await api('sessionInfo',{session:to}))
            }
            assert.equal(ack?.automatic,true,JSON.stringify(ack))
          }
          await until("!document.querySelector('.at19-live-list .at19-root')")
          await until("!document.querySelector('.at78-member .at78-current')")
          console.log('Member progress, current model wait, confirmed tool history, privacy and completion OK')
          if(process.argv.includes('--compare105')){
            await api('sessionPost',{session:to,team:child.team,bindingId:child.bindingId,target:lead,
              text:'请你自己回答，不要委派。SOLO105 简要解释分页。',requestId:'compare-plain105'})
            const after=await waitFor('DIRECT105')
            assert.equal(after.projects.length,1)
            await click('[...document.querySelectorAll("button,a,[role=button]")].find(e=>e.clientWidth&&e.innerText.trim()==="智能体与团队")')
            await click(button('用量与审计'))
            await click("document.querySelector('.at59-open')")
            const select="document.querySelector('.at59-review select')"
            await until(select+'?.options.length>1')
            await read('(()=>{const el='+select+';el.value='+JSON.stringify(to)+';el.dispatchEvent(new Event("change",{bubbles:true}))})()')
            const comp="document.querySelector('.at105-compare')"
            await until(comp+"?.clientWidth>0")
            const pricing="document.querySelector('.at110-pricing input')"
            if(estimate110){
              await until("document.querySelector('.at59-review').innerText.includes('存在未计价请求')")
              assert.equal(await read(pricing+'.checked'),false)
              await rates110()
              await click(pricing)
              await until("document.querySelector('.at59-review').innerText.includes('本次复盘及导出费用含现价补估')")
              await until(comp+"?.clientWidth>0")
            }
            await click(comp+".querySelector('summary')")
            await until(comp+"?.innerText.includes('执行完成率')")
            await snapshot('compare',comp)
            if(process.argv.includes('--review130')){
              const metrics="document.querySelector('.at130-efficiency')"
              await click(metrics+".querySelector('summary')")
              await until(metrics+"?.innerText.includes('首个有效结果')")
              const info=await read(metrics+'.innerText')
              for(const key of ['简单问答','单人调查','合格交付','人工操作','用户纠错','返工'])assert.ok(info.includes(key),key+' missing from efficiency report')
              await snapshot('efficiency130',metrics)
              if(process.argv.includes('--baseline134')){
                const baseline=metrics+".querySelector('details')"
                await until(baseline+"?.innerText.includes('同类任务基线')")
                await click(baseline+".querySelector('summary')")
                await until(baseline+"?.innerText.includes('同文重复委派')")
                const table=baseline+".querySelector('[aria-label=同类任务按实际参与成员对比]')"
                await until(table+"?.clientWidth>0")
                assert.equal(await read(table+".querySelectorAll('tbody tr').length"),8)
                assert.ok(await read(table+".innerText.includes('关联补充与追问')"))
                assert.ok(await read(baseline+".innerText.includes('可比样本不足')"))
                assert.ok(!await read(baseline+".innerText.includes('可比路径中最高')"))
                await snapshot('baseline134',baseline)
              }
              await click(metrics+".querySelector('summary')")
            }
            if(process.argv.includes('--review115')){
              const insights="document.querySelector('.at115-insights')"
              await click(insights+".querySelector('summary')")
              await until(insights+"?.innerText.includes('人工操作 0 次')")
              assert.match(await read(insights+'.innerText'),/首次结果/)
              if(process.argv.includes('--review120')){
                const stats=await read(insights+'.innerText')
                if(process.argv.includes('--review127'))assert.match(stats,/建议直接回答 → 实际直接回答/)
                for(const k of ['首次交付合格率','人工催办率','误派','原账单未计价率'])assert.ok(stats.includes(k),k)
              }
              await snapshot('review115',insights)
            }
            await click("document.querySelector('.at59-preview')")
            const report=JSON.parse(await read("document.querySelector('.at59-json').textContent"))
            if(process.argv.includes('--review115')){
              assert.equal(report.segments.filter(s=>s.release&&s.actionSamples).length,2)
              assert.ok(!JSON.stringify(report).includes('SOLO105'))
              if(process.argv.includes('--review120')){
                assert.equal(report.segments.filter(s=>s.quality?.tracked).length,2)
                if(process.argv.includes('--review127')){
                  assert.ok(report.segments.some(s=>s.quality?.routing?.pairs.some(p=>p.suggested==='answer'&&p.actual==='answer')))
                  console.log('127 suggestion and actual route verified in UI and anonymous report')
                }
                console.log('Member business evidence and quality samples verified in Chrome')
              }
              console.log('Versioned comparison and anonymized coverage of both task routes OK')
            }
            if(process.argv.includes('--review130')){
              const modes=report.efficiency.groups.map(g=>g.mode)
              assert.ok(modes.includes('answer')&&modes.includes('investigate'))
              assert.equal(report.efficiency.tracked,2)
              if(process.argv.includes('--baseline134')){
                const {minimum,groups}=report.efficiency.baseline
                assert.equal(minimum,3)
                assert.ok(groups.length)
                assert.ok(groups.every(g=>g.paths.every(p=>!p.highest.length)))
              }
              console.log('130 efficiency: observed answer and single investigator, original requests only')
            }
            assert.equal(report.comparison.team.done,1)
            assert.equal(report.comparison.single.done,1)
            for(const item of Object.values(report.comparison)){
              assert.ok(item.averageTokens>0&&item.averageFee>0)
            }
            assert.doesNotMatch(JSON.stringify(report),/SOLO105|DIRECT105|ASK41|WORK41|PRIVATE-LOOKUP|订单导出/)
            if(estimate110){
              assert.equal(report.pricing,'fillMissingAtCurrentRates')
              assert.equal(report.groups.reduce((n,g)=>n+g.estimated,0),2)
              await click(pricing)
              await until(comp+"?.clientWidth>0")
              await click("document.querySelector('.at59-preview')")
              const raw=JSON.parse(await read("document.querySelector('.at59-json').textContent"))
              assert.equal(raw.pricing,'recorded')
              for(const item of Object.values(raw.comparison))assert.equal(item.averageFee,null)
              console.log('Historical estimates are opt-in and original bills remain untouched')
            }
            console.log('Team cost comparison and anonymous preview OK')
          }
          return
        }
        assert.equal(await read(merged+"[0].querySelectorAll('.at78-stage').length"),4)
        assert.equal(await read(member+".getAttribute('aria-expanded')"),'false')
        await until(merged+"[0]?.innerText.includes('ACK41-A')")
        if(process.argv.includes('--type145')){
          finishFirst41()
          await waitFor('SUMMARY41-A')
          await until(merged+"[0]?.querySelector('.at58-result .at9-answer')!=null")
          const {checkTypography}=await import('./typography145.mjs')
          return checkTypography({read,click,send,until,turns:merged})
        }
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
        assert.equal(await read("getComputedStyle("+merged+"[0].querySelector('.at18-order')).fontSize"),'14px')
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
      await until(inbox80+".querySelectorAll('.at80-item .at81-delivery').length===2")
      assert.equal(await read(inbox80+".querySelector('.at80-item .at80-close')===null"),true)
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
      assert.equal(await read(inbox80+".querySelectorAll('.at80-item .at81-delivery').length"),2)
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
      // A pending approval also previews its Markdown in the conversation.
      // Close the preview before counting copies of the actual host replies.
      const preview145="document.querySelector('.at144-review-text .at38-markdown')"
      for(let i=0;i<2&&await read(preview145+'!=null');i++){
        const summary=await read(preview145+'.innerText')
        assert.match(summary,/SUMMARY41-[AB]/)
        await click("document.querySelector('.at143-approval .at143-later')")
        await until(preview145+'?.innerText!=='+JSON.stringify(summary))
      }
      assert.ok(await read(preview145+'==null'))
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
        // Goals appear in compact member rows. The full order stays folded.
        assert.doesNotMatch(await read(block+'.innerText'),/SUMMARY41|收到委派/)
        assert.ok(await read("(()=>{const e="+block+".cloneNode(true);e.querySelectorAll('.at78-task').forEach(t=>t.remove());return !e.textContent.includes('WORK41')})()"))
        assert.equal(await read(block+".querySelectorAll('.at78-person .at78-task').length"),1)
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
        assert.equal(await read(trail+".innerText.split('WORK41-"+tag+"').length"),2)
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
        await until("Array.from(document.querySelectorAll('.at62-follow')).some(el=>el.innerText.includes('已登记'))").catch(async err=>{
          console.log('Follow-up state',await read("document.body.innerText.slice(-900)"))
          throw err
        })
        await until("document.body.innerText.includes('ADDED62')")
        await until("!document.querySelector('.at79-clear')&&document.querySelector('.at79-prompt')?.innerText==='补充要求'")
        console.log('Session-local targeting, independent question, draft preservation and native submit OK')
      }finally{finishLookup62()}
      await until("document.body.innerText.includes('DONE62')")
      await until("Array.from(document.querySelectorAll('.at62-follow')).some(el=>el.innerText.includes('修复与验证'))")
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
      if(!await read("!!document.querySelector('.at88-quick')"))await click("document.querySelector('button[aria-label=团队面板]')")
      await panelView('calls')
      await until("!!document.querySelector('.at19-tree')")
      assert.equal(await read("document.querySelector('.at9-side [aria-label=多步计划]')===null"),true)
      const direct63=await api('sessionPost',{session:branch.sessionId,bindingId:branch.bindingId,team:branch.team,
        target:a,text:'浏览器联调 63 · 排查分页问题',requestId:'chain63'})
      const trace63="[...document.querySelectorAll('.at19-chain')].find(c=>c.innerText.includes('浏览器联调 63'))"
      const cmd63=name=>['确认后续 2 步','调整分工','保存草案'].includes(name)?button(name):
        "[...("+trace63+"?.querySelectorAll('button')||[])].find(b=>b.clientWidth&&b.innerText.trim()==="+JSON.stringify(name)+")"
      const memberNode=trace63+"?.querySelector('[data-diagram=dispatch] [data-call-run]')"
      const memberDetail=trace63+"?.querySelector('[data-diagram=dispatch] .at65-detail')"
      const expand63=async()=>{
        const history="document.querySelector('.at19-history')"
        // This branch inherits three questions. The extra follow-up has
        // its own row, while both repair runs belong to the same chain.
        await until(history+"?.querySelector('.at9-count')?.textContent==='6'")
        if(await read(history+".getAttribute('aria-expanded')==='false'"))await click(history)
        const root=trace63+"?.querySelector('.at19-root')"
        await until(root+"!=null")
        const snapshot=await api('sessionInfo',{session:branch.sessionId})
        assert.equal(snapshot.callChains.length,2)
        const runs=snapshot.callChains.flatMap(chain=>chain.nodes.map(node=>node.run))
        assert.equal(runs.length,3)
        assert.deepEqual(new Set(runs),new Set([...updated.projects.map(p=>p.run),direct63.run]))
        if(await read(root+".getAttribute('aria-expanded')==='false'"))await click(root)
      }
      await expand63()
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
      await until(memberDetail+"?.querySelector('.at55-toggle')?.getAttribute('aria-expanded')==='true'")
      await until(memberDetail+"?.querySelector('.at55-log .at9-subtle')?.innerText.includes('收到交付')")
      await click(memberNode)
      await until("!"+memberDetail)
      await click(trace63+".querySelector('[data-diagram=dispatch] .at50-open')")
      await until(trace63+".querySelector('dialog[open]')!=null")
      await click(memberNode)
      await until(memberDetail+"?.closest('dialog[open]')!=null")
      assert.equal(await read(memberDetail+".querySelector('.at37-actions').innerText"),'管理分工')
      await click(memberDetail+".querySelector('.at37-actions')")
      const manage63="document.querySelector('.at-native-dock .at143-approval[aria-label=处理分工]')"
      await until(manage63+"?.clientWidth>0&&!"+trace63+".querySelector('dialog[open]')")
      assert.ok(await read("!"+trace63+".querySelector('.at19-info')"))
      assert.equal(await read("document.querySelectorAll('.at143-approval:not([hidden])').length"),1)
      await click(manage63+".querySelector('.at143-later')")
      await until("!"+manage63)
      await click(memberNode)
      await until("!"+memberDetail)
      console.log('Single dispatch node, compact details, scoped worker log and explicit management OK')
      assert.ok(await read("!"+cmd63('＋ 安排后续')))
      await (await import('./check-progress97.mjs')).openPlan144({click,until})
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
      // The history row only displays the final state. Check both steps
      // against the actual workflow rather than inferring them from a label.
      await until(trace63+"?.querySelector('.at19-status.done')?.innerText==='已完成'")
      const after63=await api('sessionInfo',{session:branch.sessionId})
      assert.equal(after63.projects.length,5)
      assert.equal(after63.workflows[0].state,'done')
      assert.deepEqual(after63.workflows[0].tasks.map(t=>t.status),['done','done'])
      assert.equal(after63.callChains.find(c=>c.key===after63.workflows[0].anchor).nodes.length,3)
      const planRoot63=trace63+".querySelector('.at19-root')"
      if(await read(planRoot63+".getAttribute('aria-expanded')==='false'"))await click(planRoot63)
      await until(trace63+"?.querySelectorAll('[data-diagram]').length===1")
      assert.equal(await read(trace63+".querySelectorAll('[data-diagram]').length"),1)
      await click(cmd63('查看原始委派'))
      assert.equal(await read(trace63+".querySelectorAll('[data-call-run]').length"),1)
      assert.equal(await read(trace63+".querySelectorAll('[data-diagram]').length"),1)
      await click(cmd63('返回分步计划'))
      assert.ok(await read(trace63+".scrollWidth<="+trace63+".clientWidth+1"))
      await until("document.querySelector('.at62-notice')?.innerText.includes('计划已完成')")
      console.log('Linked delivery, both subsequent steps done, original run and history status OK')
      if(process.argv.includes('--delegates145'))return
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
      await panelView('tools')
      await click("document.querySelector('.at90-open')")
      const center="document.querySelector('dialog.at90-center[open]')"
      const rule=key=>center+"?.querySelector('[data-setting="+key+"]')"
      await until(rule('confirmStart')+'?.disabled===false')
      await click(rule('confirmStart'))
      await until(rule('confirmStart')+'?.checked===true')
      for(const expected of [false,true]){
        await click(rule('autoPlan'))
        await until(rule('autoPlan')+'?.checked==='+expected)
        assert.ok(await read(rule('confirmStart')+'?.checked'))
      }
      await click(center+".querySelector('.at90-save')")
      await until(center+".innerText.includes('已保存')")
      await click(center+".querySelector('[aria-label=关闭配置中心]')")
      await panelView('calls')
      console.log('Independent drafting and approval rules OK')
      await click("document.querySelector('.at19-tree .at26-fold')")
      await issue('PLAN63 先定位再验证','leader63')
      const plan63="[...document.querySelectorAll('.at62-notice button')].find(e=>e.clientWidth&&e.innerText==='查看计划'&&e.closest('.at62-notice').innerText.includes('核对页面跳转'))"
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
      const revealPlan=async label=>{
        const root="[...document.querySelectorAll('.at19-root')].find(r=>r.innerText.includes("+JSON.stringify(label)+"))"
        await until(root+"!=null")
        if(await read(root+".getAttribute('aria-expanded')==='false'"))await click(root)
        await until(root+".getAttribute('aria-expanded')==='true'")
      }
      await revealPlan('核对两个入口')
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
      await revealPlan('订单导出 · 排查与回归')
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
        const bothActive=joint+"?.querySelectorAll('[data-diagram=step] button:is([data-workflow-pick=B],[data-workflow-pick=B__2]):is([data-tone=running],[data-tone=wait])').length===2"
        const verifyConcurrent=async()=>{
          await until(bothActive)
          const active=(await api('sessionInfo',{session:branch.sessionId})).workflows.find(w=>w.id===coop.id)
          assert.deepEqual(active.tasks.filter(t=>t.status==='running').map(t=>t.id).sort(),['B','B__2'])
          assert.ok(!active.tasks.find(t=>t.id==='C').run)
        }
        await verifyConcurrent()
        const runningNode=inside('[data-diagram=step] [data-workflow-pick=B__2]')
        await click(runningNode+".parentElement.querySelector('.at75-more')")
        await click(menuChoice('追加指令'))
        const form75=joint+".closest('.at19-chain').querySelector('.at19-info .at26-controls')"
        await until(form75+"?.querySelector('textarea[aria-label=补充要求]')!=null")
        assert.ok(await read(form75+".querySelector('.at26-apply').disabled"))
        await click("[..."+form75+".querySelectorAll('button')].find(e=>e.innerText==='取消')")
        await click(joint+".closest('.at19-chain').querySelector('[aria-label=关闭分工操作]')")
        await verifyConcurrent()
        await click(inside('[data-flow-plan]'))
        assert.equal(await read(joint+".querySelectorAll('[data-diagram=plan] [data-current=true]').length"),1)
        await click(inside('[data-diagram=plan] .at50-open'))
        await until("document.querySelector('dialog.at50-dialog [data-workflow-pick=C][data-tone=wait]')!=null")
        // A model waiting on the fixture is still assigned, but its edge
        // must not animate like an actively executing tool.
        const bState=await read("document.querySelector('dialog.at50-dialog [data-workflow-pick=B]').dataset.tone")
        assert.ok(['wait','running'].includes(bState))
        assert.equal(await read("document.querySelectorAll('dialog.at50-dialog .at50-stream').length"),bState==='running'?1:0)
        await wait(300)
        await photo('running65')
        await click("document.querySelector('dialog.at50-dialog [aria-label=关闭调用链]')")
      }finally{finishParallel65()}
      // Finishing a plan moves it from active tasks to history. Reopen
      // the total diagram if the move remounted the last round.
      const completedDiagram=async count=>{
        let state
        for(let i=0;i<80;i++){
          state=(await api('sessionInfo',{session:branch.sessionId})).workflows.find(w=>w.id===coop.id)
          if(state?.state==='done'&&state.tasks.length===count)break
          await wait(125)
        }
        assert.equal(state?.state,'done')
        assert.equal(state.tasks.length,count)
        const archivedRoot="[...document.querySelectorAll('.at19-history-list .at19-root')].find(b=>b.innerText.includes('订单导出 · 排查与回归'))"
        await until(archivedRoot+'!=null')
        if(await read(archivedRoot+".getAttribute('aria-expanded')==='false'"))await click(archivedRoot)
        await until(joint+'?.clientHeight>0')
        if(await read(inside('[data-flow-plan]')+'!=null'))await clickReceipt(inside('[data-flow-plan]'))
        await until(joint+"?.querySelectorAll('[data-diagram=plan] button[data-tone=done]').length===3")
      }
      await completedDiagram(4)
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
      await completedDiagram(7)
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
      await until("document.querySelector('.at-form')?.innerText.includes('配置中心')")
      assert.doesNotMatch(await read("document.querySelector('.at-form').innerText"),/计划委派方式|自动多步计划/)
      await click(button('取消'))
      console.log('Plan rules are only edited in the configuration center OK')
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
      const anonymous="[...document.querySelectorAll('.at59-review label')].find(e=>e.innerText.includes('附带匿名逐项数据'))?.querySelector('input[type=checkbox]')"
      await click(anonymous)
      await until(anonymous+'?.checked')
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
      await panelView('tools')
      await panelView('files')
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
      assert.ok(notes.every(v=>v.provided===true&&v.read===false&&v.reason))
      assert.ok(refs.optimization.duplicates>=1&&refs.optimization.savedChars>0)
      await panelView('calls')
      const chain="[...document.querySelectorAll('.at19-chain')].find(c=>c.innerText.includes('SEARCH-BUNDLE'))"
      if(!await read('!!'+chain)){
        await until("document.querySelector('.at19-history .at9-count')?.textContent==='1'")
        await click("document.querySelector('.at19-history')")
      }
      await until(chain+"?.querySelector('.at19-root')?.clientWidth>0")
      if(await read(chain+"?.querySelector('.at19-root')?.getAttribute('aria-expanded')==='false'"))
        await click(chain+".querySelector('.at19-root')")
      const note=chain+"?.querySelector('.at65-detail .at72-references')"
      if(!await read('!!'+note))await click(chain+".querySelector('[data-call-run]')")
      await until(note+"?.querySelector('.at85-stats')!=null")
      await click(note+".querySelector('summary')")
      await until(note+"?.querySelector('.at85-stats')?.offsetHeight>0")
      assert.ok(await read(note+".innerText.includes('库存预警规范')"))
      const counts=await read(note+".querySelector('summary').innerText")
      assert.match(counts,/已提供 [1-9]/)
      assert.match(counts,/已读 0/)
      assert.match(counts,/已引用 0/)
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
    await panelView('tools')
    assert.ok(!await read("document.querySelector('.at9-side').innerText.includes('测试与验收')"))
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
  })
}
