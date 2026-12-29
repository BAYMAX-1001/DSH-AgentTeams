// Narrow static check for a changed producer/consumer contract. Never load or
// evaluate project code. Unknown syntax, computed keys, optional chaining,
// parameters, spreads and dynamic bindings are deliberately left to review.
const tokens=/\s+|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[a-zA-Z_$][\w$]*|\d+(?:\.\d+)?|\.\.\.|\?\.|=>|[{}()[\].,;:+-]/y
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

// Parse only top-level, parameterless functions with a single return.
// A flat literal may contain scalar values or literal arrays.
function fields(body){
  if(body[0]!=='{'||body.at(-1)!=='}')return
  const keys=new Set()
  for(let i=1;i<body.length-1;){
    const key=body[i++]
    if(!ident.test(key)||key==='__proto__'||body[i++]!==':')return
    keys.add(key)
    if(body[i]==='['){
      i++
      while(i<body.length-1&&body[i]!==']'){
        if(!/^(?:["'\d]|true$|false$|null$)/.test(body[i++]))return
        if(body[i]!==']'&&body[i++]!==',')return
      }
      if(body[i++]!==']')return
    }else if(!/^(?:["'\d]|true$|false$|null$)/.test(body[i++]))return
    if(i===body.length-1)break
    if(body[i++]!==',')return
  }
  return keys
}

export function missingMember(path,text,strict=false,direct=false){
  const unknown=strict?undefined:false
  if(!/\.[cm]?[jt]s$/i.test(path)||!text||text.length>131072||
      !text.includes('function')||!text.includes('return')||!text.includes('.'))return unknown
  const words=scan(text)
  if(!words)return unknown
  const providers=new Map(),consumers=[],seen=new Set()
  for(let i=0;i<words.length;){
    if(words[i]===';'){i++;continue}
    if(words[i]==='export')i++
    if(words[i++]!=='function')return unknown
    const name=words[i++]
    if(!ident.test(name)||seen.has(name)||words[i++]!=='('||words[i++]!==')'||
       words[i++]!=='{'||words[i++]!=='return')return unknown
    seen.add(name)
    let depth=1
    const start=i
    while(i<words.length&&depth){
      if(words[i]==='{')depth++
      if(words[i]==='}')depth--
      i++
    }
    if(depth)return unknown
    const body=words.slice(start,words[i-2]===';'?i-2:i-1)
    const keys=fields(body)
    if(keys)providers.set(name,keys)
    else if(ident.test(body[0])&&body[1]==='('&&body[2]===')'&&body[3]==='.'&&
            ident.test(body[4])&&(direct&&body.length===5||['.','(','['].includes(body[5])))
      consumers.push([body[0],body[4]])
  }
  if(consumers.some(([name,key])=>providers.has(name)&&!inherited.has(key)&&!providers.get(name).has(key)))return true
  if(!consumers.length||consumers.some(([name])=>!providers.has(name)))return unknown
  return false
}
