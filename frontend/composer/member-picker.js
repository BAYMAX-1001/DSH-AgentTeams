// Keep a single controller per conversation. DSH mounts the header and
// composer independently and omits the header on a blank conversation.
const {createPortal}=require('react-dom')
const onLayout=React.useLayoutEffect||useEffect
const seats=new Map()
for(const [place,name] of [['bar','conversation.input.left'],['header','conversation.session.header.utilities']]){
  function Seat({sid}){
    const node=useRef(null)
    onLayout(()=>{
      if(!node.current)return
      const el=node.current
      const set=value=>{
        const next={...seats.get(sid),[place]:value}
        if(next.bar||next.header)seats.set(sid,next)
        else seats.delete(sid)
        fire('teamSeats',{sid})
      }
      set(el)
      return ()=>{if(seats.get(sid)?.[place]===el)set(null)}
    },[sid])
    return h('span',{ref:node,style:{display:'contents'},'data-team-seat':place})
  }
  hostSlot(ctx,place,{
    name,id:'local-agent-teams',order:-10,inject:sid=>({sid})
  },Seat)
}
function useSeats(sid){
  const [,redraw]=useState(0)
  onLayout(()=>{
    const sync=e=>{if(e.detail.sid===sid)redraw(n=>n+1)}
    changes.addEventListener('teamSeats',sync)
    if(seats.has(sid))redraw(n=>n+1)
    return ()=>changes.removeEventListener('teamSeats',sync)
  },[sid])
  return seats.get(sid)||{}
}
const toolIcon=kind=>h('svg',{width:17,height:17,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
  strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
  h('path',{d:kind==='mention'?'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm0-4v5a3 3 0 0 0 6 0v-1A10 10 0 1 0 18 20':
    kind==='follow'?'M8 4h9a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H9l-6 3V8a4 4 0 0 1 4-4h1m0 7h8m-4-4v8':
    'M16 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M8 12l4 4 9-12'}))
function MemberPicker({anchor,people,selected,pick,close,multi}){
  const list=useRef(null)
  const [mode,change]=useState('parallel')
  onLayout(()=>{
    const node=list.current,trigger=anchor.current
    if(!node||!trigger)return
    const doc=trigger.ownerDocument,win=doc.defaultView
    const card=trigger.closest('[data-composer-card]')||trigger
    const place=()=>{
      const r=trigger.getBoundingClientRect(),bounds=card.getBoundingClientRect()
      // Keep the draft readable while selecting a recipient.
      const up=bounds.top>=Math.min(265,people.length*54+52)||bounds.top>win.innerHeight-bounds.bottom
      const room=up?bounds.top:win.innerHeight-bounds.bottom
      Object.assign(node.style,{
        maxHeight:Math.max(60,Math.min(room-16,350))+'px',
        left:Math.max(10,Math.min(r.left-6,win.innerWidth-node.offsetWidth-10))+'px',
        top:up?'auto':(bounds.bottom+7)+'px',bottom:up?(win.innerHeight-bounds.top+7)+'px':'auto'
      })
    }
    const dismiss=e=>{if(!node.contains(e.target)&&!trigger.contains(e.target))close(false)}
    place()
    const current=node.querySelector('[aria-checked="true"]')||node.querySelector('.at-person')
    current?.focus({preventScroll:true})
    if(current)node.scrollTop=Math.max(0,current.offsetTop-node.clientHeight+current.offsetHeight)
    const observer=new ResizeObserver(place)
    observer.observe(card)
    win.addEventListener('resize',place)
    doc.addEventListener('scroll',place,true)
    doc.addEventListener('pointerdown',dismiss,true)
    doc.addEventListener('focusin',dismiss,true)
    return ()=>{
      observer.disconnect()
      win.removeEventListener('resize',place)
      doc.removeEventListener('scroll',place,true)
      doc.removeEventListener('pointerdown',dismiss,true)
      doc.removeEventListener('focusin',dismiss,true)
    }
  },[people.length])
  const keyboard=e=>{
    if(e.key==='Escape'||e.key==='Tab'){
      e.stopPropagation()
      if(e.key==='Escape')e.preventDefault()
      close(true)
      return
    }
    if(['Enter',' '].includes(e.key)){e.stopPropagation();return}
    if(!['ArrowDown','ArrowUp','End','Home'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    const items=[...list.current.querySelectorAll('button')]
    const i=items.indexOf(e.target)
    const next=e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length
    items[next]?.focus()
  }
  return h('div',{className:'at9 at-people notranslate',ref:list,role:'menu','aria-label':'选择团队成员',onKeyDown:keyboard},
    box('at-people-title',span('at9-fill','团队成员'),span('','共 '+people.length+' 人')),
    multi&&box('at26-guide',
      box('at26-choices',...Object.entries({parallel:'并行',relay:'接力',replace:'更换'}).map(([id,label])=>
        h('button',{type:'button',key:id,'aria-pressed':mode===id,onClick:()=>change(id)},label))),
      {parallel:'两人一起做，或分别填写要求。',relay:'等上一组完成后，再交给下一位。',replace:'只更换首位收件人，保留草稿。'}[mode]),
    ...people.map(a=>h('button',{type:'button',key:a.id,className:'at-person',role:'menuitemradio',
      'aria-checked':a.id===selected,'aria-label':a.name,onClick:()=>pick(a,multi?mode:'replace')},
      face(a,32),
      span('at9-fill',h('b',{className:'at9-ell'},a.name),
        h('small',{className:'at9-ell'},[dutyOf(a),a.model].filter(Boolean).join(' · '))),
      a.id===selected?span('at-selected','已选'):a.state&&span('at9-state '+a.state,statusName(a.state)))))
}
