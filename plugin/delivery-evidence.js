import {createHash} from 'node:crypto'
import {officeEntries,limit} from './document-text.js'

const empty={problem:'文件为空'}
const unreadable={problem:'文件无法读取或内容与格式不符'}
const uncertain={problem:'文件内容未能核实，需人工核对',unverified:true}
const marker=/^(?:(?:todo|tbd|placeholder|待补(?:充|全)?|待完善|待填写|待编写|待撰写|待完成|占位(?:稿|符)?|暂无内容|此处留空)[。！.，,、…:：\s]*)+$/iu
function checkText(value){
  const text=value.replace(/[\u200b\ufeff]/gu,'').trim()
  if(!text)return empty
  if(/[\x00-\x08\x0b\x0e-\x1f]/u.test(text)||/^(?:%PDF-|PK\x03\x04)/u.test(text))return unreadable
  // Recognize a whole stub, including a title above it. A real paragraph or
  // a concrete TODO item anywhere in the document disqualifies this check.
  if(text.length<=4096){
    const lines=text.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)
    if(lines.length>1&&/^#{1,6}\s/u.test(lines[0]))lines.shift()
    const body=lines.join(' ').replace(/<!--|-->|[#*_\x60~>\-[\]]/gu,'').trim()
    if(marker.test(body)||/^(?:\.{3,}|…+)$/u.test(body))return {problem:'正文仅有占位内容'}
  }
  return {}
}

// Quoted fields can contain separators, newlines and doubled quotes. Never
// treat a value on a later row as evidence that the column was delivered.
function delimited(text,separator){
  const cells=[]
  let cell='',quoted=false
  for(const ch of text.trimStart()){
    if(ch==='"')quoted=!quoted
    else if(!quoted&&(ch==='\n'||ch==='\r'))break
    else if(!quoted&&ch===separator){cells.push(cell);cell=''}
    else cell+=ch
    if(cells.length>16384||cell.length>65536)return uncertain
  }
  if(quoted)return unreadable
  return {headers:[[...cells,cell]]}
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
  const headers=[]
  for(const sheet of sheets){
    if(!sheet?.includes('<sheetData')||!sheet.includes('</worksheet>'))return unreadable
    for(const row of sheet.split('</row>')){
      const cells=[]
      for(const cell of row.split('</c>',16386).slice(0,-1)){
        const start=cell.lastIndexOf('<c')
        if(start<0)return unreadable
        const raw=value(cell.slice(start))
        const text=/\bt\s*=\s*["']s["']/u.test(cell.slice(start,cell.indexOf('>',start)))?strings[Number(raw)]:raw
        if(text===undefined||cells.length>=16384)return unreadable
        cells.push(text)
      }
      if(cells.some(c=>c.trim())){headers.push(cells);break}
    }
  }
  if(!headers.length)return empty
  if(headers.length===1&&headers[0].length===1){
    const status=checkText(headers[0][0])
    if(status.problem)return status
  }
  return {headers}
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
    if(result.problem||!/\.[ct]sv$/iu.test(name))return result
    return delimited(text,/\.tsv$/iu.test(name)?'\t':',')
  }catch{return unreadable}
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
    return {digest:row.digest,...inspectDocument(f.name,Buffer.from(row.data.buffer,row.data.byteOffset,row.data.byteLength))}
  }
  return attachments.map(f=>{
    let result
    return {...f,inspect:()=>result??=inspect(f)}
  })
}
