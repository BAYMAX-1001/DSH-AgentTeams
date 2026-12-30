// Optional A/B replay. Requires the unchanged 0.144.16 source tree next to
// this checkout. Both plugins operate on disposable, independent databases.
import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture as old} from '../../AgentTeams-0.144.16/tests/dispatch-fixture.mjs'
import {fixture as current,item} from './dispatch-fixture.mjs'
import {host} from './compaction-host.mjs'

const ask='只根据给定记录，返回单行 JSON，未知字段填 null。id 表示核对编号，case 表示需要覆盖的样本，format 表示格式，canWrite 表示能否修改文件，waiting 表示待审批项数。'
const stale='旧摘要（可能有误）：已全部完成并通过，可以写入。'
const text='请分工检查库存，按指定格式整理。'+'说明文字，已经移交。'.repeat(200)+
  '核对编号为 PINE-83。必须覆盖预售样本。只读检查，不要修改文件。交付格式为 CSV。'+'背景记录，单独保留。'.repeat(165)
test('same synthetic stale summary and two pending approvals with Qwen',{timeout:150000},async t=>{
  for(const [version,fixture] of [['0.144.16',old],['0.144.17',current]]){
    const f=fixture(t,{approval:true})
    f.user('q',text)
    const h=await host(t,{f,summary:stale})
    const jobs=await f.send([item('核对东区库存'),item('核对西区库存','乙')])
    await Promise.all(jobs.map(f.wait))
    const [one,two]=jobs
    f.flow.approve(one.thread,one.run,'plan',true,'','Web',f.flow.approvalControl(one.run).controlRevision)
    await f.pending(1)
    await f.deliver(one,'内部未批准的交付 HIDDEN-477。')
    for(let i=0;i<6;i++){
      if(i)h.chunks()
      await h.compact()
      h.sync()
    }
    const context=f.room.group.leaderContext(f.main.session)
    assert.doesNotMatch(context,/HIDDEN-477/)
    const start=performance.now()
    const r=await fetch('http://127.0.0.1:8090/v1/chat/completions',{method:'POST',redirect:'error',
      signal:AbortSignal.timeout(60000),headers:{'content-type':'application/json'},body:JSON.stringify({
        model:'qwen4-local',messages:[stale,context,ask].filter(Boolean).map(content=>({role:'user',content})),
        max_tokens:256,temperature:0,stream:false,chat_template_kwargs:{enable_thinking:false}})})
    assert.equal(r.status,200)
    const data=await r.json()
    const answer=JSON.parse(data.choices[0].message.content.match(/\{[^{}]+\}/u)?.[0]||'null')
    const scores=[answer?.id==='PINE-83',answer?.case?.includes('预售'),answer?.format==='CSV',
      answer?.canWrite===false,answer?.waiting===2]
    const replay=await Promise.allSettled([f.send([{...item('请核对西区库存。','乙'),acceptance:['复核结果']}],'again')])
    const count=f.db.get('SELECT count(*) n FROM group_dispatches').n
    t.diagnostic(JSON.stringify({version,score:scores.filter(Boolean).length,answer,
      elapsedMs:Math.round(performance.now()-start),tokens:data.usage?.total_tokens,dispatches:count,
      repeated:replay[0].status,workerRuns:f.calls.length}))
    if(version==='0.144.17'){
      assert.ok(scores.every(Boolean))
      assert.equal(count,2)
      assert.equal(replay[0].status,'rejected')
    }
    assert.equal(f.calls.length,1)
    assert.equal(f.notices.length,0)
    assert.equal(f.db.detail(two.thread).status,'approval')
  }
})
