import {randomUUID} from 'node:crypto'
import {need,Notice} from './notice.js'

const limit=64*1024
const summary='id,team,name,version,enabled,updated'
const stale='工作流已更改或删除，请刷新后再试。'
const duplicate='本团队已有同名工作流，请换一个名称。'
const invalidName='工作流名称需为 1 到 64 个字符，可用文字、数字、空格、点、横线、下划线和括号。'
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor

function cleanName(raw){
  if(typeof raw!=='string'||raw.length>256||/[\r\n]/u.test(raw))return
  const name=raw.normalize('NFKC').trim().replace(/[ \t]+/g,' ')
  if(/^[\p{L}\p{N}\p{M} ()._·-]{1,64}$/u.test(name)&&/[\p{L}\p{N}]/u.test(name))return name
}
function scriptBody(source){
  need(typeof source==='string'&&source.length<=limit&&Buffer.byteLength(source)<=limit,'工作流脚本不能超过 64 KiB。')
  need(source.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]/u.test(source),'请导入 UTF-8 编码的 JavaScript 文本文件。')
  const body=source.replace(/^\ufeff/,'')
  need(body.trim(),'请输入工作流脚本。')
  try{
    // Parse a standalone async body, including top-level await and return.
    // Never invoke, link or retain the function. Execution belongs to DSH.
    new AsyncFunction('"use strict";\n'+body)
  }catch{throw new Notice('脚本语法有误，请使用 JavaScript 函数体，可直接写 await 和 return，无需 import 或 export。')}
  return body
}
function teamId(id){
  need(typeof id==='string'&&id.length<=128&&id===id.trim()&&id&&!id.includes('\0'),'请先选择团队。')
  return id
}
function guard(id,version){
  need(typeof id==='string'&&id&&id.length<=128&&Number.isSafeInteger(version)&&version>0,stale)
}
const decode=row=>row&&{...row,enabled:row.enabled===1}

export class ExternalLibrary{
  constructor(db){
    this.db=db
    db.db.exec('CREATE TABLE IF NOT EXISTS group_external_scripts('+
      'id TEXT PRIMARY KEY,team TEXT NOT NULL,name TEXT NOT NULL,nameKey TEXT NOT NULL,'+
      'source TEXT NOT NULL,version INTEGER NOT NULL,enabled INTEGER NOT NULL,updated INTEGER NOT NULL,'+
      'UNIQUE(team,nameKey))')
    // Removing a team also removes its private library. Runs have their own
    // immutable snapshots and never depend on the mutable catalog for replay.
    if(db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='profiles'"))
      db.db.exec("CREATE TRIGGER IF NOT EXISTS group_external_scripts_cleanup AFTER DELETE ON profiles WHEN old.kind='team' "+
        "BEGIN DELETE FROM group_external_scripts WHERE team=old.id; END")
  }
  list(team){
    return this.db.all('SELECT '+summary+' FROM group_external_scripts WHERE team=? ORDER BY updated DESC,rowid DESC',teamId(team)).map(decode)
  }
  read(team,id){
    need(typeof id==='string'&&id&&id.length<=128,stale)
    return decode(this.db.get('SELECT '+summary+',source FROM group_external_scripts WHERE team=? AND id=?',teamId(team),id))
  }
  byName(team,name){
    const key=cleanName(name)
    if(key)return decode(this.db.get('SELECT '+summary+',source FROM group_external_scripts WHERE team=? AND nameKey=?',teamId(team),key.toLowerCase()))
  }
  atomic(fn){return this.db.db.isTransaction?fn():this.db.tx(fn)}
  save(team,p){
    teamId(team)
    const name=cleanName(p?.name)
    need(name,invalidName)
    const body=scriptBody(p.source)
    const id=p.id??randomUUID()
    if(p.id!=null)guard(id,p.version)
    else need(p.version==null,stale)
    const key=name.toLowerCase()
    return this.atomic(()=>{
      if(p.id!=null)need(this.db.get('SELECT 1 FROM group_external_scripts WHERE team=? AND id=? AND version=?',team,id,p.version),stale)
      need(!this.db.get('SELECT 1 FROM group_external_scripts WHERE team=? AND nameKey=? AND id<>?',team,key,id),duplicate)
      if(p.id==null){
        this.db.sql('INSERT INTO group_external_scripts(id,team,name,nameKey,source,version,enabled,updated) VALUES(?,?,?,?,?,1,0,?)',
          id,team,name,key,body,Date.now())
      }else{
        need(this.db.sql('UPDATE group_external_scripts SET name=?,nameKey=?,source=?,enabled=0,version=version+1,updated=? '+
          'WHERE team=? AND id=? AND version=?',name,key,body,Date.now(),team,id,p.version).changes,stale)
      }
      return this.read(team,id)
    })
  }
  toggle(team,{id,version,enabled}={}){
    guard(id,version)
    need(typeof enabled==='boolean','请明确选择启用或停用。')
    return this.atomic(()=>{
      need(this.db.sql('UPDATE group_external_scripts SET enabled=?,version=version+1,updated=? WHERE team=? AND id=? AND version=?',
        Number(enabled),Date.now(),teamId(team),id,version).changes,stale)
      return this.read(team,id)
    })
  }
  remove(team,{id,version}={}){
    guard(id,version)
    need(this.db.sql('DELETE FROM group_external_scripts WHERE team=? AND id=? AND version=?',teamId(team),id,version).changes,stale)
    return {id,version,removed:true}
  }
}

// Match only an explicit instruction at the start of the original human
// message. Never search attachments, quoted examples, or a later paragraph.
const quoted=/^(?:「([^」\n]+)」|“([^”\n]+)”|『([^』\n]+)』|《([^》\n]+)》|"([^"\n]+)"|'([^'\n]+)')/u
const separator=/^[\s,，:：。！!、]/u
const question=/(?:[?？]|(?:吗|么|呢|如何|怎样|可否|是否|能否|什么意思|怎么用|怎么写|是什么|是什么意思)[。！!\s]*$)/u
const ambiguous=/^(?:这|那|哪|某|任意|一个|所有|全部|当前|上述|以上)(?:个|种|些|一[个种]|几个|的)?$/u
const hold=/(?:^|[\s，,。；;！!：:])(?:请|暂时|现在|这次|先|也|还)*(?:别|不(?:要|用|必|许|准|能|可|想|执行|运行|启动|调用|派单|使用)|请勿|勿|禁止|暂缓|无需|取消|停止|暂停|等一下|稍后|暂不|(?:仅|只)(?:作|供|介绍|说明|解释|参考)|(?:举例|说明一下|解释一下|谈谈|讨论一下)|只(?:问|看|介绍|说明|解释|是|讨论))|(?:不要|不用|勿|别|禁止|暂缓|无需|取消|停止|暂停)(?:再|立即|直接|真的|实际|继续)?(?:运行|执行|启动|派单|调用|使用)/u
export function parseWorkflowCommand(text){
  if(typeof text!=='string'||text.length>65536||!text.isWellFormed())return
  const message=text.trim()
  const slash=/^\/(?:工作流|workflow)[ \t]+/iu.exec(message)
  const action=slash||/^(?:请|麻烦)?(?:帮我)?(?:运行|启动|使用|执行|调用)[ \t]*/u.exec(message)
  if(!action)return
  let tail=message.slice(action[0].length)
  const prefix=!slash&&/^工作流[ \t:：]*/u.exec(tail)
  if(prefix)tail=tail.slice(prefix[0].length)
  const q=quoted.exec(tail)
  let raw
  if(q){
    raw=q.slice(1).find(Boolean)
    tail=tail.slice(q[0].length)
  }else if(slash||prefix){
    // Bare run syntax needs a delimiter, otherwise an ordinary statement
    // such as “运行工作流前请先核对” could be treated as a name.
    if(prefix&&prefix[0]==='工作流')return
    raw=/^[^\s,，:：。！!、]+/u.exec(tail)?.[0]
    if(!raw)return
    tail=tail.slice(raw.length)
  }else{
    const split=tail.indexOf('工作流')
    if(split<=0)return
    raw=tail.slice(0,split)
    tail=tail.slice(split)
  }
  if(!slash&&!prefix){
    const suffix=/^[ \t]*工作流/u.exec(tail)
    if(!suffix)return
    tail=tail.slice(suffix[0].length)
  }
  const name=cleanName(raw)
  if(!name||(!slash&&!q&&(ambiguous.test(name)||question.test(name)))||tail&&!separator.test(tail))return
  const input=tail.replace(/^[\s,，:：。！!、]+/u,'')
  if(/(?:^|[\n，,；;。])[ \t]*(?:\/(?:工作流|workflow)\s|(?:启动|使用|执行|调用|运行)(?:工作流|[「“『《]))/iu.test(input))return
  if(question.test(input)||hold.test(input)||/^(?:的|有何|能否|能不能|可以|怎么|如何|为什么|是否|的话|为例|例如|示例|假如|如果|时[，,])/u.test(input))return
  return {name,input}
}
