import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {schema,settings,audit} from '../plugin/policy.js'
import {effortGuard,effortNotice} from '../plugin/group-effort.js'

function fixture(t,values={}){
  const d=new DatabaseSync(':memory:')
  t.after(()=>d.close())
  schema(d)
  const db={sql:(s,...args)=>d.prepare(s).run(...args),get:(s,...args)=>d.prepare(s).get(...args)}
  db.sql('INSERT INTO work_times VALUES(?,?,?,?,?,NULL,?,NULL)','run','slot','m','req',10,32)
  const link={project:{kind:'team'},thread:'first',run:'run',agent:'m',who:settings(values)}
  const events=[]
  const session={snapshotEvents:()=>events}
  const check=(name,args={})=>effortGuard(db,link,{name,arguments:args,agent:{session}})
  const notice=()=>effortNotice(db,link,session,{kind:'enter',messages:[]}).messages
  return {db,link,events,check,notice}
}

test('a worker shares its web allowance between searches and reads, independent of other runs',t=>{
  const {db,link,events,check,notice}=fixture(t,{groupSearchLimit:2})
  assert.equal(settings({}).groupSearchLimit,8)
  audit(db,'other','m','调用工具','web_search')
  audit(db,'first','m','调用工具','web_search')
  audit(db,'first','m','拒绝工具','web_fetch')
  assert.equal(check('web_fetch'),undefined)
  audit(db,'first','m','调用工具','web_fetch')
  assert.match(check('web_search'),/联网次数/)
  assert.equal(check('read'),undefined)
  const [hint]=notice()
  assert.equal(hint.source.kind,'agentteams-effort')
  events.push({type:'user/message',data:hint})
  assert.deepEqual(notice(),[])
  link.who=settings({groupSearchLimit:0})
  assert.equal(check('web_search'),undefined)
})

test('token threshold only gates tools on the relevant team member run',t=>{
  const {link,check,notice}=fixture(t,{groupTokenLimit:32})
  assert.match(check('write'),/Token/)
  assert.match(notice()[0].content[0].text,/直接交付/)
  link.run='another'
  assert.equal(check('write'),undefined)
  link.run='run'
  link.project.kind='task'
  assert.equal(check('write'),undefined)
  delete link.project
  assert.equal(check('write'),undefined)
})

test('identical successful lookups are reused until a new input, failed calls may retry',t=>{
  const {events,check}=fixture(t)
  const args={queries:['first','second']}
  events.push({type:'tool/call',data:{callId:'one',name:'web_search',arguments:JSON.stringify(args)}})
  const message={toolCallId:'one',isError:true}
  events.push({type:'tool/result',data:{message}})
  assert.equal(check('web_search',args),undefined)
  message.isError=false
  assert.match(check('web_search',args),/相同请求/)
  assert.equal(check('web_search',{...args,domain:'example.com'}),undefined)
  events.push({type:'user/message',data:{source:{kind:'user'}}})
  assert.equal(check('web_search',args),undefined)
})
