import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {journalChanges} from './group-text-merge.js'
import {saveJournal} from './poll-version.js'

// The last DSH observation proves which version can be replaced. It does not
// prove that the submitted draft kept changes made before that observation.
// Keep a bounded journal of positions, never additional copies of file text.
const editsLimit=4096,globalLimit=16384,changesLimit=256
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
function disjoint(log,owner,edits){
  if(!log.length||edits?.length===0)return true
  if(!edits)return log.every(change=>change.owner===owner)
  for(const edit of edits){
    let left=edit.start,right=edit.oldEnd
    for(let i=log.length-1;i>=0;i--){
      const {owner:author,start,oldEnd,newEnd}=log[i]
      if(start===null){
        if(author!==owner)return false
        left=0;right=Infinity
        continue
      }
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

const hash=value=>createHash('sha256').update(String(value)).digest('hex')
const reader=(p,id)=>hash(JSON.stringify([p.owner,id]))

// The first read is a durable lower bound, never permission to write. Native
// read proofs, content, paths, binding keys and live sessions stay out of it.
// A dropped range leaves a sequence gap, so even an arbitrarily late reread
// cannot turn a missing peer change into whole-file permission. Keep one
// cursor per open reader/target, independent of read count and file size.
export function writerHistory(store){
  const db=store?.db??new DatabaseSync(':memory:'),pending=new WeakMap()
  db.exec(`CREATE TABLE IF NOT EXISTS group_writer_journal(
      target TEXT PRIMARY KEY,stamp TEXT NOT NULL,seq INTEGER NOT NULL,pending INTEGER);
    CREATE TABLE IF NOT EXISTS group_writer_readers(
      target TEXT NOT NULL,reader TEXT NOT NULL,owner TEXT NOT NULL,seq INTEGER NOT NULL,
      PRIMARY KEY(target,reader));
    CREATE INDEX IF NOT EXISTS group_writer_reader_owner_target ON group_writer_readers(owner,target,seq);
    CREATE TABLE IF NOT EXISTS group_writer_ranges(
      id INTEGER PRIMARY KEY AUTOINCREMENT,target TEXT NOT NULL,seq INTEGER NOT NULL,
      owner TEXT NOT NULL,start INTEGER,oldEnd INTEGER,newEnd INTEGER,UNIQUE(target,seq));`)
  const get=(sql,...args)=>store?store.get(sql,...args):db.prepare(sql).get(...args)
  const all=(sql,...args)=>store?store.all(sql,...args):db.prepare(sql).all(...args)
  const run=(sql,...args)=>store?saveJournal(store,sql,...args):db.prepare(sql).run(...args)
  const atomic=fn=>store&&!db.isTransaction?store.tx(fn):fn()
  const head=target=>get('SELECT stamp,seq,pending FROM group_writer_journal WHERE target=?',target)
  function reset(target,stamp,clean){
    // An external save can be acknowledged by a clean reader. An unknown
    // result of a dispatched team write must fence every older reader.
    run('UPDATE group_writer_readers SET seq=-1 WHERE target=? AND seq!=?',target,clean)
    run('DELETE FROM group_writer_ranges WHERE target=?',target)
    run('UPDATE group_writer_journal SET stamp=?,pending=NULL WHERE target=?',stamp,target)
  }
  function observe(p,id){
    if(!p.session)return
    const target=hash(p.target),stamp=hash(p.stamp),slot=reader(p,id)
    atomic(()=>{
      const file=head(target)
      if(!file)run('INSERT INTO group_writer_journal VALUES(?,?,0,NULL)',target,stamp)
      else if(file.stamp!==stamp)reset(target,stamp,file.pending===null?file.seq:-1)
      run('INSERT OR IGNORE INTO group_writer_readers VALUES(?,?,?,?)',target,slot,hash(p.owner),file?.seq??0)
    })
  }
  function prepare(p,id,exec,before,after){
    const edits=ranges(before,after)
    pending.set(exec,edits)
    if(exec.name==='edit')return true
    const target=hash(p.target),file=head(target)
    // A new repository root can name the same absolute file. Require this
    // exact reader's own observation, but never let a rebind discard an
    // older fence for the same owner. An older cursor can only restrict.
    const owner=hash(p.owner)
    if(file?.stamp!==hash(p.stamp)||!get('SELECT 1 FROM group_writer_readers WHERE target=? AND reader=? AND owner=?',
      target,reader(p,id),owner))return false
    const cursor=get('SELECT min(seq) seq FROM group_writer_readers WHERE owner=? AND target=?',owner,target)
    if(!Number.isSafeInteger(cursor?.seq)||cursor.seq<0)return false
    const delta=file.seq-cursor.seq
    if(delta===0)return true
    if(delta<0||delta>editsLimit)return false
    const log=all(`SELECT seq,owner,start,oldEnd,newEnd FROM group_writer_ranges
      WHERE target=? AND seq>? ORDER BY seq LIMIT ?`,target,cursor.seq,editsLimit)
    return log.length===delta&&log.every((r,i)=>r.seq===cursor.seq+i+1)&&disjoint(log,owner,edits)
  }
  // Called in the reservation transaction before native dispatch. If the
  // process stops between mutation and receipt, a stamp change is ambiguous.
  function reserve(p){
    run('UPDATE group_writer_journal SET pending=? WHERE target=?',p.token,hash(p.target))
  }
  function record(p,exec,post){
    const edits=pending.get(exec)
    pending.delete(exec)
    const target=hash(p.target),owner=hash(p.owner)
    atomic(()=>{
      const file=head(target)
      if(!file)return
      if(!post||file.stamp!==hash(p.stamp)||p.token&&file.pending!==p.token){
        reset(target,post?hash(post.stamp):'',-1)
        return
      }
      let seq=file.seq,last
      for(const hunk of edits??[null]){
        last=run('INSERT INTO group_writer_ranges(target,seq,owner,start,oldEnd,newEnd) VALUES(?,?,?,?,?,?)',
          target,++seq,owner,hunk?.start??null,hunk?.oldEnd??null,hunk?.newEnd??null).lastInsertRowid
      }
      if(seq>editsLimit)run('DELETE FROM group_writer_ranges WHERE target=? AND seq<=?',target,seq-editsLimit)
      if(last>globalLimit)run('DELETE FROM group_writer_ranges WHERE id<=?',last-globalLimit)
      // Only a cursor already at the head can advance past its own change.
      // A writer that has seen peer edits must still protect those edits.
      run('UPDATE group_writer_readers SET seq=? WHERE target=? AND owner=? AND seq=?',seq,target,owner,file.seq)
      run('UPDATE group_writer_journal SET stamp=?,seq=?,pending=NULL WHERE target=?',hash(post.stamp),seq,target)
    })
  }
  function forget(runId){
    if(!store||!get("SELECT 1 FROM threads WHERE run=? AND status='done'",runId))return
    // Completed branches cannot resume. Never drop another reader's cursor,
    // including a leader's or an interrupted member's, on their behalf.
    const owner=hash(runId)
    const unused=`SELECT r.target FROM group_writer_readers r WHERE r.owner=?
      AND NOT EXISTS(SELECT 1 FROM group_writer_readers s WHERE s.target=r.target AND s.owner!=r.owner)`
    atomic(()=>{
      run('DELETE FROM group_writer_ranges WHERE target IN ('+unused+')',owner)
      run('DELETE FROM group_writer_journal WHERE target IN ('+unused+')',owner)
      run('DELETE FROM group_writer_readers WHERE owner=?',owner)
    })
  }
  return {observe,prepare,reserve,record,forget}
}
