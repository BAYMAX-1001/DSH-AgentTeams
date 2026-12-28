import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {globSync,realpathSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {letProjectsFinish} from './mock.mjs'

// A real model timeout, plus a synthetic tool ledger row in this run's
// disposable fixture. No command is executed during this experiment.
export async function checkTimeout143({home,api,send,click,read,until,session,child,target}){
  assert.equal(dirname(home),realpathSync.native(tmpdir()))
  assert.match(basename(home),/^dsh-agent-teams-test-[a-zA-Z0-9]+$/)
  const scope={session,bindingId:child.bindingId,team:child.team}
  const data=()=>api('sessionInfo',{session})
  const dialog="document.querySelector('.at-native-dock > .at143-approval')"
  const chat="document.querySelector('[data-chat-flow] .at143-chat-review')"
  const pick=s=>(s.startsWith('.at143-view-')||s.startsWith('.at143-log')?chat:dialog)+'?.querySelector('+JSON.stringify(s)+')'
  try{
    const query=selector=>'document.querySelector('+JSON.stringify(selector)+')'
    const probe=query('.at10-space .at17-probe')
    await until(probe+'?.clientWidth>0')
    await click(probe)
    await until(query('.at17-test')+'?.clientWidth>0')
    const notice=await read(query('.at17-test')+".closest('.at9-approval').innerText")
    assert.match(notice,/可能产生费用/)
    assert.doesNotMatch(notice,/分钟内复用|群消息|QQ/)
    await click(probe)
    await click(query('.at88-quick [data-action=tools]'))
    const center=query('.at10-space .at90-open')
    await until(center+'?.clientWidth>0')
    assert.equal(await read(query('.at10-space .at143-default')+'===null'),true)
    await click(center)
    const team=query('dialog.at90-center[open] [data-scope=team]')
    await until(team+'?.clientWidth>0')
    await click(team)
    await until(query('dialog.at90-center[open] .at95-fields')+"?.innerText.includes('负责人默认授权')")
    await click(query('dialog.at90-center [aria-label=关闭配置中心]'))
    await until('!'+query('dialog.at90-center[open]'))
    await click(query('.at88-quick [data-action=home]'))
    console.log('Member probe copy and team default authorization through Settings Center OK')
    const {run}=await api('sessionPost',{...scope,target,text:'QUEUE-HOLD-11 核对订单导出记录',requestId:'timeout143'})
    assert.ok(run)
    const paths=globSync('**/teams.sqlite',{cwd:home,exclude:['**/node_modules/**']})
    assert.equal(paths.length,1)
    const path=join(home,paths[0])
    assert.equal(realpathSync.native(path),path)
    const db=new DatabaseSync(path)
    try{
      db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON')
      db.prepare("INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started) VALUES(?,?,'test','test','','shell','running',?)").run(run,target,Date.now())
    }finally{db.close()}
    let job
    for(let i=0;i<310;i++){
      job=(await data()).projects.find(x=>x.run===run)
      if(['blocked','failed','interrupted'].includes(job?.status))break
      await wait(160)
    }
    console.log('Held model result',job?.status,job?.receipt?.label,job?.receipt?.actions,job?.receipt?.operationOutcome)
    assert.equal(job?.receipt?.operationOutcome?.state,'unknown')
    assert.equal(job.receipt.actions.length,0)
    const anchor=job.anchor||'r:'+run
    const based=(await data()).projects.length
    await until(pick('.at143-ask')+'?.clientWidth>0')
    await until(pick('.at143-archive')+'?.clientWidth>0')
    assert.equal(await read(pick('.at26-retry,.at26-takeover,.at26-reassign')+'===null'),true)
    assert.equal(await read('getComputedStyle('+dialog+').borderTopWidth'),'2px')
    await click(pick('.at143-later'))
    const inbox="document.querySelector('[data-at81-list=pending] .at81-question')"
    const link="[..."+inbox+".querySelectorAll('button')].find(x=>x.innerText.includes('在主会话处理'))"
    await until(inbox+'?.clientWidth>0')
    await click(link)
    await until(pick('.at143-ask')+'?.clientWidth>0')
    await wait(240)
    writeFileSync('.sandbox/blocked.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click(pick('.at143-view-log'))
    await until(pick('.at143-log [role=listitem]')+'?.clientWidth>0')
    await click(pick('.at143-view-log'))
    await click(pick('.at143-ask'))
    await until(pick('textarea')+"?.value.includes('不要执行命令')")
    assert.equal(await read(pick('.at143-custom')+'===null'),true)
    const answer=pick('.at143-reply textarea')
    assert.equal(await read(answer+'.placeholder'),'请输入回答')
    if(process.argv.includes('--answer143')){
      await read(answer+'.select()')
      await send('Input.insertText',{text:'ANSWER143 这是我核实的现有结果，请仅回复收到。'})
      const paste=()=>read(`(()=>{
        const c=document.createElement('canvas'),dt=new DataTransfer()
        c.width=320;c.height=88
        c.getContext('2d').fillText('ANSWER143 screenshot',12,24)
        dt.items.add(new File([Uint8Array.from(atob(c.toDataURL().split(',')[1]),v=>v.charCodeAt(0))],'shot.png',{type:'image/png'}))
        return ${answer}.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))
      })()`)
      await paste()
      const shot=pick('.at143-thumbs img')
      await until(shot+'?.naturalWidth>0')
      await click(shot)
      await click(pick('.at143-remove'))
      await until('!'+shot)
      await paste()
      await until(shot+'?.naturalWidth>0')
      assert.equal(await read("document.querySelector('.ati-draft img')===null"),true)
      writeFileSync('.sandbox/answer.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      const {answerCalls143}=await import('./mock.mjs')
      assert.equal(answerCalls143.length,0)
      await click(pick('.at143-send'))
      for(let i=0;i<80&&!answerCalls143.length;i++)await wait(150)
      if(!answerCalls143.length)writeFileSync('.sandbox/answer-after.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
      assert.deepEqual(answerCalls143,[true])
      assert.equal((await data()).projects.find(x=>x.run===run).status,job.status)
      console.log('Answer sent once with pasted image through the main composer OK')
      return
    }
    await click(pick('.at143-archive'))
    await until(pick('.at143-resolve')+'?.clientWidth>0')
    assert.equal((await data()).inboxArchive[anchor].archived,false)
    await click(pick('.at143-resolve'))
    await until('!'+dialog)
    const current=await data()
    assert.ok(current.inboxArchive[anchor].archived)
    assert.equal(current.projects.length,based)
    assert.equal(current.projects.find(x=>x.run===run).status,job.status)
    console.log('Timed-out mention: main dialog, reopen, log, editable check, custom answer, archive only OK')
  }finally{letProjectsFinish()}
}
