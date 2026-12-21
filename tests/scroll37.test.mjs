import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
function fixture(){
  const begin=source.indexOf('const roundCache37='),end=source.indexOf('function GroupFeed(',begin)
  assert.ok(begin>0&&end>begin,'round helpers precede GroupFeed in client.js')
  let state,cleanup
  return runInNewContext(source.slice(begin,end)+'\n;({teamRounds37,roundExcerpt37,TeamRound37,foldNative37})',{
    React:{Fragment:'fragment'},h:(type,props,...children)=>({type,props,children}),face:a=>a.id,
    useState:()=>[state,v=>{state=v}],onLayout:fn=>{cleanup?.();cleanup=fn()}
  })
}
const room=()=>({
  sessionId:'room',kind:'team',canPost:true,members:[{id:'a',name:'甲'},{id:'b',name:'乙'}],
  projects:[{run:'x',status:'done'},{run:'p',anchor:'u:q',status:'done'}],
  group:[
    {key:'m:1',kind:'user',mine:true,anchor:'r:x',run:'x'},
    {key:'m:2',kind:'reply',agent:'b',anchor:'r:x',text:'初稿'},
    {key:'u:q'},{key:'a:draft',agent:'a',text:'准备派发'},
    {key:'m:3',kind:'user',mine:false,anchor:'u:q',run:'p'},
    {key:'m:4',kind:'reply',agent:'b',anchor:'u:q',text:'协作结果'},
    {key:'a:end',agent:'a',text:'负责人总结'},
    ...Array.from({length:5},(_,i)=>[{key:'u:'+i},{key:'a:'+i,agent:'a',text:'新回复'}]).flat(),
    {key:'m:5',kind:'reply',agent:'b',anchor:'r:x',text:'最终答复'},
    {key:'m:6',kind:'reply',agent:'a',anchor:'r:x',deleted:true,text:'已删除'},
    {key:'m:7',kind:'reply',agent:'a',anchor:'w:outside',text:'计划面板'}
  ]
})
test('five recent prompts stay open and duplicate or late replies cannot create extra rounds',()=>{
  const data=room(),before=structuredClone(data),{teamRounds37,roundExcerpt37}=fixture()
  const {rounds,tails}=teamRounds37(data)
  assert.equal(rounds.size,7)
  assert.deepEqual([...rounds.values()].map(r=>r.compact),[true,true,false,false,false,false,false])
  assert.equal(rounds.get('r:x').people.size,1)
  assert.equal(rounds.get('r:x').people.get('b').text,'最终答复')
  assert.equal(tails.get('a:end'),rounds.get('u:q'))
  assert.equal(tails.get('a:end').people.size,2)
  assert.equal(tails.get('a:end').people.get('a').text,'负责人总结')
  assert.equal(roundExcerpt37('## **结果**\n[附件](https://example.test/x)'),'结果 附件')
  assert.equal([...roundExcerpt37('🪁'.repeat(100))].length,69)
  assert.deepEqual(data,before)
})
test('unfinished, failed or approval work always stays visible, including active plans',()=>{
  const {teamRounds37}=fixture()
  for(const status of ['running','approval','blocked','failed','interrupted','queued','recovering']){
    const data=room()
    data.projects[0].status=status
    assert.equal(teamRounds37(data).rounds.get('r:x').compact,false,status)
  }
  const data=room()
  data.workflows=[{anchor:'u:q',state:'active'}]
  assert.equal(teamRounds37(data).rounds.get('u:q').compact,false)
})
test('toggle restores original children and stays scoped to the team and round',()=>{
  const {TeamRound37}=fixture(),data=room(),children={full:'body'}
  const props={sid:'room',data,anchor:'r:x',direct:'x',children}
  let card=TeamRound37(props)
  assert.equal(card.children[1],null)
  const toggle=()=>card.children[0].children[0].props.onClick()
  toggle()
  card=TeamRound37(props)
  assert.equal(card.children[1],children)
  toggle()
  assert.equal(TeamRound37(props).children[1],null)
  assert.equal(TeamRound37({...props,sid:'other'}),children)
  assert.equal(TeamRound37({...props,data:{...data,kind:'task'}}),children)
  assert.equal(TeamRound37({...props,anchor:'u:q',direct:null}),children,'the native tail owns a mixed round')
  assert.equal(TeamRound37({...props,anchor:'w:outside',direct:null}),children)
})
test('native fold and cleanup affect only the current turn, leaving other sessions untouched',()=>{
  const {TeamRound37}=fixture(),data=room(),children={files:true}
  const node=(kind,turn,prev)=>({dataset:{chatTurn:turn,chatFlowKind:kind},previousElementSibling:prev,
    closest:()=>({dataset:{conversationSession:'room'}}),setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},
    hasAttribute:()=>false,querySelector:()=>({dataset:{groupMessage:'u:q'}})})
  const other=node('assistant-step','1'),prompt=node('user','2',other)
  const answer=node('assistant-step','2',prompt),row=node('turn-tail','2',answer)
  const props={sid:'room',data,item:data.group.find(m=>m.key==='a:end'),row,children}
  for(const side of ['previousElementSibling','nextElementSibling']){
    const failed=node('turn-tail','2',answer)
    failed[side]=node('turn-error','2',answer)
    assert.equal(TeamRound37({...props,row:failed}),children,'host error keeps the answer and attachments visible')
  }
  const card=TeamRound37(props)
  assert.equal(card.children[1],null)
  assert.deepEqual([other,prompt,answer,row].map(n=>n['data-at37-fold']),[undefined,'prompt','body','tail'])
  card.children[0].children[0].props.onClick()
  assert.equal(TeamRound37(props).children[1],children)
  for(const el of [prompt,answer,row])assert.equal(el['data-at37-fold'],undefined)
})
test('visible scrollbar targets only the team dock inside the host scrollport',()=>{
  assert.match(source,/\[data-conversation-scroll\]:has\(\[data-at37-team\]\)::-webkit-scrollbar\{width:13px/)
  assert.match(source,/['"]data-at37-team['"]\s*:/)
  assert.match(source,/h\(TeamRound37,\{sid,data,anchor,direct\}/)
  assert.match(source,/h\(TeamRound37,\{sid,data,item,row\}/)
})
