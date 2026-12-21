import {relative,resolve,sep} from 'node:path'
import {fileVeto} from './policy.js'

const local=new Set(['read','read_image','write','edit','glob','grep'])
const mail=new Set(['team_send','team_inbox','team_reply'])
const denied='代码任务仅能在副本 source/、素材 shared/ 和交付目录 deliverables/ 内操作，禁止执行命令或改写原项目'

// Apply in addition to (never instead of) the member's normal permissions,
// including when an agent ordinarily inherits every tool from the host.
export function codeToolVeto(ctx,db,link,exec){
  if(!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_code_tasks'")||
    !db.get('SELECT 1 FROM workspace_code_tasks WHERE thread=?',link.thread))return
  if(!link.project.active||exec.host||exec.parent?.host)return denied
  if(mail.has(exec.name))return
  if(!local.has(exec.name))return denied
  const args=exec.arguments||{}
  const search=['glob','grep'].includes(exec.name)
  const path=search?args.path:args.file_path
  if(typeof path!=='string'||!path.trim()||path!==path.trim()||path.split(/[\\/]/).some(s=>s==='..'||s==='~'))return denied
  const cwd=ctx.workingDirectory.get(exec.agent.session)
  if(fileVeto(link.root,cwd,{path}))return denied
  const [top,...parts]=relative(link.root,resolve(cwd,path)).split(sep)
  if(!['source','shared','deliverables'].includes(top)||(!search&&!parts.length))return denied
  if(parts.some(p=>/^(?:\.git|\.dsh|\.ssh|\.env(?:\..*)?|\.npmrc|\.netrc)$/i.test(p)||/~\d(?:\.|$)/.test(p)||/[. ]$/.test(p)))return denied
  if(top==='shared'&&['write','edit'].includes(exec.name))return '上传素材只读，请在 source/ 或 deliverables/ 中写入'
}
