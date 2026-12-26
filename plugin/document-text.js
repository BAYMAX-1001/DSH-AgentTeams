import {crc32,inflateRawSync} from 'node:zlib'
import {need,Notice} from './notice.js'

export const supported=/\.(mdx?|txt|csv|tsv|feature|json|ya?ml|html?|docx|xlsx)$/i
export const limit=2*1024*1024
// Read only document text and spreadsheet cells. Never unpack an archive
// to disk or follow links, macros, external stylesheets or XML entities.
export function officeEntries(data,word,verify=false){
  need(data.length<=limit,'文档过大')
  const end=data.lastIndexOf(Buffer.from('504b0506','hex'))
  need(end>=0&&end+22<=data.length,'文档格式错误')
  const count=data.readUInt16LE(end+10),directory=data.readUInt32LE(end+16)
  let pos=directory,remaining=4*limit
  const entries=new Map()
  need(count<=2048,'文档目录过大')
  if(verify)need(pos+data.readUInt32LE(end+12)===end&&end+22+data.readUInt16LE(end+20)===data.length,'文档目录损坏')
  for(let i=0;i<count;i++){
    need(data.readUInt32LE(pos)===0x02014b50,'文档目录损坏')
    const nameSize=data.readUInt16LE(pos+28),name=data.toString('utf8',pos+46,pos+46+nameSize)
    const size=data.readUInt32LE(pos+20),offset=data.readUInt32LE(pos+42),method=data.readUInt16LE(pos+10)
    const length=data.readUInt32LE(pos+24),checksum=data.readUInt32LE(pos+16)
    pos+=46+nameSize+data.readUInt16LE(pos+30)+data.readUInt16LE(pos+32)
    if(!(verify&&(name==='[Content_Types].xml'||!word&&['xl/workbook.xml','xl/_rels/workbook.xml.rels'].includes(name)))&&
      (word?name!=='word/document.xml':!/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(name)))continue
    if(verify)need(!entries.has(name)&&length<=remaining&&data.readUInt32LE(offset)===0x04034b50&&
      !(data.readUInt16LE(offset+6)&1)&&data.readUInt16LE(offset+8)===method&&
      data.toString('utf8',offset+30,offset+30+data.readUInt16LE(offset+26))===name,'文档条目损坏')
    const start=offset+30+data.readUInt16LE(offset+26)+data.readUInt16LE(offset+28)
    need(start+size<=directory&&[0,8].includes(method)&&remaining>0,'文档压缩格式不支持')
    const raw=data.subarray(start,start+size)
    const xml=method?inflateRawSync(raw,{maxOutputLength:remaining}):raw
    remaining-=xml.length
    need(remaining>=0,'文档过大')
    if(verify)need(length===xml.length&&crc32(xml)===checksum,'文档条目校验失败')
    entries.set(name,verify?new TextDecoder('utf-8',{fatal:true}).decode(xml):xml.toString('utf8'))
  }
  if(verify)need(pos===end&&entries.get('[Content_Types].xml')?.includes(word?'/word/document.xml':'/xl/workbook.xml'),'文档类型不符')
  return entries
}
function office(data,word){
  const entries=officeEntries(data,word)
  const plain=s=>s.replace(/<\/(?:w:p|w:tr|row)>/g,'\n').replace(/<[^>]+>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&')
  if(word)return plain(entries.get('word/document.xml')||'')
  const strings=[...(entries.get('xl/sharedStrings.xml')||'').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>plain(m[1]))
  return [...entries].filter(([name])=>name.startsWith('xl/worksheets/')).map(([,xml])=>plain(xml.replace(/<c\b([^>]*)>([\s\S]*?)<\/c>/g,(_,attrs,value)=>
    (/\bt="s"/.test(attrs)?strings[Number(plain(value))]||'':plain(value)).slice(0,1500)+'\t'))).join('\n')
}
export function extractDocument(name,bytes){
  need(supported.test(name)&&bytes.length<=limit,'请选择 2 MB 以内的文本、DOCX 或 XLSX 文件')
  try{
    const text=/\.(docx|xlsx)$/i.test(name)?office(bytes,/\.docx$/i.test(name)):new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    need(text.trim()&&!text.includes('\0'),'文件内容为空')
    return text.trim()
  }catch{throw new Notice('无法读取 '+name+'，请使用未加密的标准文档或 UTF-8 文本')}
}
