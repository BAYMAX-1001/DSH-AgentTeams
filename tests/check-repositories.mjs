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
  await click("[...document.querySelectorAll('button')].find(e=>e.innerText.includes('浏览器验收'))")
  await until("document.body.innerText.includes('识别到 2 份源码')")
  await until("document.querySelector('.at53-location select')?.selectedOptions[0].innerText.includes('本地 仓库A')")
  await set('select','')
  await click(button('保存绑定'))
  await until(has('当前生效 · 工作区 Git'))
  await until("document.body.innerText.includes('请先展开「代码仓库」拉取源码')")
  assert.equal(await read("document.body.innerText.includes('AI 生成测试用例')"),false)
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
