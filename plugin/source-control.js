import {randomUUID} from 'node:crypto'
import {strategy,snapshot} from './check-runner.js'
import {Verifications} from './verifications.js'
import {spawn} from 'node:child_process'
import {realpathSync} from 'node:fs'
import {relative,sep,extname} from 'node:path'
import {homedir} from 'node:os'
import {audit} from './policy.js'
import {field,need} from './store.js'
import {prepare,directory} from './files.js'

const expired='任务或预览已变更，请重新查看差异'
const locked='正在处理代码副本，请稍后重试'
const inactive='请从原工作区中当前有效的代码任务窗口操作'

// Parse input only. Do not import project modules, run package scripts or
// inherit NODE_OPTIONS / preload hooks from the host.
function parseScript(text,common){
  return new Promise(resolve=>{
    const child=spawn(process.execPath,['--check','--input-type='+(common?'commonjs':'module')],{
      stdio:['pipe','ignore','pipe'],windowsHide:true,env:{},timeout:5000})
    let error=''
    child.stderr.on('data',chunk=>{if(error.length<4096)error+=String(chunk)})
    child.on('error',()=>resolve('检查器不可用'))
    child.on('close',code=>{
      const line=error.match(/\[stdin\]:(\d+)/)?.[1]
      resolve(code===0?null:'未通过语法检查'+(line?'，第 '+line+' 行':''))
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(text)
  })
}

async function syntaxChecks(delta,result){
  const checks=[]
  for(const file of result.files){
    const ext=extname(file.path).toLowerCase()
    if(!['.js','.cjs','.mjs','.json'].includes(ext)||file.status==='deleted'||file.conflict)continue
    let error
    try{
      // Check the exact bytes that produced the displayed revision. The
      // write path independently reconstructs and compares that revision.
      const text=delta.get(file.path).data.toString('utf8').replace(/^\uFEFF/,'')
      if(ext==='.json')JSON.parse(text)
      else error=await parseScript(text,ext==='.cjs')
    }catch{error='无法读取或语法无效'}
    checks.push({path:file.path,ok:!error,message:error||'语法通过'})
  }
  return checks
}

// A lock covers only snapshots and writeback. Worker runs on separate
// copies keep their normal parallelism, including runs in the same project.
export class SourceControl{
  constructor(windows){
    this.windows=windows
    this.db=windows.db
    this.roots=new Map()
    this.busy=new Set()
    this.seen=new Map()
    this.verify=new Verifications(this)
  }
  isCode(id){return !!this.db.get('SELECT 1 FROM workspace_code_tasks WHERE thread=?',id)}
  assertFree(id){need(!this.busy.has(id),locked)}
  assertEditable(id){
    this.assertFree(id)
    if(this.isCode(id)&&this.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='source_copies'"))
      need(this.db.get('SELECT state FROM source_copies WHERE thread=?',id)?.state!=='applied','代码已经合入，请先撤回或另建代码任务')
  }
  async serial(id,root,fn){
    const key=process.platform==='win32'?root.toLowerCase():root
    this.assertFree(id)
    need(!this.windows.flow.closing,inactive)
    this.busy.add(id)
    const job=(this.roots.get(key)||Promise.resolve()).then(async()=>{
      need(!this.windows.flow.closing,inactive)
      const {SourceCopy}=await import('./source-copy.js')
      this.engine??=new SourceCopy(this.db)
      return fn(this.engine)
    })
    const tail=job.catch(()=>{})
    this.roots.set(key,tail)
    try{return await job}finally{
      this.busy.delete(id)
      if(this.roots.get(key)===tail)this.roots.delete(key)
    }
  }
  syntax(plan){return syntaxChecks(plan.delta,plan.result)}
  async close(){await this.verify.close();await Promise.all([...this.roots.values()])}
  binding(row){
    const b=this.windows.workspace.get(row.binding)
    need(b?.active&&b.team===row.owner&&b.root&&relative(homedir(),b.root)!==''&&
      relative(realpathSync(b.root),b.root)==='',inactive)
    const root=this.db.get('SELECT root FROM workspace_code_roots WHERE thread=?',row.thread)?.root||b.root
    need(relative(homedir(),root)!==''&&relative(realpathSync(root),root)==='',inactive)
    return {...b,root}
  }
  async prepare(task,row,signal){
    this.assertEditable(task.id)
    need(row.ready&&!row.fallback,inactive)
    const root=this.binding(row).root
    const cwd=prepare(this.db,task)
    await this.serial(task.id,root,async engine=>{
      const verify=()=>{
        signal.throwIfAborted()
        const current=this.windows.row(task.id)
        need(this.binding(current).root===root&&current.run===task.run&&current.status==='running'&&
          !current.archived&&this.windows.taskRoute(current).active,inactive)
      }
      verify()
      const copy=await engine.prepare({thread:task.id,root,cwd})
      verify()
      need(copy.state!=='applied','代码已合入，请新建任务')
      this.seen.delete(task.id)
      task.code=true
      audit(this.db,task.id,'工作区','使用独立代码副本',copy.kind,task.run+'-copy')
    })
  }
  checked(p,id){
    const row=this.windows.guard({...p,id},{read:true})
    need(row&&row.ready&&!row.fallback&&row.session===p.session&&row.run===p.run&&
      !row.archived&&this.isCode(id)&&!this.windows.flow.closing,inactive)
    need(!this.windows.flow.active.has(id)&&!['running','recovering'].includes(row.status),'任务仍在执行，请稍后查看差异')
    if(p.action!=='sourcePreview')need(row.status==='done'&&p.confirmed===true,'仅可在任务完成且确认后合入或撤回')
    const root=this.binding(row).root
    const cwd=directory(this.db,{id,snap:{kind:'team',id:row.owner}})
    need(relative(this.db.base,cwd).split(sep)[0]==='workspaces'&&relative(realpathSync(cwd),cwd)==='',inactive)
    return {thread:id,root,cwd,run:row.run,revision:p.revision}
  }
  async handle(p){
    const id=field(p.thread,50)
    const args=this.checked(p,id)
    return this.serial(id,args.root,async engine=>{
      const verify=()=>{
        const current=this.checked(p,id)
        need(current.root===args.root&&current.cwd===args.cwd,expired)
      }
      await this.windows.workspace.checkSource(p.session)
      verify()
      const preview=p.action==='sourcePreview',apply=p.action==='sourceApply'
      if(!preview){
        const seen=this.seen.get(id)
        need(seen&&seen.session===p.session&&seen.run===p.run&&seen.revision===p.revision&&
          typeof p.revision==='string'&&/^[a-f0-9]{64}$/.test(p.revision),expired)
      }
      const plan=await engine.plan(args)
      let {result,delta}=plan
      if(!preview)need(result.revision===p.revision,expired)
      const checks=result.state==='applied'?[]:await syntaxChecks(delta,result)
      await this.windows.workspace.checkSource(p.session)
      verify()
      if(!preview){
        if(apply){
          need(!checks.some(c=>!c.ok),'请先修复语法检查未通过的文件')
          this.verify.requirePass(args)
        }
        need(apply||p.action==='sourceRollback',expired)
        result=await engine[apply?'apply':'rollback']({...args,beforeWrite:verify})
        audit(this.db,id,'用户',apply?'确认合入代码副本':'确认撤回本任务改动',result.kind+' · '+result.files.length+' 个文件')
      }
      if(preview){
        const row=this.windows.row(id)
        const spec=result.state==='applied'?{}:strategy(snapshot(plan))
        const ticket=spec.steps&&randomUUID()
        this.seen.set(id,{session:p.session,run:p.run,revision:result.revision,ticket,windowRevision:row.revision,round:row.round||1})
        result={...result,verify:{commands:spec.commands,issue:spec.error,ticket},validation:this.verify.summary(row)}
      }else this.seen.delete(id)
      return {...result,checks}
    })
  }
}
