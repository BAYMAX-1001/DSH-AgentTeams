// Observational metadata only. No commands are issued, no shell text or
// filenames are stored, and an unbound test can never grant peer approval.
import {readSync,lstatSync,openSync,fstatSync,closeSync} from 'node:fs'
import {join} from 'node:path'
import {fileVeto,veto} from './policy.js'

const runners=new Map([
  ['node --test','Node'],['pytest','pytest'],['python -m pytest','pytest'],['python3 -m pytest','pytest'],
  ['python -m unittest','unittest'],['python3 -m unittest','unittest'],
  ['dotnet test','.NET'],['go test','Go'],['cargo test','Cargo'],['mvn','Maven'],['gradle','Gradle'],
  ...['npm','pnpm','yarn','bun'].map(name=>[name,name])
])
const labels=new Set(runners.values())
export function testScope(command){
  if(typeof command!=='string'||command.length>512||/[^\p{L}\d._ \/-]/u.test(command))return
  const match=/^(?:(node --test|pytest|python3? -m (?:pytest|unittest)|dotnet test|go test|cargo test)(?: (?:\.\/)?[\p{L}\d_][\p{L}\d_./-]*| \.\/\.\.\.)*|(npm|pnpm|yarn|bun)(?: (?:--prefix|--dir|-C) [\p{L}\d_][\p{L}\d_./-]*)?(?: run)? test|(mvn|gradle)(?: (?:-f|-p) [\p{L}\d_][\p{L}\d_./-]*)? test)$/u.exec(command.trim())
  if(!match||command.replace(/ \.\/\.\.\.$/,'').includes('..'))return
  const runner=runners.get(match[1]||match[2]||match[3])
  const front=/(?:^|[ /])(?:前端|frontend|web|client|ui)(?:[ /]|$)/i.test(command)
  const back=/(?:^|[ /])(?:后端|backend|server|api|service)(?:[ /]|$)/i.test(command)
  return {runner,area:front===back?'':front?'前端':'后端'}
}

// A managed directory may have a local Git checkout. Inspect only the
// checked task root, never a path supplied by the command, a remote or
// an external gitdir. A commit is context, not proof of a clean checkout.
function localHead(root){
  function read(path){
    if(fileVeto(root,root,{path}))return ''
    const full=join(root,path),a=lstatSync(full,{bigint:true})
    if(!a.isFile()||a.size>512n||a.nlink!==1n)return ''
    const fd=openSync(full,'r')
    try{
      const b=fstatSync(fd,{bigint:true})
      if(!b.isFile()||b.ino!==a.ino||b.dev!==a.dev||b.nlink!==1n||b.size!==a.size)return ''
      const bytes=Buffer.alloc(Number(a.size))
      if(readSync(fd,bytes,0,bytes.length,0)!==bytes.length)return ''
      const after=fstatSync(fd,{bigint:true})
      if(after.mtimeNs!==a.mtimeNs||after.ctimeNs!==a.ctimeNs||after.size!==a.size)return ''
      return bytes.toString('utf8').trim()
    }finally{closeSync(fd)}
  }
  try{
    const head=read('.git/HEAD')
    const ref=/^ref: (refs\/heads\/[\w-]+(?:[./][\w-]+)*)$/.exec(head)
    const id=ref?read('.git/'+ref[1]):head
    if(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id))return id
  }catch{}
}
export function watchScope(exec,link,cwd){
  try{
    if(!['pwsh','bash'].includes(exec.name)||exec.host||exec.parent?.host)return
    const command=exec.arguments.command
    const scope=testScope(command)
    if(!scope||Object.keys(exec.arguments).some(k=>!['command','timeout','description'].includes(k)))return
    const valid=c=>!c.denied&&c.agent===link.agent&&c.run===link.run&&c.root===link.root&&
      c.project?.bindingId===link.project?.bindingId&&exec.arguments.command===command&&
      !fileVeto(link.root,cwd(exec.agent.session),{})&&[c.a,c.who].every(p=>!veto(p,'read',{})&&!veto(p,exec.name,{}))
    if(!valid(link))return
    const base=localHead(link.root)
    return c=>{
      try{if(valid(c))return {...scope,base:base&&base===localHead(link.root)?base:null}}catch{}
    }
  }catch{}
}

export function observedTests(db,sid,team){
  const out=new Map()
  for(const row of db.all('SELECT e.run,x.runner,x.area,x.base,x.inputs IS NOT NULL pinned FROM workspace_test_scopes x '+
    'JOIN workspace_tool_events e ON e.id=x.event JOIN team_session_runs s ON s.run=e.run AND s.member=e.agent '+
    "WHERE s.session=? AND s.team=? AND s.kind='group' AND e.state='done' ORDER BY e.id",sid,team)){
    if(!labels.has(row.runner))continue
    if(!out.has(row.run))out.set(row.run,[])
    out.get(row.run).push({runner:row.runner,area:['前端','后端'].includes(row.area)?row.area:'',
      base:/^[0-9a-f]{40,64}$/.test(row.base)?row.base.slice(0,10):null,pinned:!!row.pinned})
  }
  return out
}
