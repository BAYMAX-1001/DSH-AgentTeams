import {execFile} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {
  closeSync,constants,existsSync,fchmodSync,fstatSync,fsyncSync,ftruncateSync,lstatSync,
  mkdirSync,openSync,opendirSync,readSync,realpathSync,rmdirSync,unlinkSync,
  writeFileSync,writeSync
} from 'node:fs'
import {delimiter,dirname,isAbsolute,join,parse,relative,resolve,sep} from 'node:path'
import * as util from 'node:util'
import {need,Notice} from './store.js'

// Keep all baselines and undo data outside the agent's writable task folder.
const MiB=1024*1024
const limits={file:2*MiB,total:48*MiB,files:4000,entries:12000,changes:200,diff:256*1024}
const changed='目录或文件已改变，请重新查看差异'
const unsafe='不支持链接、特殊文件或不安全路径'
const stale='预览已过期，请重新查看差异后确认'
const hash=data=>createHash('sha256').update(data).digest('hex')
const key=path=>path.normalize('NFC').toLowerCase()
export function skipProjectName(name){
  return name.startsWith('.')||excluded.test(name)||sensitive.test(name)||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(name)
}
const inside=(parent,child)=>{
  const p=relative(parent,child)
  return !isAbsolute(p)&&p!=='..'&&!p.startsWith('..'+sep)
}
const stat=path=>lstatSync(path,{throwIfNoEntry:false,bigint:true})
const id=s=>s&&[s.dev,s.ino,s.birthtimeNs].join('-')
const regular=s=>s?.isFile()&&s.nlink===1n
const excluded=/^(?:node_modules|bower_components|vendor|\.venv|venv|__pycache__|\.tox|\.mypy_cache|\.pytest_cache|\.ruff_cache|\.gradle|\.cache|\.next|\.nuxt|\.yarn|\.pnpm-store|\.parcel-cache|\.turbo|\.idea|\.vs|\.svn|\.hg|dist|build|coverage|target|out|\.DS_Store)$/i
const sensitive=/^(?:\.env(?:rc|$|[.-])|\.ssh$|\.aws$|\.gnupg$|\.azure$|\.config$|\.kube$|\.docker$|\.npmrc$|\.yarnrc(?:\.yml)?$|\.pypirc$|\.?netrc$|\.git-credentials$|\.gitconfig$|\.authinfo|\.htpasswd$|\.vault|\.dev\.vars|\.dsh$|\.codex$|\.claude$|id_(?:rsa|ecdsa|ed25519|dsa)(?:\.|$)|(?:\.?(?:secrets?|credentials?|passwd|passwords?|tokens?|service[-_]?account|auth))(?:[_.-]|$))|\.(?:pem|key|pfx|p12|jks|keystore|kdbx|ovpn|der|sqlite3?|db|tfstate)(?:$|-)/i
const credential=/(?:-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[a-zA-Z0-9_-]{20,}|(?:^|[\n,{])[ \t]*["']?(?:api[_-]?key|(?:access|auth|refresh)[_-]?token|client[_-]?secret|password)["']?[ \t]*[:=][ \t]*["']?[A-Za-z0-9_+./=-]{8,})/i

function part(name){
  need(name&&name!=='.'&&name!=='..'&&name.length<=240&&!/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[. ]$/.test(name)&&
    !/^(?:\.?git~\d+|con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?:$|\.)/i.test(name)&&
    !/^\.git$/i.test(name),unsafe)
}
function validate(path){
  const parts=path.split('/')
  need(parts.length<=32&&path.length<=700,unsafe)
  for(const p of parts){part(p);need(!sensitive.test(p),'不允许复制或合入敏感文件')}
}
function directory(path,expected){
  const s=stat(path)
  need(s?.isDirectory()&&!s.isSymbolicLink()&&!relative(path,realpathSync.native(path))&&(!expected||id(s)===expected),unsafe)
  return id(s)
}
function canonical(path){
  const full=resolve(path)
  if(process.platform==='win32')need(/^[a-z]:\\/i.test(full)&&!full.slice(2).includes(':'),unsafe)
  for(let part=full;dirname(part)!==part;part=dirname(part))
    need(stat(part)?.isDirectory(),unsafe)
  // Resolve short Windows directory aliases only after excluding junctions.
  return realpathSync.native(full)
}
function roots(db,{root,cwd,thread},saved){
  need(typeof thread==='string'&&thread.length>0&&thread.length<=128&&
    typeof root==='string'&&typeof cwd==='string'&&isAbsolute(root)&&isAbsolute(cwd),unsafe)
  root=canonical(root)
  cwd=canonical(cwd)
  const storage=canonical(db.base)
  need(root!==parse(root).root&&cwd!==parse(cwd).root&&!inside(root,cwd)&&!inside(cwd,root)&&
    !inside(root,storage)&&!inside(cwd,storage),unsafe)
  const rootId=directory(root,saved?.rootId),cwdId=directory(cwd,saved?.cwdId)
  const source=join(cwd,'source')
  if(saved){
    need(root===saved.root&&cwd===saved.cwd&&thread===saved.thread,changed)
    // A missing or edited copy must not invalidate a recorded undo operation.
    if(saved.state!=='applied')directory(source,saved.sourceId)
  }
  return {thread,root,cwd,source,rootId,cwdId}
}

// Read a bounded amount through the verified file handle. Never follow a link
// or allow a hard link to turn a supposedly private file into a shared edit.
function bytes(path,max=limits.file){
  const s=stat(path)
  need(regular(s),unsafe)
  need(s.size<=max,'文件超过安全大小限制')
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  try{
    const data=readHandle(fd,s)
    need(id(stat(path))===id(s),changed)
    return {data,mode:Number(s.mode&511n)}
  }finally{closeSync(fd)}
}
function readHandle(fd,s){
  const before=fstatSync(fd,{bigint:true})
  need(regular(before)&&id(before)===id(s)&&before.size===s.size,changed)
  const buf=Buffer.alloc(Number(s.size))
  for(let pos=0;pos<buf.length;){
    const n=readSync(fd,buf,pos,buf.length-pos,pos)
    need(n,changed)
    pos+=n
  }
  const after=fstatSync(fd,{bigint:true})
  need(after.size===s.size&&after.mtimeNs===s.mtimeNs&&regular(after),changed)
  return buf
}
function text(buf){
  const value=buf.toString('utf8')
  if(!value.includes('\0')&&Buffer.from(value).equals(buf))return value
}
function collect(){
  const files=new Map(),names=new Set()
  let total=0
  function add(path,file){
    validate(path)
    need(!names.has(key(path)),'文件路径仅大小写或字符形式不同，无法安全合入')
    names.add(key(path))
    total+=file.data.length
    need(file.data.length<=limits.file&&total<=limits.total&&files.size<limits.files,
      '副本超过限制（4000 个文件、单文件 2 MiB、合计 48 MiB）')
    files.set(path,file)
  }
  return {files,add}
}
function scan(base,{initial=false,git=false}={}){
  const {files,add}=collect()
  let visited=0
  function walk(dir,prefix){
    const iter=opendirSync(dir)
    try{
      for(let item;(item=iter.readSync());){
        need(++visited<=limits.entries,'副本目录条目过多')
        const name=item.name,path=prefix+name
        if(git&&!prefix&&name==='.git')continue
        part(name)
        need(!item.isSymbolicLink(),unsafe)
        if(sensitive.test(name)){
          need(initial,'副本中有敏感文件，已阻止预览和合入')
          continue
        }
        if(excluded.test(name))continue
        validate(path)
        const full=join(dir,name)
        if(item.isDirectory()){
          directory(full)
          walk(full,path+'/')
        }else{
          const file=bytes(full)
          if(credential.test(file.data.toString('utf8'))){
            need(initial,'副本可能包含凭据，已阻止预览和合入')
            continue
          }
          add(path,file)
        }
      }
    }finally{iter.closeSync()}
  }
  walk(base,'')
  return files
}

// Only a repository root with its own local metadata is supported. A parent
// repository, .git redirect or nested checkout must never trigger copy mode.
function repository(root){
  for(let path=root;;path=dirname(path)){
    const meta=join(path,'.git')
    if(stat(meta)){
      need(path===root,'请选择 Git 仓库根目录')
      const stamp=directory(meta)
      for(const name of ['HEAD','config','index','packed-refs','config.worktree']){
        const file=stat(join(meta,name))
        need(!file||regular(file),unsafe)
      }
      for(const name of ['objects','refs','worktrees','logs','info']){
        const dir=join(meta,name)
        if(stat(dir))directory(dir)
      }
      return stamp
    }
    if(dirname(path)===path)return null
  }
}

function gitPath({root,cwd}){
  // Windows must not resolve an identically named program from the project.
  for(const path of (process.env.PATH||'').split(delimiter)){
    if(!isAbsolute(path))continue
    const bin=join(path,process.platform==='win32'?'git.exe':'git')
    if(!existsSync(bin))continue
    const real=realpathSync.native(bin)
    if(!inside(root,real)&&!inside(cwd,real))return real
  }
  throw new Notice('请先安装 Git 并在 PATH 中启用 Git')
}
function command(ctx){
  const exe=gitPath(ctx)
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)))
  Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_LAZY_FETCH:'1',
    GIT_ATTR_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',
    GIT_ALLOW_PROTOCOL:'',GIT_NO_REPLACE_OBJECTS:'1'})
  const off=join(ctx.cwd,'.disabled-'+randomUUID())
  return (args,{input,work,maxBuffer=6*MiB,empty=false}={})=>new Promise((resolve,reject)=>{
    const options=[
      '--no-pager','--git-dir',work||join(ctx.root,'.git'),'--work-tree',work?ctx.source:ctx.root,
      '-c','core.hooksPath='+off,'-c','core.fsmonitor=false','-c','core.untrackedCache=false',
      '-c','core.sparseCheckout=false','-c','core.splitIndex=false','-c','submodule.recurse=false',
      '-c','gc.auto=0','-c','maintenance.auto=false','-c','worktree.useRelativePaths=false',
      ...args
    ]
    const child=execFile(exe,options,{cwd:ctx.root,env,windowsHide:true,encoding:'buffer',maxBuffer,timeout:30000},
      (err,out)=>{
        if(err&&!(empty&&err.code===1))reject(new Notice('Git 无法安全读取仓库或创建分离工作树，请检查已提交的 HEAD、路径及文件大小'))
        else resolve(out)
      })
    child.stdin.on('error',()=>{})
    child.stdin.end(input)
  })
}
const records=buf=>{
  const s=buf.toString('utf8')
  need(Buffer.from(s).equals(buf)&&(!s||s.endsWith('\0')),unsafe)
  return s?s.slice(0,-1).split('\0'):[]
}
function headRef(root){
  const raw=bytes(join(root,'.git','HEAD'),1024).data.toString().trim()
  need(/^(?:ref: refs\/heads\/[^\\\x00-\x20]+|[0-9a-f]{40,64})$/.test(raw)&&!raw.includes('..'),'Git HEAD 无效')
  return raw
}
async function head(git){
  const value=(await git(['rev-parse','--verify','HEAD^{commit}'])).toString().trim()
  need(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value),'Git 项目需要先提交一次')
  return value
}
async function committed(git,base,root){
  const entries=records(await git(['ls-tree','--full-tree','-r','-l','-z',base]))
  need(entries.length<=limits.files,'Git 版本超过 4000 个文件')
  let total=0
  const items=entries.map(line=>{
    const match=/^(100644|100755) blob ([a-f0-9]{40,64}) +(\d+)\t(.+)$/.exec(line)
    need(match,'Git 版本含链接、子模块或不安全路径')
    const [,mode,oid,size,path]=match
    validate(path)
    need(!path.split('/').some(p=>excluded.test(p)),'Git 版本包含已跟踪的依赖或构建目录，无法安全创建副本')
    total+=Number(size)
    need(Number(size)<=limits.file&&total<=limits.total,'Git 文件超过安全大小限制')
    return {path,oid,size:Number(size),mode:mode==='100755'?0o755:0o644}
  })
  // Raw blobs bypass smudge/clean filters, LFS, external diff drivers and
  // other commands configured in an untrusted repository.
  const batch=await git(['cat-file','--batch'],{
    input:items.map(i=>i.oid+'\n').join(''),maxBuffer:limits.total+MiB
  })
  const {files,add}=collect()
  let pos=0
  for(const {path,oid,size,mode} of items){
    const header=oid+' blob '+size+'\n'
    need(batch.toString('ascii',pos,pos+header.length)===header,changed)
    pos+=header.length
    const data=batch.subarray(pos,pos+size)
    need(data.length===size&&batch[pos+size]===10,changed)
    pos+=size+1
    need(!credential.test(data.toString('utf8')),'Git 版本可能包含凭据，已停止创建副本')
    add(path,{data,mode,oid,gitMode:mode===0o755?'100755':'100644'})
  }
  need(pos===batch.length,changed)
  await checkoutEndings(git,root,files,total)
  return files
}
// Respect an explicit CRLF checkout policy only when the bytes already on
// disk exactly match that conversion of HEAD. No uncommitted text is copied.
async function checkoutEndings(git,root,files,total){
  const names=[...files.keys()].filter(path=>{
    const {data}=files.get(path)
    return data.includes(10)&&!data.includes(13)&&!data.includes(0)
  })
  if(!names.length)return
  const auto=(await git(['config','--get','core.autocrlf'],{empty:true})).toString().trim()==='true'
  const attrs=records(await git(['check-attr','--cached','-z','--stdin','eol','text','filter','working-tree-encoding'],{
    input:names.join('\0')+'\0',maxBuffer:16*MiB
  }))
  const values=new Map()
  for(let i=0;i<attrs.length;i+=3){
    const [path,name,value]=attrs.slice(i,i+3)
    if(!values.has(path))values.set(path,new Map())
    values.get(path).set(name,value)
  }
  for(const path of names){
    const info=values.get(path)
    const eol=info?.get('eol')
    if(!info||!(eol==='crlf'||auto&&eol==='unspecified')||info.get('text')==='unset'||
      info.get('filter')!=='unspecified'||info.get('working-tree-encoding')!=='unspecified')continue
    const file=files.get(path),value=text(file.data)
    if(!value)continue
    const crlf=Buffer.from(value.replaceAll('\n','\r\n'))
    let disk
    try{disk=current(root,path)}catch{continue}
    if(!disk?.data.equals(crlf))continue
    total+=crlf.length-file.data.length
    need(total<=limits.total&&crlf.length<=limits.file,'Git 文件超过安全大小限制')
    file.data=crlf
  }
}
function worktree(ctx,saved){
  const marker=bytes(join(ctx.source,'.git'),8192).data.toString().trim()
  need(marker.startsWith('gitdir: '),unsafe)
  const path=marker.slice(8),parent=join(ctx.root,'.git','worktrees')
  need(isAbsolute(path)&&!relative(dirname(path),parent),unsafe)
  directory(parent)
  const stamp=directory(path,saved?.stamp)
  const read=name=>bytes(join(path,name),8192).data.toString().trim()
  need(!relative(resolve(path,read('commondir')),join(ctx.root,'.git'))&&
    !relative(resolve(path,read('gitdir')),join(ctx.source,'.git'))&&
    read('HEAD')===ctx.base&&(!saved||saved.marker===marker),'分离工作树的 Git 信息已改变')
  return {stamp,marker,path}
}
async function gitStatus(ctx,paths,baseline,git){
  const conflicts=new Map(),extra=[]
  if(await head(git)!==ctx.base||headRef(ctx.root)!==ctx.ref)extra.push('原仓库的 Git 分支或 HEAD 已改变')
  const current=new Map(),directories=new Set()
  const rows=records(await git(['ls-files','--stage','-v','-z']))
  for(const row of rows){
    const [,flag,mode,oid,stage,path]=/^(.{1}) (\d+) ([a-f0-9]{40,64}) (\d)\t(.+)$/.exec(row)||[]
    need(path,unsafe)
    const k=key(path)
    const clean=flag==='H'&&stage==='0'&&!current.has(k)
    current.set(k,clean?{path,mode,oid}:false)
    for(let i=k.indexOf('/');i!==-1;i=k.indexOf('/',i+1))directories.add(k.slice(0,i))
  }
  const fresh=[]
  for(const path of paths){
    const old=baseline.get(path),entry=current.get(key(path))
    if(old?entry?.oid!==old.oid||entry?.path!==path||entry?.mode!==old.gitMode:entry!==undefined)
      conflicts.set(path,'Git 暂存区存在变更或索引状态不安全')
    if(!old){
      const k=key(path)
      if(directories.has(k))conflicts.set(path,'Git 暂存区已有同名目录')
      for(let i=k.indexOf('/');i!==-1;i=k.indexOf('/',i+1))
        if(current.has(k.slice(0,i)))conflicts.set(path,'Git 暂存区已有同名文件')
      if(ctx.state!=='applied')fresh.push(path)
    }
  }
  if(fresh.length){
    const ignored=await git(['check-ignore','--no-index','-z','--stdin'],{
      input:fresh.join('\0')+'\0',empty:true
    })
    for(const path of records(ignored))conflicts.set(path,'该路径受 Git 忽略规则保护')
  }
  return {conflicts,extra}
}

function gitStamp(ctx){
  if(!ctx.meta)return ''
  const ref=headRef(ctx.root),meta=join(ctx.root,'.git')
  need(!stat(join(meta,'index.lock'))&&!stat(join(meta,'HEAD.lock')),'Git 正在写入索引或 HEAD，请稍后重试')
  const paths=['index','HEAD','packed-refs','config','config.worktree']
  if(ref.startsWith('ref: ')){
    const name=ref.slice(5)
    let dir=meta
    for(const p of name.split('/').slice(0,-1)){
      part(p)
      dir=join(dir,p)
      if(stat(dir))directory(dir)
    }
    paths.push(name)
  }
  return [ref,...paths.map(path=>{
    const s=stat(join(meta,path))
    need(!s||regular(s),unsafe)
    return s?[id(s),s.size,s.mtimeNs,s.ctimeNs].join('.'):'-'
  })].join('|')
}

// A bounded line diff. Trim common ends first so a small edit near the end of
// a large file remains reviewable, even on Node versions without util.diff.
function preview(path,old,next,room){
  const a=old?text(old.data):'',b=next?text(next.data):''
  if(a===undefined||b===undefined)return {diff:'二进制或非 UTF-8 文件',conflict:'仅支持合入 UTF-8 文本'}
  const result=[old?'--- a/'+path:'--- /dev/null',next?'+++ b/'+path:'+++ /dev/null']
  const overflow=()=>({diff:result.join('\n').slice(0,Math.max(0,room)),truncated:true,conflict:'差异过大，无法完整预览'})
  if(room<10||[a,b].some(s=>s.length>150000&&s.split('\n',60001).length>60000))return overflow()
  const lines=value=>value.match(/[^\n]*\n|[^\n]+$/g)||[]
  const x=lines(a),y=lines(b)
  let start=0,end=0
  while(start<x.length&&x[start]===y[start])start++
  while(end<x.length-start&&end<y.length-start&&x[x.length-1-end]===y[y.length-1-end])end++
  const left=x.slice(start,x.length-end),right=y.slice(start,y.length-end)
  const pre=Math.max(0,start-3),tail=Math.min(3,end)
  const op=(rows,tag)=>rows.map(line=>[tag,line])
  const changes=util.diff&&left.length+right.length<1600?
    util.diff(left,right):[...op(left,1),...op(right,-1)]
  const all=[...op(x.slice(pre,start),0),...changes,...op(x.slice(x.length-end,x.length-end+tail),0)]
  const span=n=>(n?pre+1:pre)+','+n
  const common=start-pre+tail
  result.push('@@ -'+span(left.length+common)+' +'+span(right.length+common)+' @@')
  let size=result.join('\n').length
  for(const [tag,line] of all){
    const value=(tag===1?'-':tag===-1?'+':' ')+(line.endsWith('\n')?line.slice(0,-1):line+'\n\\ No newline at end of file')
    size+=value.length+1
    if(size>room)return overflow()
    result.push(value)
  }
  if(size>room)return overflow()
  return {diff:result.join('\n')}
}

function parents(root,path,created){
  validate(path)
  let dir=root,prefix=''
  for(const name of path.split('/').slice(0,-1)){
    dir=join(dir,name)
    prefix=prefix?prefix+'/'+name:name
    if(!stat(dir)){
      if(!created)return false
      mkdirSync(dir)
      created.push([prefix,directory(dir)])
    }
    directory(dir)
  }
  return true
}
function same(left,right){
  return left===right||!!(left&&right&&left.mode===right.mode&&left.data.equals(right.data))
}
function current(root,path){
  if(!parents(root,path))return
  const full=join(root,path)
  if(stat(full))return bytes(full)
}
function cleanDirs(root,created){
  for(const [name,stamp] of [...created].reverse()){
    try{
      if(!parents(root,name))continue
      const full=join(root,name)
      directory(full,stamp)
      rmdirSync(full)
    }catch{} // Leave directories populated or replaced by another user alone.
  }
}
function createFile(path,file){
  const fd=openSync(path,'wx',file.mode)
  const stamp=id(fstatSync(fd,{bigint:true}))
  try{
    writeFileSync(fd,file.data)
    if(process.platform!=='win32')fchmodSync(fd,file.mode)
  }catch(error){
    closeSync(fd)
    if(id(stat(path))===stamp)unlinkSync(path)
    throw error
  }
  closeSync(fd)
}
function replace(fd,data){
  for(let pos=0;pos<data.length;){
    const n=writeSync(fd,data,pos,data.length-pos,pos)
    need(n,'文件写入不完整')
    pos+=n
  }
  ftruncateSync(fd,data.length)
  fsyncSync(fd)
}
// Modify through the same handle used for the final comparison. Additions
// always use exclusive creation, including when undoing a deletion.
function change(ctx,path,expected,next,created){
  directory(ctx.root,ctx.rootId)
  need(parents(ctx.root,path,created),changed)
  const full=join(ctx.root,path)
  if(!expected){
    createFile(full,next)
    return
  }
  const s=stat(full)
  need(regular(s)&&s.size===BigInt(expected.data.length)&&Number(s.mode&511n)===expected.mode,changed)
  const fd=openSync(full,(next?constants.O_RDWR:constants.O_RDONLY)|(constants.O_NOFOLLOW||0))
  try{
    need(expected.data.equals(readHandle(fd,s))&&id(stat(full))===id(s),changed)
    if(next){
      try{replace(fd,next.data)}
      catch(err){
        try{replace(fd,expected.data)}
        catch{throw new Notice('文件写入及恢复失败，请核对原项目中的 '+path)}
        throw err
      }
    }else unlinkSync(full)
  }finally{closeSync(fd)}
}
function fingerprint(file){
  return file&&[file.mode,hash(file.data)]
}
const signature=files=>hash(JSON.stringify([...files].map(([path,file])=>[path,fingerprint(file)]).sort(([a],[b])=>a<b?-1:a>b?1:0)))
const readFiles=(db,thread,stage)=>new Map(db.all(
  'SELECT path,mode,oid,gitMode,data FROM source_copy_files WHERE thread=? AND stage=? ORDER BY path',thread,stage
).map(({path,mode,oid,gitMode,data})=>[path,data===null?undefined:{mode,oid,gitMode,data:Buffer.from(data)}]))
function saveFiles(db,thread,stage,files){
  const put=db.db.prepare('INSERT INTO source_copy_files(thread,stage,path,mode,oid,gitMode,data) VALUES(?,?,?,?,?,?,?)')
  for(const [path,f] of files)put.run(thread,stage,path,f?.mode??null,f?.oid??null,f?.gitMode??null,f?.data??null)
}

function summary(ctx,delta,files,extra=[]){
  const conflicts=[...extra,...files.filter(f=>f.conflict).map(f=>f.path+'：'+f.conflict)]
  const {kind,state,base,source}=ctx
  const revision=hash(JSON.stringify([ctx.thread,ctx.nonce,ctx.generation,state,base,signature(delta),conflicts]))
  return {kind,state,base,revision,source,files,conflicts,truncated:files.some(f=>f.truncated)}
}
function check(ctx,db,args,stamp){
  roots(db,args,ctx)
  need(repository(ctx.root)===ctx.meta,'项目的 Git 身份已改变')
  if(ctx.meta){
    if(ctx.state!=='applied')worktree(ctx,ctx.work)
    need(gitStamp(ctx)===stamp,'Git 分支或暂存区已改变，请重新查看差异')
  }
  const row=db.get('SELECT generation,state FROM source_copies WHERE thread=?',ctx.thread)
  need(row?.generation===ctx.generation&&row.state===ctx.state,stale)
}

export class SourceCopy {
  constructor(db){
    this.db=db
    db.db.exec(
      'CREATE TABLE IF NOT EXISTS source_copies('+
      'thread TEXT PRIMARY KEY,cwd TEXT UNIQUE NOT NULL,state TEXT NOT NULL,generation INTEGER NOT NULL,info TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS source_copy_files('+
      'thread TEXT NOT NULL REFERENCES source_copies(thread) ON DELETE CASCADE,stage INTEGER NOT NULL,'+
      'path TEXT NOT NULL,mode INTEGER,oid TEXT,gitMode TEXT,data BLOB,PRIMARY KEY(thread,stage,path));'
    )
  }
  async prepare(args){
    const db=this.db,ctx=roots(db,args)
    if(db.get('SELECT thread FROM source_copies WHERE thread=?',ctx.thread))return this.inspect(args)
    need(!stat(ctx.source)&&!db.get('SELECT thread FROM source_copies WHERE cwd=?',ctx.cwd),
      '任务已有来源不明的副本，已保留原文件，请新建任务')
    ctx.meta=repository(ctx.root)
    ctx.kind=ctx.meta?'git':'copy'
    ctx.nonce=randomUUID()
    ctx.state='ready'
    ctx.generation=1
    let files,git
    if(ctx.meta){
      git=command(ctx)
      ctx.ref=headRef(ctx.root)
      ctx.base=await head(git)
      files=await committed(git,ctx.base,ctx.root)
      need(headRef(ctx.root)===ctx.ref&&await head(git)===ctx.base,changed)
    }else{
      files=scan(ctx.root,{initial:true})
      ctx.base=signature(files)
    }
    directory(ctx.cwd,ctx.cwdId)
    directory(ctx.root,ctx.rootId)
    need(repository(ctx.root)===ctx.meta,changed)
    mkdirSync(ctx.source,{mode:0o700})
    ctx.sourceId=directory(ctx.source)
    const created=[],written=[]
    try{
      if(git){
        await git(['worktree','add','--detach','--no-checkout',ctx.source,ctx.base])
        directory(ctx.source,ctx.sourceId)
        ctx.work=worktree(ctx)
        await git(['read-tree','--reset',ctx.base],{work:ctx.work.path})
        directory(ctx.source,ctx.sourceId)
        worktree(ctx,ctx.work)
      }
      for(const [path,file] of files){
        parents(ctx.source,path,created)
        const full=join(ctx.source,path)
        createFile(full,file)
        const s=stat(full)
        written.push([path,id(s)])
        need(regular(s),unsafe)
        file.mode=Number(s.mode&511n)
      }
      db.tx(()=>{
        db.sql('INSERT INTO source_copies(thread,cwd,state,generation,info) VALUES(?,?,?,?,?)',
          ctx.thread,ctx.cwd,ctx.state,ctx.generation,JSON.stringify(ctx))
        saveFiles(db,ctx.thread,0,files)
      })
    }catch(error){
      // Never recursively delete a task folder or force-remove a worktree.
      try{
        directory(ctx.source,ctx.sourceId)
        for(const [path,stamp] of written){
          const full=join(ctx.source,path)
          if(parents(ctx.source,path)&&id(stat(full))===stamp&&same(bytes(full),files.get(path)))unlinkSync(full)
        }
        cleanDirs(ctx.source,created)
        rmdirSync(ctx.source)
      }catch{}
      throw error
    }
    return summary(ctx,new Map(),[])
  }

  async inspect(args){return (await this.plan(args)).result}
  async plan(args){
    const db=this.db
    const row=db.get('SELECT info FROM source_copies WHERE thread=?',args.thread)
    need(row,'当前任务没有已登记的代码副本')
    const ctx=JSON.parse(row.info)
    roots(db,args,ctx)
    need(repository(ctx.root)===ctx.meta,'项目的 Git 身份已改变')
    const stamp=gitStamp(ctx)
    check(ctx,db,args,stamp)
    const applied=ctx.state==='applied'
    const baseline=readFiles(db,ctx.thread,0)
    const delta=new Map()
    if(applied){
      for(const [path,file] of readFiles(db,ctx.thread,1))delta.set(path,file)
    }else{
      const copy=scan(ctx.source,{git:!!ctx.meta})
      for(const path of new Set([...baseline.keys(),...copy.keys()])){
        if(!same(baseline.get(path),copy.get(path)))delta.set(path,copy.get(path))
      }
    }
    need(delta.size<=limits.changes,'每次最多合入 200 个文件，请缩小改动范围')
    const paths=[...delta.keys()].sort()
    const {conflicts,extra}=ctx.meta?
      await gitStatus(ctx,paths,baseline,command(ctx)):{conflicts:new Map(),extra:[]}
    check(ctx,db,args,stamp)
    let room=limits.diff
    const seen=new Set()
    const files=paths.map(path=>{
      validate(path)
      const old=baseline.get(path),next=delta.get(path)
      const status=!old?'added':!next?'deleted':'modified'
      const file={path,status,...preview(path,old,next,room)}
      room-=file.diff.length
      if(conflicts.has(path))file.conflict=conflicts.get(path)
      if(seen.has(key(path)))file.conflict='文件路径仅大小写或字符形式不同'
      seen.add(key(path))
      if(old&&next&&old.mode!==next.mode)file.conflict='不支持修改原文件权限'
      if(/(^|\/)\.git(?:modules|attributes)$/i.test(path))file.conflict='不支持写入 Git 配置文件'
      try{
        if(!same(current(ctx.root,path),applied?next:old))file.conflict=applied?
          '合入后原文件又有变化，无法安全撤回':'原文件与基线不一致，可能有未提交的本地改动'
      }catch{file.conflict='原文件不可读取，或路径包含链接、特殊文件'}
      return file
    })
    return {ctx,stamp,baseline,delta,result:summary(ctx,delta,files,extra)}
  }

  async apply(args){return this.commit(args,false)}
  async rollback(args){return this.commit(args,true)}
  async commit(args,undo){
    const {ctx,stamp,baseline,delta,result}=await this.plan(args)
    const db=this.db
    need(undo?ctx.state==='applied':ctx.state!=='applied',
      undo?'当前任务尚未合入':'当前任务已合入，请先撤回或新建任务')
    need(args.revision===result.revision,stale)
    need(delta.size,'没有可合入的改动')
    need(!result.conflicts.length,'存在冲突，未写入项目。'+result.conflicts[0])
    if(!undo){
      const now=scan(ctx.source,{git:!!ctx.meta})
      for(const path of new Set([...baseline.keys(),...now.keys(),...delta.keys()])){
        need(same(now.get(path),delta.has(path)?delta.get(path):baseline.get(path)),stale)
      }
    }
    const operations=result.files.map(({path})=>({
      path,from:undo?delta.get(path):baseline.get(path),to:undo?baseline.get(path):delta.get(path)
    }))
    const created=[],done=[]
    const next={...ctx,generation:ctx.generation+1,state:undo?'rolledback':'applied',created:undo?[]:created}
    check(ctx,db,args,stamp)
    // No asynchronous work between the host's identity check and the writes.
    args.beforeWrite?.()
    check(ctx,db,args,stamp)
    for(const op of operations)need(same(current(ctx.root,op.path),op.from),changed)
    try{
      db.tx(()=>{
        for(const op of operations){
          change(ctx,op.path,op.from,op.to,created)
          done.push(op)
        }
        check(ctx,db,args,stamp)
        for(const op of operations)need(same(current(ctx.root,op.path),op.to),changed)
        need(db.sql('UPDATE source_copies SET state=?,generation=?,info=? WHERE thread=? AND generation=?',
          next.state,next.generation,JSON.stringify(next),ctx.thread,ctx.generation).changes,stale)
        db.sql('DELETE FROM source_copy_files WHERE thread=? AND stage=1',ctx.thread)
        if(!undo)saveFiles(db,ctx.thread,1,delta)
      })
    }catch(error){
      const failed=[]
      for(const op of done.reverse()){
        try{change(ctx,op.path,op.to,op.from,[])}
        catch{failed.push(op.path)}
      }
      cleanDirs(ctx.root,created)
      need(!failed.length,'部分文件已被其他程序更改或无法恢复，请核对：'+failed.join('、'))
      throw error
    }
    if(undo){
      cleanDirs(ctx.root,ctx.created||[])
      // The agent may have edited its copy since the merge. A successful undo
      // remains successful even when those new edits cannot be previewed.
      try{return await this.inspect(args)}
      catch{return summary(next,new Map(),[],['已撤回合入，请检查副本后重新预览'])}
    }
    return summary(next,delta,result.files)
  }
}
