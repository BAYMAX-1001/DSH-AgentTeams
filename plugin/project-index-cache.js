import {createHash,randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {setImmediate as pause} from 'node:timers/promises'
import {issue,sameRoot} from './project-index-files.js'

// One head per workspace and canonical root. A token changes only for files
// whose metadata or classification changed, or on an explicit rebuild.
const projectKey=(scope,root)=>createHash('sha256').update(JSON.stringify([scope,root])).digest('hex')
const fresh=new WeakSet()
let memory
function storage(db){
  const sql=db?.db??(memory??=new DatabaseSync(':memory:'))
  if(!fresh.has(sql)){
    sql.exec(`
      CREATE TABLE IF NOT EXISTS project_index_heads(
        project TEXT PRIMARY KEY,revision TEXT NOT NULL,summary TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_index_files(
        project TEXT NOT NULL,name TEXT NOT NULL,version TEXT NOT NULL,kind TEXT NOT NULL,
        module TEXT NOT NULL,size INTEGER NOT NULL,mtimeMs REAL NOT NULL,binary INTEGER NOT NULL,
        token TEXT NOT NULL,PRIMARY KEY(project,name)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS project_index_kind ON project_index_files(project,module,kind,name);
      CREATE TABLE IF NOT EXISTS project_index_analysis(
        project TEXT NOT NULL,name TEXT NOT NULL,tag TEXT NOT NULL,data TEXT NOT NULL,
        PRIMARY KEY(project,name,tag),
        FOREIGN KEY(project,name) REFERENCES project_index_files(project,name) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE TEMP TABLE IF NOT EXISTS project_index_stage(
        revision TEXT NOT NULL,name TEXT NOT NULL,version TEXT,kind TEXT,module TEXT,
        size INTEGER,mtimeMs REAL,binary INTEGER
      );
      CREATE INDEX IF NOT EXISTS temp.project_index_staged ON project_index_stage(revision);
    `)
    fresh.add(sql)
  }
  return sql
}

function transaction(sql,action){
  sql.exec('BEGIN IMMEDIATE')
  try{
    action()
    sql.exec('COMMIT')
  }catch(e){sql.exec('ROLLBACK');throw e}
}

const head='SELECT revision,summary FROM project_index_heads WHERE project=?'
export function openCache(root,{db,scope=''}){
  const sql=storage(db),project=projectKey(scope,root)
  const row=sql.prepare(head).get(project)
  return {sql,project,revision:row?.revision,summary:row&&JSON.parse(row.summary)}
}

const pageSize=512
export async function previousFiles({sql,project},signal){
  const previous=new Map()
  const next=sql.prepare('SELECT name,version,kind,module,token FROM project_index_files WHERE project=? AND name>? ORDER BY name LIMIT ?')
  let after=''
  for(;;){
    signal?.throwIfAborted()
    const rows=next.all(project,after,pageSize)
    for(const row of rows)previous.set(row.name,row)
    if(rows.length<pageSize)return previous
    after=rows.at(-1).name
    await pause()
  }
}

// Prepare the delta in bounded batches without holding a transaction across
// an await. If another process published first, never replace its newer work.
export async function publish(cache,index,changed,tokens,signal){
  const {sql,project,revision}=cache
  const next=randomUUID(),{root,stats,modules,overrides,updated}=index
  const summary=JSON.stringify({root,stats,modules,overrides,updated})
  const add=sql.prepare('INSERT INTO project_index_stage VALUES(?,?,?,?,?,?,?,?)')
  const drop=sql.prepare('INSERT INTO project_index_stage(revision,name) VALUES(?,?)')
  try{
    let count=0
    for(const file of changed){
      tokens.set(file,next)
      add.run(next,file.name,file.version,file.kind,file.module,file.size,file.mtimeMs,Number(file.binary))
      if(++count%pageSize===0){await pause();signal?.throwIfAborted()}
    }
    for(const name of index.changes.deleted){
      drop.run(next,name)
      if(++count%pageSize===0){await pause();signal?.throwIfAborted()}
    }
    signal?.throwIfAborted()
    transaction(sql,()=>{
      if(sql.prepare(head).get(project)?.revision!==revision)
        throw issue('ESTALE','其他窗口已更新索引，请刷新后重试')
      // Explicit deletion also invalidates derived analyses via the foreign key.
      if(count){
        sql.prepare('DELETE FROM project_index_files WHERE project=? AND name IN (SELECT name FROM project_index_stage WHERE revision=?)').run(project,next)
        sql.prepare(`INSERT INTO project_index_files
          SELECT ?,name,version,kind,module,size,mtimeMs,binary,revision
          FROM project_index_stage WHERE revision=? AND version IS NOT NULL`).run(project,next)
      }
      sql.prepare('INSERT OR REPLACE INTO project_index_heads VALUES(?,?,?)').run(project,next,summary)
    })
  }finally{sql.prepare('DELETE FROM project_index_stage WHERE revision=?').run(next)}
}

// Derived values are stored only for this file generation. Delayed writes
// from an older analysis cannot repopulate a changed or deleted file.
export function analysisCache({sql,project},tokens,signal){
  const get=sql.prepare(`SELECT data FROM project_index_analysis a JOIN project_index_files f USING(project,name)
    WHERE project=? AND name=? AND tag=? AND token=?`)
  const put=sql.prepare(`INSERT OR REPLACE INTO project_index_analysis
    SELECT project,name,?,? FROM project_index_files WHERE project=? AND name=? AND token=?`)
  const pending=new Map()
  async function flushAnalysis(){
    signal?.throwIfAborted()
    if(!pending.size)return
    transaction(sql,()=>{
      for(const {tag,data,file} of pending.values())put.run(tag,data,project,file.name,tokens.get(file))
    })
    pending.clear()
    await pause()
  }
  return {
    getAnalysis(file,tag){
      if(!tokens.has(file))return
      const data=pending.get([file.name,tag].join('\0'))?.data??get.get(project,file.name,tag,tokens.get(file))?.data
      if(data!=null)return JSON.parse(data)
    },
    async setAnalysis(file,tag,value){
      if(!tokens.has(file))return
      pending.set([file.name,tag].join('\0'),{file,tag,data:JSON.stringify(value)})
      if(pending.size>=64)await flushAnalysis()
    },
    flushAnalysis
  }
}

// Called only after sourceFile has checked the live root, file generation
// and resource grant. Fetch just the structural facts, never browser excerpts.
export function cachedReferences(db,scope,root,name,version,tag,browserTag){
  const sql=db?.db
  if(!sql||!fresh.has(sql)&&!sql.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_index_analysis'").get())return
  const row=sql.prepare(`SELECT CASE WHEN tag=? THEN data ELSE json_extract(data,'$.references') END AS refs
    FROM project_index_analysis JOIN project_index_files USING(project,name)
    WHERE project=? AND name=? AND version=? AND tag IN (?,?) LIMIT 1`)
    .get(tag,projectKey(scope,root),name,version,tag,browserTag)
  if(row?.refs)return JSON.parse(row.refs)
}

// Synchronous prompt-time lookup never walks the source tree or reads text.
// A missing or relocated root is a miss rather than permission to fall back.
export function cachedProject(path,{db,scope='',terms,limit=160,budgetMs=Infinity}={}){
  const deadline=performance.now()+budgetMs
  const sql=db?.db??memory
  if(!sql)return
  let root
  try{
    root=realpathSync.native(path)
    if(!sameRoot(resolve(path),root))return
  }catch{return}
  if(!fresh.has(sql)&&!sql.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_index_heads'").get())return
  const project=projectKey(scope,root),row=sql.prepare(head).get(project)
  if(!row)return
  const summary=JSON.parse(row.summary)
  if(!Array.isArray(terms))return summary
  const keys=[...new Set(terms.filter(t=>typeof t==='string'&&t).map(t=>t.toLowerCase()))].slice(0,64)
  limit=Number.isSafeInteger(limit)&&limit>=0?limit:160
  // Visit each module and kind before filling the result with more files from
  // the same group. A synchronous prompt may supply a time budget. Only names
  // are paged through the covering index, never all file metadata or bodies.
  const page=sql.prepare('SELECT name FROM project_index_files WHERE project=? AND module=? AND kind=? AND name>? ORDER BY name LIMIT ?')
  const groups=[],byModule=new Map(),byKind=[],extra=[]
  const full=()=>byModule.size+byKind.length+extra.length>=limit
  for(const {path,kinds} of summary.modules){
    for(const [kind,count] of Object.entries(kinds))if(count)groups.push({path,kind,count,after:'',found:false})
  }
  for(let i=0;i<groups.length&&byModule.size<limit&&performance.now()<deadline;i++){
    const group=groups[i]
    if(group.found&&full())continue
    const rows=page.all(project,group.path,group.kind,group.after,keys.length?256:Math.min(limit,256))
    for(const {name} of rows){
      if(keys.length){
        const folded=name.toLowerCase()
        if(!keys.some(key=>folded.includes(key)))continue
      }
      if(!byModule.has(group.path))byModule.set(group.path,name)
      else if(!group.found)byKind.push(name)
      else extra.push(name)
      group.found=true
      if(full())break
    }
    group.count-=rows.length
    if(rows.length&&group.count>0){
      group.after=rows.at(-1).name
      groups.push(group)
    }
  }
  const byName=sql.prepare('SELECT name,version,kind,module,size,mtimeMs,binary FROM project_index_files WHERE project=? AND name=?')
  const files=[]
  for(const name of [...byModule.values(),...byKind,...extra].slice(0,limit)){
    const file=byName.get(project,name)
    if(file)files.push({...file,binary:!!file.binary})
  }
  return {...summary,files}
}
