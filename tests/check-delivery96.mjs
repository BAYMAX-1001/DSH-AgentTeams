import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

// Disposable DSH profile only. The fixture defaults to text-only lab/coder.
// lab/vision is a real second DSH route and lab/denied simulates an HTTP 401.
export async function checkDelivery96({api,send,click,read,until,session,edit58,button}){
  const query=s=>'document.querySelector('+JSON.stringify(s)+')'
  const shot=async tag=>{
    if(!process.argv.includes('--screenshots'))return
    await wait(250)
    await writeFile('.sandbox/delivery96-'+tag+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const team=await api('sessionInfo',{session})
  const scope={session,team:team.team,bindingId:team.bindingId,leader:team.leader}
  const status=()=>api('groupModelCheck',{...scope,op:'status'})
  const base=await status()
  assert.equal(base.model,'coder')
  assert.equal(base.image,false)
  const press=async()=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  }
  const repeat=async check=>{
    for(let i=0;i<75;i++){
      const result=await api('sessionInfo',{session})
      if(check(result))return result
      await wait(150)
    }
    throw Error('No expected server outcome. UI '+await read(query('.at96-delivery')+'?.innerText'))
  }
  const paste=async()=>{
    await click(edit58)
    await read(`(()=>{
      const data=new DataTransfer(),canvas=document.createElement('canvas')
      canvas.width=5;canvas.height=3
      data.items.add(new File([Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0))],'guard.png',{type:'image/png'}))
      return document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))
    })()`)
    await until(query('.ati-draft img')+'!=null')
  }
  await paste()
  await wait(900)
  await click(edit58)
  await press()
  await wait(600)
  const problem=query('.at96-problem')
  await until(problem+"?.innerText.includes('不支持图片')")
  assert.ok(await read(edit58+".innerText.includes('切换后仍保留')&&!!document.querySelector('.ati-draft img')"))
  assert.equal((await api('sessionInfo',{session})).group.filter(m=>m.key.startsWith('u:')).length,0)
  await shot('guard')
  console.log('Preflight rejected unsupported image, kept original text + attachment, no committed request')
  const panel=query('button[aria-label=团队面板]')
  await click(panel)
  const select=query('dialog.at90-center .at95-model select')
  await click(query('.at9-side .at88-quick [data-action=tools]'))
  await click(query('.at90-open'))
  await until(select+'?.options.length>=3')
  await read('(()=>{const e='+select+';e.value=JSON.stringify(["lab","vision"]);e.dispatchEvent(new Event("change",{bubbles:true}))})()')
  await until(select+'?.disabled===false&&'+select+'.value.includes("vision")')
  assert.equal((await status()).model,'vision')
  await shot('override')
  await click(query('button[aria-label=关闭配置中心]'))
  await until('!'+query('dialog.at90-center[open]'))
  await until(query('button[aria-label^=选择模型]')+"?.innerText.includes('Vision Test')")
  await click(button('重新检查并发送'))
  await wait(650)
  const answer=await repeat(r=>r.group.some(m=>m.text?.includes('vision image received')))
  assert.equal(answer.group.filter(m=>m.key.startsWith('u:')).length,1)
  assert.equal(answer.leader,scope.leader)
  assert.equal((await api('list')).profiles.find(p=>p.id===team.leader).model,'coder')
  await until("document.body.innerText.includes('vision image received')")
  await shot('sent')
  console.log('Switched from lab/coder to lab/vision in center, one real DSH image reply, same leader profile')
  await send('Page.reload',{ignoreCache:true})
  await until(edit58+'?.clientWidth>0&&!!document.querySelector(".at18-native")')
  await until("document.querySelector('[data-conversation-session]').dataset.conversationSession==="+JSON.stringify(session))
  await wait(500)
  assert.equal((await status()).model,'vision')
  const menu=async label=>{
    const trigger=query('button[aria-label^=选择模型]')
    await click(trigger)
    const pane="[...document.querySelectorAll('button[role=menuitem]')].find(e=>e.clientWidth&&e.innerText.includes('模型'))"
    await until(pane+'?.clientWidth>0')
    await click(pane)
    const row="[...document.querySelectorAll('[role=menuitemradio]')].find(e=>e.clientWidth&&e.innerText.includes("+JSON.stringify(label)+"))"
    await until(row+'?.clientWidth>0')
    await click(row)
    await until(trigger+'.innerText.includes('+JSON.stringify(label)+')')
  }
  const submit=query('button[aria-label=发送消息]:not([disabled])')
  await menu('Code Test')
  await menu('Vision Test')
  assert.equal((await status()).model,'vision')
  for(const label of ['NATIVE96-1','NATIVE96-2']){
    await click(edit58)
    await send('Input.insertText',{text:label})
    await until(submit+'?.clientWidth>0')
    await click(submit)
    // DSH replays the earlier image in the model context on text-only follow-ups.
    const total=label.endsWith('1')?2:3
    const result=await repeat(r=>r.group.filter(m=>m.key.startsWith('a:')&&/^vision (image|text) received/.test(m.text)).length===total)
    assert.equal(result.group.filter(m=>m.key.startsWith('u:')).length,total)
    assert.equal((await status()).model,'vision')
    assert.equal(result.group.filter(m=>m.key.startsWith('u:')&&m.text?.includes(label)).length,1)
  }
  await shot('native')
  console.log('Two native picker submissions reached the selected model, each exactly once')
  const choose=async(model,target)=>api('groupModelCheck',{...scope,op:'select',provider:'lab',model,target})
  await choose('vision',{provider:'lab',model:'denied'})
  await click(edit58)
  await send('Input.insertText',{text:'失败后核对原会话 DENIED96'})
  await until(edit58+".innerText.includes('DENIED96')")
  await until(submit+'?.clientWidth>0')
  await click(submit)
  await wait(900)
  const failed=await repeat(r=>r.mainDelivery?.items?.some(m=>m.admitted&&m.reason==='error'))
  assert.equal(failed.mainDelivery.items[0].admitted,true)
  await until(query('.at96-history')+'?.clientWidth>0')
  assert.equal(await read(query('.at96-restore')+'!=null'),false)
  await shot('failed')
  await click(query('.at96-item button'))
  await until('!'+query('.at96-history'))
  const restored=await choose('denied','inherit')
  assert.equal(restored.model,'coder')
  await click(edit58)
  await send('Input.insertText',{text:'已切回负责人默认模型 RECOVER96'})
  await until(edit58+".innerText.includes('RECOVER96')")
  await click(submit)
  const finished=await repeat(r=>r.group.some(m=>m.key.startsWith('a:')&&m.text?.includes('coder text received')))
  assert.equal(finished.group.filter(m=>m.text?.includes('DENIED96')).length,1)
  console.log('Provider HTTP 401 stays visible, no automatic replay, dismissed, leader default works again')
}
