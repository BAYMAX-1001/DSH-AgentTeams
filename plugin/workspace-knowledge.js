import {createHash,randomUUID} from 'node:crypto'
import {redact as redactReview} from './team-generation.js'
import {mkdirSync,writeFileSync,renameSync,rmSync,existsSync,lstatSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {need} from './store.js'

export const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const homeKey=r=>fingerprint([r.workspaceId||'',r.workspace?resolve(r.workspace):r.team]).slice(0,24)
const local=r=>'workspaces/'+homeKey(r)
export const target=c=>fingerprint([c.url,c.mode,...(c.scopeKey?[c.scopeKey]:[])]).slice(0,24)

// Generated file names only. A symlink in the knowledge hierarchy cannot
// redirect reads, writes or deletions to another directory.
function location(db,path){
  let dir=db.base
  const parts=['knowledge',...path.split('/')],name=parts.pop()
  for(const part of [...parts,name])need(/^[\w.-]+$/.test(part)&&!/^\.{1,2}$/.test(part),'知识路径无效')
  for(const part of parts){
    dir=join(dir,part)
    if(!existsSync(dir))mkdirSync(dir,{mode:0o700})
    need(lstatSync(dir).isDirectory(),'知识目录异常')
  }
  const file=join(dir,name)
  if(existsSync(file)){
    const st=lstatSync(file)
    need(st.isFile()&&st.nlink===1&&st.size<4*1024*1024,'知识文件异常')
  }
  return file
}
function write(db,path,text){
  const file=location(db,path),tmp=file+'.'+randomUUID()
  try{
    writeFileSync(tmp,text,{flag:'wx',mode:0o600})
    renameSync(tmp,file)
  }finally{rmSync(tmp,{force:true})}
}
export function notePath(note){
  const folder=note.public?'shared':'workspaces/'+note.home
  return folder+'/'+note.category+'/'+fingerprint(note.id).slice(0,24)+'.md'
}
export function syncNote(db,old,note){
  if(note){
    const scope=note.public?'🌐 全部工作区可见':{team:'本工作区',group:'本会话',member:'指定成员'}[note.scope]
    const text=note.category==='uploads'?db.get('SELECT extracted FROM group_documents WHERE id=?',note.id).extracted:note.text
    write(db,notePath(note),['# '+note.title,scope+(note.paused?' · 已停用':''),text].join('\n\n')+'\n')
  }
  if(old?.home&&(!note||notePath(old)!==notePath(note)))rmSync(location(db,notePath(old)),{force:true})
}
const mapping=(r,c)=>local(r)+'/browser/controls/'+target(c)+'.json'
export function readControls(db,r,c,legacy={}){
  const file=location(db,mapping(r,c))
  if(!existsSync(file))return legacy
  const stored=JSON.parse(readFileSync(file,'utf8'))
  need(stored.workspace===homeKey(r)&&stored.target===target(c)&&stored.memory&&typeof stored.memory==='object','控件记录不属于当前项目')
  return stored.memory
}
export function writeControls(db,r,c,memory){
  const path=mapping(r,c)
  write(db,path,JSON.stringify({workspace:homeKey(r),target:target(c),scope:c.scopeKey,
    role:c.profile?.role,pageVersion:c.profile?.pageVersion,memory},null,2))
  db.sql('INSERT OR REPLACE INTO browser_controls VALUES(?,?,?,?,?)',path,homeKey(r),c.url,c.mode,Date.now())
}
export function review(db,r,c,run,round,idx,previous){
  const actions=round.items.filter(i=>i.layer==='UI')
  const lines=[]
  for(const i of actions){
    const changes=(i.actions||[]).filter(a=>a.mode==='recovered')
    const replay=(i.actions||[]).filter(a=>a.mode==='replay').length
    const prior=previous[i.root]?.misses?.[i.key]
    const state=i.ok?(prior?'此前未通过，本次验证通过':'验证通过'):(prior?'问题仍存在':'新问题')+' · '+(i.error||'缺少执行回执')
    lines.push([i.root||'首页',i.label||i.key,state].join(' · '))
    if(prior)lines.push('上次记录为 '+prior.error+'。'+(i.ok?'本次按相同检查项复测，页面与预期一致。':'已保留失败记录，需继续排查。'))
    for(const a of changes)lines.push('旧定位失效，按页面特征重新匹配 '+a.key+'。'+(i.ok?'已验证并更新定位。':'验证未通过，未保存新定位。'))
    if(!i.ok){
      if(replay)lines.push('已移除该步骤复用的 '+replay+' 个定位，下次需重新定位并核对页面响应。')
      else lines.push('未保存未通过验证的定位，请核对控件和接口响应。')
    }
  }
  if(!lines.length)lines.push('本轮未执行页面检查。')
  if(actions.length&&actions.every(x=>x.ok)&&!actions.some(x=>x.actions?.some(a=>a.mode==='recovered')))lines.push('未发现新的页面问题。')
  if(round.uncertain||round.remaining?.length)lines.push('清理结果待核查。')
  const path=local(r)+'/browser/reviews/'+run.id+'-'+(idx+1)+'.md'
  const text=['# 页面验收复盘',run.started+' · '+new URL(c.url).origin+' · 第 '+(idx+1)+' 轮',...lines].join('\n\n')
  write(db,path,text)
  db.sql('INSERT OR REPLACE INTO browser_reviews VALUES(?,?,?,?,?)',path,homeKey(r),target(c),text,Date.now())
}
export function acceptanceReview(db,r,c,run){
  const path=local(r)+'/browser/reviews/'+run.id+'-summary.md'
  const lines=['# 验收复盘',run.started+' · '+new URL(c.url).origin+' · '+run.status,
    '验收记录 '+run.id+(run.sourceId?' · 续跑自 '+run.sourceId:'')]
  if(run.selected)lines.push('仅验证选定范围，未重跑的模块请查阅原报告。')
  for(const [i,round] of run.rounds.entries()){
    const items=round.items||[],failed=items.filter(a=>!a.ok)
    lines.push('第 '+(i+1)+' 轮 · '+(items.length-failed.length)+' / '+items.length+' 步通过')
    for(const item of failed.slice(0,6))lines.push(redactReview([item.layer,item.label||item.key,item.error||'未通过'].join(' · ')).slice(0,240))
    if(round.uncertain||round.remaining?.length)lines.push('测试数据清理待人工核查。')
  }
  if(run.diagnosis?.label)lines.push(run.diagnosis.label+' · '+(run.diagnosis.hint||''))
  const text=lines.join('\n\n')
  write(db,path,text)
  db.sql('INSERT OR REPLACE INTO browser_reviews VALUES(?,?,?,?,?)',path,homeKey(r),target(c),text,Date.now())
}
export function browserNotes(db,r){
  if(!db.get("SELECT name FROM sqlite_master WHERE name='browser_reviews'"))return []
  const rows=db.all('SELECT path, text, updated FROM browser_reviews WHERE home=? ORDER BY updated DESC LIMIT 30',homeKey(r))
  const out=[]
  for(const row of rows){
    out.push({id:row.path,path:row.path,category:'browser/reviews',title:row.text.split('\n')[2],text:row.text,readonly:true})
  }
  for(const c of db.all('SELECT path,url,mode FROM browser_controls WHERE home=? ORDER BY updated DESC LIMIT 40',homeKey(r))){
    const {path}=c
    const prefix=local(r)+'/browser/controls/'
    if(!path.startsWith(prefix)||!/^([0-9a-f]{24})\.json$/.test(path.slice(prefix.length)))continue
    let memory
    let label=''
    try{
      const stored=JSON.parse(readFileSync(location(db,path),'utf8'))
      need(mapping(r,{...c,scopeKey:stored.scope})===path&&stored.workspace===homeKey(r)&&
        stored.target===target({...c,scopeKey:stored.scope}),'控件记录不属于当前项目')
      memory=stored.memory
      need(memory&&typeof memory==='object','控件记录损坏')
      label=[stored.role,stored.pageVersion].filter(Boolean).map(s=>' · '+s).join('')
    }catch{
      out.push({id:path,path,category:'browser/controls',title:'控件映射读取失败',readonly:true,text:'请检查本项目知识文件。'})
      continue
    }
    if(Object.keys(memory).length)out.unshift({id:path,path,category:'browser/controls',title:'控件映射 · '+c.url+' · '+c.mode+label,
      readonly:true,text:JSON.stringify(memory,null,2)})
  }
  return out
}
