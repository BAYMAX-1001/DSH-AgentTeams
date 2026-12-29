import {journalChanges} from './group-text-merge.js'

// The last DSH observation proves which version can be replaced. It does not
// prove that the submitted draft kept changes made before that observation.
// Keep a bounded journal of positions, never additional copies of file text.
const pathsLimit=512,editsLimit=4096,globalLimit=16384,changesLimit=256
const bytesLimit=2*1024*1024

// Hunks are applied right-to-left so their offsets refer to the old text.
// Keep untouched lines between edits. Oversized/fragmented changes become
// opaque: an overlapping reader can still submit an exact native edit.
function ranges(before,after){
  if(typeof before!=='string'||typeof after!=='string'||
    before.length>bytesLimit||after.length>bytesLimit)return
  if(before===after)return []
  const aligned=journalChanges(before,after,changesLimit)
  if(!aligned)return
  const {base,edits}=aligned,out=[]
  let row=0,offset=0
  for(const {from,to,add} of edits){
    while(row<from)offset+=base[row++].length
    const start=offset
    while(row<to)offset+=base[row++].length
    let length=0,prefix=0,suffix=0
    for(const line of add)length+=line.length
    // Preserve independent columns within one row. For shifted blocks,
    // including ambiguous repetitions, protect the entire aligned gap.
    if(to===from+1&&add.length===1){
      const left=base[from],right=add[0],n=Math.min(left.length,right.length)
      while(prefix<n&&left[prefix]===right[prefix])prefix++
      while(suffix<n-prefix&&left.at(-1-suffix)===right.at(-1-suffix))suffix++
    }
    out.push({start:start+prefix,oldEnd:offset-suffix,newEnd:start+length-suffix})
  }
  return out.reverse()
}

// Walk an intended change back through witnessed versions. Earlier edits
// by this writer may be revised, but cannot erase another writer's claim.
function disjoint(log,startAt,owner,edits){
  if(startAt===log.length||edits?.length===0)return true
  if(!edits)return log.slice(startAt).every(change=>change.owner===owner)
  for(const edit of edits){
    let left=edit.start,right=edit.oldEnd
    for(let i=log.length-1;i>=startAt;i--){
      const {owner:author,hunk}=log[i]
      if(!hunk){
        if(author!==owner)return false
        left=0;right=Infinity
        continue
      }
      const {start,oldEnd,newEnd}=hunk
      // Do not allow a whole draft to silently reinsert a peer's deletion.
      if(right<start||right===start&&left<right&&newEnd>start)continue
      if(left>newEnd||left===newEnd&&right>left&&newEnd>start){
        left+=oldEnd-newEnd
        right+=oldEnd-newEnd
        continue
      }
      if(author!==owner)return false
      left=Math.min(left,start)
      right=Math.max(oldEnd,right+oldEnd-newEnd)
    }
  }
  return true
}

export function writerHistory(){
  const files=new Map(),readers=new WeakMap(),pending=new WeakMap()
  let retained=0
  function touch(target,file){
    const last=files.get(target)
    if(last&&last!==file)retained-=last.log.length
    files.delete(target)
    files.set(target,file)
    // A reader retains its epoch even if the journal is evicted. A new
    // snapshot alone can never restore permission for a stale replacement.
    while(files.size>pathsLimit||retained>globalLimit){
      const path=files.keys().next().value
      retained-=files.get(path).log.length
      files.delete(path)
    }
  }
  function fresh(stamp){
    return {stamp,epoch:Symbol(),offset:0,log:[]}
  }
  function observe(p,id){
    if(!p.session)return
    let book=readers.get(p.session)
    if(!book)readers.set(p.session,book=new Map())
    const first=book.get(id)
    let file=files.get(p.target)
    if(!file||p.stamp!==file.stamp){
      // An external change breaks the chain. A fresh read can recover an
      // unrelated external save, never a known intervening team write.
      const clean=first&&file&&first.epoch===file.epoch&&first.seq===file.offset+file.log.length
      file=fresh(p.stamp)
      if(clean)book.delete(id)
    }
    touch(p.target,file)
    if(!book.has(id)&&book.size<pathsLimit)book.set(id,{epoch:file.epoch,seq:file.offset+file.log.length})
  }
  function prepare(p,id,exec,before,after){
    const edits=ranges(before,after)
    pending.set(exec,edits)
    if(exec.name==='edit')return true
    const first=readers.get(p.session)?.get(id),file=files.get(p.target)
    if(!first||!file||first.epoch!==file.epoch||first.seq<file.offset||file.stamp!==p.stamp)return false
    return disjoint(file.log,first.seq-file.offset,p.owner,edits)
  }
  function record(p,exec,post){
    const edits=pending.get(exec)
    pending.delete(exec)
    const file=files.get(p.target)
    if(!file)return
    if(file.stamp!==p.stamp||!post){
      touch(p.target,fresh(post?.stamp))
      return
    }
    for(const hunk of edits??[null]){
      file.log.push({owner:p.owner,hunk})
      retained++
    }
    if(file.log.length>editsLimit){
      const n=Math.ceil(editsLimit/4)
      file.log.splice(0,n)
      file.offset+=n
      retained-=n
    }
    file.stamp=post.stamp
    touch(p.target,file)
  }
  return {observe,prepare,record}
}
