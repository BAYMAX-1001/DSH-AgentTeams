import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,item} from './dispatch-fixture.mjs'

const api='接口约定',old='订单设计 v2',latest='订单设计 v3'
const docs=[old,latest,api]
const tasks=[item('核对订单字段','乙'),item('排查后端错误','甲')]
async function setup(t){
  const f=fixture(t)
  const scope={session:'main',team:f.team,bindingId:f.room.group.current('main').bindingId,confirmed:true}
  for(const title of docs)await f.room.group.memory.act({...scope,op:'save',scope:'team',title,text:title+' 专用正文'})
  return f
}

const cases=[
  ['甲、乙依次阅读《接口约定》《订单设计 v3》，一人一份。',[api],[latest]],
  ['甲看《接口约定》，乙看《订单设计 v3》。两人再对照《订单设计 v2》。',[old,api],[old,latest]],
  ['《订单设计 v3》两个人都要读，《接口约定》只给甲。',[latest,api],[latest]],
  ['甲和乙都读《订单设计 v3》，但乙不必看《接口约定》，这份只有甲看。',[latest,api],[latest]],
  ['甲先看《接口约定》，乙先看《订单设计 v3》，然后交换阅读。',[latest,api],[latest,api]],
  ['甲看《接口约定》，乙看《订单设计 v3》，前者再看《订单设计 v2》。',[old,api],[latest]],
  ['甲负责查后端，乙负责核对字段。《订单设计 v3》由后者先看。',[],[latest]],
  ['甲先读《订单设计 v2》，改一下，甲只读《订单设计 v3》，乙读《接口约定》。',[latest],[api]],
  ['《订单设计 v2》仅供甲对照，甲和乙都以《订单设计 v3》为准。',[old,latest],[latest]],
  ['甲和乙各自先读《订单设计 v3》。甲还要阅读《接口约定》，乙还要阅读《订单设计 v2》。',[latest,api],[latest,old]],
  ['甲和乙都先读《订单设计 v2》，甲只读《订单设计 v3》。',[latest],[old]],
  ['《订单设计 v3》两人都要读，但乙不必读《订单设计 v3》。',[latest],[]],
  ['甲和乙都读《订单设计 v3》和《接口约定》，《接口约定》仅给乙。',[latest],[latest,api]],
  ['《接口约定》只给甲。',[api],[]],
  ['只给甲《接口约定》，乙读《订单设计 v3》。',[api],[latest]],
  ['甲和乙都读《接口约定》，《接口约定》仅甲阅读。',[api],[]],
  ['甲和乙都读《接口约定》，但这份乙不用看。',[api],[]],
  ['甲和乙都读《接口约定》，但乙不必读这份。',[api],[]],
  ['甲和乙都读《订单设计 v3》，《接口约定》仅限乙。',[latest],[latest,api]],
  ['甲和乙先读《接口约定》和《订单设计 v2》。甲改读《订单设计 v3》。',[api,latest],[api,old]],
  ['乙和甲分别读《订单设计 v3》和《接口约定》。然后交换阅读。',[latest,api],[latest,api]],
]
for(const [text,a,b] of cases)test('reader scope independent of dispatch order · '+text,async t=>{
  const f=await setup(t)
  f.user('q',text)
  const jobs=await f.send(tasks)
  await f.pending(2)
  for(const job of jobs){
    const expected=job.member==='甲'?a:b
    const report=f.room.group.workflow.materials.required(job.run)
    assert.deepEqual((report?.missing||[]).map(x=>x.name).sort(),[...expected].sort())
    const {prompt}=f.calls.find(c=>c.task.run===job.run)
    for(const doc of docs)if(!expected.includes(doc))assert.ok(!prompt.includes(doc+' 专用正文'))
  }
})

test('unclear references, readers or ordering never infer a reader from the task list',async t=>{
  const f=await setup(t)
  for(const [i,text] of [
    '甲和乙都读《订单设计 v3》，《接口约定》只给丙。',
    '甲和乙都读《订单设计 v3》，《接口约定》只给甲，《接口约定》只给乙。',
    '甲和乙都读《接口约定》和《订单设计 v3》，这份只给乙。',
    '甲和乙依次阅读《订单设计 v3》和《接口约定》。',
    '甲看《订单设计 v3》，后者读《接口约定》。',
    '甲、乙依次阅读《接口约定》《订单设计 v3》《订单设计 v2》，一人一份。',
    '甲先看《接口约定》和《订单设计 v3》，乙先看《订单设计 v2》，然后交换阅读。'
  ].entries()){
    f.user('q'+i,text)
    await assert.rejects(f.send(tasks),/负责人明确/)
  }
  assert.equal(f.calls.length,0)
})

test('exclusive images and superseded versions stay out of sibling requests',async t=>{
  const f=fixture(t)
  const image=name=>({type:'image',attachment:{name,mediaType:'image/png',bytes:3,attachmentId:name}})
  f.ctx.get=key=>key==='attachments'?{readImage:async()=>({data:Buffer.from('abc')})}:undefined
  f.user('q','甲读《草图 v2.png》，甲只读《草图 v3.png》，《原图.png》只给乙。',
    [image('草图 v2.png'),image('草图 v3.png'),image('原图.png')])
  await f.send(tasks)
  await f.pending(2)
  assert.equal(f.calls.find(c=>c.member.id===f.a).image.name,'草图 v3.png')
  assert.equal(f.calls.find(c=>c.member.id===f.b).image.name,'原图.png')
})

test('a named reader still needs live permission and a sibling keeps only the common source',async t=>{
  const f=await setup(t)
  const group=f.room.group,bindingId=group.current('main').bindingId
  const {id,version}=group.memory.list('main',bindingId).find(x=>x.title===api)
  f.user('q','《订单设计 v3》两人都读，《接口约定》只给甲。')
  await group.memory.act({session:'main',team:f.team,bindingId,confirmed:true,op:'pause',id,version})
  const [b,a]=await f.send(tasks)
  await f.pending(1)
  assert.equal((await f.wait(a)).status,'blocked')
  assert.match(group.workflow.materials.required(a.run).reason,/缺少当前读取权限/)
  assert.equal(f.calls[0].member.id,f.b)
  assert.deepEqual(group.workflow.materials.required(b.run).missing,[{name:latest,status:'unread'}])
  assert.doesNotMatch(f.calls[0].prompt,/接口约定 专用正文/)
})
