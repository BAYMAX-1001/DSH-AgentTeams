import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {crc32} from 'node:zlib'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {agentPresetId} from '../plugin/presets.js'
import {countEndpoints,documentCheck,requestedEndpoints} from '../plugin/delivery-check.js'
import {inspectDocument} from '../plugin/delivery-evidence.js'

const ask='请生成一个 CSV 文件，表头必须包含订单号、金额、退款金额'
const header='订单号,金额,退款金额'
const body=header+'\n1,20,0\n2,30,0\n3,40,0'
const check=(request,content,name='orders.csv')=>{
  const data=Buffer.from(content)
  return documentCheck(request,[{name,bytes:data.length,inspect:()=>inspectDocument(name,data)}])
}

test('122 counts logical records, excludes incomplete and duplicate headers, and validates the whole stream',()=>{
  for(const mark of ['，','。','；',', ','\n']){
    const text=ask+mark+'至少提供 3 条订单数据'
    const data='\ufeff \r\n"订单号" , 金额 , "退款金额",备注\r\n"内部,""编号""\n1",20,0,\r\n'
    const gap=check(text,data+'  ,  ,  \n1,,2\n1,2\n,1,2\n'+header+'\n1,  ,0\n1,TODO,0\n2,30,0\n')
    assert.equal(gap.matched,0)
    assert.match(gap.reason,/有效数据行 2 条，至少需要 3 条/u)
    assert.doesNotMatch(JSON.stringify(gap),/内部|编号|备注|TODO/u)
    assert.match(check(text,'订单号,金额,备注\n1,2,退款金额').reason,/表头缺少列 退款金额/u)
    assert.deepEqual(check(text,data+'2,0,0\r3,99,0').missing,[])
    assert.match(check(text,body+'\n"unfinished').reason,/无法读取/u)
    assert.match(check(text,body+'\n"x"broken,0,0').reason,/无法读取/u)
  }
  const tsv=ask.replace('CSV','TSV')+'，最少三行数据'
  assert.equal(check(tsv,body.replaceAll(',','\t'),'orders.tsv').matched,1)
  assert.match(check(tsv,header.replaceAll(',','\t')+'\n\t2\t1\n"1\t2"\t10\t0','orders.tsv').reason,/有效数据行 1 条/u)
})

test('122 distinguishes data, header-only templates, unrelated counts, optional files and whole stubs',()=>{
  assert.match(check(ask,header+'\n\n , , \n').reason,/有效数据行 0 条/u)
  assert.match(check(ask,header+'\n1,,').reason,/有效数据行 0 条/u)
  assert.match(check([ask,'至少提供 12 条订单数据'],body).reason,/至少需要 12 条/u)
  assert.match(check(ask+'，不少于十二条记录',body).reason,/至少需要 12 条/u)
  assert.match(check(ask+'，４ 条以上数据',body).reason,/至少需要 4 条/u)
  assert.equal(check('请生成 CSV 文件，表头要有“订单,编号”、金额，数据不少于1条','"订单,编号",金额\n1,0').matched,1)
  assert.equal(check(ask+'，只需表头',header).matched,1)
  assert.equal(check('请生成 CSV 文件，仅含表头',header).matched,1)
  assert.match(check('请生成 CSV 文件，不要空表',header).reason,/有效数据行 0 条/u)
  assert.equal(check(ask+'，另提供至少 4 条建议',body).matched,1)
  assert.equal(check(ask+'，可选：再附上说明.pdf',body).matched,1)
  assert.equal(documentCheck('请分析原因。附上说明.pdf（非必需）'),undefined)
  for(const stub of ['本页正在编写，稍后补齐。','# 设计\n后续再提供。'])
    assert.match(check('请生成说明.md',stub,'说明.md').reason,/占位/u)
  assert.equal(check('请生成说明.md','订单按创建时间排序，明细稍后补齐。','说明.md').matched,1)
})

test('122 an attached API inventory must show distinct methods and routes, while inline answers remain possible',()=>{
  const prompt='生成一份接口清单，包含至少 3 个接口'
  const repeated='# 接口清单\nGET /orders\nget /orders?private=1\n| GET | /orders/ |'
  assert.equal(requestedEndpoints(prompt),3)
  assert.equal(requestedEndpoints('生成接口清单，至少三条注意事项'),0)
  assert.equal(requestedEndpoints('介绍如何生成至少 3 个接口的清单'),0)
  assert.equal(documentCheck(prompt,[]),undefined)
  assert.equal(countEndpoints(repeated),1)
  assert.equal(countEndpoints('接口清单：GET /orders：查询，GET /orders：查询明细，POST /orders。'),2)
  assert.equal(countEndpoints('- GET /orders/:id\n- GET /orders/{orderId}'),1)
  const gap=check(prompt,repeated,'api.md')
  assert.match(gap.reason,/已识别 1 个不同接口，至少需要 3 个/u)
  assert.doesNotMatch(JSON.stringify(gap),/private|orders/u)
  assert.equal(check(prompt,repeated+'\n- **POST** /orders\n| DELETE | /orders/{id} |','api.md').matched,1)
  assert.equal(check(prompt,'商品查询、删除、修改三项功能详见后台','api.txt').unverified,true)
  assert.equal(check('请生成接口清单文件，不少于两个接口','1. GET /a\n2. GET /b','api.txt').matched,1)
  assert.equal(check('请生成接口清单文件','暂只开放商品查询','api.txt').matched,1)
})

// Stored ZIP entries exercise the actual workbook reader, including CRCs,
// relationships and hidden sheets. No spreadsheet dependency is required.
function workbook(rows,second,hidden=false){
  const parts={
    '[Content_Types].xml':'<Types><Override PartName="/xl/workbook.xml"/></Types>',
    'xl/workbook.xml':'<workbook><sheets><sheet r:id="s1"/><sheet r:id="s2"'+(hidden?' state="hidden"':'')+'/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="s1" Target="worksheets/sheet1.xml"/>'+
      '<Relationship Id="s2" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml':'<sst><si><t>订单号</t></si><si><t>金额</t></si></sst>',
    'xl/worksheets/sheet1.xml':'<worksheet><sheetData>'+rows+'</sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':'<worksheet><sheetData>'+second+'</sheetData></worksheet>'
  }
  const files=[],directory=[]
  let offset=0
  for(const [path,xml] of Object.entries(parts)){
    const name=Buffer.from(path),data=Buffer.from(xml)
    const head=Buffer.alloc(30),entry=Buffer.alloc(46)
    head.writeUInt32LE(0x04034b50)
    head.writeUInt16LE(20,4)
    head.writeUInt32LE(crc32(data),14)
    head.writeUInt32LE(data.length,18)
    head.writeUInt32LE(data.length,22)
    head.writeUInt16LE(name.length,26)
    entry.writeUInt32LE(0x02014b50)
    head.copy(entry,6,4)
    entry.writeUInt32LE(offset,42)
    files.push(head,name,data)
    directory.push(entry,name)
    offset+=head.length+name.length+data.length
  }
  const end=Buffer.alloc(22),dir=Buffer.concat(directory)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(directory.length/2,8)
  end.writeUInt16LE(directory.length/2,10)
  end.writeUInt32LE(dir.length,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...files,dir,end])
}

test('122 verifies required cells in the same visible XLSX sheet, including sparse coordinates and zero values',()=>{
  const columns='<row><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="inlineStr"><is><t>退款金额</t></is></c></row>'
  const valid='<row><c><v>1</v></c><c><v>2</v></c><c><v>0</v></c></row>'
  const sparse='<row><c r="A2"><v>1</v></c><c r="C2"><v>2</v></c></row><row><c/><c><v>1</v></c><c><v>0</v></c></row>'
  const request=ask.replace('CSV','Excel')+'，至少两条数据'
  const status=(...args)=>check(request,workbook(...args),'orders.xlsx')
  assert.match(status(columns+sparse,columns+valid+valid,true).reason,/有效数据行 0 条/u)
  assert.match(status(columns+valid,columns+valid).reason,/有效数据行 1 条/u)
  assert.match(status(columns,columns.replace('退款金额','内部字段')+valid+valid).reason,/有效数据行 0 条/u)
  assert.equal(status(columns+sparse,columns+valid+valid).matched,1)
})

function publish(f,index,content){
  const {task,member,branch,signal}=f.calls[index],cwd=prepare(f.db,task),path='deliverables/orders.csv'
  const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  f.ctx.workingDirectory={get:()=>cwd}
  const exec={name:'write',arguments:{file_path:path},agent:{session},signal}
  assert.equal(f.hooks.guard(exec),undefined)
  writeFileSync(join(cwd,path),content)
  f.hooks['tools/result'](exec,{isError:false,text:'saved'})
  return '订单清单见 '+path
}
async function start(f,prompt,content,id='root'){
  const index=f.calls.length
  f.user(id,prompt)
  const [job]=await f.send([item(prompt)])
  await f.pending(index+1)
  await f.end('已委派')
  await f.deliver(job,publish(f,index,content))
  return job
}
const notice=f=>parse(f.notices.at(-1))
const result=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:root').delivery80

test('122 receipt and completion both hold an empty export without exposing data',async t=>{
  const f=fixture(t)
  const job=await start(f,ask+'，至少提供 3 条订单数据',header+'\n私有字段,,')
  assert.equal(notice(f).documentGap.run,job.run)
  assert.match(notice(f).documentGap.reason,/有效数据行 0 条/u)
  await f.end('表格已全部生成。')
  const ack=await result(f)
  assert.equal(ack.closed,false)
  assert.match(ack.reason,/有效数据行 0 条/u)
  assert.doesNotMatch(JSON.stringify([notice(f),ack]),/私有字段|digest/u)
})

test('122 only an explicitly regenerated, byte-identical direct replacement is unverified',async t=>{
  for(const [reason,content,stale] of [
    ['请重新生成 orders.csv，使用最新订单。',body,true],
    ['请重新生成 orders.csv，使用最新订单。',body.replace('20','21'),false],
    ['无需重新生成 orders.csv，补充表格说明。',body,false],
    ['请重新生成说明.md，保留原订单表。',body,false]
  ]){
    const f=fixture(t)
    const job=await start(f,ask,body)
    const [next]=(await f.call('group_review',{decisions:[{run:job.run,action:'rework',reason}]})).receipts
    await f.pending(2)
    await f.end('请按要求修订。')
    await f.deliver(next,publish(f,1,content))
    const gap=notice(f).documentGap
    if(stale){
      assert.equal(gap?.unverified,true)
      assert.equal(gap.run,undefined)
      assert.match(gap.reason,/上轮.*待核实/u)
    }else assert.equal(gap,undefined)
    await f.end('已汇总本次订单表。')
    await f.restart()
    const ack=await result(f)
    assert.equal(ack.documents.matched,stale?0:1)
    if(stale){
      assert.equal(ack.closed,false)
      assert.match(ack.reason,/上轮.*待核实/u)
      const digest=f.db.get('SELECT digest FROM group_media WHERE run=? AND seq>0',job.run).digest
      const visible=JSON.stringify([ack,notice(f)])
      assert.equal(visible.includes(digest),false)
      assert.doesNotMatch(visible,/digest/u)
    }
  }
})

test('122 identical names and bytes from another user request cannot establish an earlier round',async t=>{
  const f=fixture(t)
  await start(f,ask,body,'other')
  await f.end('已汇总清单。')
  await start(f,ask.replace('生成','重新生成'),body)
  assert.equal(notice(f).documentGap,undefined)
  await f.end('已汇总本次订单。')
  assert.equal((await result(f)).documents.matched,1)
})
