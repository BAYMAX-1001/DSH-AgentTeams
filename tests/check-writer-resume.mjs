import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {globSync,realpathSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'

// Recreate a pre-ledger interruption in a disposable DSH profile only.
export async function checkWriterResume({home,api,send,click,read,until,session,child,target}){
  assert.equal(dirname(home),realpathSync.native(tmpdir()))
  assert.match(basename(home),/^dsh-agent-teams-test-[a-zA-Z0-9]+$/)
  const paths=globSync('**/teams.sqlite',{cwd:home,exclude:['**/node_modules/**']})
  assert.equal(paths.length,1)
  const dbPath=join(home,paths[0])
  assert.equal(realpathSync.native(dbPath),dbPath)
  const scope={session,team:child.team,bindingId:child.bindingId}
  const flow=(op,p)=>api('groupWorkflow',{...scope,op,...p})
  const data=()=>api('sessionInfo',{session})
  const {run}=await api('sessionPost',{...scope,target,text:'修改 src/orders.js',requestId:'old-writer'})
  for(let n=0;n<120;n++){
    if((await data()).projects.find(p=>p.run===run)?.status==='done')break
    await wait(160)
  }
  const db=new DatabaseSync(dbPath)
  try{
    db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON')
    const old=db.prepare("SELECT request FROM group_deliveries WHERE run=? AND accepted IS NOT NULL").get(run)
    assert.ok(old)
    db.exec('BEGIN IMMEDIATE')
    assert.equal(db.prepare("UPDATE threads SET status='interrupted',pid=NULL WHERE run=? AND status='done'").run(run).changes,1)
    for(let i=0;i<5;i++)db.prepare(`INSERT INTO workspace_tool_events(run,agent,slot,request,path,name,state,started,ended)
      VALUES(?,?,'test',?,'','pwsh','done',?,?)`).run(run,target,old.request,10+i,11+i)
    db.exec('COMMIT')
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
    const show=async()=>{
      await until(button+'?.clientWidth>0')
      await click(button)
      await until(approve+'?.innerText==="已核对，继续计划"')
      assert.equal(await read("document.querySelectorAll('.at-native-dock [data-approval-key]').length"),1)
      assert.equal(await read(button+'?.clientWidth>0'),false)
    }
    await show()
    const logs="document.querySelector('[data-chat-flow] .at-file-log')"
    await until(logs+'?.clientWidth>0')
    await click(logs)
    await until("document.querySelector('[data-chat-flow] .at143-log')?.clientWidth>0")
    await click(logs)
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
    assert.equal(db.prepare("SELECT status FROM threads WHERE run=?").get(run).status,'interrupted')
    await until('!'+card+'&&!'+button)
    console.log('Historical wait, native dismissal, approval, two distinct steps, no replay OK')
  }finally{db.close()}
}
