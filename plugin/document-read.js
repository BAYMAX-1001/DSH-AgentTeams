import {lstatSync,realpathSync} from 'node:fs'
import {dirname,relative,resolve} from 'node:path'

// One read only. Never cache text or infer permission from a reported tool name.
// The original host read must have succeeded and observed this precise version.
const pending=new WeakMap()
const document=/\.(?:md|mdx|markdown|txt|text|csv|tsv|json|jsonl|ndjson|yaml|yml|xml|html?|rst|adoc|log|tex)$/i
const marker=/\.\.\. \(line truncated to ([1-9]\d{0,7}) chars\)$/
const inputLimit=2*1024*1024,outputLimit=256*1024
export function observeDocument(exec,target,observation){
  const p=pending.get(exec)
  if(p&&observation.kind==='present'&&observation.version)
    p.seen=p.seen===undefined?{target,version:observation.version}:null
}

// Resolve Windows short names without allowing a symlink, junction, hard link,
// hidden credential directory, device or parent traversal to expand the scope.
function localPath(path){
  const real=realpathSync.native(path)
  if(relative(path,real)){
    if(process.platform!=='win32'||!path.includes('~'))return
    for(let entry=path;entry!==dirname(entry);entry=dirname(entry))
      if(lstatSync(entry).isSymbolicLink())return
  }
  return real
}
function cut(line){
  const match=marker.exec(line)
  return match&&match.index===Number(match[1])?match.index:0
}

// Follow the native CRLF numbering. Copy only rows already selected by DSH,
// even when offset, limit or its byte cap excluded other parts of the file.
function extend(value,text){
  let start=0,n=0,bytes=0
  const lines=[]
  while(start<text.length){
    const end=text.indexOf('\n',start)
    n++
    if(n>=value.offset&&lines.length<value.lines.length){
      const row=value.lines[lines.length]
      const raw=text.slice(start,end<0?undefined:end).replace(/\r$/,'')
      if(row.number!==n)return
      if(raw!==row.text){
        const limit=cut(row.text)
        if(!limit||raw.length<=limit||!raw.startsWith(row.text.slice(0,limit)))return
      }
      bytes+=Buffer.byteLength(raw)+1
      if(bytes>outputLimit)return
      lines.push({number:n,text:raw})
    }
    if(end<0)break
    start=end+1
  }
  if(n===value.totalLines&&lines.length===value.lines.length)return lines
}

export function documentReads(ctx,guard,repository,authorize){
  function scope(exec,link){
    const {file_path:file,offset=1,limit}=exec.arguments
    if(!link||link.denied||exec.name!=='read'||exec.host||exec.parent?.host||exec.signal?.aborted||
       typeof file!=='string'||file.length>4096||!document.test(file)||
       file.split(/[\\/]/).includes('..')||
       /^~|^[/\\]{2}|^[A-Za-z]:[^/\\]|[\x00-\x1f]/.test(file)||file.replace(/^[A-Za-z]:/,'').includes(':'))return
    const session=exec.agent.session,route=link.workspace??link.project
    if(route?.kind!=='team')return
    const sid=link.workspace?session.id:session.header.parentSession
    const cwd=ctx.workingDirectory.get(session)
    const target=localPath(resolve(cwd,file))
    if(!target||!document.test(target))return
    let root=link.root&&localPath(link.root)
    if(!root||guard(root,root,{file_path:target})){
      root=repository(sid)
      if(!root||guard(root,root,{file_path:target}))return
    }
    if(relative(root,target).split(/[\\/]/).some(s=>s.startsWith('.')))return
    const stamp=JSON.stringify([sid,session.id,link.owner,link.agent,link.run,route.bindingId,root,cwd,file,offset,limit,target])
    return {target,stamp}
  }
  function begin(exec,link){
    try{
      const p=scope(exec,link)
      if(p)pending.set(exec,p)
    }catch{/* Optional enhancement must not deny an ordinary native read. */}
  }
  async function read(exec,next){
    const p=pending.get(exec)
    if(!p)return next()
    let result
    try{result=await next()}finally{pending.delete(exec)}
    try{
      const {value,meta}=result
      if(result.isError!==false||!p.seen||!Array.isArray(value?.lines)||
         !value.lines.some(line=>cut(line.text)))return result
      const {target,version}=p.seen,fs=ctx.get?ctx.get('fs'):ctx.fs
      const valid=()=>scope(exec,authorize(exec))?.stamp===p.stamp
      if(!fs?.readBytes||!fs.stat||!fs.processPath||!valid()||
          localPath(fs.processPath(target))!==p.target||localPath(value.path)!==p.target||
          value.offset!==(exec.arguments.offset??1)||value.lines.length>(exec.arguments.limit??Infinity)||
          meta?.path!==value.path||meta.lines.length!==value.lines.length||
          !meta.lines.every((line,i)=>line.number===value.lines[i].number&&line.text===value.lines[i].text))return result
      const info=await fs.stat(target,exec.signal)
      if(info?.type!=='file'||info.version!==version||!(info.size>0&&info.size<=inputLimit)||!valid())return result
      const raw=await fs.readBytes(target,exec.signal,inputLimit)
      if(raw.length!==info.size||raw.includes(0)||(await fs.stat(target,exec.signal))?.version!==version||!valid())return result
      const lines=extend(value,new TextDecoder('utf-8',{fatal:true}).decode(raw))
      // The DSH pipeline validates and renders a replacement value again. Supply
      // matching rows to the merge bridge before the host projects its own meta.
      if(lines)return {...result,value:{...value,lines},meta:{...meta,lines}}
    }catch{/* Keep the explicit native truncation marker on any uncertainty. */}
    return result
  }
  return {begin,read}
}
