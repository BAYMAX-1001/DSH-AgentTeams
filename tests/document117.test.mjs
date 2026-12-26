import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {crc32,deflateRawSync} from 'node:zlib'
import {fixture,item,parse} from './dispatch-fixture.mjs'
import {prepare} from '../plugin/files.js'
import {agentPresetId} from '../plugin/presets.js'
import {documentCheck} from '../plugin/delivery-check.js'
import {deliveryFiles,inspectDocument} from '../plugin/delivery-evidence.js'
import {documentGap} from '../plugin/leader-tasks.js'

const metadata=(...names)=>names.map(name=>({name,bytes:20}))
const file=(name,body)=>{
  const data=Buffer.from(body)
  return {name,bytes:data.length,inspect:()=>inspectDocument(name,data)}
}
const request='请生成设计文档和接口清单两个 Markdown 文件'
const table='请生成一个 Excel 文件，表头必须包含订单号、金额、退款金额'
const notice=f=>parse(f.notices.at(-1))
const result=async f=>(await f.room.sessionInfo('main')).group.find(m=>m.key==='u:root').delivery80

// A real ZIP central directory, checksums and deflated entries. No external
// program, temporary project dependency or process-wide test monkey patch.
function archive(entries){
  const local=[],directory=[]
  let offset=0
  for(const [key,xml] of Object.entries(entries)){
    const name=Buffer.from(key),body=Buffer.from(xml),data=deflateRawSync(body)
    const header=Buffer.alloc(30),record=Buffer.alloc(46)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(8,8)
    header.writeUInt32LE(crc32(body),14)
    header.writeUInt32LE(data.length,18)
    header.writeUInt32LE(body.length,22)
    header.writeUInt16LE(name.length,26)
    record.writeUInt32LE(0x02014b50)
    header.copy(record,6,4)
    record.writeUInt32LE(offset,42)
    local.push(header,name,data)
    directory.push(record,name)
    offset+=header.length+name.length+data.length
  }
  const end=Buffer.alloc(22),dir=Buffer.concat(directory)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(directory.length/2,8)
  end.writeUInt16LE(directory.length/2,10)
  end.writeUInt32LE(dir.length,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...local,dir,end])
}

const book=(third='退款金额')=>archive({
  '[Content_Types].xml':'<Types><Override PartName="/xl/workbook.xml"/></Types>',
  'xl/workbook.xml':'<workbook><sheets><sheet name="订单" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/sharedStrings.xml':'<sst><si><t>订单号</t></si><si><t>金额</t></si></sst>',
  'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c t="s"><v>0</v></c><c t="s"><v>1</v></c>'+
    '<c t="inlineStr"><is><t>'+third+'</t></is></c></row><row r="2"><c t="str"><v>退款金额</v></c></row></sheetData></worksheet>'
})

function write(f,i,name,body){
  const {task,member,branch,signal}=f.calls[i],cwd=prepare(f.db,task),path='deliverables/'+name
  const session={id:branch,header:{id:branch,cwd,origin:'side',parentSession:'main',agentPreset:agentPresetId(member.id)}}
  f.ctx.workingDirectory={get:()=>cwd}
  const exec={name:'write',arguments:{file_path:path},agent:{session},signal}
  assert.equal(f.hooks.guard(exec),undefined)
  writeFileSync(join(cwd,path),body)
  f.hooks['tools/result'](exec,{isError:false,text:'saved'})
  return '文档见 '+path
}
async function deliver(t,prompt,files){
  const f=fixture(t)
  f.user('root',prompt)
  const [job]=await f.send([item(prompt)])
  await f.pending(1)
  await f.end('已委派')
  await f.deliver(job,files.map(([name,body])=>write(f,0,name,body)).join('\n'))
  return {f,job}
}

test('117 matches each explicit format, role and count without counting inputs, copies or revisions',()=>{
  const check=(text,...names)=>documentCheck(text,metadata(...names))
  assert.equal(check('请生成两份 PDF','a.md','b.md').matched,0)
  assert.equal(check('请生成两份 PDF','a.pdf','a_v2.pdf').matched,1)
  assert.equal(check('请生成两份 PDF','a.pdf','b.PDF').matched,2)
  assert.equal(check('请生成一个 Excel 文件','orders.md').matched,0)
  assert.equal(check('请导出一个.xlsx文件','orders.md').matched,0)
  assert.equal(check('请输出 PDF 文件2个','one.pdf').expected,2)
  assert.equal(check('请用 Markdown 格式生成两个文件','a.pdf','b.pdf').matched,0)
  assert.deepEqual(check('请生成一个 PDF 文件，文件名为orders.pdf','orders.pdf').missing,[])
  assert.equal(check('请生成一份 PDF 和两份 Markdown 文件','a.pdf','b.pdf','c.md').matched,2)
  assert.deepEqual(check('生成设计文档和接口清单，分别为 PDF 和 Excel','design.pdf','api.md').missing,['接口清单'])
  assert.deepEqual(check('输出 PDF 和 Excel 各一份','orders.xlsx','orders.pdf').missing,[])
  assert.deepEqual(check('将 source.pdf 转换为 Markdown 文件','report.md').missing,[])
  assert.deepEqual(check('请整理 Excel 数据，生成两个 PDF 文件','a.pdf','b.pdf').missing,[])
  assert.deepEqual(check('生成一份 Markdown 或 PDF 文件，不需要 Word','a.pdf').missing,[])
  assert.deepEqual(check('生成两份 PDF 文件，分别是 a.pdf 和 b.pdf','a.pdf','other.pdf').missing,['b.pdf'])
  for(const s of ['不用生成 PDF，只需描述结果','怎么导出 Excel 文件？','生成 Markdown 格式的回答','给出 Excel 的备份建议','分析 PDF 导出失败的原因'])
    assert.equal(check(s),undefined,s)
})

test('117 checks the complete text for stubs without rejecting substantive TODOs',()=>{
  for(const stub of ['','   \n','\ufeff待补充。','# 接口清单\n\n- **TODO**','TBD\n待完善','…','<!-- TODO -->']){
    const gap=documentCheck(request,[file('design.md','方案已确定\n## TODO\n讨论上线日期'),file('api.md',stub)])
    assert.equal(gap.matched,1)
    assert.deepEqual(gap.missing,['接口清单'])
    assert.match(gap.reason,/文件为空|占位/u)
  }
  const ok=documentCheck(request,[file('design.md','# 方案\n缓存 1 分钟\nTODO'),file('api.md','TODO: 核实接口是否需要认证')])
  assert.deepEqual(ok.missing,[])
  assert.match(inspectDocument('report.md',Buffer.from([0xff,0x00])).problem,/读取/u)
})

test('117 inspects only bounded document parts and the requested header row, never arbitrary cells',()=>{
  const check=body=>documentCheck(table,[file('orders.xlsx',body)])
  assert.deepEqual(check(book()).missing,[])
  const gap=check(book('私有字段'))
  assert.match(gap.reason,/表头缺少列 退款金额/u)
  assert.doesNotMatch(JSON.stringify(gap),/私有字段/u)
  const broken=book()
  broken[60]^=1
  for(const data of [broken,book().subarray(0,200),'TODO','PK fake',
    archive({'word/document.xml':'<w:document/>','[Content_Types].xml':'<Types><Override PartName="/word/document.xml"/></Types>'})])
    assert.match(check(data).reason,/无法读取/u)
  assert.equal(check(Buffer.alloc(2*1024*1024+1)).unverified,true)
  const csv='请导出一份 CSV 文件，包含订单号、金额和退款金额三列'
  assert.match(documentCheck(csv,[file('x.csv','订单号,金额\n1,退款金额')]).reason,/缺少列 退款金额/u)
  assert.match(documentCheck('导出 CSV 文件，表头为订单号，金额，退款金额，按金额排序',
    [file('x.csv','订单号,金额\n1,退款金额')]).reason,/缺少列 退款金额/u)
  assert.deepEqual(documentCheck(csv,[file('x.csv','\ufeff"订单号","金额","退款金额"\r\n1,20,0')]).missing,[])
  assert.match(documentCheck(csv,[file('x.csv','"订单号,金额",退款金额\n1,2')]).reason,/缺少列/u)
  let pdf='%PDF-1.7\n',xref='xref\n0 4\n0000000000 65535 f \n'
  for(const [i,obj] of ['Catalog /Pages 2 0 R','Pages /Kids [3 0 R] /Count 1','Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources <<>>'].entries()){
    xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n'
    pdf+=(i+1)+' 0 obj\n<< /Type /'+obj+' >>\nendobj\n'
  }
  assert.deepEqual(inspectDocument('x.pdf',Buffer.from(pdf+xref+'trailer\n<< /Root 1 0 R /Size 4 >>\nstartxref\n'+pdf.length+'\n%%EOF')), {})
  assert.match(inspectDocument('x.pdf',Buffer.from('%PDF-1.7\nfake\n%%EOF')).problem,/读取/u)
})

test('117 the receipt and final decision both hold wrong or fake formats, empties, placeholders and missing columns',async t=>{
  for(const [text,files,why] of [
    ['请生成两份 PDF',[['a.md','真实内容'],['b.md','另一份内容']],/PDF/u],
    ['请生成一个 Excel 文件',[['orders.md','订单号']],/Excel/u],
    ['请生成一个 PDF 文件',[['report.pdf','只有文件名改成了 PDF']],/读取/u],
    [request,[['design.md','待补充'],['api.md','TODO']],/占位/u],
    [request,[['design.md',''],['api.md','  ']],/为空/u],
    [table,[['orders.xlsx',book('内部字段')]],/退款金额/u]
  ]){
    const {f,job}=await deliver(t,text,files)
    const receipt=notice(f)
    assert.equal(receipt.documentGap?.run,job.run,text)
    assert.match(receipt.documentGap.reason,why)
    assert.doesNotMatch(JSON.stringify(receipt),/digest|真实内容|内部字段|只有文件名|TODO/u)
    await f.end('文档已整理完成。')
    const ack=await result(f)
    assert.equal(ack.closed,false)
    assert.equal(ack.documents.matched,0)
    assert.match(ack.reason,why)
  }
})

test('117 one member can supply only the invalid attachment and keep the other original across restart',async t=>{
  const {f,job}=await deliver(t,request,[['design.md','私有设计内容\n## TODO\n讨论限流'],['api.md','TODO']])
  const receipt=notice(f)
  assert.deepEqual(receipt.documentGap.missing,['接口清单'])
  assert.equal(receipt.documentGap.matched,1)
  assert.equal(receipt.documentGap.run,job.run)
  const [more]=(await f.call('group_review',{decisions:[{run:job.run,action:'rework',reason:'仅补交接口清单，保留设计文档'}]})).receipts
  await f.pending(2)
  await f.end('请补齐文件')
  await f.deliver(more,write(f,1,'api.md','GET /orders 获取订单列表'))
  assert.equal(notice(f).documentGap,undefined)
  assert.doesNotMatch(JSON.stringify(notice(f)),/私有设计内容|digest|GET \/orders/u)
  await f.end('已汇总本次设计文档和接口清单。')
  await f.restart()
  const ack=await result(f)
  assert.equal(ack.state,'automatic')
  assert.equal(ack.documents.matched,2)
  assert.equal(f.calls.length,2)
})

test('117 requires the same untouched original and refuses to infer content from names, refs or damaged blobs',async t=>{
  const {f}=await deliver(t,table,[['orders.xlsx',book()]])
  const payload=notice(f),{run,source,attachments}=payload.results[0]
  assert.equal(payload.documentGap,undefined)
  await f.end('文件已整理完毕。')
  assert.equal((await result(f)).state,'automatic')
  for(const [sid,key] of [['other',source],['main','a:foreign'],['main','m:0']]){
    const detached=deliveryFiles(f.db,sid,run,key,attachments)
    assert.equal(documentCheck(table,detached).unverified,true)
    assert.equal(JSON.stringify(detached),JSON.stringify(attachments))
  }
  f.db.sql('UPDATE group_media_data SET data=zeroblob(length(data)) WHERE session=?','main')
  const gap=documentGap(payload,f.db,'main')
  assert.equal(gap.unverified,true)
  assert.equal(gap.run,undefined)
  assert.equal((await result(f)).closed,false)
})
