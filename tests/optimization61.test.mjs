import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture} from './dispatch-fixture.mjs'
import {fileVeto} from '../plugin/policy.js'
import {readStamp,unchangedReads} from '../plugin/read-proof.js'
import {leanContext,setContextMode,efficiencyHints} from '../plugin/workspace-efficiency.js'

test('workspace context preferences are opt-in, isolated, and reject stale bindings',async t=>{
  const {room}=fixture(t),r=room.group.current('main')
  assert.equal(leanContext(room.db,r),false)
  const p={session:'main',team:r.team,bindingId:r.bindingId,workspaceId:r.workspaceId,lean:true}
  await assert.rejects(setContextMode(room,{...p,bindingId:'stale'}))
  await assert.rejects(setContextMode(room,{...p,lean:'no'}))
  await setContextMode(room,p)
  assert.equal(leanContext(room.db,r),true)
  assert.equal(leanContext(room.db,{...r,workspaceId:'other'}),false)
  await setContextMode(room,{...p,lean:false})
  assert.equal(leanContext(room.db,r),false)
})
test('duplicate suggestions respect original member, request and rework boundaries',()=>{
  const projects=[{},{},{member:'b'},{receipt:{previousRun:'0'}},{anchor:'u:b'},{workflow:'w'}]
    .map((x,i)=>({run:String(i),member:'a',anchor:'u:a',dispatchState:'sent',...x}))
  const group=projects.map(p=>({run:p.run,text:'same',kind:'user'}))
  const rows=efficiencyHints({projects,group},[{run:'1',repeats:3}])
  assert.deepEqual(rows.get('u:a'),{reads:3,dispatches:1})
  assert.deepEqual(rows.get('u:b'),{reads:0,dispatches:0})
})
test('read evidence is single-request, range-specific and fails closed on changed or absent input',t=>{
  const {path}=fixture(t)
  const dest=join(path,'readable.txt'),args={file_path:'readable.txt',offset:1}
  writeFileSync(dest,'original')
  const stamp=readStamp(path,args,fileVeto)
  assert.match(stamp,/^[a-f0-9]{64}$/)
  assert.notEqual(stamp,readStamp(path,{...args,offset:2},fileVeto))
  assert.equal(readStamp(path,{path:'../other'},fileVeto),undefined)
  const db={all:()=>[{name:'read',request:'r',stamp}]}
  const events=[{type:'user/message',data:{source:{kind:'user',rpcId:'r'}}},
    {type:'tool/call',data:{name:'read',arguments:JSON.stringify(args)}}]
  assert.equal(unchangedReads(db,'test',path,events,fileVeto),true)
  assert.equal(unchangedReads(db,'test',path,events.slice(1),fileVeto),false)
  assert.equal(unchangedReads({all:()=>[{stamp:null}]},'test',path,events,fileVeto),false)
  writeFileSync(dest,'modified')
  assert.equal(unchangedReads(db,'test',path,events,fileVeto),false)
})
