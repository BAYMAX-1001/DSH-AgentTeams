import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'

const source=readFileSync(new URL('../plugin/client.js',import.meta.url),'utf8')
const code=source.slice(source.indexOf('    const imageSource='),source.indexOf('    function installPictures('))
function fixture(clipboard,extras={}){
  const context={Blob,navigator:{clipboard},
    ClipboardItem:class{constructor(formats){this.formats=formats}},
    FileReader:class{
      async readAsDataURL(blob){
        this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64')
        this.onload()
      }
    },...extras}
  return runInNewContext(code+'\n;({chatCopyParts,copyChatParts,readChatImage,pasteChatImages})',context)
}
const image=async()=>new Blob(['picture'],{type:'image/png'})
const live=()=>true
const signal=new AbortController().signal
test('text-only copy preserves literal references and uses the original API',async()=>{
  let value
  const {copyChatParts,chatCopyParts}=fixture({writeText:text=>{value=text}})
  const text='保留【附图2】和换行\n第二行'
  await copyChatParts(chatCopyParts(text,[]),signal,live)
  assert.equal(value,text)
})
test('inline and trailing attachments follow the order in the message',()=>{
  const {chatCopyParts}=fixture({})
  const a=()=>1,b=()=>2,c=()=>3
  const parts=chatCopyParts('前【附图2】中【附图1】后【附图2】',[a,b,c])
  assert.deepEqual(Array.from(parts).filter(Boolean),['前',b,'中',a,'后','【附图2】',c])
})
test('image-only copy starts within user activation and embeds original bytes',async()=>{
  let formats
  const {copyChatParts}=fixture({write:([item])=>{formats=item.formats}})
  const result=copyChatParts([image],signal,live)
  assert.ok(formats)
  assert.equal(await result,1)
  assert.equal(formats['text/plain'],undefined)
  assert.equal(await (await formats['image/png']).text(),'picture')
  assert.match(await (await formats['text/html']).text(),/data:image\/png;base64,cGljdHVyZQ==/)
})
test('expired scope and unsupported content cannot supply image bytes',async()=>{
  const {copyChatParts}=fixture({write:()=>{}})
  await assert.rejects(copyChatParts([image],signal,()=>false),/消息已变化/)
  await assert.rejects(copyChatParts([async()=>new Blob(['html'],{type:'text/html'})],signal,live),/无法读取/)
  const cancelled=new AbortController()
  cancelled.abort()
  await assert.rejects(copyChatParts([image],cancelled.signal,live),/消息已变化/)
})
test('copy ignores third party URLs and never submits remote images for paste',async()=>{
  let calls=0
  const {readChatImage,pasteChatImages}=fixture({},{
    fetch(){calls++},DataTransfer:class{files=[]}
  })
  for(const url of ['https://example.org/picture.png','file:///photo.png','data:text/html;base64,QQ==']){
    await assert.rejects(readChatImage(url,signal),/尚未加载/)
  }
  pasteChatImages({clipboardData:{getData:()=>'<div data-dsh-chat-copy="1"><img src="https://example.org/photo"></div>'},
    target:{closest:()=>true,dispatchEvent:()=>{calls++}}})
  assert.equal(calls,0)
})
test('missing clipboard access and denied writes do not report a successful copy',async()=>{
  await assert.rejects(fixture({}).copyChatParts([image],signal,live),/剪贴板/)
  await assert.rejects(fixture({write(){throw Error('denied')}}).copyChatParts([image],signal,live),/denied/)
})
