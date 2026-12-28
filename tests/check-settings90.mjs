import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

export async function checkSettings({api,send,click,read,until,session,child,from}){
  const shot=async name=>{
    if(process.argv.includes('--screenshots')){
      await wait(230)
      await writeFile('.sandbox/'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    }
  }
  const current=async id=>api('sessionInfo',{session:id})
  const query=s=>"document.querySelector("+JSON.stringify(s)+")"
  const action=key=>query('.at9-side [data-action="'+key+'"]')
  await until(action('tools')+'?.clientWidth>0')
  await shot('daily88')
  await click(action('tools'))
  await until(query('.at90-open')+'?.clientHeight>0')
  assert.ok(await read(action('browser')+'===null&&'+query('.at73-checks')+'===null'))
  await shot('tools88')
  await click(action('files'))
  await until(query('.at46-center')+'?.clientWidth>0')
  await click(action('calls'))
  await until(query('.at19-tree')+'?.clientHeight>0')
  console.log('Tools, independent browser plugin boundary, delivery and progress tabs OK')
  await click(query('.at9-side .at88-quick [data-action=tools]'))
  await click(query('.at90-open'))
  const dialog=query('dialog.at90-center[open]')
  await until(dialog+'?.clientWidth>0')
  const inside=s=>dialog+'.querySelector('+JSON.stringify(s)+')'
  const scope=value=>inside('[data-scope="'+value+'"]')
  const pick=value=>inside('[data-preset="'+value+'"]')
  const save=inside('.at90-save')
  const info=()=>api('teamSettings',{session,team:child.team,bindingId:child.bindingId,workspaceId:child.workspaceId,op:'status'})
  async function apply(layer,preset){
    await click(scope(layer))
    await click(preset==='inherit'?pick(preset):inside('[data-setting='+(preset==='simple'?'autoPlan':'confirmStart')+']'))
    await until(save+'?.disabled===false')
    await click(save)
    for(let i=0;i<50;i++){
      if((await info())[layer]===preset)return
      await wait(125)
    }
    assert.fail('Preset did not persist '+layer+' '+preset)
  }
  await apply('workspace','confirm')
  assert.equal((await current(from)).dispatchPolicy.mode,'confirm')
  await apply('session','simple')
  assert.equal((await current(session)).dispatchPolicy.autoPlan,false)
  assert.equal((await current(from)).dispatchPolicy.autoPlan,true)
  await wait(250)
  await until(dialog+".innerText.includes('本会话')")
  assert.equal(await read(dialog+'.scrollWidth<='+dialog+'.clientWidth+1'),true)
  await shot('settings90')
  await apply('session','inherit')
  assert.equal((await info()).source,'workspace')
  assert.equal((await current(session)).dispatchPolicy.mode,'confirm')
  await apply('workspace','inherit')
  assert.equal((await info()).source,'team')
  assert.equal((await current(session)).dispatchPolicy.mode,'direct')
  console.log('Configuration center: workspace default, local override, both inheritance resets and actual routing OK')
}
