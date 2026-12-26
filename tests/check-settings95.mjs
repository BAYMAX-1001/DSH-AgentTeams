import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

export async function checkSettings95({api,send,click,read,until,session,child,from}){
  const info=()=>api('teamSettings',{session,team:child.team,bindingId:child.bindingId,workspaceId:child.workspaceId,op:'status'})
  const dialog="document.querySelector('dialog.at90-center[open]')"
  const inside=s=>dialog+'.querySelector('+JSON.stringify(s)+')'
  const scope=s=>inside('[data-scope="'+s+'"]')
  const field=s=>inside('[data-setting="'+s+'"]')
  const shot=async id=>{
    if(!process.argv.includes('--screenshots'))return
    await wait(230)
    await writeFile('.sandbox/settings95-'+id+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  async function save(grant=false){
    const save=inside('.at90-save')
    await until(save+'?.disabled===false')
    const before=await info()
    await click(save)
    if(grant){
      await until(inside('.at95-grant')+'?.disabled===false')
      assert.deepEqual(await info(),before)
      await shot('confirm')
      await click(inside('.at95-grant'))
    }
    await until(save+"?.disabled===true&&"+dialog+".innerText.includes('已保存')")
    return info()
  }
  await click("document.querySelector('.at9-side .at88-quick [data-action=tools]')")
  await click("document.querySelector('.at90-open')")
  await until(dialog+'?.clientWidth>0')
  const before=await info()
  const alternate=before.answer==='deep'?'fast':'deep'
  await shot('session')
  await click(inside('[data-answer="'+alternate+'"]'))
  await click(scope('workspace'))
  await until(inside('.at95-back')+'!=null')
  await click(inside('.at95-back'))
  assert.equal((await info()).answer,before.answer)
  await click(inside('[data-preset="simple"]'))
  const local=await save()
  assert.equal(local.answer,alternate)
  assert.equal(local.session,'simple')
  assert.equal((await api('sessionInfo',{session})).answerMode.mode,alternate)
  assert.equal((await api('sessionInfo',{session:from})).dispatchPolicy.autoPlan,true)

  await click(scope('workspace'))
  await click(field('lean'))
  await click(field('qa.allowEdit'))
  const shared=await save(!before.qa.allowEdit)
  assert.equal(shared.lean,!before.lean)
  assert.equal(shared.qa.allowEdit,!before.qa.allowEdit)
  assert.equal((await api('sessionInfo',{session:from})).leanContext,shared.lean)
  await click(field('qa.allowEdit'))
  await click(field('qa.reviewCases'))
  await shot('workspace')
  const reviewed=await save(before.qa.allowEdit||before.qa.reviewCases)
  assert.equal(reviewed.qa.reviewCases,!before.qa.reviewCases)
  assert.equal(reviewed.qa.allowEdit,before.qa.allowEdit)

  if(!before.tester)await click(inside('.at95-test'))
  else await click(scope('team'))
  await click(field('approval'))
  await click(field('review'))
  await shot('team')
  const group=await save(!before.tester||before.approval||!before.review)
  assert.ok(group.tester)
  assert.equal(group.approval,!before.approval)
  assert.equal(group.review,!before.review)
  const updated=(await api('list')).profiles.find(a=>a.id===child.team)
  assert.equal(updated.approval,group.approval)
  assert.equal(updated.reviewEnabled,group.review)
  assert.ok(await read(dialog+'.open'))
  await click(scope('workspace'))
  try{
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:700,deviceScaleFactor:1,mobile:false})
    await wait(400)
    await until(dialog+'?.clientWidth>0')
    assert.ok(await read('[...'+dialog+'.querySelectorAll(".at90-body,.at90-tabs,.at90-foot")].every(e=>e.clientWidth&&e.scrollWidth<=e.clientWidth+1)'))
    await shot('narrow')
  }finally{await send('Emulation.clearDeviceMetricsOverride')}
  console.log('Settings center in-place edits, preview, explicit grants, real profile and workspace scopes, narrow layout OK')
}
