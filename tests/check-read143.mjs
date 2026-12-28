import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {finishFirst41} from './mock.mjs'

export async function checkRead143({api,save,send,click,read,until,from,to,child,lead,a}){
  const profiles=(await api('list')).profiles
  await save({...profiles.find(p=>p.id===a),name:'报告作者'})
  await save({...profiles.find(p=>p.id===lead),allowDelegate:true,policy:'inherit'})
  const query=selector=>'document.querySelector('+JSON.stringify(selector)+')'
  const shot=async name=>{
    if(process.argv.includes('--screenshots'))await writeFile('.sandbox/read143-'+name+'.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const open=async id=>{
    await click(query('[data-row-key="session:'+id+'"]'))
    await until(query('[data-conversation-session]')+'?.dataset.conversationSession==='+JSON.stringify(id))
  }
  const state=async()=>{
    const data=await api('sessionInfo',{session:to})
    const question=data.group.find(m=>m.mine&&m.key.startsWith('u:')&&m.text?.includes('ASK41-A'))
    const anchor=question?.key,answer=data.group.find(m=>m.replyTo===anchor&&m.text==='SUMMARY41-A')
    return {anchor,reply:answer?.key,delivery:question?.delivery80,mark:data.inboxArchive?.[anchor]}
  }
  const poll=async condition=>{
    let value
    for(let i=0;i<70;i++){
      value=await state()
      if(condition(value))return value
      await wait(150)
    }
    await shot('timeout')
    console.log('Read tracking',await read(`[document.hasFocus(),document.visibilityState,...Array.from(document.querySelectorAll('[data-chat-flow-kind]'),el=>[el.dataset.chatFlowKind,el.dataset.chatTurn,el.innerText.slice(0,40),el.getBoundingClientRect().bottom])]`))
    assert.fail('Unexpected read state '+JSON.stringify(value))
  }
  await open(from)
  finishFirst41()
  await api('sessionPost',{session:to,team:child.team,bindingId:child.bindingId,target:lead,
    text:'请让报告作者回答 ASK41-A，下次例会是星期几？',requestId:'read143-question'})
  const initial=await poll(v=>v.reply&&v.mark?.readReply===v.reply)
  const {anchor,reply,delivery}=initial
  assert.equal(delivery.closed,false)
  assert.equal(delivery.state,'review')
  assert.equal(initial.mark.archived,false)
  await wait(2400)
  assert.deepEqual(await state(),initial)
  await shot('background')
  console.log('Background reply stayed pending',anchor)

  await open(to)
  await send('Page.bringToFront')
  await until('document.hasFocus()&&document.visibilityState==="visible"')
  const answer=query('.at18-native[data-group-message="'+reply+'"]')+"?.closest('[data-chat-flow-kind=turn-tail]')?.previousElementSibling"
  const showAnswer=async()=>{
    await until(answer+"?.innerText.includes('SUMMARY41-A')")
    await read(answer+".scrollIntoView({block:'center',behavior:'instant'})")
    await until(answer+"?.clientWidth>0")
  }
  await showAnswer()
  await shot('visible')
  const archived=await poll(v=>v.mark?.archived)
  assert.equal(archived.mark.revision,initial.mark.revision+1)
  assert.deepEqual(archived.delivery,delivery)
  const inbox=query('.at60-today .at80-inbox')
  if(!await read(inbox+'?.clientWidth'))await click(query('button[aria-label=团队面板]'))
  const group=query('.at80-inbox [data-at81-list=archived]')
  await until(group+'?.clientWidth>0')
  if(!await read(group+'.open'))await click(group+".querySelector('summary')")
  const row=section=>query('.at80-inbox [data-at81-list='+section+'] [data-at81-anchor="'+anchor+'"]')
  const restore=row('archived')+"?.querySelector('.at97-archive')"
  await until(restore+"?.innerText==='恢复'")
  assert.equal(await read(row('pending')+'==null'),true)
  const transcript=query('[data-conversation-content]')
  await until("!"+transcript+".innerText.includes('待你验收')")
  assert.equal(await read(transcript+".innerText.includes('确认并归档')"),false)
  await shot('archived')
  await click(restore)
  await until(row('pending')+'?.clientWidth>0')
  const restored=await poll(v=>v.mark?.restored)
  assert.equal(restored.mark.archived,false)
  assert.equal(restored.mark.revision,archived.mark.revision+1)
  assert.deepEqual(restored.delivery,delivery)
  await send('Page.reload',{ignoreCache:true})
  await showAnswer()
  await wait(2700)
  assert.deepEqual(await state(),restored)
  await shot('restored')
  console.log('Reading the final answer archived only its inbox reminder. Restore survived a reload without acceptance or repeated archival.')
}
