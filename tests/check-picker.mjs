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
      const point=await read("(()=>{const e="+s+";e.scrollIntoView({block:'nearest'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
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
      const profiles=(await api('list')).profiles
      await save({...profiles.find(p=>p.id===a),name:'报告作者'})
      await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
      const {finishFirst41}=await import('./mock.mjs')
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
        await post('B')
        await waitFor('SUMMARY41-B')
        await until(merged+"[1]?.innerText.includes('SUMMARY41-B')")
      }finally{finishFirst41()}
      const result=await waitFor('SUMMARY41-A')
      const turns="document.querySelectorAll('[data-at58-anchor]')"
      await until(turns+"[0]?.innerText.includes('SUMMARY41-A')")
      await until("document.body.innerText.includes('有新结果')")
      assert.equal(await read(turns+'.length'),2)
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
        assert.doesNotMatch(await read(block+'.innerText'),/ACK41|WORK41|收到委派/)
        const toggle=block+".querySelector('button[aria-expanded]')"
        await click(toggle)
        await until(block+'.innerText.includes("WORK41-'+tag+'")')
        assert.match(await read(block+'.innerText'),new RegExp('ACK41-'+tag))
        await click(toggle)
      }
      assert.equal(await read("document.body.innerText.includes('团队任务回执')"),false)
      const late="[..."+turns+"[1].querySelectorAll('button')].find(b=>b.innerText==='在新对话中分支')"
      await click(late)
      await until(sid+'!=='+JSON.stringify(to))
      const branch=await api('sessionInfo',{session:await read(sid)})
      assert.ok(branch.canPost&&branch.kind==='team'&&branch.team===child.team&&branch.workspaceId===child.workspaceId)
      assert.equal(branch.projects.length,0)
      assert.ok(branch.group.some(m=>m.text==='SUMMARY41-B')&&!branch.group.some(m=>m.text==='SUMMARY41-A'))
      console.log('Reverse completion, dispatch details, exact branch cutoff OK')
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
    await cp(resolve('examples/browser-tasks'),external,{recursive:true})
    const before=(await api('workspaceInfo')).workspaces
    assert.ok(!before.some(w=>resolve(w.path)===external))
    const d=await demo()
    try{
      const within="document.querySelector('.at-qa')"
      await until(within+"?.querySelector('input[type=url]')!=null")
      await read("(()=>{const el="+within+".querySelector('input[type=url]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(d.url)+");el.dispatchEvent(new Event('input',{bubbles:true}))})()")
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
      assert.ok(await read(button('AI 生成测试用例')+'.disabled'))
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
      await click(within+".querySelectorAll('label>input[type=checkbox]:not(.at52-source input)')[0]")
      await click(within+".querySelectorAll('label>input[type=checkbox]:not(.at52-source input)')[1]")
      await click(button('确认并保存'))
      await until(button('立即验收')+"?.disabled===false")
      await click(button('立即验收'))
      await until(within+".innerText.includes('已完成断言与清理')")
      assert.deepEqual(d.rows.map(x=>x.id),['1','2'])
      console.log('DSH user interface scan → confirm → run → report OK')
      await click(toggle)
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
