// Bounded, static checks only. Comments, strings and templates stay opaque.
// Match delimiters once so unrelated declarations and nested literals can
// be skipped without recursively parsing or evaluating application code.
const tokens=/\s+|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|\x60(?:[^\x60\\]|\\[\s\S])*\x60|[a-zA-Z_$][\w$]*|\d+(?:\.\d+)?|\.\.\.|\?\.|=>|[^"'\x60]/y
const ident=/^[a-zA-Z_$][\w$]*$/
const inherited=new Set(Object.getOwnPropertyNames(Object.prototype))
const scalar=s=>/^(?:["'\d]|true$|false$|null$)/.test(s)
const local=s=>['const','let','var'].includes(s)
function scan(text){
  const words=[],offset=[],end=[],stack=[]
  tokens.lastIndex=0
  while(tokens.lastIndex<text.length){
    const item=tokens.exec(text)?.[0]
    if(!item||words.length>=16384)return
    if(item.startsWith('//')||item.startsWith('/*')||/^\s/.test(item))continue
    if('([{'.includes(item))stack.push(words.length)
    else if(')]}'.includes(item)){
      const start=stack.pop()
      if(start===undefined||'([{'.indexOf(words[start])!==')]}'.indexOf(item))return
      end[start]=words.length
    }
    offset.push(tokens.lastIndex-item.length)
    words.push(item)
  }
  if(!stack.length)return {words,offset,end}
}

// A constant string index is as precise as a named member. Do not decode
// escapes or assume that a runtime variable contains the name of a field.
function property(word){
  if(ident.test(word))return word
  if(/^(['"])[a-zA-Z_$][\w$]*\1$/.test(word))return word.slice(1,-1)
}
function fields({words:w,end},i,stop){
  while(w[i]==='('&&end[i]===stop-1){i++;stop--}
  if(w[i]!=='{'||end[i]!==stop-1)return
  const keys=new Map()
  for(i++;i<stop-1;){
    const key=property(w[i++])
    if(!key||key==='__proto__'||keys.has(key)||w[i++]!==':')return
    keys.set(key,w[i]==='null')
    if(w[i]==='['||w[i]==='{')i=end[i]+1
    else if(!scalar(w[i++]))return
    if(i!==stop-1&&w[i++]!==',')return
  }
  return keys
}

function declarations(scan,direct){
  const {words:w,end,offset}=scan
  const functions=new Map()
  for(let i=0;i<w.length;){
    if(w[i]===';'||w[i]==='export'){i++;continue}
    const start=i,name=w[i+1],arrow=direct&&w[i]==='const'&&w[i+2]==='='
    if(arrow&&w[i+3]==='('&&w[end[i+3]+1]==='=>')i+=3
    else if(arrow&&ident.test(w[i+3])&&w[i+4]==='=>')i+=3
    else if(w[i]==='function'&&w[i+2]==='(')i+=2
    else{
      if(!direct)return
      i=(end[i]??i)+1
      continue
    }
    if(!ident.test(name)||functions.has(name))return
    const params=new Set()
    let simple=true
    if(w[i]==='('){
      const close=end[i++]
      while(i<close){
        if(!direct)return
        if(!ident.test(w[i])){simple=false;break}
        params.add(w[i++])
        if(w[i]==='='&&scalar(w[i+1]))i+=2
        if(i!==close&&w[i++]!==','){simple=false;break}
      }
      i=close+1
    }else params.add(w[i++])
    if(arrow)i++
    const block=w[i]==='{'
    let from=i,stop
    if(block){
      stop=end[i]
      from++
      i=stop+1
      if(w[stop-1]===';')stop--
    }else if(arrow){
      while(i<w.length&&![';','export','const','function','let','var'].includes(w[i]))i=(end[i]??i)+1
      stop=i
    }else return
    const body=w.slice(from,stop)
    if(!block)body.unshift('return')
    if(!direct&&body[0]!=='return')return
    const keys=simple&&body[0]==='return'?fields(scan,from+Number(block),stop):undefined
    const object=body.includes('{')||body[0]==='return'&&!scalar(body[1])&&ident.test(body[1])
    const access=local(body[0])&&body[1]==='{'||body.includes('.')||body.includes('[')||body.includes('?.')
    functions.set(name,{params,simple,body,keys,object,access,from:offset[start],to:offset[i-1]+w[i-1].length})
  }
  return functions
}

function use(body,params,direct){
  // A single assignment immediately followed by a return rules out
  // rebinding, mutation and shadowing between definition and access.
  const alias=direct&&local(body[0])
  let i=1,key,binding
  if(alias){
    if(body[i]==='{'){
      key=property(body[++i])
      binding=key
      if(body[++i]===':'){binding=body[++i];i++}
      if(!key||body[i++]!=='}')return
    }else binding=body[i++]
    if(!ident.test(binding)||params.has(binding)||body[i++]!=='=')return
  }else if(body[0]!=='return')return
  else if(direct&&scalar(body[i])&&['+','-','*','/'].includes(body[i+1]))i+=2
  let parens=0
  if(direct)while(body[i]==='('){i++;parens++}
  const producer=body[i++]
  if(!ident.test(producer)||params.has(producer)||binding===producer||body[i++]!=='(')return
  const call=i-2
  while(i<body.length&&body[i]!==')'){
    if(!direct||!scalar(body[i])&&!params.has(body[i]))return
    i++
    if(body[i]!==')'&&body[i++]!==',')return
  }
  if(body[i++]!==')')return
  while(parens&&body[i]===')'){i++;parens--}
  if(alias){
    if(parens)return
    if(body[i]===';')i++
    if(body[i++]!=='return')return
    while(body[i]==='('){i++;parens++}
    if(body[i++]!==binding)return
    while(parens&&body[i]===')'){i++;parens--}
  }
  if(!key){
    if((body[i]==='.'||direct&&body[i]==='?.')&&ident.test(body[i+1])){
      key=body[i+1]
      i+=2
    }else if(direct&&body[i]==='['&&body[i+2]===']'&&/^['"]/.test(body[i+1])){
      key=property(body[i+1])
      i+=3
    }
  }
  while(parens&&body[i]===')'){i++;parens--}
  if(direct&&key&&body[i]==='?.')return {call,optional:true}
  const dereference=['.','(','['].includes(body[i])
  if(key&&(dereference||direct&&i===body.length))return {call,key,dereference}
}

// An unrecognized expression is actionable only when two contributors
// changed the linked object producer and consumer. Never treat a different
// verified call in the same file as proof that this one is sound.
export function mergeShape(path,text,affected,direct=true){
  if(!/\.[cm]?[jt]s$/i.test(path)||!text||text.length>131072||
    (!text.includes('function')&&!text.includes('=>')))return 'unrelated'
  const parsed=scan(text),functions=parsed&&declarations(parsed,direct)
  if(!functions)return 'unrelated'
  let known=false,uncertain=false
  for(const consumer of functions.values()){
    const {body,params,simple,access}=consumer
    if(!access)continue
    const ref=simple&&use(body,params,direct)
    for(let i=0;i<body.length-1;i++){
      if(body[i+1]!=='('||params.has(body[i])||['.','?.'].includes(body[i-1]))continue
      const provider=functions.get(body[i])
      if(!provider||provider===consumer)continue
      const {keys}=provider
      if(ref?.call===i&&ref.optional)continue
      if(!keys||ref?.call!==i){
        if(!uncertain&&direct&&provider.object&&(!affected||affected(provider,consumer)))uncertain=true
        continue
      }
      const {key,dereference}=ref
      if(!keys.has(key)&&!inherited.has(key)||dereference&&keys.get(key)===true)return 'member'
      known=true
    }
  }
  return uncertain?'unknown':known?'passed':'unrelated'
}

export function missingMember(path,text,strict=false,direct=false){
  const status=mergeShape(path,text,undefined,direct)
  if(status==='member')return true
  if(status==='passed'||!strict)return false
}
