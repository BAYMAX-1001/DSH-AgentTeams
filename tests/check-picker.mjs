import {withChrome} from '../plugin/browser-chrome.js'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {cp} from 'node:fs/promises'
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
    await until(button('团队 · '+first)+'!=null')
    await click(button('团队 · '+first))
    await wait(380)
    const options="[...document.querySelectorAll('[role=menuitem],[role=option],[role=menuitemradio],button')].filter(e=>e.clientWidth&&e.closest('[role=menu],[role=listbox],[role=dialog]'))"
    const option=text=>options+".find(e=>e.innerText.split('\\n')[0]==="+JSON.stringify(text)+")"
    const paired=name=>ws+"?.innerText==="+JSON.stringify(name)+"&&"+button('团队 · '+name)+"!=null"
    await click(option('团队 · '+second))
    await until(paired(second))
    console.log('Preset → workspace OK',second)
    await click(ws)
    await click(option(first))
    await until(paired(first))
    await wait(800)
    assert.ok(await read(paired(first)))
    console.log('Workspace → preset OK',first)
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
