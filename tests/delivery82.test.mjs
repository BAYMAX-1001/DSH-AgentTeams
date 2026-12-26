import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {fixture,item} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {dispatch} from '../plugin/index.js'
import {confirmDelivery} from '../plugin/delivery-close.js'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {formalArchive97,deliveryArchive82,deliveryDiff82,filterDeliveries46} from '../frontend/delivery/file-index.mjs'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const slice=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to,source.indexOf(from)))
const shipped=slice('function scope43(','function display43(')+slice('function DeliveryFiles(','function GroupFeed(')
const archive=data=>deliveryArchive82(data,teamRounds37(data))
const scope={sid:'main',team:'team',bindingId:'b'}
const name='简报.md'
const attachment=(key,ordinal,other={})=>({key,version:0,time:ordinal,name:'我',mine:true,text:'需求'+ordinal,
  media:[{name,index:0,type:'file',bytes:3}],fileVersions:{0:ordinal},...other})
const reply=(ordinal,anchor='u:a')=>attachment('m:'+ordinal,ordinal,{kind:'reply',mine:false,anchor,thread:'t',run:'job',
  name:'作者',agent:'a',text:'交付稿'})
const room=()=>({sessionId:'main',kind:'team',team:'team',bindingId:'b',canPost:true,members:[],
  group:[attachment('u:a',1,{delivery80:{closed:true,closedAt:7}}),attachment('u:b',2),reply(3)],
  projects:[{run:'job',member:'a',anchor:'u:a',thread:'t'}]})
test('formal handoffs group revisions per request without altering originals or naming uploaded evidence as deliverables',()=>{
  const file=(name,time,key='a',title='生成订单设计文档',mine=false)=>[name,[{f:{name},folder:{key,title},item:{time,mine}}]]
  const raw=[file('设计.md',1),file('设计_v2.md',2),file('设计（第 3 版）.md',3),file('设计_v2.md',4),file('设计.md',5,'b'),
    file('image.png',6),file('evidence.json',7),file('临时文件.md',8),file('我上传的文档.md',9,'a','上传',true),
    file('测试用例.csv',10),file('report.html',11),file('results.json',12,'b','请输出 results.json')]
  const original=structuredClone(raw)
  const list=formalArchive97(raw)
  assert.deepEqual(list.map(([n])=>n),['设计.md','设计.md','测试用例.csv','report.html','results.json'])
  assert.deepEqual(list[0][1].map(r=>r.displayName),['设计_v2_r2.md','设计_v3.md','设计_v2.md','设计_v1.md'])
  assert.deepEqual(raw,original)
})

function client(latest,api){
  return runInNewContext(shipped+'\n;compareEditions82',{right:null,latest,api,teamRounds37,atob,TextDecoder})
}

test('request folders retain original ordinals and isolate searches, followups and ambiguous work',()=>{
  const d=room(),all=archive(d)
  assert.equal(archive(d),all)
  assert.deepEqual(all.map(([name,vs])=>[name,vs[0].folder.key,vs[0].folder.closed,vs.map(v=>v.f.ordinal)]),
    [[name,'u:a',true,[3,1]],[name,'u:b',false,[2]]])
  const find=(...args)=>filterDeliveries46(all,...args).groups.map(([,vs])=>vs.map(v=>v.f.ordinal))
  assert.deepEqual(find('简报','many'),[[3,1]])
  assert.deepEqual(find('需求2','many'),[])
  assert.deepEqual(find('需求1','team','request'),[[3]])
  assert.deepEqual(find('作者','many'),[[3]])
  assert.deepEqual(find('','mine'),[[1],[2]])
  d.group.push(attachment('u:c',4,{followup:{anchor:'u:a'}}),attachment('a:summary',5,{mine:false,replyTo:'u:c'}))
  assert.deepEqual(archive(d)[0][1].map(v=>v.f.ordinal),[5,4,3,1])
  d.group=[...d.group,{...reply(6),thread:'wrong'},reply(7,'u:b'),{...reply(8),agent:'other'}]
  assert.deepEqual(archive(d).map(([,vs])=>vs.length),[1,1,1,4,1])
  d.projects=[...d.projects,{...d.projects[0]}]
  assert.equal(archive(d).find(([,vs])=>vs[0].folder.key==='u:a')[1].length,3)
  d.group=d.group.map(m=>m.key==='u:a'?{...m,deleted:true}:m)
  assert.ok(archive(d).every(([,vs])=>!vs[0].folder.closed&&!vs.some(v=>v.f.ordinal===1)))
})

test('direct requests and standalone plans have independent histories',()=>{
  const d=room()
  d.group=[attachment('m:1',1,{kind:'user',thread:'t',run:'job',anchor:'r:job'}),reply(2,'r:job'),
    {...reply(3,'w:solo'),run:'x'},{...reply(4,'w:solo'),run:'x'}]
  d.projects=[{...d.projects[0],anchor:null},{...d.projects[0],anchor:'w:solo',run:'x'}]
  d.workflows=[{anchor:'w:solo',goal:'独立计划'}]
  assert.deepEqual(archive(d).map(([,vs])=>[vs[0].folder.key,vs[0].folder.title,vs.length]),
    [['w:solo','独立计划',2],['r:job','需求1',2]])
})

test('real rework files compare through authorized reads and move with confirmation and reopening',async t=>{
  const f=fixture(t)
  f.user('root','本期简报')
  const [first]=await f.send([item('写简报')])
  await f.pending(1)
  await f.end('已派发')
  const deliver=async(job,text)=>{
    const {task}=f.calls.find(c=>c.task.run===job.run)
    writeFileSync(join(prepare(f.db,task),'deliverables',name),text)
    await f.deliver(job,'deliverables/'+name)
    await f.end('已完成')
  }
  await deliver(first,'标题\n原文\n结尾')
  const next=await f.act(first,'rework',{text:'修正文案'})
  await f.pending(2)
  await deliver(next,'标题\n修订\n结尾')
  let data=await f.room.sessionInfo('main')
  const route={sid:'main',team:f.team,bindingId:data.bindingId}
  const history=()=>archive(data)[0][1]
  const [target,base]=history()
  assert.equal(archive(data).length,1)
  assert.deepEqual(history().map(v=>v.f.ordinal),[2,1])
  assert.equal(target.folder.pending,true)
  const compare=client(()=>data,(action,params)=>dispatch(f.db,f.flow,null,{...params,action},{team:f.room}))
  const result=await compare(route,base,target,new AbortController().signal)
  assert.deepEqual(Array.from(result.lines,v=>[v.remove,v.number,v.text]),[[true,2,'原文'],[false,2,'修订']])
  for(const op of ['close','reopen']){
    const {version,revision}=history()[0].folder.prompt.delivery80
    await confirmDelivery(f.room.group,{...route,session:'main',anchor:'u:root',version,revision,confirmed:true,op})
    data=await f.room.sessionInfo('main')
    assert.equal(history()[0].folder.closed,op==='close')
    assert.equal(history().length,2)
  }
})

test('comparison rechecks both attachments after streaming and refuses a different request or binding',async()=>{
  let data=room()
  const [[,[target,base]],[,[other]]]=archive(data),calls=[]
  const compare=client(()=>data,async(action,params)=>{
    calls.push({action,...params})
    return {...base.item.media[0],data:Buffer.from(params.key==='u:a'?'旧':'新').toString('base64')}
  })
  const signal=new AbortController().signal
  await assert.rejects(compare(scope,other,target,signal),/归属/)
  await assert.rejects(compare({...scope,bindingId:'other'},base,target,signal),/失效/)
  assert.equal(calls.length,0)
  const result=await compare(scope,base,target,signal)
  assert.equal(result.added,1)
  assert.deepEqual(calls.map(v=>[v.action,v.ordinal,v.key]),[['groupSharedFile',1,'u:a'],['groupFile',undefined,'m:3']])
  const pending=compare(scope,base,target,signal)
  data={...data,group:data.group.slice(1)}
  await assert.rejects(pending,/失效/)
})

test('large or binary editions retain metadata without automatic download and invalid UTF-8 never becomes a diff',async()=>{
  const d=room()
  let count=0
  const compare=client(()=>d,async()=>{count++;return {...d.group[0].media[0],data:'////'}})
  for(const [file,size,message] of [['大文件.txt',262145,/256 KB/],['报告.pdf',3,/格式/],[name,3,/格式/]]){
    d.group=d.group.map(m=>({...m,media:[{...m.media[0],name:file,bytes:size}]}))
    const [target,base]=archive(d)[0][1]
    assert.match((await compare(scope,base,target,new AbortController().signal)).notice,message)
    assert.equal(count,file===name?2:0)
  }
})

test('line comparison aligns insertions, repeated lines and deletions and bounds work and output',()=>{
  assert.deepEqual(deliveryDiff82('A\r\nB\r\nB\r\nC','A\nD\nB\nB'),{added:1,removed:1,lines:[
    {remove:false,number:2,text:'D'},{remove:true,number:4,text:'C'}]})
  assert.deepEqual(deliveryDiff82('',''),{added:0,removed:0,lines:[]})
  assert.equal(deliveryDiff82('a\n'.repeat(1100),'b\n'.repeat(1100)),null)
  const diff=deliveryDiff82('','新增\n'.repeat(200)+'结束')
  assert.equal(diff.added,201)
  assert.equal(diff.lines.length,160)
  assert.equal(deliveryDiff82('A','A\n').added,1)
})
