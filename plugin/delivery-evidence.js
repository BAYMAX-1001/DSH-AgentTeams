import {createHash} from 'node:crypto'
import {officeEntries,limit} from './document-text.js'
import {countEndpoints,regeneration} from './delivery-check.js'

const empty={problem:'文件为空'}
const unreadable={problem:'文件无法读取或内容与格式不符'}
const uncertain={problem:'文件内容未能核实，需人工核对',unverified:true}
const marker=/^(?:(?:todo|tbd|placeholder|待补(?:充|全|齐)?|待完善|待填(?:写)?|待编写|待撰写|待完成|占位(?:稿|符)?|暂无内容|此处留空|(?:本页|正文|内容|文档)?(?:正在|尚未)(?:编写|撰写|整理)|(?:稍后|后续|之后|稍晚)再?(?:补充|补全|补齐|提供|填写|完善))[。！.，,、…:：\s]*)+$/iu
const placeholder=s=>marker.test(s)||/^(?:\.{3,}|…+)$/u.test(s)
const clean=s=>s.replace(/[\u200b\ufeff]/gu,'').trim()
function checkText(value){
  const text=clean(value)
  if(!text)return empty
  if(/[\x00-\x08\x0b\x0e-\x1f]/u.test(text)||/^(?:%PDF-|PK\x03\x04)/u.test(text))return unreadable
  // Recognize a whole stub, including a title above it. A real paragraph or
  // a concrete TODO item anywhere in the document disqualifies this check.
  if(text.length<=4096){
    const lines=text.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)
    if(lines.length>1&&/^#{1,6}\s/u.test(lines[0]))lines.shift()
    const body=lines.join(' ').replace(/<!--|-->|[#*_\x60~>\-[\]]/gu,'').trim()
    if(placeholder(body))return {problem:'正文仅有占位内容'}
  }
  return {}
}

// Quoted fields can contain separators, newlines and doubled quotes. Never
// treat a value on a later row as evidence that the column was delivered.
function* delimited(text,separator){
  let cells=[],cell='',quoted=false,closed=false
  for(let i=0;i<=text.length;i++){
    const ch=text[i]
    if(quoted){
      if(ch===undefined)throw unreadable
      if(ch!=='"')cell+=ch
      else if(text[i+1]==='"'){cell+='"';i++}
      else{quoted=false;closed=true}
    }else if(ch===separator||ch==='\n'||ch==='\r'||ch===undefined){
      if(cells.length>=16384)throw uncertain
      cells.push(clean(cell))
      cell=''
      closed=false
      if(ch!==separator){
        yield cells
        cells=[]
        if(ch==='\r'&&text[i+1]==='\n')i++
      }
    }else if(closed){
      if(!/\s/u.test(ch))throw unreadable
    }else if(ch==='"'){
      if(cell.trim())throw unreadable
      quoted=true
    }else cell+=ch
    if(cell.length>65536)throw uncertain
  }
}

// Keep counts by populated column positions only. Optional columns can be
// empty, but data from two incomplete records must never form a valid one.
function tables(sheets){
  const headers=[],counts=[]
  let stub=false
  for(const rows of sheets){
    let header,width,complete=0,records=0
    const partial=new Map()
    for(const cells of rows){
      if(!cells.some(Boolean))continue
      if(!header){
        header=cells
        width=header.filter(Boolean).length
        if(header.every(s=>!s||placeholder(s))){
          stub=true
          header=undefined
          break
        }
        continue
      }
      const filled=[]
      let repeated=true
      for(const [i,value] of cells.entries()){
        if(!value)continue
        if(value!==header[i])repeated=false
        if(header[i]&&!placeholder(value)&&!/^[-—]+$/u.test(value))filled.push(i)
      }
      if(!filled.length||repeated)continue
      if(cells.length>header.length&&cells.slice(header.length).some(Boolean))continue
      records++
      if(filled.length===width)complete++
      else{
        const key=filled.join(',')
        partial.set(key,(partial.get(key)||0)+1)
        if(partial.size>8192)throw uncertain
      }
    }
    if(!header)continue
    headers.push(header)
    counts.push(required=>{
      if(!required)return records
      let valid=complete
      if(required.length&&required.length<width)for(const [key,n] of partial){
        const positions=new Set(key.split(',').map(Number))
        if(required.every(i=>positions.has(i)))valid+=n
      }
      return valid
    })
  }
  return headers.length?{headers,counts}:stub?{problem:'正文仅有占位内容'}:empty
}

const decodeXml=s=>s.replace(/&#(x[\da-fA-F]+|\d+);/gu,(_,n)=>String.fromCodePoint(Number(n.startsWith('x')?'0'+n:n)))
  .replaceAll('&quot;','"').replaceAll('&apos;',"'").replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&')
function value(xml){
  let text=''
  for(const m of xml.matchAll(/<(?:\w+:)?(?:v|t)\b[^<>]*>([^<>]*)<\/(?:\w+:)?(?:v|t)>/gu))text+=decodeXml(m[1])
  return text
}
// A detached sheet or hidden lookup table must not supply the header. Only
// compare local entry names. No XML reference can initiate a file read.
function visibleSheets(parts){
  const book=parts.get('xl/workbook.xml'),rels=parts.get('xl/_rels/workbook.xml.rels')
  if(!book?.includes('</workbook>')||!rels)return []
  const targets=new Map(),names=new Set()
  for(const [tag] of rels.matchAll(/<Relationship\b[^<>]*>/gu)){
    const id=/\bId=["']([^"']+)/u.exec(tag)?.[1]
    const match=/\bTarget=["'](?:\/?xl\/)?(worksheets\/sheet\d+\.xml)["']/u.exec(tag)
    if(id&&match&&!/\bTargetMode=["']External/u.test(tag))targets.set(id,'xl/'+match[1])
  }
  for(const [tag] of book.matchAll(/<sheet\b[^<>]*>/gu)){
    if(/\bstate=["'](?:hidden|veryHidden)["']/u.test(tag))continue
    const id=/\br:id=["']([^"']+)/u.exec(tag)?.[1]
    if(targets.has(id))names.add(targets.get(id))
  }
  return [...names].map(n=>parts.get(n))
}
// XLSX omits blank cells. Recover their positions from A1 references so a
// value in a later column cannot silently shift into a required field.
function* sheetRows(sheet,strings,budget){
  if(!sheet?.includes('</worksheet>'))throw unreadable
  const section=/<sheetData\b[^<>]*?(?:\/>|>([\s\S]*?)<\/sheetData>)/u.exec(sheet)
  if(!section)throw unreadable
  let cells,start,attributes
  const data=section[1]||''
  for(const m of data.matchAll(/<(\/?)(row|c)\b([^<>]*?)\/?>/gu)){
    const [tag,end,kind,attrs]=m,blank=tag.endsWith('/>')
    if(kind==='row'){
      if(attributes!=null||!!end!==!!cells)throw unreadable
      if(end){
        budget.remaining-=cells.length
        if(budget.remaining<0)throw uncertain
        yield cells
        cells=undefined
      }else if(!blank)cells=[]
      continue
    }
    if(!cells||!!end!==(attributes!=null))throw unreadable
    if(!end){
      attributes=attrs
      start=m.index+tag.length
      if(!blank)continue
    }
    const address=/\br=["']([A-Z]{1,3})\d+["']/u.exec(attributes)
    let index=cells.length
    if(address){
      index=0
      for(const letter of address[1])index=index*26+letter.charCodeAt(0)-64
      index--
    }
    if(index<cells.length||index>=16384)throw unreadable
    const raw=blank?'':value(data.slice(start,m.index))
    const type=/\bt\s*=\s*["'](\w+)["']/u.exec(attributes)?.[1]
    const text=type==='s'&&raw?strings[Number(raw)]:type==='e'?'':raw
    if(text===undefined)throw unreadable
    budget.remaining-=text.length
    if(budget.remaining<0)throw uncertain
    cells[index]=clean(text)
    attributes=undefined
  }
  if(cells)throw unreadable
}
function office(bytes,word){
  if(bytes.length>limit)return uncertain
  const parts=officeEntries(bytes,word,true)
  if(word){
    const doc=parts.get('word/document.xml')
    if(!doc?.includes('<w:body')||!doc.includes('</w:document>'))return unreadable
    return checkText(value(doc))
  }
  const sheets=visibleSheets(parts)
  if(!sheets.length)return unreadable
  const strings=(parts.get('xl/sharedStrings.xml')||'').split('</si>',100001).slice(0,-1).map(value)
  if(strings.length>=100000)return uncertain
  const budget={remaining:4*limit}
  return tables(sheets.map(sheet=>sheetRows(sheet,strings,budget)))
}

// Only structural PDF checks. No renderer, embedded code, links or macros.
function pdf(bytes){
  const start=bytes.toString('latin1',0,16),end=bytes.toString('latin1',Math.max(0,bytes.length-2048))
  const offset=/startxref\s+(\d+)\s+%%EOF\s*$/u.exec(end)?.[1]
  if(!/^%PDF-[12]\.\d[\s%]/u.test(start)||!offset||Number(offset)>=bytes.length)return unreadable
  const xref=bytes.toString('latin1',Number(offset),Number(offset)+512)
  if(!/^(?:xref\s|\d+\s+\d+\s+obj\s*<<[^>]*\/Type\s*\/XRef\b)/u.test(xref))return unreadable
  const trailer=xref.startsWith('xref')?end:xref
  if(/\/Encrypt\b/u.test(trailer))return uncertain
  if(!/\/Root\s*\d+\s+\d+\s+R\b/u.test(trailer)||!bytes.includes('endobj'))return unreadable
  if(!/\/Type\s*\/(?:Page|ObjStm)\b/u.test(bytes.toString('latin1')))return unreadable
  return {}
}

export function inspectDocument(name,bytes){
  if(!bytes?.length)return empty
  try{
    if(/\.pdf$/iu.test(name))return pdf(bytes)
    if(/\.(?:docx|xlsx)$/iu.test(name))return office(bytes,/\.docx$/iu.test(name))
    if(!/\.(?:md|mdx|markdown|txt|rst|csv|tsv)$/iu.test(name))return uncertain
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    const result=checkText(text)
    if(result.problem)return result
    if(!/\.[ct]sv$/iu.test(name)){
      const endpoints=countEndpoints(text)
      return endpoints?{endpoints}:result
    }
    return tables([delimited(text,/\.tsv$/iu.test(name)?'\t':',')])
  }catch(error){return error===uncertain?uncertain:unreadable}
}

// Read only an immutable, still-visible original. Detached metadata keeps
// the contents, parsed headers and digest out of messages and receipts.
export function deliveryFiles(db,sid,run,source,attachments=[]){
  if(!db)return attachments
  function inspect(f){
    if(!run||!/^m:[1-9]\d*$/u.test(source)||!Number.isSafeInteger(f.index)||f.bytes>6*1024*1024)return uncertain
    const row=db.get("SELECT m.digest,d.data FROM group_media m JOIN group_media_data d ON d.session=m.session AND d.digest=m.digest "+
      "WHERE m.session=? AND m.run=? AND m.seq=? AND m.idx=? AND m.ref IS NULL AND m.type='file' AND m.parents='[]' "+
      "AND m.name=? AND m.bytes=? AND length(d.data)=m.bytes AND NOT EXISTS (SELECT 1 FROM group_marks WHERE session=? AND item=? "+
      "AND (json_extract(data,'$.edited')=1 OR json_extract(data,'$.deleted')=1))",
      sid,run,Number(source.slice(2)),f.index,f.name,f.bytes,sid,source)
    if(!row||createHash('sha256').update(row.data).digest('hex')!==row.digest)return uncertain
    // Only the directly replaced task is a predecessor. Two originals with
    // this session and digest refer to the same blob just verified above.
    const prior=db.get("SELECT json_extract(input.data,'$.text') task FROM group_replacements r "+
      "JOIN group_dispatches d ON d.run=r.run JOIN group_dispatches p ON p.run=r.previousRun "+
      "AND p.session=d.session AND p.binding=d.binding AND p.anchor=d.anchor "+
      "JOIN team_session_runs s ON s.run=d.run AND s.session=d.session JOIN messages input ON input.thread=s.thread "+
      "AND json_extract(input.data,'$.run')=d.run AND json_extract(input.data,'$.kind')='user' AND json_extract(input.data,'$.mailId') IS NULL "+
      "JOIN group_media m ON m.session=p.session AND m.run=p.run WHERE d.session=? AND d.run=? "+
      "AND m.seq>0 AND m.ref IS NULL AND m.type='file' AND m.parents='[]' AND m.name=? COLLATE NOCASE "+
      "AND m.digest=? AND m.bytes=? AND NOT EXISTS (SELECT 1 FROM group_marks WHERE session=m.session AND item='m:'||m.seq "+
      "AND (json_extract(data,'$.edited')=1 OR json_extract(data,'$.deleted')=1)) ORDER BY input.seq LIMIT 1",
      sid,run,f.name,row.digest,f.bytes)
    // User rework appends the original task and reply as quoted material.
    const instruction=prior?.task?.split('\n\n仅修订本分支的上一份交付',1)[0]
    return {digest:row.digest,...prior&&{reused:true,regenerate:regeneration(instruction||'',f.name.normalize('NFC').toLowerCase())},
      ...inspectDocument(f.name,Buffer.from(row.data.buffer,row.data.byteOffset,row.data.byteLength))}
  }
  return attachments.map(f=>{
    let result
    return {...f,inspect:()=>result??=inspect(f)}
  })
}
