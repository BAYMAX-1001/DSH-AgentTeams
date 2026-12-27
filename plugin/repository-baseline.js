import {lstatSync,realpathSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join,relative} from 'node:path'
import {fingerprint} from './workspace-knowledge.js'
import {resourcesFor} from './workspace-resources.js'
import {sourceRepos} from './project-references.js'
import {need} from './store.js'
import {writePaths} from './group-writers.js'

// Only observe committed versions. Never fetch refs, change the index,
// run a checkout or treat a new HEAD as permission to use new material.
const oid=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
function inspect(root,args){
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)))
  Object.assign(env,{GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0'})
  return execFileSync('git',['--no-pager','--no-replace-objects','-c','core.fsmonitor=false',
    '-c','core.hooksPath='+(process.platform==='win32'?'NUL':'/dev/null'),...args],
    {cwd:root,env,encoding:'utf8',timeout:1500,windowsHide:true,maxBuffer:65536,stdio:['ignore','pipe','ignore']})
}
function head(root){
  const git=join(root,'.git')
  const read=name=>{
    const path=join(git,name),info=lstatSync(path)
    if(!info.isFile()||info.size>1024||relative(realpathSync.native(path),path))return ''
    return readFileSync(path,'utf8').trim()
  }
  try{
    const dir=lstatSync(git)
    if(dir.isSymbolicLink())return
    if(dir.isDirectory()){
      const h=read('HEAD')
      if(oid.test(h))return h
      if(/^ref: refs\/heads\/[\w.\p{L}\/-]+$/u.test(h)&&!h.includes('..')){
        try{const ref=read(h.slice(5));if(oid.test(ref))return ref}catch{/* packed refs */}
      }
    }
    const ref=inspect(root,['rev-parse','--verify','HEAD^{commit}']).trim()
    if(oid.test(ref))return ref
  }catch{/* ordinary directories and unborn branches have no commit */}
}
const dependency=/(?:代码|仓库|实现|前端|后端|源码|脚本|接口|函数|回归|编译|开发|修复|改动|修改|\b(?:repo|code|source|build|test)\b)/iu
function paths(text){
  return [...new Set([...text.matchAll(/(?:^|[^\w./-])(?:\.\/)?((?:[\w@.-]+\/)*[\w@.-]+\.[a-zA-Z][a-zA-Z\d]{0,9})(?=$|[^\w./-])/gu)]
    .map(m=>m[1]).filter(p=>!p.includes('..')&&!p.startsWith('/')&&p.length<512))]
}
const stale='仓库基线已变化或不可用，请核对当前仓库及相关文件，修改计划或从新版本重新发起。'
export class RepositoryBaseline{
  constructor(group){
    this.group=group
    this.db=group.db
    this.db.db.exec('CREATE TABLE IF NOT EXISTS group_repo_base(id TEXT PRIMARY KEY,session TEXT,binding TEXT,refs TEXT)')
  }
  repos(session,binding){
    const r=this.group.current(session,binding),room=this.group.room
    if(!r.workspace)return []
    return sourceRepos(room,r,resourcesFor(room,r)||{repos:[],include:[],exclude:[]})
  }
  capture(id,session,text,scopes=[],cache=new Map()){
    const clean=String(text||'').replaceAll('\\','/')
    const files=[...new Set([...paths(clean),...writePaths(clean,scopes)])]
    if(!files.length&&!dependency.test(clean))return
    const r=this.group.current(session)
    const all=this.repos(session,r.bindingId)
    const named=all.filter(p=>p.name&&clean.includes(p.name))
    const refs=[]
    for(const repo of named.length?named:all.filter(p=>p.role==='current')){
      if(!cache.has(repo.path))cache.set(repo.path,head(repo.path))
      const base=cache.get(repo.path)
      if(base)refs.push({root:fingerprint(repo.path),base,files})
    }
    if(refs.length)this.db.sql('INSERT OR REPLACE INTO group_repo_base VALUES(?,?,?,?)',id,session,r.bindingId,JSON.stringify(refs))
    else this.db.sql('DELETE FROM group_repo_base WHERE id=?',id)
  }
  plan(w){
    const cache=new Map()
    for(const t of w.draft)this.capture(w.id+':'+t.id,w.session,t.duty||t.task,t.writeScopes,cache)
  }
  // A member may discover another source repository during an authorized
  // lookup. Bind it on first explicit read without updating earlier pins.
  observe(r,run,root){
    const row=this.db.get('SELECT * FROM group_repo_base WHERE id=?',run)
    if(row&&(row.session!==r.session||row.binding!==r.bindingId))return
    const refs=row?JSON.parse(row.refs):[]
    if(refs.some(ref=>ref.root===root))return
    if(!this.db.get('SELECT 1 FROM team_session_runs WHERE run=? AND session=? AND team=?',run,r.session,r.team))return
    const repo=this.repos(r.session,r.bindingId).find(p=>fingerprint(p.path)===root)
    const base=repo&&head(repo.path)
    if(!base)return
    refs.push({root,base,files:[]})
    this.db.sql('INSERT OR REPLACE INTO group_repo_base VALUES(?,?,?,?)',run,r.session,r.bindingId,JSON.stringify(refs))
  }
  verify(id,run){
    const row=this.db.get('SELECT * FROM group_repo_base WHERE id=?',id)
    if(!row)return
    let repos
    try{repos=this.repos(row.session,row.binding)}catch{need(false,stale)}
    for(const {root,base,files} of JSON.parse(row.refs)){
      const repo=repos.find(p=>fingerprint(p.path)===root)
      need(repo,stale)
      const current=head(repo.path)
      if(base===current)continue
      need(current,stale)
      const read=run?this.db.all("SELECT DISTINCT json_extract(entry,'$.name') file FROM project_references WHERE run=? AND read=1 AND json_extract(entry,'$.root')=?",run,root):[]
      const scope=[...new Set([...files,...read.map(f=>f.file)].filter(Boolean))]
      let clean=false
      if(scope.length&&scope.length<=128)try{
        clean=!inspect(repo.path,['diff','--no-ext-diff','--no-textconv','--name-only','-z',base,current,'--',
          ...scope.map(p=>(process.platform==='win32'?':(icase,literal)':':(literal)')+p)])
      }catch{/* unreadable revisions require review */}
      need(clean,'仓库 '+base.slice(0,8)+' → '+current.slice(0,8)+'。'+stale)
    }
  }
  validate(run){
    this.verify(run,run)
    const row=this.db.get('SELECT workflow FROM group_workflow_runs WHERE run=?',run)
    if(!row)return
    const flow=this.group.workflow
    const parents=flow.replay.inputs(run)?.parents||[]
    for(const parent of parents)if(parent)this.verify(parent,parent)
  }
  claim(w,node,parents){
    if(!node.replay)this.verify(w.id+':'+node.id)
    for(const run of parents)if(run)this.verify(run,run)
  }
  summary(id){
    const row=this.db.get('SELECT refs FROM group_repo_base WHERE id=?',id)
    if(!row)return
    return JSON.parse(row.refs).map(r=>({commit:r.base.slice(0,10),files:r.files.length}))
  }
}
