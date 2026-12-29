import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {fixture} from './dispatch-fixture.mjs'
import {sessionPacket} from '../plugin/group-snapshot.js'
import {listActivity} from '../plugin/session-activity.js'

test('idle plan polls skip history while retaining access checks, external changes and live branch updates',async t=>{
  const f=fixture(t),env={team:f.room},wf=f.room.group.workflow
  for(let i=0;i<16;i++){
    f.user('q'+i,'核对清单 '+i)
    const p=await f.call('group_plan',{op:'draft',goal:'订单 '+i,tasks:[
      {id:'A',member:'甲',task:'核对清单'},{id:'B',member:'乙',task:'复核',after:['A']}]})
    await f.end('开始核对')
    for(let j=0;j<2;j++){
      await f.pending(i*2+j+1)
      await f.deliver(wf.runs(p.id)[j],'确认一致')
    }
    assert.equal(wf.read(p.id).state,'done')
  }
  const query={protocol:1,indexSections:true,messageRows:true,sparseRows:true}
  const poll=()=>sessionPacket(env,f.flow,'main',undefined,query)
  const badge=async()=>(await listActivity(f.room,['main'],true)).entries[0]
  const first=await poll()
  query.revision=first.revision
  assert.equal(first.data.projects.length,32)
  let history=0,sidebar=0
  const all=f.db.all.bind(f.db)
  t.mock.method(f.db,'all',(sql,...args)=>{
    if(sql.includes('SELECT s.*,t.title,t.snapshot'))history++
    if(sql.includes('WITH work AS MATERIALIZED'))sidebar++
    return all(sql,...args)
  })
  const row=await badge()
  assert.equal(row.state,'done')
  row.items[0].name='polluted'
  for(let i=0;i<12;i++){
    assert.equal((await poll()).format,'same')
    assert.notEqual((await badge()).items[0].name,'polluted')
  }
  assert.equal(history,0)
  assert.equal(sidebar,1)
  const branch=first.data.members.find(m=>!m.isLeader&&m.session).session
  f.ctx.agents.set(branch,{id:branch,status:'running'})
  assert.equal((await poll()).format,'delta')
  f.ctx.agents.delete(branch)
  assert.equal((await poll()).format,'same')
  f.main.status='running'
  assert.equal((await badge()).state,'running')
  f.main.status='idle'
  const other=new DatabaseSync(join(f.path,'teams.sqlite'))
  try{
    other.prepare('INSERT INTO team_session_progress(session,binding,team,progress) VALUES(?,?,?,?)')
      .run('main',first.data.bindingId,f.team,'ongoing')
    assert.equal((await poll()).rest.manualProgress,'ongoing')
    assert.equal((await badge()).manualProgress,'ongoing')
  }finally{other.close()}
  const fresh=await poll()
  query.revision=fresh.revision
  f.events.find(e=>e.type==='user/message').data.content[0].text='同一个事件原地改写'
  assert.equal((await poll()).format,'delta')
  f.ctx.workspaceRegistry.archivedSessionIds.push('main')
  assert.equal((await poll()).canPost,false)
})
