import test from 'node:test'
import assert from 'node:assert/strict'
import {TeamQueue} from '../plugin/team-queue.js'
import {taskContext} from '../plugin/team-context.js'
import {DatabaseSync} from 'node:sqlite'

const create=(queue,id,team='team')=>{
  const c=new AbortController()
  return {ticket:queue.create(team,id,c.signal),cancel:()=>c.abort()}
}
test('two active workspace tasks per team, FIFO by request and isolated teams',async()=>{
  const q=new TeamQueue()
  const [a,b,c,d]=['a','b','c','d'].map(id=>create(q,id).ticket)
  await a.enter();await b.enter()
  const wait=c.enter(),last=d.enter()
  assert.equal(c.enter(),wait)
  assert.equal(q.state('c').position,1)
  assert.equal(q.state('d').position,2)
  const separate=create(q,'e','other').ticket
  await separate.enter()
  a.park();await wait
  assert.ok(q.state('a').paused)
  const again=a.enter()
  assert.equal(q.state('a').position,2)
  b.close();await last
  assert.equal(q.state('a').position,1)
  c.close();await again
  for(const t of [a,d,separate])t.close()
  assert.equal(q.teams.size+q.projects.size,0)
})
test('queued cancellation never dispatches, while active cancellation must drain',async()=>{
  const q=new TeamQueue(1)
  const a=create(q,'a'),b=create(q,'b'),c=create(q,'c')
  await a.ticket.enter()
  const p=b.ticket.enter(),finish=c.ticket.enter()
  b.cancel()
  await assert.rejects(p,{name:'AbortError'})
  assert.equal(q.state('c').position,1)
  a.cancel()
  assert.ok(q.state('c').queued)
  a.ticket.close();await finish
  c.ticket.park()
  c.cancel()
  await assert.rejects(c.ticket.enter(),{name:'AbortError'})
  assert.equal(q.teams.size+q.projects.size,0)
})
test('task conversation can see only its own latest run, not private or worker mail',()=>{
  const sql=new DatabaseSync(':memory:')
  sql.exec('CREATE TABLE threads(id,owner,title,status,run,snapshot);CREATE TABLE messages(seq INTEGER PRIMARY KEY,thread,data);CREATE TABLE stages(run,agent,state,info,seq)')
  const db={get:(s,...a)=>sql.prepare(s).get(...a),all:(s,...a)=>sql.prepare(s).all(...a)}
  sql.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?)').run('a','t','check','done','r2',JSON.stringify({agents:[{id:'m',name:'worker'}]}))
  for(const [id,run,text,mailId] of [['a','r1','prior'],['b','r2','cross'],['a','r2','other members','mail'],['a','r2','real answer']]){
    sql.prepare('INSERT INTO messages(thread,data) VALUES(?,?)').run(id,JSON.stringify({kind:'reply',run,text,agentId:'m',mailId}))
  }
  const route={thread:'a',team:'t',kind:'task',run:'r2'}
  const context=taskContext(db,route)
  assert.match(context,/real answer/)
  assert.doesNotMatch(context,/prior|cross|other members/)
  for(const patch of [{kind:'assistant'},{kind:'team'},{team:'z'},{run:'r1'},{denied:'inactive'}])assert.equal(taskContext(db,{...route,...patch}),'')
  sql.close()
})
