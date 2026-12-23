import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join,relative} from 'node:path'
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readdirSync,realpathSync} from 'node:fs'
import {directory,gitAddress} from './browser-locations.js'
import {need,Notice} from './store.js'

const run=promisify(execFile)
const active=new Set()
export async function gitRun(cwd,args,signal){
  const env={...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never',GIT_LFS_SKIP_SMUDGE:'1',
    GIT_SSH_COMMAND:'ssh -oBatchMode=yes -oStrictHostKeyChecking=yes',GIT_ALLOW_PROTOCOL:'https:ssh'}
  for(const key of Object.keys(env))if(/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|CONFIG.*|ASKPASS|SSH|EXEC_PATH)$/i.test(key))delete env[key]
  const options=['-c','core.hooksPath='+ (process.platform==='win32'?'NUL':'/dev/null'),
    '-c','core.fsmonitor=false','-c','merge.autoStash=false','-c','submodule.recurse=false','-c','maintenance.auto=false']
  try{
    const {stdout}=await run('git',[...options,...args],{cwd,env,signal,timeout:120000,windowsHide:true,maxBuffer:1024*1024})
    return stdout.trim()
  }catch(e){
    signal?.throwIfAborted()
    // Never echo git stderr, which may include private URLs or credentials.
    const detail=e.code==='ENOENT'?'请先在 DSH 主机上安装 Git':
      e.killed?'操作超时，请先核对本地仓库状态':
      /authentication|denied|publickey|host key|username|credentials/i.test(e.stderr)?'请检查 DSH 主机上的 Git 凭据、SSH 信任和仓库权限':
      /resolve host|connect|timed out/i.test(e.stderr)?'请检查 Git 服务地址和网络连接':
      '请核对仓库地址、当前分支和本机 Git 状态'
    throw new Notice('Git '+args[0]+' 失败，'+detail)
  }
}

export async function syncRepository(base,home,current,op,guard,signal,git=gitRun){
  const url=gitAddress(current.url)
  need(url&&['prepare','pull'].includes(op),'请配置 Git 仓库地址')
  let root=current.path&&directory(current.path)
  const lock=root?process.platform==='win32'?root.toLowerCase():root:'workspace:'+home
  need(!active.has(lock),'仓库同步正在进行，请勿重复提交')
  active.add(lock)
  const check=()=>{signal?.throwIfAborted();guard();if(root)need(directory(root)===root,'仓库目录已改变')}
  const call=async(...args)=>{check();return git(root,args,signal)}
  try{
    check()
    const empty=!root||!readdirSync(root).length
    if(empty){
      if(!root){
        const dir=join(base,'repositories')
        if(!existsSync(dir))mkdirSync(dir)
        need(lstatSync(dir).isDirectory()&&relative(realpathSync(dir),join(realpathSync(base),'repositories'))==='','专用目录不可用')
        root=directory(mkdtempSync(join(dir,home+'-')))
      }
      await call('clone','--no-recurse-submodules','--',url,'.')
      check()
      const head=await call('rev-parse','--verify','HEAD')
      return {path:root,created:true,head,status:'已拉取远程默认分支'}
    }
    if(op==='prepare')return {path:root,status:'已有本地内容，沿用现有代码，未执行更新'}
    need(existsSync(join(root,'.git')),'当前目录非空且不是 Git 仓库根目录，不会覆盖文件')
    need(relative(root,await call('rev-parse','--show-toplevel'))==='','请选择仓库根目录')
    const verify=async()=>{
      const origin=await call('config','--get','remote.origin.url')
      need(origin===url&&(await call('remote','get-url','origin'))===url,'当前仓库 origin 与工作区 Git 地址不一致，已取消更新')
      const branch=await call('branch','--show-current')
      need(branch,'当前未检出分支，已取消更新')
      const upstream=await call('for-each-ref','--format=%(upstream:short)','refs/heads/'+branch)
      need(!upstream||upstream==='origin/'+branch,'当前分支的跟踪目标不一致，已取消更新')
      const gitdir=await call('rev-parse','--absolute-git-dir')
      for(const entry of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_LOG'])
        need(!existsSync(join(gitdir,entry)),'仓库有未完成的 Git 操作，请先处理')
      need(!await call('status','--porcelain','--untracked-files=normal'),'本地有未提交或未跟踪的改动，请先处理后再拉取')
      return {branch,head:await call('rev-parse','--verify','HEAD')}
    }
    const before=await verify()
    await call('fetch','--no-recurse-submodules','--no-tags','--',url,'refs/heads/'+before.branch)
    const head=await call('rev-parse','--verify','FETCH_HEAD^{commit}')
    const again=await verify()
    need(before.head===again.head&&before.branch===again.branch,'本地分支或提交已变化，请重新核对')
    if(before.head===head)return {...before,path:root,status:'当前分支已是最新'}
    const ancestor=await call('merge-base',before.head,head)
    if(ancestor===head)return {...before,path:root,status:'本地分支领先，已保留本地提交'}
    need(ancestor===before.head,'本地与远程分支已分叉，请手动处理。未合并或重置')
    await call('merge','--ff-only','--no-overwrite-ignore','--no-edit',head)
    need(await call('rev-parse','--verify','HEAD')===head,'未能确认更新结果，请检查本地仓库')
    return {path:root,branch:before.branch,previous:before.head,head,status:'已快进到最新提交'}
  }finally{active.delete(lock)}
}
