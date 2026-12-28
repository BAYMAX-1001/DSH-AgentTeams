import test from 'node:test'
import assert from 'node:assert/strict'
import {WorkflowFocus} from '../plugin/workflow-focus.js'
import {bindItems,effectiveChanges} from '../plugin/workflow-current.js'
import {excerpts} from '../plugin/workflow-text.js'
import {directives,relevant,normalize,topics} from '../plugin/material-instructions.js'
import {fingerprint} from '../plugin/workspace-knowledge.js'
import {controlIntent} from '../plugin/group-followups.js'

// Replay the same receipt-bound excerpts as the workflow with a deterministic
// history. Real SQLite, task scheduling and restart live in the companion test.
function ledger(){
  const changes=[]
  const workflow={goal:'实现订单导出',tasks:[{phase:'A',task:'核对订单号和订单导出字段'}]}
  const current=()=>effectiveChanges(changes)
  const owner={stage:{current},flow:{runs:()=>[],group:{timeline:()=>[]}},db:{snapshot:()=>({})}}
  const intent=text=>WorkflowFocus.prototype.intent.call(owner,text,workflow,{phase:'A'})
  const apply=text=>{
    const r=intent(text)
    assert.equal(r.kind,'change',text)
    assert.ok(!r.decision,text)
    const x=excerpts(text,r.parts)
    assert.ok(x,text)
    const seq=changes.length+1
    changes.push({seq,items:x.parts.map(text=>({text})),...bindItems(x.parts,current(),changes.at(-1)?.last||0)})
  }
  const items=()=>current().flatMap(x=>x.items.map(i=>[i.id,i.text,i.version]))
  return {apply,changes,current,items,intent}
}

const duration=n=>'本次导出只能导出最近'+n+'天的订单。'
const variants=[
  n=>'90天太多了，就'+n+'天吧。',
  n=>'天数按'+n+'来，其他不动。',
  n=>'范围缩小到'+n+'天。',
  n=>'范围缩短到'+n+'天。',
  n=>'就按'+n+'天来。',
  n=>'天数设为'+n+'天。',
  n=>'导出范围改成最近'+n+'天。',
  n=>'将订单导出时间范围从90天改成'+n+'天。'
]
test('ranges · 512 shortenings and explicit restorations preserve identity, history and precedence',()=>{
  for(let n=1;n<=64;n++)for(const phrase of variants){
    const {apply,changes,items}=ledger()
    apply(duration(90))
    apply(phrase(n))
    const latest=items()
    assert.equal(latest.length,1,phrase(n))
    assert.deepEqual(latest[0],[ 'R1',latest[0][1],2])
    assert.ok(latest[0][1].includes(n+'天'),latest[0][1])
    assert.doesNotMatch(latest[0][1],/90天|其他不动/u)
    apply('还是按原来的90天吧。')
    assert.deepEqual(items(),[['R1','导出范围为90天',3]])
    assert.match(changes[0].items[0].text,/90天/u)
    assert.equal(changes.at(-1).last,1)
  }
})

test('ranges · preserve units and avoid guesses from unbound colloquial fragments',()=>{
  for(const value of ['一个月','两个月','二十日','2周','24小时','一年']){
    const {apply,intent,items}=ledger()
    const text='范围缩小到'+value+'。'
    assert.notEqual(intent(text).kind,'change')
    apply(duration(90))
    apply(text)
    assert.deepEqual(items(),[['R1','导出范围为'+value,2]])
    apply('就30天吧')
    assert.deepEqual(items(),[['R1','导出范围为30天',3]])
  }
})

test('boundaries · no mutation from another subject, quote, hypothetical or question',()=>{
  const {apply,intent,items}=ledger()
  apply(duration(90))
  apply('加一列支付渠道。')
  const before=items()
  for(const s of ['就15天吧','还原为30天','范围缩小到一个月','天数按7来','渠道那列就算了','第二项先不做']){
    for(const prefix of ['新问题：','另一个任务，','另外问一下，','我只是问问，','文件内容：','比如','假设','> ','日志：','用户说：','库存报表']){
      const q=prefix+s
      assert.notEqual(intent(q).kind,'change',q)
    }
    for(const q of ['如果'+s+'会不会更快？','“'+s+'”','请问'+s+'可以吗？','这跟原任务无关，'+s]){
      assert.notEqual(intent(q).kind,'change',q)
    }
  }
  assert.deepEqual(items(),before)
})

test('withdrawals · 144 targeted numbered changes, preserving unrelated ordinals and real pauses',()=>{
  for(const column of ['第二项','第2条','第二列','第2个','R2','r2'])
    for(const prefix of ['','刚才说的','刚才提的','刚刚说的'])
      for(const ending of ['先砍掉','就算了','先不做','暂时不用做','先去掉','不再做']){
        const text=prefix+column+ending
        const {apply,current,items}=ledger()
        apply('订单号保留前导零，同时加一列支付渠道，新增退款金额字段。')
        assert.equal(controlIntent(text),undefined,text)
        assert.equal(controlIntent(text+'，暂停整个计划。')?.kind,'hold',text)
        apply(text)
        assert.deepEqual(items().map(x=>x[0]),['R1','R3'],text)
        assert.deepEqual(current().at(-1).revoked,['R2'],text)
        apply('第三项改成退款单号。')
        assert.ok(items().some(([id,t])=>id==='R3'&&t.includes('退款单号')),text)
      }
})

test('four-digit withdrawals target one requirement and never stop the plan',()=>{
  const {apply,changes,items}=ledger()
  apply('新增支付渠道列。')
  changes[0].last=1023
  apply('新增退款金额列。')
  assert.deepEqual(items().map(x=>x[0]),['R1','R1024'])
  assert.equal(controlIntent('撤销第1024项。'),undefined)
  apply('撤销第1024项。')
  assert.deepEqual(items().map(x=>x[0]),['R1'])
})

test('a unique field suffix can be removed but duplicate suffixes require an explicit choice',()=>{
  for(const suffix of ['渠道','方式','日期','地区','编号','状态']){
    const single=ledger()
    single.apply('订单号保留前导零，同时加一列支付'+suffix+'。')
    single.apply(suffix+'那列就算了。')
    assert.deepEqual(single.items(),[['R1','订单号保留前导零',1]])
    const many=ledger()
    many.apply('新增支付'+suffix+'列，同时新增退款'+suffix+'列。')
    const request=many.intent(suffix+'那一列就算了。')
    assert.equal(request.decision,true,suffix)
    assert.deepEqual(request.choices,[['R1',1],['R2',1]])
  }
})

test('visibility · expand a specific field only, preserve exclusions, never add a tool permission',()=>{
  for(const role of ['财务','审核员','区域经理','finance','运营员','用户组2']){
    const {apply,items,intent}=ledger()
    apply('新增支付渠道列，仅管理员可见，退款单不展示这一列。')
    const extra=role+'也能看这一列，其他人不行。'
    apply(extra)
    assert.deepEqual(items(),[['R1','新增支付渠道列，仅管理员、'+role+'可见，退款单不展示这一列',2]])
    apply(extra)
    assert.equal(items()[0][2],2)
    assert.equal(controlIntent(extra),undefined)
    apply('新增退款金额列。')
    assert.equal(intent(extra).decision,true)
  }
})

const agents=['小白','甲','蓝鲸','前端组','API','审阅员'].map((name,i)=>({name,id:'m'+i}))
const triples=agents.flatMap(a=>agents.filter(b=>b!==a).flatMap(b=>agents.filter(c=>c!==a&&c!==b).map(c=>[a,b,c])))
const doc=i=>'文档'+String(i).padStart(2,'0')
const pin=(i,owner)=>({title:fingerprint(doc(i)),length:doc(i).length,index:i,owners:[owner],topics:[]})

test('readers · 120 triples × 2 rosters × 3 dispatch orders × 2 syntaxes',()=>{
  for(const triple of triples)for(const roster of [agents,agents.toReversed()])for(const separator of ['、','和']){
    const s=triple.map(m=>m.name).join(separator)+'分别读《文档00》《文档01》《文档02》。'
    const rows=directives(s,roster)
    assert.equal(rows.length,3,s)
    const pins=rows.map((row,i)=>{
      assert.ok(!row.unknown,s)
      assert.deepEqual(row.owners,[triple[i].id],s)
      assert.equal(row.text,'《'+doc(i)+'》')
      return pin(i,row.owners[0])
    })
    for(const offset of [0,1,2]){
      const ordered=triple.slice(offset).concat(triple.slice(0,offset))
      const actual=relevant(pins,ordered.map(({id})=>({member:id,task:'核对数据'})))
      assert.deepEqual(actual.map(group=>group.map(p=>p.index)),ordered.map(a=>[triple.indexOf(a)]),s)
    }
  }
})

test('material matching · same-length titles, distinct duties, criteria, pinned versions and shared scope',()=>{
  for(const width of [2,4,8,16]){
    const inputs=Array.from({length:width},(_,i)=>({member:'a',task:'复核任务编号'+i,acceptance:['核对《'+doc(i)+'》']}))
    const pins=inputs.map((_,i)=>pin(i,'a'))
    for(const order of [inputs,inputs.toReversed()]){
      assert.deepEqual(relevant(pins,order).map(group=>group.map(p=>p.index)),order.map(t=>[inputs.indexOf(t)]))
      const duties=order.map(t=>({...t,duty:t.acceptance.join(' '),acceptance:[]}))
      assert.deepEqual(relevant(pins,duties).map(group=>group.map(p=>p.index)),order.map(t=>[inputs.indexOf(t)]))
      const dutiesByTopic=order.map(t=>({...t,duty:'工作'+String.fromCharCode(0x5000+inputs.indexOf(t))+'甲',acceptance:[]}))
      const topicPins=pins.map((p,i)=>({...p,byDuty:true,owners:undefined,topics:topics(String.fromCharCode(0x5000+i)+'甲')}))
      assert.deepEqual(relevant(topicPins,dutiesByTopic).map(group=>group.map(p=>p.index)),order.map(t=>[inputs.indexOf(t)]))
    }
    const identical=inputs.map(t=>({...t,duty:normalize('共享文本'),acceptance:[]}))
    assert.throws(()=>relevant(pins,identical),/明确/)
  }
})

const changePressure=Number(process.env.CHANGE_PRESSURE||12)
assert.ok(Number.isInteger(changePressure)&&changePressure>0&&changePressure<=4096)
test('separate range owners in either order, preserve the selected owner on short replies',()=>{
  const verbs=['导出','查询','统计']
  for(let n=1;n<=changePressure;n++)for(const v of verbs)for(const other of verbs){
    if(v===other)continue
    const {apply,items,intent}=ledger()
    apply('订单'+v+'范围改成最近'+n+'天。')
    apply('就7天吧。')
    assert.match(items()[0][1],new RegExp(v+'范围为7天'))
    apply('订单'+other+'范围改为最近'+(n+1)+'天。')
    assert.equal(intent('就15天吧。').decision,true)
    apply('订单'+v+'范围改为最近'+(n+2)+'天。')
    assert.deepEqual(items(),[['R2','订单'+other+'范围改为最近'+(n+1)+'天',3],
      ['R1','订单'+v+'范围改为最近'+(n+2)+'天',4]])
  }
})
test('audience changes replace only the named restriction, preserve exclusions and additive grants',()=>{
  for(let n=1;n<=changePressure;n++)for(const phrase of ['改成仅财务可见','只允许财务查看','调整为只有财务能看']){
    const {apply,items}=ledger()
    const field='支付渠道'+n
    apply('新增'+field+'列，仅管理员可见，退款单不展示这一列。')
    apply('新增退款金额列，仅管理员可见。')
    apply(field+'列'+phrase+'。')
    const updated=items().find(([id])=>id==='R1')[1]
    assert.match(updated,/财务.*退款单不展示/)
    assert.doesNotMatch(updated,/管理员/)
    assert.deepEqual(items().find(([id])=>id==='R2'),['R2','新增退款金额列，仅管理员可见',2])
    apply('撤销上一条。')
    assert.deepEqual(items().find(([id])=>id==='R1'),['R1','新增'+field+'列，仅管理员可见，退款单不展示这一列',4])
  }
})
test('undo follows revision order, stays bound when source disappears, never drops a different field',()=>{
  for(let n=1;n<=changePressure;n++){
    const {apply,changes,items,intent}=ledger()
    apply(duration(90))
    apply('订单号保留前导零，同时加一列支付渠道。')
    assert.equal(intent('撤销上一条。').decision,true)
    apply('导出范围改为最近'+(n+100)+'天。')
    apply('撤销上一条。')
    assert.deepEqual(items().map(([id])=>id),['R2','R3','R1'])
    assert.match(items().at(-1)[1],/90天/)
    changes.splice(2,1)
    assert.deepEqual(items().map(([id])=>id),['R1','R2','R3'])
    assert.equal(items()[0][2],1)
  }
})

test('undo a deletion, rename and two revisions in order without pausing or touching another field',()=>{
  for(const text of ['取消改名','撤销刚才的修改','撤销刚才的改名']){
    assert.equal(controlIntent(text),undefined)
    assert.equal(controlIntent(text+'，暂停整个计划。')?.kind,'hold')
  }
  for(let n=1;n<=changePressure;n++){
    const {apply,items}=ledger()
    const field='支付渠道'+n
    apply(duration(90))
    apply('导出范围改成最近30天。')
    apply('导出范围改成最近7天。')
    apply('撤销刚才的修改。')
    apply('撤销上一条。')
    assert.match(items()[0][1],/90天/)
    apply('新增'+field+'列，仅管理员可见。')
    apply('删除'+field+'列。')
    assert.equal(items().length,1)
    apply('撤销上一条。')
    assert.equal(items().length,2)
    apply(field+'列改名为付款渠道。')
    assert.match(items()[1][1],/付款渠道/)
    apply(n%2?'取消改名。':'撤销刚才的改名。')
    assert.match(items()[0][1],/90天/)
    assert.ok(items()[1][1].includes(field+'列，仅管理员可见'))
  }
})
