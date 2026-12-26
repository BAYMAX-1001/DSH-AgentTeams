import {cp,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

export async function checkRepositories({home,click,read,until,send,button,api,first}){
  const directory=resolve(home,'本地 仓库A')
  await cp(resolve('examples/browser-tasks'),directory,{recursive:true})
  const editor="document.querySelector('.at56-repo')"
  const section="document.querySelector('section[aria-label=代码仓库]')"
  const has=s=>editor+"?.innerText.includes("+JSON.stringify(s)+")"
  const set=async(tag,value)=>{
    const el=editor+'.querySelector('+JSON.stringify(tag)+')'
    await until(el+'!=null')
    await read("(()=>{const el="+el+";const input=el instanceof HTMLInputElement;Object.getOwnPropertyDescriptor(input?HTMLInputElement.prototype:HTMLSelectElement.prototype,'value').set.call(el,"+JSON.stringify(value)+");el.dispatchEvent(new Event(input?'input':'change',{bubbles:true}))})()")
  }
  await click(section+".querySelector('button')")
  await until(has('跟随工作区'))
  await click(button('工作区默认'))
  await set('input','https://example.org/dev/app.git')
  await click(button('保存绑定'))
  await until(has('当前生效 · 工作区 Git'))
  await click(button('当前会话'))
  await set('select',':add:')
  await set('input',directory)
  await click(button('保存绑定'))
  await until(has('当前生效 · 会话指定'))
  await until(has(directory))
  assert.ok(await read(has('https://example.org/dev/app.git')))
  if(process.argv.includes('--screenshots'))await writeFile('.sandbox/repository56.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  await click(section+".querySelector('button')")
  await click(section+".querySelector('button')")
  await until(has(directory))
  await click("[...document.querySelectorAll('button')].find(e=>e.innerText.includes('测试与验收'))")
  await until("document.querySelector('.at73-checks')?.innerText.includes('本地 仓库A')")
  await set('select','')
  await click(button('保存绑定'))
  await until(has('当前生效 · 工作区 Git'))
  await until("document.querySelector('.at73-checks')?.innerText.includes('请先同步代码')")
  assert.equal(await read("document.body.innerText.includes('AI 生成测试用例')"),false)
  const qa="document.querySelector('section[aria-label=测试与验收]')"
  const checks=qa+".querySelector('.at9-row button[aria-expanded]')"
  await click(checks)
  await until(qa+".querySelectorAll('.at73-check:not([hidden])').length>=9")
  await click(checks)
  await until(qa+".querySelectorAll('.at73-check[hidden]').length>0")
  const pref=label=>qa+".querySelector('.at77-prefs [aria-label="+label+"]')"
  const selectPref=async(label,value)=>{
    const input=pref(label)
    await until(input+"?.disabled===false")
    await read("(()=>{const el="+input+";Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,"+JSON.stringify(value)+");el.dispatchEvent(new Event('change',{bubbles:true}))})()")
    await until(input+"?.value==="+JSON.stringify(value)+"&&!"+input+".disabled")
  }
  await click(pref('测试失败自动委派修复'))
  await selectPref('最多自动复测','1')
  await click(qa+".querySelector('.at77-prefs details summary')")
  await until(pref('浏览器与登录态')+"?.offsetHeight>0")
  await selectPref('浏览器与登录态','paired')
  await until(qa+".innerText.includes('请连接扩展')")
  const session=await read("document.querySelector('[data-conversation-session]').dataset.conversationSession")
  const {team:teamId,bindingId}=await api('sessionInfo',{session})
  const settings=await api('acceptanceSettings',{session,team:teamId,bindingId,op:'status'})
  assert.equal(settings.autoRepair,true)
  assert.equal(settings.maxRetests,1)
  assert.equal(settings.mode,'paired')
  assert.ok(await read(qa+".scrollWidth<="+qa+".clientWidth+1"))
  for(const [i,message] of ['本页暂无验收记录','工作区知识库暂无验收记录'].entries()){
    const header=qa+".querySelectorAll('.at77-links>details>summary')["+i+"]"
    await click(header)
    await until(qa+".innerText.includes("+JSON.stringify(message)+")")
    await click(header)
  }
  await selectPref('浏览器与登录态','isolated')
  if(process.argv.includes('--screenshots')){
    await read(qa+".scrollIntoView({block:'center',behavior:'instant'})")
    await writeFile('.sandbox/acceptance-settings.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  console.log('Workspace preferences, browser readiness, report and knowledge shortcuts OK')
  // The picker starts on a team preset. The manager lists explicitly bound workspaces.
  const team=(await api('teamDirectory')).teams.find(t=>t.name===first).id
  const pair=(await api('workspacePairs')).pairs.find(p=>p.preset==='agentteams-team-'+team)
  await api('bindWorkspace',{workspaceId:pair.workspaceId,team})
  await click("document.querySelector('button[aria-label=智能体与团队]')")
  await click("[...document.querySelectorAll('button')].find(b=>b.innerText.startsWith('我的团队'))")
  await click("[...document.querySelectorAll('.at10-bound button')].find(b=>b.innerText==='代码仓库')")
  const dialog="document.querySelector('.at56-dialog[open]')"
  await until(dialog+"?.innerText.includes('https://example.org/dev/app.git')")
  await until(dialog+"?.innerText.includes('默认仓库 · 工作区 Git')")
  await click(dialog+".querySelector('header button')")
  console.log('Saved workspace Git, bound a local chat, rescanned in acceptance and restored Git inheritance')
}
