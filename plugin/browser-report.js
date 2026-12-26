import {writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {designMarkdown,casesMarkdown,caseFiles} from './browser-design.js'

export async function writePlan(base,run,index){
  const folder=join(base,'browser-reports',run.id)
  await mkdir(folder,{recursive:true})
  for(const [file,format] of [['design.md',designMarkdown],['cases.md',casesMarkdown]]){
    const text=format(run.plan)
    await writeFile(join(folder,'round-'+(index+1)+'-'+file),text)
    await writeFile(join(folder,file),text)
  }
  for(const file of caseFiles(run.plan)){
    await writeFile(join(folder,'round-'+(index+1)+'-'+file.name),file.text)
  }
}
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const clean=s=>String(s??'').replace(/[\r\n<>\x60[\]]/g,' ')
export async function report(base,run,store){
  const dir=join(base,'browser-reports',run.id)
  if(!store)await mkdir(dir,{recursive:true})
  const {id,plan,mode,url,reason,rounds,started,status,note}=run
  const summary=[['入口',url],['触发',reason],['浏览器',mode==='paired'?'已配对 Chrome':'隔离 Chrome'],['时间',started],['计划',plan.titles.join(' → ')],['变更',plan.changed.join('、')||'手动回归'],['代码指纹',plan.hash],['说明',note]]
  if(run.profile){
    const p=run.profile
    summary.push(['环境',({local:'本地',test:'测试',staging:'预发布'})[p.environment]],
      ['数据范围',p.access==='read'?'仅读取':'仅本轮新建数据'],['页面版本',p.pageVersion||'未指定'],
      ['执行前检查',[p.identity&&'角色',p.entry&&'业务入口',p.assertion&&'页面文字'].filter(Boolean).join('、')||'未设置'])
  }
  if(run.sourceId)summary.push(['恢复自',run.sourceId],['本次重测范围',run.selected.join('、')+'。每个模块会从前置步骤开始，使用新的测试数据。'])
  if(run.diagnosis)summary.push(['问题分类',run.diagnosis.label],['下一步',run.diagnosis.hint])
  let md='# 浏览器验收 · '+status+'\n\n'+summary.map(([k,v])=>'- **'+k+'**　'+clean(v)).join('\n')+'\n'
  let html='<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:; style-src &#39;unsafe-inline&#39;"><title>浏览器验收 · '+esc(status)+'</title><style>body{max-width:940px;margin:auto;padding:4vw;background:#f2f6f7;color:#162d32;font:15px/1.65 system-ui}small,dt{color:#60757b}dl{display:grid;grid-template-columns:96px 1fr}dd{margin:0;overflow-wrap:anywhere}article,header{padding:20px 28px;margin:12px 0;background:white;border:1px solid #dce6e6;border-radius:14px}h1,h3{margin:4px 0 12px}b{color:#087259}.fail{color:#b63229}pre{overflow:auto;padding:12px;background:#f2f7f7}summary{cursor:pointer}img{max-width:100%;margin-top:14px;border:1px solid #e8eeee;border-radius:8px}</style><header><small>AGENTTEAMS　/　'+id+'</small><h1>浏览器验收 · '+esc(status)+'</h1><dl>'+summary.map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></header>'
  if(plan.design.manual?.length){
    md+='\n## 待适配或人工验证（未执行）\n'
    html+='<h2>待适配或人工验证（未执行）</h2>'
    for(const item of plan.design.manual){
      const detail=[item.title,item.target,item.steps?.join(' → '),item.expected,item.reason].filter(Boolean).join(' · ')
      md+='\n- '+clean(detail)
      html+='<p>'+esc(detail)+'</p>'
    }
  }
  for(const [i,round] of rounds.entries()){
    const name=(i?'复测 '+i:'首次执行')+' · '+(round.batchTags?.join('、')||round.tag)+' · '+round.items.filter(x=>x.ok).length+'/'+round.items.length+' 步通过'
    const risk=round.uncertain||round.remaining?.length?'需人工核对测试数据 '+round.tag+' '+(round.remaining||[]).join('、'):''
    md+='\n## '+name+'\n\n'+clean(risk)+'\n'
    html+='<h2>'+esc(name)+'</h2><b class="fail">'+esc(risk)+'</b>'
    if(round.diagnosis){
      const detail=round.diagnosis.label+' · '+round.diagnosis.hint
      md+='\n'+clean(detail)+'\n'
      html+='<p>'+esc(detail)+'</p>'
    }
    if(round.repairRun){
      md+='\n原开发成员返工任务　'+clean(round.repairRun)+'\n'
      html+='<p>原开发成员返工任务　'+esc(round.repairRun)+'</p>'
    }
    const summary=['API','UI'].map(layer=>{
      const list=round.items.filter(x=>x.layer===layer)
      return (layer==='API'?'接口':'页面')+' '+(list.length?list.filter(x=>x.ok).length+'/'+list.length:'未执行')
    })
    if(round.coverage){
      const c=round.coverage
      const line=['自动断言覆盖',...c.rows.map(r=>r.layer+' '+r.verified+'/'+r.planned),
        c.missingGuard?'执行前检查未通过或缺少回执':'',c.manual.length?'待人工核对 · '+c.manual.join('、'):''].filter(Boolean).join(' · ')
      md+='\n'+clean(line)+'\n\n'
      html+='<p>'+esc(line)+'</p>'
      if(plan.ai){
        const scope='通过数按自动断言的执行回执统计。请对照用例中的「自动断言」核对范围，场景描述里的额外步骤不计为已验证。'
        md+='\n'+scope+'\n'
        html+='<p>'+scope+'</p>'
      }
    }
    const ops=round.items.flatMap(x=>x.actions||[])
    const info=[round.hash,...summary,'复用 '+ops.filter(x=>x.mode==='replay').length+' 次','重新定位 '+ops.filter(x=>x.mode==='recovered').length+' 次'].join(' · ')
    html+='<p>'+esc(info)+'</p>'
    md+='\n'+clean(info)+'\n'
    for(const [j,item] of round.items.entries()){
      const filename='r'+i+'-step'+(j+1)+'.jpg'
      const title=(j+1)+' · '+[item.layer,item.root,item.label].filter(Boolean).join(' ')+'　'+(item.ok?'通过':'失败')
      const data=JSON.stringify({time:item.time,page:item.state,actions:item.actions,requests:item.requests},null,2)
      const requests=item.requests.map(r=>r.method+' '+r.path+' · '+r.status).join(' / ')
      md+='\n### '+title+'\n\n'+clean(item.error||requests)+'\n\n~~~json\n'+data.replaceAll('~~~','\\u007e\\u007e\\u007e')+'\n~~~\n'
      html+='<article><h3 class="'+(item.ok?'':'fail')+'">'+esc(title)+'</h3><b class="fail">'+esc(item.error)+'</b><p>'+esc(requests)+'</p><details><summary>页面状态与脱敏接口记录</summary><pre>'+esc(data)+'</pre></details>'
      if(item.image&&!store){
        await writeFile(join(dir,filename),Buffer.from(item.image,'base64'))
        const src='data:image/jpeg;base64,'+item.image
        html+='<img alt="'+esc(title)+'" src="'+src+'">'
        md+='\n!['+title+']('+src+')\n'
      }
      html+='</article>'
    }
  }
  if(store)return store({'report.md':md,'report.html':html+'</html>',
    'evidence.json':JSON.stringify(run,(key,v)=>key==='image'?undefined:v,2),
    'cases.md':casesMarkdown(plan),'design.md':designMarkdown(plan)})
  await Promise.all([writeFile(join(dir,'report.md'),md),writeFile(join(dir,'report.html'),html+'</html>'),
    writeFile(join(dir,'evidence.json'),JSON.stringify(run,(key,v)=>key==='image'?undefined:v,2))])
  return dir
}
