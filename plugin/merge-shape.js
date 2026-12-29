// Static producer/consumer check. Only interpret flat data and unambiguous
// direct calls. Do not evaluate project code or infer computed properties.
const tokens=/\s+|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[a-zA-Z_$][\w$]*|\d+(?:\.\d+)?|\.\.\.|\?\.|=>|[{}()[\].,;:=+-]/y
const ident=/^[a-zA-Z_$][\w$]*$/
const inherited=new Set(Object.getOwnPropertyNames(Object.prototype))
function scan(text){
  const words=[]
  tokens.lastIndex=0
  while(tokens.lastIndex<text.length){
    const item=tokens.exec(text)?.[0]
    if(!item||words.length>=16384)return
    if(item[0]!=='/'&&!/^\s/.test(item))words.push(item)
  }
  return words
}

// A constant string index is as precise as a named member. Do not decode
// escapes or assume that a runtime variable contains the name of a field.
function property(word){
  if(ident.test(word))return word
  if(/^(['"])[a-zA-Z_$][\w$]*\1$/.test(word))return word.slice(1,-1)
}
const scalar=s=>/^(?:["'\d]|true$|false$|null$)/.test(s)
function fields(body){
  if(body[0]!=='{'||body.at(-1)!=='}')return
  const keys=new Map()
  for(let i=1;i<body.length-1;){
    const key=property(body[i++])
    if(!key||key==='__proto__'||keys.has(key)||body[i++]!==':')return
    keys.set(key,body[i]==='null')
    if(body[i]==='['){
      i++
      while(i<body.length-1&&body[i]!==']'){
        if(!scalar(body[i++]))return
        if(body[i]!==']'&&body[i++]!==',')return
      }
      if(body[i++]!==']')return
    }else if(!scalar(body[i++]))return
    if(i===body.length-1)break
    if(body[i++]!==',')return
  }
  return keys
}

function use(body,params,direct){
  // Accept a single local alias with no intervening writes or rebinding.
  const alias=direct&&body[0]==='const'&&ident.test(body[1])&&body[2]==='='
  if(!alias&&body[0]!=='return')return
  let i=alias?3:1
  const producer=body[i++]
  if(!ident.test(producer)||body[i++]!=='(')return
  if(direct){
    while(i<body.length&&body[i]!==')'){
      if(!scalar(body[i])&&!params.has(body[i]))return
      i++
      if(body[i]!==')'&&body[i++]!==',')return
    }
  }
  if(body[i++]!==')')return
  if(alias){
    if(body[1]===producer||params.has(body[1]))return
    if(body[i]===';')i++
    if(body[i++]!=='return'||body[i++]!==body[1])return
  }
  if(params.has(producer))return
  let key
  if(body[i]==='.'&&ident.test(body[i+1])){
    key=body[i+1]
    i+=2
  }else if(direct&&body[i]==='['&&body[i+2]===']'&&/^['"]/.test(body[i+1])){
    key=property(body[i+1])
    i+=3
  }
  const dereference=['.','(','['].includes(body[i])
  if(key&&(dereference||direct&&i===body.length))return {producer,key,dereference}
}

export function missingMember(path,text,strict=false,direct=false){
  const unknown=strict?undefined:false
  if(!/\.[cm]?[jt]s$/i.test(path)||!text||text.length>131072||
      !text.includes('function')||!text.includes('return')||(!text.includes('.')&&!text.includes('[')))return unknown
  const words=scan(text)
  if(!words)return unknown
  const providers=new Map(),consumers=[],seen=new Set()
  for(let i=0;i<words.length;){
    if(words[i]===';'){i++;continue}
    if(words[i]==='export')i++
    const type=words[i++],name=words[i++]
    if(!name||!ident.test(name)||seen.has(name))return unknown
    seen.add(name)
    // An unrelated literal declaration cannot mutate a producer.
    if(direct&&type==='const'&&words[i]==='='&&scalar(words[i+1])&&
       ([';','const','export','function'].includes(words[i+2])||i+2===words.length)){
      i+=2
      continue
    }
    if(type!=='function'||words[i++]!=='(')return unknown
    const params=new Set()
    if(direct){
      while(i<words.length&&words[i]!==')'){
        if(!ident.test(words[i]))return unknown
        params.add(words[i++])
        if(words[i]!==')'&&words[i++]!==',')return unknown
      }
    }
    if(words[i++]!==')'||words[i++]!=='{')return unknown
    let depth=1
    const start=i
    while(i<words.length&&depth){
      if(words[i]==='{')depth++
      if(words[i]==='}')depth--
      i++
    }
    if(depth)return unknown
    const body=words.slice(start,words[i-2]===';'?i-2:i-1)
    if(!direct&&body[0]!=='return')return unknown
    const keys=body[0]==='return'&&fields(body.slice(1))
    if(keys)providers.set(name,keys)
    else{
      const ref=use(body,params,direct)
      if(ref)consumers.push(ref)
    }
  }
  let known=!!consumers.length
  for(const {producer,key,dereference} of consumers){
    const keys=providers.get(producer)
    if(!keys){known=false;continue}
    if(!keys.has(key)&&!inherited.has(key)||dereference&&keys.get(key)===true)return true
  }
  return known?false:unknown
}
