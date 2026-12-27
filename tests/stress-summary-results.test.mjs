import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {completionDecision} from '../plugin/completion-policy.js'
import {inquiryAnswered,measurementMismatch,receiptMeasures} from '../plugin/summary-measures.js'
import {pendingActivity} from '../plugin/session-activity.js'

const prompts=['订单导出结果如何','统计一下订单导出结果','核对一下订单导出结果','请帮我查询订单导出结果。']
const records=rows=>rows.map((result,i)=>({result,status:'done',source:'m:'+i,memberId:'a'+i,run:'r'+i}))
function close(request,results,body,{task='核对订单数据',op,extra,edit=false,review,flags}={}){
  const live=records(results).map(({run})=>({run,execution:{run,task,leaderReview:review}}))
  const entries=live.map(({run},i)=>[run,{input:{text:task},reply:{key:'m:'+i,text:results[i],edited:edit}}])
  return completionDecision({text:request,...flags},{text:body},live,new Map(entries),
    extra?[{text:extra}]:[],new Map([['r0',op]])).automatic
}

// Count decisions, not assertions or runner subtests. A generated case has
// a concrete request, original receipts, a summary and a fixed expected outcome.
function check(t,run){
  let count=0
  const verdict=(ok,request,results,body,opts)=>{
    const actual=close(request,results,body,opts)
    count++
    if(actual!==ok)assert.fail(JSON.stringify({index:count,request,results,body,opts,expected:ok,actual}))
  }
  run(verdict)
  t.diagnostic('Decision cases: '+count)
}

const examples=[
 ['共测 12 个场景，10 个通过，2 个跳过。','12 个场景全部通过。'],
 ['订单金额 1,200 元，实际到账 1,020 元。','实际到账 1,200 元。'],
 ['新接口耗时从 800 毫秒降到 320 毫秒。','新接口耗时从 320 毫秒降到了 800 毫秒。'],
 ['共导出 100 条，去重后只剩 80 条。','去重后有 100 条。'],
 ['本地通过，线上暂时没跑。','线上也跑通了。'],
 ['CSV 已通过，Excel 缺了最后一页。','CSV 和 Excel 都没问题。'],
 ['导出成功率由 98% 降到 96%。','导出成功率由 96% 升至 98%。'],
 ['安卓正常，iOS 复现导出丢单。','iOS 正常，安卓复现导出丢单。']
]

test('result wording cannot conceal eight different false claims',t=>check(t,verdict=>{
  for(const q of prompts){
    for(const [report,wrong] of examples){
      verdict(false,q,[report],wrong)
      verdict(false,q,[report],wrong,{task:'统计订单导出结果'})
      verdict(true,q,[report],report)
    }
    verdict(true,q,['订单导出总共 1200 条。'],'订单导出总共 1200 条。')
  }
}))

test('numeric precision, grouped counts, order, wrong unit and conflicting members',t=>check(t,verdict=>{
  for(const prompt of prompts){
    for(const a of [0,1,2,7,9,10,11,17,31,32,63,64,98,99,100,101,120,128,255,256,512,999,1000,1024,
      4096,9999,10000,65535,999999,1234567,2**31,2**32,2**40,2**52,Number.MAX_SAFE_INTEGER-1]){
      const b=a+1
      for(const [name,other] of [['华东','华南'],['后端','前端'],['甲店','乙店'],['库存','退款']]){
        const q=['后端','库存'].includes(name)?prompt.replace('订单',''):prompt
        const row=(who,n,unit='条')=>who+'导出 '+n+' '+unit+'。'
        const rows=[row(name,a),row(other,b)]
        verdict(true,q,rows,rows[1]+rows[0])
        verdict(false,q,rows,row(other,a)+row(name,b))
        verdict(false,q,rows,rows[0])
        verdict(false,q,rows,row(name,b)+rows[1])
        verdict(false,q,rows,row(name,a,'秒')+rows[1])
        verdict(false,q,[...rows,row(name,b)],rows.join(''))
      }
    }
  }
}))

test('receipt order is immaterial across environment, platform and file format',t=>check(t,verdict=>{
  const scopes=['本地','线上','预发环境','开发环境','测试环境','安卓','iOS','CSV','Excel','PDF','Safari','Chrome','Edge','Firefox']
  for(const q of prompts)for(const a of scopes)for(const b of scopes){
    if(a===b)continue
    const good=a+'通过。',bad=b+'失败。'
    verdict(true,q,[bad,good],good+bad)
    verdict(false,q,[good,bad],good)
    verdict(false,q,[bad,good],a+'失败。'+b+'通过。')
    verdict(false,q,[bad,good],a+'和'+b+'都通过。')
  }
}))

test('before and after values are scoped, duration units convert exactly',t=>check(t,verdict=>{
  for(const q of prompts)for(const [from,to] of [[1,0],[2,1],[10,3],[20,17],[65,64],[98,96],[100,99]]){
    for(const op of ['降至','降到','下降到','降低至','→']){
      const row=(a,b,unit='毫秒')=>'新接口耗时从 '+a+unit+op+b+unit+'。'
      const rate=(a,b)=>'成功率由 '+a+'%'+op+b+'%。'
      verdict(true,q,[row(from,to,'秒')],row(from*1000,to*1000))
      verdict(false,q,[row(from,to)],row(to,from))
      verdict(false,q,[row(from,to)],row(from,to,'秒'))
      verdict(true,q,[rate(from,to)],rate(from,to))
      verdict(false,q,[rate(from,to)],rate(to,from))
      verdict(false,q,[rate(from,to)],'成功率由 '+from+'%上升至'+to+'%。')
    }
  }
}))

test('manual authorization, approval, genuine operations and unsupported facts remain open',t=>check(t,verdict=>{
  const facts='本轮导出 128 条。'
  for(const q of prompts){
    for(const clause of ['等我验收','等我确认','人工批准后继续','修复订单','执行脚本','发布','需要用户确认','运行测试','写入文件']){
      verdict(false,q+'，'+clause,[facts],facts)
      verdict(false,q,[facts],facts,{extra:clause})
    }
    for(const opts of [{edit:true},{task:'导出后删除文件'},{task:'修改代码后提交'},{op:{unknown:true}},
      {op:{written:1}},{op:{tested:1}},{review:{action:'ask'}},{flags:{intent:{requiresConfirmation:true}}},
      {flags:{scheduler:{state:'blocked'}}},{flags:{leaderPlan:{accepted:false}}}])
      verdict(false,q,[facts],facts,opts)
    for(const unverified of ['> '+facts,'示例：'+facts,'如果'+facts,'可能'+facts,'待核实'+facts,'~~~\n'+facts+'\n~~~','已完成。']){
      verdict(false,q,[unverified],facts)
      verdict(false,q,[facts],unverified)
    }
  }
}))

test('the requested channel, source version, named period and original metric must agree',t=>check(t,verdict=>{
  for(const q of prompts){
    for(const [a,b] of [['iOS','安卓'],['CSV','Excel'],['华东','华南'],['v3','v4'],['今天','昨天']]){
      const yes=a+'导出 15 条。',no=b+'导出 15 条。'
      verdict(true,q,[yes],yes)
      verdict(false,q,[yes],no)
    }
    for(const [label,x,y] of [['iOS','iOS','安卓'],['CSV','CSV','Excel']]){
      const specific=q.replace('订单',label+'订单')
      verdict(false,specific,[y+'通过。'],y+'通过。')
      verdict(true,specific,[x+'通过。'],x+'通过。')
    }
    for(const [status,claim] of [['正常','不正常'],['有问题','没问题'],['没有异常','异常'],['未复现丢单','复现丢单']]){
      verdict(false,q,['iOS'+status+'。'],'iOS'+claim+'。')
      verdict(false,q,['iOS'+claim+'。'],'iOS'+status+'。')
    }
    for(const x of [0,0.01,1.75,114.52,1202.29,1000000.12]){
      const row=n=>'实收金额 '+n+' 元。'
      verdict(true,q,[row(x)],row(x))
      verdict(false,q,[row(x)],row((x+0.01).toFixed(2)))
      verdict(false,q,[row(x)],'应收金额 '+x+' 元。')
    }
  }
}))

// The regular suite exercises the full set of dimensions. The longer run
// rotates each one over 128 distinct values and two competing receipts.
const scale=Number(process.env.AGENTTEAMS_SUMMARY_STRESS||0)
assert.ok(Number.isInteger(scale)&&scale>=0&&scale<=10)
if(scale)test('extended deterministic receipt matrix',t=>check(t,verdict=>{
  for(const q of prompts)for(let n=1;n<=128*scale;n++)for(const channel of ['本地','线上','预发环境','测试环境',
    'iOS','安卓','Excel','CSV','Chrome','Edge','Firefox','Safari'])for(const unit of ['条','笔']){
    const row=(who,v,s=channel,measure=unit)=>s+who+'导出 '+v+' '+measure+'。'
    const a=row('华东',n),b=row('华南',n+1)
    verdict(true,q,[a,b],b+a)
    verdict(false,q,[a,b],row('华东',n+1)+b)
    verdict(false,q,[b,a],a)
    verdict(false,q,[a,b],row('华南',n)+row('华东',n+1))
    verdict(false,q,[b,a],row('华东',n,channel,'秒')+b)
    verdict(false,q,[a,b],row('华东',n,'开发环境')+b)
    verdict(false,q,[a,b,row('华东',n+1)],a+b)
    verdict(true,q,[a,b,a],a+b)
  }
}))

test('long evidence, missing receipts and high fan-in do not convert partial results into success',()=>{
  const q=prompts[0]
  for(const size of [1,2,8,16,32,63,64,65,128,256,512]){
    const rows=Array.from({length:size},(_,i)=>'渠道'+i+'组导出 '+(i+1)+' 条。')
    assert.equal(close(q,rows,rows.join('')),true,'member count '+size)
    assert.equal(close(q,rows,rows.slice(1).join('')),false)
    assert.equal(close(q,rows,rows.join('')+'渠道0组导出 2 条。'),false)
  }
  for(const flag of [{partial:true},{status:'failed'},{source:''}]){
    assert.equal(inquiryAnswered('report',[{...records(['导出 10 条。'])[0],...flag}],q,'导出 10 条。'),false)
  }
  assert.equal(close(q,['0'.repeat(20000)+'条。'],'导出 10 条。'),false)
  assert.equal(close(q,['导出 9007199254740992 条。'],'导出 9007199254740992 条。'),false)
})

for(const [index,[report,wrong]] of examples.entries()){
  test('read-only correction, restart and no new delegation '+(index+1),async t=>{
    const q=prompts[index%prompts.length]
    const f=fixture(t)
    f.user('A',q)
    const [job]=await f.send([item('核对订单数据')])
    await f.pending(1)
    await f.end('已派发')
    await f.deliver(job,report)
    await f.end(wrong)
    assert.equal(f.notices[1]?.source.summaryOnly,true)
    const payload=parse(f.notices[1])
    assert.equal(payload.mismatchedMeasures[0].source,payload.results[0].source)
    assert.deepEqual(payload.results[0].actions,[])
    assert.ok(f.guard('write'))
    assert.ok(f.guard('group_review'))
    await f.end(report)
    await f.restart()
    const info=await f.room.sessionInfo('main')
    const entry=info.group.find(m=>m.key==='u:A')
    assert.equal(entry.delivery80?.automatic,true,entry.delivery80?.reason)
    assert.equal(pendingActivity(info).pending,0)
    assert.equal(f.notices.length,2)
    assert.equal(f.calls.length,1)
    assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
  })
}

test('two members disagree, correcting twice never synthesizes a human approval',async t=>{
  const q=prompts[0]
  const rows=['华东导出 63 条。','华东导出 64 条。']
  const mismatch=measurementMismatch(receiptMeasures(records(rows),q),rows[1],q)
  assert.equal(mismatch.kind,'disagreement')
  assert.deepEqual(new Set(mismatch.sources),new Set(['m:0','m:1']))
  const f=fixture(t)
  f.user('A',q)
  const jobs=await f.send([item('核对华东记录','甲'),item('检查华东记录','乙')])
  await f.pending(2)
  await f.end('已安排')
  await f.deliver(jobs[1],rows[1])
  await f.deliver(jobs[0],rows[0])
  await f.end(rows[0])
  assert.equal(f.notices.at(-1).source.summaryOnly,true)
  await f.end(rows[0])
  await f.restart()
  const info=await f.room.sessionInfo('main')
  assert.ok(!info.group.find(m=>m.key==='u:A').delivery80?.closed)
  assert.equal(f.notices.filter(n=>n.source.summaryOnly).length,1)
  assert.equal(f.calls.length,2)
  assert.equal(f.db.all('SELECT * FROM group_user_acceptance').length,0)
})
