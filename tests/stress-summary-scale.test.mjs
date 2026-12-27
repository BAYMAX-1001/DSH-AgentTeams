import test from 'node:test'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {completionDecision} from '../plugin/completion-policy.js'
import {inquiryAnswered,measurementMismatch,noticeMeasures,outcomeEvidence,receiptMeasures} from '../plugin/summary-measures.js'

// Synthetic, in memory. No sessions, delegated work or tool permissions.
const request='订单导出结果如何',task='核对订单数据'
const extended=Number(process.env.AGENTTEAMS_SUMMARY_STRESS)>=1
const row=(i,value=i+1)=>'渠道'+i+'组导出 '+value+' 条。'
const lines=n=>Array.from({length:n},(_,i)=>row(i))
const receipts=rows=>rows.map((result,i)=>({status:'done',source:'m:'+i,run:'r'+i,memberId:'a'+i,result}))
const verify=(results,body)=>inquiryAnswered('report',results,request,body)
function automatic(rows,body,flags={}){
  const reports=receipts(rows)
  const live=reports.map(({run},i)=>({run,execution:{run,task},...i===rows.length-1?flags:{}}))
  const byRun=new Map(reports.map(({run,source,result})=>[run,{input:{text:task},reply:{key:source,text:result}}]))
  return completionDecision({text:request},{text:body},live,byRun).automatic
}

test('large replies require every original group, regardless of order, source or repeated values',()=>{
  for(const size of [65,256,512,2048]){
    const rows=lines(size),results=receipts(rows),body=rows.toReversed().join('')
    const facts=receiptMeasures(results,request),trace={sources:new Set()}
    assert.equal(facts.length,size)
    assert.equal(measurementMismatch(facts,body,request,trace),undefined)
    assert.equal(trace.sources.size,size)
    assert.equal(automatic(rows,body),true)
    assert.equal(verify(receipts([rows.join('')]),body),true)
    assert.equal(verify(results,body.replace(rows.at(-1),rows[0])),false)
    const altered=body.replace(rows[64],row(64,1))
    assert.equal(measurementMismatch(facts,altered,request)?.source,'m:64')
    assert.equal(verify(results,altered),false)
    assert.equal(verify(results,body+row(size)),false)
    const conflict=receipts([...rows,row(size-1,0)])
    const mismatch=measurementMismatch(receiptMeasures(conflict,request),body,request)
    assert.equal(mismatch?.kind,'disagreement')
    assert.deepEqual(mismatch.sources,['m:'+(size-1),'m:'+size])
    assert.equal(verify(conflict,body),false)
    assert.equal(verify(conflict,body+row(size-1,0)),false)
  }
})

test('a valid prefix never masks a failed member, a missing source or an incomplete tail',()=>{
  const rows=lines(256),results=receipts(rows),body=rows.join('')
  for(const flag of [{status:'failed'},{partial:true},{source:''},{source:' '},{receipt:{accepted:false}},
    {receipt:{state:'failed'}},{result:''},{result:'暂无依据。'},
    {result:'> '+row(257)},{result:'示例：'+row(257)},{result:row(257,'9007199254740992')}]){
    assert.equal(verify([...results,{...receipts([row(257)])[0],...flag}],body),false,JSON.stringify(flag))
  }
  for(const flag of [{status:'failed'},{partial:true},{receipt:{state:'failed'}},{receipt:{accepted:false}},
    {receipt:{partial:true}},{dispatchState:'cancelled'}])assert.equal(automatic(rows,body,flag),false)
  const tooLong='0'.repeat(20000)+'条。'
  assert.equal(verify(receipts([body+tooLong]),body),false)
  assert.equal(verify(results,body+tooLong),false)
  const id='首行订单号为 00123。'
  assert.equal(receiptMeasures(receipts(['前导零丢失。']),request).some(f=>f.state==='无缺失'),false)
  assert.equal(automatic([body+id],id),false)
  assert.equal(automatic([body+id],body+id),true)
  assert.equal(automatic([body+id,'第二行订单号为 00456。'],body+id),false)
  const quoted='“'+body.repeat(5)+'”'
  assert.equal(verify(receipts([quoted]),body),false)
  assert.equal(verify(results,quoted),false)
  for(const tail of ['部分失败。','仅部分通过。','渠道257组失败。','本地通过，线上没跑。']){
    assert.equal(automatic([body+tail],body),false,tail)
    assert.equal(automatic([body+tail],body+tail),true,tail)
  }
  assert.equal(automatic([body+'渠道257组失败。'],body+'渠道258组失败。'),false)
  assert.equal(automatic([body,'渠道257组通过。','渠道257组失败。'],body+'渠道257组通过。渠道257组失败。'),false)
  assert.equal(automatic([body,'渠道257组通过。','渠道258组失败。'],body+'渠道257组通过。渠道258组失败。'),true)
})

test('large Markdown tables, linked replay and late blockers keep their original evidence',()=>{
  const size=512,rows=lines(size),body=rows.toReversed().join('\n')
  const head='| 渠道 | 导出（条） |\n| --- | --- |\n'
  const table=head+rows.map((_,i)=>'| 渠道'+i+'组 | '+(i+1)+' |').join('\n')
  const results=receipts([table,row(511,0)])
  const payload={anchor:'u:1',request,results}
  const message={source:{metricCheck:true,anchor:payload.anchor,deliveries:['m:0']},
    content:[{text:'回执\n'+JSON.stringify(payload)}]}
  assert.equal(noticeMeasures(message).length,size)
  assert.equal(verify([results[0]],body),true)
  assert.equal(verify(receipts(rows),table),true)
  assert.equal(verify(results,table),false)
  for(const invalid of ['| 渠道0组 | 1 |','| 渠道512组 | ? |','| 渠道512组 | 1 秒 |']){
    const malformed=table+'\n'+invalid
    assert.deepEqual(receiptMeasures(receipts([malformed]),request),[])
    assert.equal(verify(receipts([row(0)+'\n'+malformed]),row(0)),false)
    assert.equal(verify(receipts([row(0)]),row(0)+'\n'+malformed),false)
  }
  const jobs=receipts([...rows,'回归测试失败。'])
  assert.equal(outcomeEvidence(jobs,'请执行回归测试').at(-1)?.source,'m:'+size)
})

test('benchmark complete decisions on reversed result sets',t=>{
  for(const size of extended?[256,512,2048,4096,8192,16384]:[256,512,2048]){
    const rows=lines(size),body=rows.toReversed().join('')
    const samples=[]
    for(let i=0;i<(extended?5:3);i++){
      const start=performance.now()
      assert.equal(automatic(rows,body),true)
      samples.push(performance.now()-start)
    }
    samples.sort((a,b)=>a-b)
    t.diagnostic(JSON.stringify({facts:size,characters:body.length,decisions:samples.length,
      medianMs:+samples[samples.length>>1].toFixed(2),maxMs:+samples.at(-1).toFixed(2)}))
    assert.equal(automatic(rows,body.replace(rows.at(-1),'')),false)
    assert.equal(automatic(rows,body.replace(rows[0],row(0,0))),false)
  }
})
