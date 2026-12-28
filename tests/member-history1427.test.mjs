import {memberHistory} from '../examples/member-history.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

const layout={nodes:{one:{kind:'pane',tabs:['a','b','panel']},two:{kind:'pane',tabs:['c']}},
  tabs:{a:{kind:'subagentchat'},b:{kind:'subagentchat'},c:{kind:'subagentchat'},panel:{kind:'team'}}}
const focus=tabId=>({ops:[{type:'focusTab',tabId}],inverse:[{type:'restoreFocus',id:tabId}]})

test('member history bounds open/close operations and coalesces only a pure same-pane focus chain',()=>{
  let history={entries:[],cursor:0}
  const first=focus('a')
  for(let i=0;i<60000;i++){
    const e=i?focus(i%2?'b':'a'):first
    history=memberHistory(layout,{entries:[...history.entries,e],cursor:history.cursor+1})
    assert.equal(history.cursor,1)
    assert.equal(history.entries[0].ops,e.ops)
    assert.equal(history.entries[0].inverse,first.inverse)
  }
  for(let i=0;i<60000;i++){
    const action=i%2?{type:'closeTab',tabId:'b'}:{type:'openTab',tab:layout.tabs.b}
    history=memberHistory(layout,{entries:[...history.entries,{ops:[action],inverse:[{i}]}],cursor:history.cursor+1})
    assert.ok(history.cursor<=256)
  }
  assert.equal(history.entries[0].inverse[0].i,60000-256)
  assert.equal(history.cursor,256)
})
test('unrelated tabs, different panes, structural edits and undo branches stay separate',()=>{
  for(const entries of [[focus('a'),focus('c')],[focus('a'),focus('panel')],[focus('panel'),focus('b')],
    [focus('a'),{ops:[...focus('b').ops,{type:'moveTab'}]}]]){
    const value={entries,cursor:2}
    assert.equal(memberHistory(layout,value),value)
  }
  const undone={entries:[focus('a'),focus('b')],cursor:1}
  assert.equal(memberHistory(layout,undone),undone)
  const other={entries:Array.from({length:300},()=>focus('panel')),cursor:300}
  assert.equal(memberHistory(layout,other),other)
})
