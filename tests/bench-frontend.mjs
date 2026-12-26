// Measure only data preparation for cards. This is not an end-to-end UI timer.
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {teamRounds37} from '../frontend/chat/round-index.mjs'

function sample(count){
  const data={members:[{id:'agent'}],projects:[],group:[],workflows:[]}
  const anchors=[]
  for(let i=0;i<count;i++){
    const anchor='u:'+i
    anchors.push(anchor)
    data.group.push({key:anchor})
    for(let j=0;j<2;j++){
      const run=i+'-'+j
      data.projects.push({anchor,run,thread:run,member:'agent',status:'running'})
      data.group.push({key:'d:'+run,anchor,run,thread:run,kind:'user'},
        {key:'m:'+run,anchor,run,thread:run,kind:'reply',agent:'agent',text:'ok'})
    }
    if(i%4===0)data.workflows.push({anchor,state:'done'})
  }
  return {data,anchors}
}

// The old path already paid for a room index. Count only its per-card
// scans here, even though the new path includes building a fresh index.
function scans(data,anchors){
  let matches=0
  for(const anchor of anchors){
    matches+=data.group.filter(m=>m.anchor===anchor).length
    matches+=data.projects.filter(p=>p.anchor===anchor||!p.anchor&&p.run===undefined).length
    matches+=Number(!!data.workflows.find(w=>w.anchor===anchor))
  }
  return matches
}
function indexed(data,anchors){
  let matches=0
  for(const anchor of anchors){
    const {feeds,plans}=teamRounds37(data)
    const feed=feeds.get(anchor)
    matches+=feed.items.length+feed.projects.length+Number(plans.has(anchor))
  }
  return matches
}
for(const n of [100,1000]){
  const {data,anchors}=sample(n)
  // Each prompt owns a card. Only the four anchored messages, two jobs
  // and any matching plan are inside that card's collaboration feed.
  const expected=6*n+n/4
  const times=[[],[]]
  for(let i=0;i<12;i++){
    for(const id of i%2?[1,0]:[0,1]){
      const snapshot={...data}
      const fn=id?indexed:scans
      const start=performance.now()
      const actual=fn(snapshot,anchors)
      const ms=performance.now()-start
      assert.equal(actual,expected)
      if(i>=3)times[id].push(ms)
    }
  }
  const [before,after]=times.map(v=>v.sort((a,b)=>a-b)[4].toFixed(2))
  console.log(n+' cards, '+data.group.length+' messages, '+data.projects.length+' jobs, '+data.workflows.length+
    ' plans. Median of 9 runs: scans '+before+' ms, fresh index + lookups '+after+' ms.')
}
