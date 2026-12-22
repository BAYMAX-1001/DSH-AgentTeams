import {inflateRawSync} from 'node:zlib'
import {need,Notice} from './store.js'

export const supported=/\.(mdx?|txt|csv|tsv|feature|json|ya?ml|html?|docx|xlsx)$/i
export const limit=2*1024*1024
// Read only document text and spreadsheet cells. Never unpack an archive
// to disk or follow links, macros, external stylesheets or XML entities.
function office(data,word){
  const end=data.lastIndexOf(Buffer.from('504b0506','hex'))
  need(end>=0&&end+22<=data.length,'文档格式错误')
  const count=data.readUInt16LE(end+10)
  let pos=data.readUInt32LE(end+16),remaining=4*limit
  const entries=new Map()
  need(count<=2048,'文档目录过大')
  for(let i=0;i<count;i++){
    need(data.readUInt32LE(pos)===0x02014b50,'文档目录损坏')
    const nameSize=data.readUInt16LE(pos+28),name=data.toString('utf8',pos+46,pos+46+nameSize)
    const size=data.readUInt32LE(pos+20),offset=data.readUInt32LE(pos+42),method=data.readUInt16LE(pos+10)
    pos+=46+nameSize+data.readUInt16LE(pos+30)+data.readUInt16LE(pos+32)
    if(word?name!=='word/document.xml':!/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(name))continue
    const start=offset+30+data.readUInt16LE(offset+26)+data.readUInt16LE(offset+28)
    need(start+size<=data.length&&[0,8].includes(method)&&remaining>0,'文档压缩格式不支持')
    const raw=data.subarray(start,start+size)
    const xml=method?inflateRawSync(raw,{maxOutputLength:remaining}):raw
    remaining-=xml.length
    need(remaining>=0,'文档过大')
    entries.set(name,xml.toString('utf8'))
  }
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
