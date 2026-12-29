// Three-way merge for a captured UTF-8 file. No filesystem access, fuzzy
// patch search or winner chosen by completion order. When uncertain, leave
// the caller's current file untouched.
const maxBytes=2*1024*1024,maxLines=60000
const size='文件过大或修改范围过于复杂，无法安全合并。'
const format='文件内容或编码格式已变化，无法安全合并。'
const ambiguous='存在重复内容或段落移动，无法唯一定位修改。'
const overlap='多个成员修改了同一位置，无法自动合并。'
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])

// Only accept an alignment if it matches *all* possible shared occurrences.
// Its upper bound is sum(min(oldCount, newCount)). Every token with equal
// counts must then match in occurrence order. Such anchors can split runs of
// repeated lines into unambiguous smaller gaps. Never select an arbitrary
// LCS path when an anchor is crossed or a duplicate cannot be located.
function changes(base,next,work,lines){
  const edits=[],limit=work.journalLimit??Infinity
  const gap=(i,end,j,stop,depth)=>{
    work.left-=end-i+stop-j
    if(depth>12||work.left<0||edits.length>=limit)throw size
    const counts=new Map()
    let shared=0
    if(i<end&&j<stop){
      for(let k=i;k<end;k++)counts.set(base[k],(counts.get(base[k])||0)+1)
      for(let k=j;k<stop;k++){
        const n=counts.get(next[k])||0
        if(n>0)shared++
        counts.set(next[k],n-1)
      }
    }
    if(!shared){
      if(i!==end||j!==stop){
        // Split consecutive line replacements so that a sibling's change
        // to just one of these lines can be compared on its own.
        if(lines&&end-i===stop-j){
          if(edits.length+end-i>limit)throw size
          const block=end-i>1
          for(;i<end;i++,j++)edits.push({from:i,to:i+1,add:[next[j]],block})
        }else edits.push({from:i,to:end,add:next.slice(j,stop)})
      }
      return 0
    }
    let matches=0
    for(let a=i,b=j;a<end;a++){
      if(counts.get(base[a])!==0)continue
      while(b<stop&&counts.get(next[b])!==0)b++
      if(b===stop||base[a]!==next[b])throw ambiguous
      if(i!==a||j!==b)matches+=gap(i,a,j,b,depth+1)
      matches++
      i=a+1
      j=++b
    }
    if(!matches){
      // A journal can protect the *entire* ambiguous interval between
      // anchors. A three-way merge must never choose among repeated rows.
      if(!work.journalLimit)throw ambiguous
      edits.push({from:i,to:end,add:next.slice(j,stop)})
      return shared
    }
    if(i!==end||j!==stop)matches+=gap(i,end,j,stop,depth+1)
    if(matches!==shared)throw ambiguous
    return matches
  }
  gap(0,base.length,0,next.length,0)
  return edits
}

// The writer journal needs exact offsets, including the line terminators.
// Keep the last unterminated row distinct and bound allocation before split.
export function journalChanges(before,after,journalLimit){
  function rows(text){
    const list=[]
    for(let i=0;i<text.length;){
      if(list.length>=maxLines)throw size
      const lf=text.indexOf('\n',i),end=lf<0?text.length:lf+1
      list.push(text.slice(i,end))
      i=end
    }
    return list
  }
  try{
    const base=rows(before)
    return {base,edits:changes(base,rows(after),{left:1000000,journalLimit},true)}
  }catch(reason){
    if(reason!==size&&reason!==ambiguous)throw reason
  }
}

// Do not splice competing changes to a single number, word, or operator.
// Even distinct tokens require an unchanged separator between edits.
function tokens(s){
  if(s.length>16384)throw size
  return s.match(/[\p{L}\p{M}\p{N}_$]+|[ \t]+|[=+\-*\/%&|<>!^?:~.]+|./gsu)||[]
}

function combine(base,local,current,work,lines){
  const left=changes(base,local,work,lines),right=changes(base,current,work,lines)
  const out=[]
  let i=0,j=0,pos=0
  const use=edit=>{
    for(;pos<edit.from;pos++)out.push(base[pos])
    for(const value of edit.add)out.push(value)
    pos=edit.to
  }
  // A growing replacement can conceal an insertion at either end. Never
  // append the same line twice just because one side also edited a neighbor.
  const before=(a,b)=>{
    if(a.to<b.from)return true
    if(!lines||a.to!==b.from)return false
    const x=a.to-a.from,y=b.to-b.from
    if(x&&y)return a.add.length<=x&&b.add.length<=y
    if(!x&&!y)return false
    const [insert,replace]=x?[b,a]:[a,b]
    return !replace.block&&replace.add.length===1&&!insert.add.includes(replace.add[0])
  }
  while(i<left.length||j<right.length){
    const x=left[i],y=right[j]
    if(!y||x&&before(x,y)){use(x);i++;continue}
    if(!x||before(y,x)){use(y);j++;continue}
    if(x.from!==y.from||x.to!==y.to)throw overlap
    if(equal(x.add,y.add))use(x)
    else if(lines&&x.to===x.from+1&&x.add.length===1&&y.add.length===1){
      const row=combine(tokens(base[x.from]),tokens(x.add[0]),tokens(y.add[0]),work,false)
      use({...x,add:[row.join('')]})
    }else throw overlap
    i++;j++
  }
  for(;pos<base.length;pos++)out.push(base[pos])
  return out
}

export function mergeText(base,local,current){
  const all=[base,local,current]
  for(const text of all){
    if(typeof text!=='string')return {ok:false,reason:format}
    if(text.length>maxBytes||Buffer.byteLength(text)>maxBytes)return {ok:false,reason:size}
    if(!text.isWellFormed()||text.includes('\0'))return {ok:false,reason:format}
    let count=1
    for(let at=text.indexOf('\n');at>=0;at=text.indexOf('\n',at+1))
      if(++count>maxLines)return {ok:false,reason:size}
  }
  if(local===current||local===base)return {ok:true,text:current}
  if(current===base)return {ok:true,text:local}
  if(all.some(s=>!s.trim()))return {ok:false,reason:overlap}
  const bom=base.startsWith('\uFEFF')?'\uFEFF':''
  const eol=all.some(s=>s.includes('\r'))?'\r\n':'\n'
  if(all.some(s=>s.startsWith('\uFEFF')!==!!bom||eol==='\r\n'&&/\r(?!\n)|(?<!\r)\n/.test(s)))
    return {ok:false,reason:format}
  try{
    const [a,b,c]=all.map(s=>s.slice(bom.length).split(eol))
    const merged=combine(a,b,c,{left:1000000},true)
    if(merged.length>maxLines)throw size
    const text=bom+merged.join(eol)
    if(Buffer.byteLength(text)>maxBytes)throw size
    return {ok:true,text}
  }catch(reason){
    if(typeof reason!=='string')throw reason
    return {ok:false,reason}
  }
}

// After a verified refresh the caller may already have copied a changed
// block and edited the very next line. Against the old base these look
// like one growing replacement. Accept only one-for-one substitutions in
// the refreshed version, outside every row the peer added or replaced.
// No content is synthesized here. Unrefreshed drafts still use mergeText.
export function mergeRefreshed(base,local,current){
  const result=mergeText(base,local,current)
  if(result.reason!==overlap||!base.trim()||!local.trim()||!current.trim())return result
  const a=base.split('\n'),b=local.split('\n'),c=current.split('\n')
  if(b.length!==c.length||a.length===c.length)return result
  try{
    const work={left:1000000},replacements=new Set()
    for(const {from,to,add} of changes(c,b,work,true)){
      if(add.length!==to-from)return result
      for(const line of add)replacements.add(line)
    }
    let shift=0
    for(const {from,to,add} of changes(a,c,work,true)){
      if(add.some((line,n)=>line!==b[from+shift+n]))return result
      for(let i=from;i<to;i++)if(replacements.has(a[i]))return result
      shift+=add.length-(to-from)
    }
    return {ok:true,text:local}
  }catch(reason){
    if(reason!==size&&reason!==ambiguous)throw reason
    return result
  }
}
