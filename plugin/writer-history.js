import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {journalChanges} from './group-text-merge.js'
import {network} from './network-publish.js'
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
// A change outside this store has no range receipt. Retain only bounded
// fingerprints of complete rows and offsets, never file contents. A gap,
// missing baseline or interrupted reservation cannot grant a whole write.
function fingerprint(p,text,meta){
  if(typeof p.stamp!=='string')return
  const size=Number(p.stamp.split('\0')[1]?.split(':')[2])
  if(!Number.isSafeInteger(size)||size>bytesLimit)return
  if(typeof text!=='string'){
    if(!meta)return
    if(meta.offset!==1||meta.lines.length!==meta.totalLines)
      return 'window:'+meta.offset+':'+(meta.offset+meta.lines.length-1)+':'+meta.totalLines
    text=meta.lines.map(row=>row.text).join('\n')
    const extra=size-Buffer.byteLength(text)
    if(extra===1)text+='\n'
    else if(extra!==0)return
  }
  if(Buffer.byteLength(text)!==size||text.includes('\0'))return
  const blocks=[]
  let from=0
  for(let i=0;i<text.length;i++){
    if(text[i]!=='\n'&&i!==text.length-1)continue
    if(blocks.length>=255)break
    if(blocks.length<64||i-from>=8192){
      blocks.push([hash(text.slice(from,i+1)),i+1])
      from=i+1
    }
  }
  if(from<text.length)blocks.push([hash(text.slice(from)),text.length])
  return JSON.stringify(blocks)
}
function outsideChange(a,b){
  const old=JSON.parse(a),next=JSON.parse(b)
  let i=0,x=old.length,y=next.length
  while(i<x&&i<y&&old[i][0]===next[i][0])i++
  while(x>i&&y>i&&old[x-1][0]===next[y-1][0]){x--;y--}
  return {start:old[i-1]?.[1]??0,oldEnd:old[x-1]?.[1]??0,newEnd:next[y-1]?.[1]??0}
}
// Another reader on this backend can observe several SMB commits at
// once. Preserve independently proven gaps even without the old source.
// Only use stable, ordered block identities. If an old block could have
// moved, protect the entire envelope as before.
function outsideRanges(p,a,b){
  if(network(p.target)){
    const old=JSON.parse(a),next=JSON.parse(b)
    if(old.length===next.length){
      const left=new Set(old.map(r=>r[0])),right=new Set(next.map(r=>r[0]))
      const changed=[]
      let start=0
      for(let i=0;i<old.length;i++){
        const [before,oldEnd]=old[i],[after,newEnd]=next[i]
        if(before!==after){
          if(right.has(before)||left.has(after))return [outsideChange(a,b)]
          changed.push({start,oldEnd,newEnd:start+newEnd-(next[i-1]?.[1]??0)})
        }
        start=oldEnd
      }
      if(changed.length)return changed.reverse()
    }
  }
  return [outsideChange(a,b)]
}
export function writerHistory(store){
  const db=store?.db??new DatabaseSync(':memory:'),pending=new WeakMap()
  db.exec(`CREATE TABLE IF NOT EXISTS group_writer_journal(
      target TEXT PRIMARY KEY,stamp TEXT NOT NULL,seq INTEGER NOT NULL,pending INTEGER);
    CREATE TABLE IF NOT EXISTS group_writer_baselines(
      target TEXT PRIMARY KEY,stamp TEXT NOT NULL,blocks TEXT NOT NULL);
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
    // Missing evidence or an unknown write must fence every older reader.
    run('UPDATE group_writer_readers SET seq=-1 WHERE target=? AND seq!=?',target,clean)
    run('DELETE FROM group_writer_ranges WHERE target=?',target)
    run('UPDATE group_writer_journal SET stamp=?,pending=NULL WHERE target=?',stamp,target)
  }
  function save(target,stamp,blocks){
    if(!blocks)return run('DELETE FROM group_writer_baselines WHERE target=?',target)
    // Bounded evidence only. Eviction makes a future outside replacement
    // require precise edits, never permission to restore an old draft.
    const result=run('INSERT INTO group_writer_baselines VALUES(?,?,?) ON CONFLICT(target) DO UPDATE SET stamp=excluded.stamp,blocks=excluded.blocks',target,stamp,blocks)
    if(result.lastInsertRowid>512)run('DELETE FROM group_writer_baselines WHERE rowid <= (SELECT max(rowid)-512 FROM group_writer_baselines)')
  }
  function prune(target,seq,last){
    if(seq>editsLimit)run('DELETE FROM group_writer_ranges WHERE target=? AND seq<=?',target,seq-editsLimit)
    if(last>globalLimit)run('DELETE FROM group_writer_ranges WHERE id<=?',last-globalLimit)
  }
  function observe(p,id,text,meta,base,historical=false){
    if(!p.session)return
    const target=hash(p.target),stamp=hash(p.stamp),slot=reader(p,id)
    atomic(()=>{
      const file=head(target)
      if(historical&&file&&file.stamp!==stamp)return
      let seq=file?.seq??0
      if(!file||file.stamp!==stamp){
        const fresh=fingerprint(p,text,meta)
        if(!file)run('INSERT INTO group_writer_journal VALUES(?,?,0,NULL)',target,stamp)
        else{
          const old=file.pending===null&&get('SELECT blocks FROM group_writer_baselines WHERE target=? AND stamp=?',target,file.stamp)
          if(!old||!fresh)reset(target,stamp,-1)
          else if(old.blocks.startsWith('window:')&&seq===0){
            // No one had a complete draft. Preserve all previously observed
            // rows even when the first new read starts in a different window.
            run('INSERT INTO group_writer_ranges(target,seq,owner) VALUES(?,?,?)',target,++seq,old.blocks)
            run('UPDATE group_writer_journal SET stamp=?,seq=? WHERE target=?',stamp,seq,target)
          }else if(fresh.startsWith('window:'))reset(target,stamp,-1)
          else{
            if(old.blocks!==fresh){
              // Split distant changes only when the writer has proven the
              // very bytes recorded at the previous journal position.
              const exact=base&&hash(base.stamp)===file.stamp&&
                fingerprint(base,base.text)===old.blocks&&ranges(base.text,text)
              const changes=exact?.length?exact:outsideRanges(p,old.blocks,fresh)
              for(const d of changes){
                const last=run('INSERT INTO group_writer_ranges(target,seq,owner,start,oldEnd,newEnd) VALUES(?,?,?,?,?,?)',
                  target,++seq,'external',d.start,d.oldEnd,d.newEnd).lastInsertRowid
                prune(target,seq,last)
              }
            }
            run('UPDATE group_writer_journal SET stamp=?,seq=? WHERE target=?',stamp,seq,target)
          }
        }
        save(target,stamp,fresh)
      }else if(seq===0&&meta&&!text){
        const prior=get('SELECT blocks FROM group_writer_baselines WHERE target=? AND stamp=? AND blocks LIKE ?',
          target,stamp,'window:%')
        if(prior){
          const [,first,last,total]=prior.blocks.split(':').map(Number)
          if(total!==meta.totalLines)save(target,stamp)
          else save(target,stamp,'window:'+Math.min(first,meta.offset)+':'+Math.max(last,meta.offset+meta.lines.length-1)+':'+total)
        }
      }
      run('INSERT OR IGNORE INTO group_writer_readers VALUES(?,?,?,?)',target,slot,hash(p.owner),seq)
    })
  }
  function prepare(p,id,exec,before,after,corrected=false,cacheRecord=false){
    const edits=ranges(before,after)
    pending.set(exec,{edits,after})
    if(exec.name==='edit')return true
    const target=hash(p.target),file=head(target)
    // A new repository root can name the same absolute file. Require this
    // exact reader's own observation, but never let a rebind discard an
    // older fence for the same owner. An older cursor can only restrict.
    const owner=hash(p.owner)
    if(file?.stamp!==hash(p.stamp)||!get('SELECT 1 FROM group_writer_readers WHERE target=? AND reader=? AND owner=?',
      target,reader(p,id),owner))return false
    // The generation owner read the current whole record. Earlier generations
    // are not partial drafts to merge. Keep recording every range for peers.
    if(cacheRecord)return true
    const cursor=get('SELECT min(seq) seq FROM group_writer_readers WHERE owner=? AND target=?',owner,target)
    if(!Number.isSafeInteger(cursor?.seq)||cursor.seq<0)return false
    const delta=file.seq-cursor.seq
    if(delta===0)return true
    if(delta<0||delta>editsLimit)return false
    const log=all(`SELECT seq,owner,start,oldEnd,newEnd FROM group_writer_ranges
      WHERE target=? AND seq>? ORDER BY seq LIMIT ?`,target,cursor.seq,editsLimit)
    if(log.length!==delta||!log.every((r,i)=>r.seq===cursor.seq+i+1))return false
    if(delta===1&&log[0].owner.startsWith('window:')){
      if(typeof before!=='string'||typeof after!=='string'||!edits)return false
      const [,start,end,total]=log[0].owner.split(':').map(Number)
      const rows=s=>s.replace(/^\uFEFF/,'').replace(/\n$/,'').split('\n')
      const a=rows(before),b=rows(after)
      if(!total||a.length!==total||b.length!==total||start<1||end<start||end>total)return false
      for(let i=start-1;i<end;i++)if(a[i]!==b[i])return false
      return true
    }
    if(corrected&&delta===1&&log[0].owner==='external'&&log[0].start===0&&log[0].newEnd===before.length)return true
    return disjoint(log,owner,edits)
  }
  // Called in the reservation transaction before native dispatch. If the
  // process stops between mutation and receipt, a stamp change is ambiguous.
  function reserve(p){
    run('UPDATE group_writer_journal SET pending=? WHERE target=?',p.token,hash(p.target))
  }
  function record(p,exec,post){
    const {edits,after}=pending.get(exec)||{}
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
      prune(target,seq,last)
      save(target,hash(post.stamp),fingerprint(post,after))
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
      run('DELETE FROM group_writer_baselines WHERE target IN ('+unused+')',owner)
      run('DELETE FROM group_writer_journal WHERE target IN ('+unused+')',owner)
      run('DELETE FROM group_writer_readers WHERE owner=?',owner)
    })
  }
  return {observe,prepare,reserve,record,forget}
}
