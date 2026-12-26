import test from 'node:test'
import assert from 'node:assert/strict'
import {teamRounds37} from '../frontend/chat/round-index.mjs'
import {leaderInbox80} from '../frontend/panel/inbox-model.mjs'
import {deliveryIndex46, filterDeliveries46} from '../frontend/delivery/file-index.mjs'

const room=()=>({sessionId:'s',bindingId:'b',members:[{id:'writer'}],group:[],projects:[],workflows:[]})
const reply=(key,anchor,run)=>({key,anchor,run,thread:run,kind:'reply',text:'OK',agent:'writer'})
const file=(key,version)=>({...reply(key,'u:a','a'),media:[{index:0,name:'设计.md'}],fileVersions:[version]})

test('indexed cards match the original per-anchor filter even for late and standalone replies',()=>{
  const d=room()
  for(let i=0;i<200;i++){
    const anchor='u:'+i
    d.group.push({key:anchor})
    for(let n=1;n<=2;n++){
      const run=i+'-'+n
      d.projects.push({anchor,run,thread:run,member:'writer'})
      d.group.push({key:'in:'+run,anchor,run,kind:'user'})
    }
    if(i%2===0)d.workflows.push({anchor,id:i,state:'done'})
  }
  for(const {anchor,run} of [...d.projects].reverse())d.group.push(reply('m:'+run,anchor,run))
  d.workflows.push({anchor:'u:0',id:'later',state:'pending'})
  d.projects.push({run:'solo'},{anchor:'w:plan',run:'plan'})
  d.group.push({key:'m:solo',mine:true,kind:'user',anchor:'r:solo',run:'solo'},reply('m:p','w:plan','plan'))
  const before=structuredClone(d)
  const index=teamRounds37(d)
  assert.equal(index.feeds.size,202)
  for(const [anchor,feed] of index.feeds){
    const direct=anchor.startsWith('r:')?anchor.slice(2):undefined
    assert.deepEqual(feed.items,d.group.filter(m=>m.anchor===anchor))
    assert.deepEqual(feed.projects,d.projects.filter(p=>p.anchor===anchor||!p.anchor&&p.run===direct))
    assert.equal(index.plans.get(anchor),d.workflows.find(w=>w.anchor===anchor))
  }
  assert.equal(index.owners.get('m:1-1'),index.rounds.get('u:1'))
  assert.equal(index.rounds.get('u:0').pending,true)
  assert.equal(index.rounds.has('w:plan'),false)
  assert.deepEqual(d,before)
})

test('repeated card lookups do not rescan a room and new or ambiguous records stay isolated',()=>{
  const d=room()
  d.group=[{key:'u:a'},reply('m:a','u:a','a')]
  d.projects=[{anchor:'u:a',run:'a',thread:'a'}]
  let scans=0
  for(const rows of [d.group,d.projects,d.workflows]){
    rows[Symbol.iterator]=function(){scans++;return Array.prototype.values.call(this)}
  }
  const index=teamRounds37(d),initial=scans
  for(let i=0;i<500;i++)assert.equal(teamRounds37(d).feeds.get('u:a').items[0],d.group[1])
  assert.equal(scans,initial)
  d.group.push(reply('m:b','u:a','a'))
  assert.equal(teamRounds37(d).feeds.get('u:a').items.length,2)
  d.projects.push({...d.projects[0]})
  assert.equal(teamRounds37(d).runs.get('a'),null)
  assert.equal(teamRounds37(d).owners.has('m:a'),false)
  d.workflows.push({anchor:'u:a',state:'done'})
  assert.equal(teamRounds37(d).plans.get('u:a'),d.workflows[0])
  const other={...room(),sessionId:'s2',group:[{key:'u:a'}]}
  assert.equal(teamRounds37(other).feeds.has('u:a'),false)
  assert.notEqual(teamRounds37(d),index)
})

test('file index reuses versions across queries, invalidates on append, withdrawal and replacement',()=>{
  const d=room()
  d.group=[file('m:1',1)]
  const first=deliveryIndex46(d)
  assert.equal(deliveryIndex46(d),first)
  assert.equal(filterDeliveries46(first,'不存在').groups.length,0)
  assert.equal(filterDeliveries46(first,'设计').groups[0][1].length,1)
  d.group.push(file('m:2',2))
  assert.deepEqual(deliveryIndex46(d)[0][1].map(v=>v.f.ordinal),[2,1])
  d.group=[d.group[0],{...d.group[1],deleted:true}]
  assert.deepEqual(deliveryIndex46(d)[0][1].map(v=>v.f.ordinal),[1])
  const next={...d,group:d.group.map(m=>({...m,deleted:true}))}
  assert.equal(deliveryIndex46(next).length,0)
  assert.equal(deliveryIndex46(d).length,1)
})

test('leader inbox reuses one snapshot and drops closed, superseded or withdrawn work',()=>{
  const d=room()
  const current=s=>s==='running'
  const inspect=data=>leaderInbox80(data,teamRounds37(data),current)
  d.group=[{key:'u:a',delivery80:{closed:false}},
    {key:'u:b',followup:{kind:'repair',anchor:'u:a',nextRun:'run'}},
    {key:'u:c',deleted:true,followup:{state:'choose',anchor:'u:a'}}]
  d.projects=[{anchor:'u:a',run:'run',status:'running'},
    {anchor:'u:a',run:'old',status:'approval',receipt:{state:'replaced'}},
    {anchor:'u:a',run:'warn',execution:{monitor:{level:'danger'}}}]
  const result=inspect(d)
  assert.equal(inspect(d),result)
  assert.deepEqual(result.follow.map(m=>m.key),['u:b'])
  assert.deepEqual(result.issues.map(p=>p.run),['warn'])
  assert.equal(result.total,3)
  d.group=[{key:'u:a',delivery80:{closed:true}},...d.group.slice(1)]
  assert.equal(inspect(d).total,0)
  assert.equal(result.total,3)
})
