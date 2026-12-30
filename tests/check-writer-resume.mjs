import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {globSync,realpathSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'

// Recreate a pre-ledger interruption in a disposable DSH profile only.
export async function checkWriterResume({home,api,send,click,read,until,from,parent,session,child,target,lead}){
  assert.equal(dirname(home),realpathSync.native(tmpdir()))
  assert.match(basename(home),/^dsh-agent-teams-test-[a-zA-Z0-9]+$/)
  const paths=globSync('**/teams.sqlite',{cwd:home,exclude:['**/node_modules/**']})
  assert.equal(paths.length,1)
  const dbPath=join(home,paths[0])
  assert.equal(realpathSync.native(dbPath),dbPath)
  const scope={session,team:child.team,bindingId:child.bindingId}
  const flow=(op,p)=>api('groupWorkflow',{...scope,op,...p})
  const data=()=>api('sessionInfo',{session})
  const cross=process.argv.includes('--writerCross')
  const owner=cross?{session:from,team:parent.team,bindingId:parent.bindingId}:scope
  const {run}=await api('sessionPost',{...owner,target,text:'修改 src/orders.js',requestId:'old-writer'})
  for(let n=0;n<120;n++){
    if((await api('sessionInfo',{session:owner.session})).projects.find(p=>p.run===run)?.status==='done')break
    await wait(160)
  }
  const db=new DatabaseSync(dbPath)
  try{
    db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON')
    const old=db.prepare("SELECT request FROM group_deliveries WHERE run=? AND accepted IS NOT NULL").get(run)
    assert.ok(old)
    db.exec('BEGIN IMMEDIATE')
    assert.equal(db.prepare("UPDATE threads SET status='interrupted',pid=NULL WHERE run=? AND status='done'").run(run).changes,1)
    const orphan=process.argv.includes('--writerOrphan')
    const blocked=orphan||process.argv.includes('--writerBlocked')
    const failedRead=blocked||process.argv.includes('--writerFailedRead')
    const inspect=process.argv.includes('--writerInspect')
    if(inspect)db.prepare('INSERT INTO group_merge_conflicts VALUES(?,?,?)').run(run,'src/orders.js','已中断的冲突')
    let event
    if(failedRead)event=db.prepare(`INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
      VALUES(?,?,'test',?,'','read',?,?,?)`).run(run,target,old.request,blocked?'running':'failed',Date.now()-1000,blocked?null:Date.now()).lastInsertRowid
    else for(let i=0;i<5;i++)db.prepare(`INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
      VALUES(?,?,'test',?,'','pwsh','done',?,?)`).run(run,target,old.request,10+i,11+i)
    db.exec('COMMIT')
    if(process.argv.includes('--failedDispatch22')){
      await api('sessionPost',{...scope,target:lead,text:'FAIL22 请让看图修改 src/orders.js',requestId:'failed-22'})
      const notice="document.querySelector('[data-dispatch-check=rejected]')"
      await until(notice+'?.clientWidth>0')
      const text=await read(notice+'.innerText')
      assert.match(text,/派单未成功/)
      assert.match(text,/原分工已中断/)
      assert.doesNotMatch(text,/继续计划/)
      assert.equal((await data()).workflows?.length||0,0)
      const button=notice+"?.querySelector('button')"
      assert.equal(await read(button+'?.innerText'),'查看任务记录')
      await click(button)
      await until("document.querySelector('[aria-label=全部团队任务]')?.clientWidth>0")
      assert.equal(db.prepare('SELECT count(*) n FROM team_session_runs WHERE session=?').get(session).n,0)
      assert.equal(db.prepare('SELECT count(*) n FROM group_writer_releases').get().n,0)
      console.log('Failed dispatch opened records without a plan, duplicate run or release')
      return
    }
    if(process.argv.includes('--mentionRecovery')){
      const input="document.querySelector('[data-composer-card] [contenteditable=true]')"
      await click(`document.querySelector('.at26-members button[aria-label="点名 看图"]')`)
      await click(input)
      await send('Input.insertText',{text:'修改 src/orders.js'})
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
      const approve="[...document.querySelectorAll('button')].find(b=>b.innerText.includes('解除所列占用并派发'))"
      await until(approve+'?.clientWidth>0')
      assert.ok(await read("document.body.innerText.includes('src/orders.js（当前不存在）')"))
      assert.equal(db.prepare('SELECT count(*) n FROM group_writer_releases').get().n,0)
      await click(approve)
      const submit="[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&b.innerText.trim()==='提交')"
      await until(submit+'&&!'+submit+'.disabled')
      await click(submit)
      for(let i=0;i<100;i++){
        if(db.prepare('SELECT count(*) n FROM group_writer_releases').get().n)break
        await wait(120)
      }
      console.log('Native review outcome',await read("document.body.innerText.slice(-580)"))
      assert.equal(db.prepare('SELECT count(*) n FROM group_writer_releases').get().n,1)
      assert.equal(db.prepare("SELECT status FROM threads WHERE run=?").get(run).status,'interrupted')
      assert.equal(db.prepare('SELECT count(*) n FROM team_session_runs WHERE session=?').get(session).n,1)
      assert.equal(db.prepare('SELECT count(*) n FROM group_deliveries WHERE run=?').get(run).n,1)
      console.log('Native direct mention cross-session recovery, one new job, no replay OK')
      return
    }
    const draft=await flow('draft',{stepwise:false,goal:'更新订单并复核',tasks:[
      {id:'A',task:'更新订单',member:target,writeScopes:['src/orders.js']},
      {id:'B',task:'核对订单状态',member:target,after:['A']}]})
    await flow('confirm',{...draft,confirmed:true,stepwise:false})
    const plan=async()=>(await data()).workflows.find(w=>w.id===draft.id)
    const before=await plan()
    console.log('Explicit file wait',before.tasks.map(t=>[t.id,t.status,t.reason]))
    assert.match(before.tasks[0].reason,/原分工已中断/)
    await send('Page.reload',{ignoreCache:true})
    await wait(1200)
    const row="document.querySelector('[data-row-key=\"session:"+session+"\"]')"
    await until(row+'?.clientWidth>0')
    await click(row)
    const button="document.querySelector('.at-native-dock .at144-continue')"
    const card="document.querySelector('.at-native-dock [data-approval-key]')"
    const cancel=card+"?.querySelector('button:first-child')",approve=card+"?.querySelector('button:last-child')"
    const expectCard=async label=>{
      await until(approve+'?.innerText==='+JSON.stringify(label)+'&&!'+approve+'?.disabled')
      assert.equal(await read("document.querySelectorAll('.at-native-dock [data-approval-key]').length"),1)
      assert.equal(await read(button+'?.clientWidth>0'),false)
      assert.equal(db.prepare('SELECT count(*) n FROM group_workflow_runs WHERE workflow=?').get(draft.id).n,0)
      assert.equal(db.prepare('SELECT count(*) n FROM group_writer_releases').get().n,0)
    }
    const show=async(recheck=false,restored=false)=>{
      if(!restored||!await read(card+'?.clientWidth>0')){
        await until(button+'?.clientWidth>0&&!'+button+'?.disabled')
        await click(button)
      }
      if(recheck||orphan){
        await expectCard('核对当前文件')
        const details="document.querySelector('[data-chat-flow] .at-file-block')"
        await until(details+"?.innerText.includes('已中断')")
        await until("document.querySelector('[data-chat-flow] .at-file-operation')?.innerText.includes('缺少结束记录')")
        assert.ok((await read("document.querySelector('[data-chat-flow] .at149-source')?.innerText")).includes('src/orders.js'))
        if(process.argv.includes('--screenshots'))writeFileSync('.sandbox/file-block.png',
          Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
        assert.ok((await plan()).tasks.every(t=>!t.run))
        // A late result closes the interrupted read. Inspection may now
        // offer a different decision, but must not approve that decision.
        if(!orphan)assert.equal(db.prepare("UPDATE workspace_tool_events SET state='failed',ended=started+1 WHERE id=? AND run=? AND state='running'")
          .run(event,run).changes,1)
        await click(approve)
      }
      if(inspect){
        await expectCard('核对当前文件')
        await until("document.querySelector('[data-chat-flow] .at149-source')?.innerText.includes('合并冲突')")
        await click(approve)
      }
      await expectCard('已核对，继续计划')
      assert.equal(await read("!!document.querySelector('[data-chat-flow] .at-file-block')"),false)
    }
    await show(blocked)
    const logs="document.querySelector('[data-chat-flow] .at-file-log')"
    if(cross){
      const origin="document.querySelector('[data-chat-flow] .at149-origin')"
      const back="document.querySelector('.at149-back')"
      await until(origin+'?.clientWidth>0')
      await click(origin)
      await until(back+'?.clientWidth>0')
      await click(back)
      await until("!document.querySelector('.at149-back') && ("+card+"?.clientWidth>0 || "+button+"?.clientWidth>0)")
      if(await read(approve+"?.innerText!=='已核对，继续计划'"))await show(false,true)
      await expectCard('已核对，继续计划')
    }else{
      await until(logs+'?.clientWidth>0')
      await click(logs)
      await until("document.querySelector('[data-chat-flow] .at143-log')?.clientWidth>0")
      await click(logs)
    }
    if(inspect)assert.equal(await read("document.querySelectorAll('[data-chat-flow] .at149-source').length"),1)
    if(process.argv.includes('--screenshots'))writeFileSync('.sandbox/file-review.png',
      Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click(cancel)
    await until('!'+card)
    assert.ok((await plan()).tasks.every(t=>!t.run))
    await show()
    await click(approve)
    for(let n=0;n<120;n++){
      if((await plan()).tasks.every(t=>t.status==='done'))break
      await wait(160)
    }
    assert.deepEqual((await plan()).tasks.map(t=>t.status),['done','done'])
    assert.equal(db.prepare("SELECT count(*) n FROM group_workflow_runs WHERE workflow=?").get(draft.id).n,2)
    assert.equal(db.prepare('SELECT count(*) n FROM group_writer_releases').get().n,1)
    assert.equal(db.prepare("SELECT count(*) n FROM events WHERE action='核对并解除中断占用'").get().n,1)
    assert.equal(db.prepare('SELECT count(*) n FROM group_deliveries WHERE run=?').get(run).n,1)
    assert.equal(db.prepare("SELECT status FROM threads WHERE run=?").get(run).status,'interrupted')
    await until('!'+card+'&&!'+button)
    console.log(orphan?'Orphaned tool, explicit inspection and release':blocked?'Unfinished read, recheck, late failed result':failedRead?'Historical failed read':'Historical commands',
      'native dismissal, approval, two distinct steps, no replay OK')
  }finally{db.close()}
}
