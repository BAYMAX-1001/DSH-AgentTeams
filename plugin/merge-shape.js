// Use the same size budget as the merge bridge. A separate token limit
// would make the result depend on whitespace and unrelated declarations.
const limit=1024*1024
const tokens=/\s+|\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\r\n]|\\[\s\S])*"|'(?:[^'\\\r\n]|\\[\s\S])*'|[a-zA-Z_$][\w$]*|\d+(?:\.\d+)?|\.\.\.|\?\.|=>|[^"']/y
const templatePart=/\\[\s\S]|\x60|\$\{/g
const ident=/^[a-zA-Z_$][\w$]*$/
const scalar=s=>/^(?:["'\d]|true$|false$|null$)/.test(s)
const local=s=>['const','let','var'].includes(s)
// Skip template text (including escaped interpolation markers). The normal
// delimiter stack pairs each interpolation and any nested templates.
function scan(text,direct){
  const words=[],offset=[],end=[],stack=[]
  let raw=false,start=0,declaration=false
  tokens.lastIndex=0
  while(tokens.lastIndex<text.length){
    const pattern=raw?templatePart:tokens
    pattern.lastIndex=tokens.lastIndex
    const item=pattern.exec(text)?.[0]
    if(!item)return
    tokens.lastIndex=pattern.lastIndex
    if(item.startsWith('//')||item.startsWith('/*')||/^\s/.test(item))continue
    // In a dense file release unrelated top-level statements as we go.
    // Retain the entire segment if a declaration lacks a final semicolon.
    // Keep a top-level object literal containing method declarations.
    if(direct&&stack.length===1&&item==='{'&&words.at(-1)===')'&&words[stack[0]]==='{')declaration=true
    if(direct&&!stack.length){
      if(item==='function'||item==='=>')declaration=true
      else if(item===';'){
        if(!declaration){
          words.length=offset.length=start
          if(end.length>start)end.length=start
          continue
        }
        declaration=false
        start=words.length+1
      }
    }
    if(raw){
      if(item[0]==='\\')continue
      if(item==='\x60')end[stack.pop()]=words.length
      else stack.push(words.length)
      raw=false
    }else if(item==='\x60'||'([{'.includes(item)){
      stack.push(words.length)
      raw=item==='\x60'
    }else if(')]}'.includes(item)){
      const start=stack.pop()
      if(item==='}'&&words[start]==='${')raw=true
      else if(start===undefined||'([{'.indexOf(words[start])!==')]}'.indexOf(item))return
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
// Preserve the types of literal leaves and the keys of nested objects.
// An opaque inner object doesn't prevent checking its siblings.
function fields(scan,i,stop,depth=0){
  if(depth>=32)return
  const {words:w,end}=scan
  while(w[i]==='('&&end[i]===stop-1){i++;stop--}
  if(w[i]!=='{'||end[i]!==stop-1)return
  const keys=new Map()
  for(i++;i<stop-1;){
    const key=property(w[i++])
    if(!key||key==='__proto__'||keys.has(key)||w[i++]!==':')return
    const value=w[i]
    if(value==='['||value==='{'||value==='\x60'){
      const next=end[i]+1
      keys.set(key,value==='['?'array':value==='{'?fields(scan,i,next,depth+1)??'opaque':'string')
      i=next
    }else{
      if(!scalar(value))return
      keys.set(key,value==='null'?'null':/^\d/.test(value)?'number':/^['"]/.test(value)?'string':'boolean')
      i++
    }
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
    if(arrow&&w[i+3]==='{'){
      // Scope method names to their object. A bare call to another local
      // function inside a method can depend on another writer's return type.
      const last=end[i+3]
      for(let j=i+4;j<last;j=(end[j]??j)+1){
        if(!ident.test(w[j])||w[j+1]!=='('||w[end[j+1]+1]!=='{')continue
        const open=end[j+1]+1,close=end[open]
        const body=w.slice(open+1,close-Number(w[close-1]===';'))
        const params=new Set(w.slice(j+2,open-1).filter(k=>ident.test(k)))
        functions.set(name+'.'+w[j],{params,simple:!params.size,body,access:true,
          from:offset[j],to:offset[close]+1})
        j=close
      }
      i=last+1
      continue
    }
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

function use(body,params,direct,start=1){
  // A single assignment immediately followed by a return rules out
  // rebinding, mutation and shadowing between definition and access.
  const alias=direct&&local(body[0])
  let i=start,key,binding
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
    while(body[i]==='\x60'&&body[i+1]==='${')i+=2
    while(body[i]==='('){i++;parens++}
    if(body[i++]!==binding)return
    while(parens&&body[i]===')'){i++;parens--}
  }
  return {call,key,i,parens}
}

// Only consult built-in names. A property lookup on the application
// object (including a getter) would execute untrusted code.
const names=type=>new Set(Object.getOwnPropertyNames(type.prototype))
const inherited=names(Object)
const members={array:names(Array),string:names(String),number:names(Number),boolean:names(Boolean)}
function member(value,key){
  if(value instanceof Map&&value.has(key))return value.get(key)
  if(key==='__proto__')return 'opaque'
  if(inherited.has(key))return 'method'
  if(value instanceof Map)return
  if(value==='array'||value==='string'){
    if(key==='length')return 'number'
    if(/^\d+$/.test(key))return 'opaque'
  }
  if(members[value]?.has(key))return 'method'
}

function accessPath(value,ref,body,direct){
  let {key,i,parens}=ref
  let first=true
  while(i<=body.length){
    if(!key){
      if((body[i]==='.'||direct&&body[i]==='?.')&&ident.test(body[i+1])){
        key=body[i+1]
        i+=2
      }else if(direct&&body[i]==='['&&body[i+2]===']'){
        const index=body[i+1]
        if(/^['"]/.test(index))key=property(index)
        else if(/^\d+$/.test(index))key=index
        i+=3
      }
      if(!key)return 'unknown'
    }
    while(parens&&body[i]===')'){i++;parens--}
    const next=body[i]
    if(direct&&next==='?.')return 'unrelated'
    const dereference=['.','(','['].includes(next)
    if(first&&!dereference&&!(direct&&(i===body.length||next==='}')))return 'unknown'
    if(value==='opaque'||value==='method')return 'unknown'
    value=member(value,key)
    if(value===undefined||dereference&&value==='null')return 'member'
    if(!dereference)return 'passed'
    if(next==='(')return value==='method'?'passed':value==='opaque'?'unknown':'member'
    first=false
    key=undefined
  }
  return 'unknown'
}

// An unrecognized expression is actionable only when two contributors
// changed the linked object producer and consumer. Never treat a different
// verified call in the same file as proof that this one is sound.
export function mergeShape(path,text,affected,direct=true){
  if(!/\.[cm]?[jt]s$/i.test(path)||!text||
    (!text.includes('function')&&!text.includes('=>')))return 'unrelated'
  if(text.length>limit)return 'unknown'
  const parsed=scan(text,direct),functions=parsed&&declarations(parsed,direct)
  if(!functions)return 'unrelated'
  let known=false,uncertain=false
  for(const consumer of functions.values()){
    const {body,params,simple,access}=consumer
    if(!access&&!direct)continue
    const refs=new Map()
    function add(start){
      const ref=use(body,params,direct,start)
      if(ref)refs.set(ref.call,ref)
    }
    if(simple){
      add(1)
      if(direct&&body[0]==='return'&&body[1]==='\x60'){
        for(let i=2;i<body.length;i++)if(body[i]==='${')add(i+1)
      }
    }
    for(let i=0;i<body.length-1;i++){
      if(body[i+1]!=='('||params.has(body[i])||['.','?.'].includes(body[i-1]))continue
      const provider=functions.get(body[i])
      if(!provider||provider===consumer)continue
      // Follow a local, single-argument adapter such as countItems(read()).
      // Only trust a literal property path. Arithmetic and unknown adapters
      // need review when both sides changed (e.g. a unit conversion).
      if(direct&&body[i-1]==='('&&body[i+2]===')'&&body[i+3]===')'&&
        !params.has(body[i-2])&&!['.','?.'].includes(body[i-3])){
        const via=functions.get(body[i-2])
        if(via?.access&&via.params.size===1&&provider.object&&
          (!affected||affected(provider,via)||affected(provider,consumer))){
          const arg=via.params.values().next().value
          const check=via.simple&&via.body[0]==='return'&&via.body[1]===arg&&provider.keys?
            accessPath(provider.keys,{i:2,parens:0},via.body,true):'unknown'
          if(check==='member')return 'member'
          if(check==='passed')known=true
          else uncertain=true
          continue
        }
      }
      if(!access)continue
      const ref=refs.get(i)
      const result=ref&&provider.keys?accessPath(provider.keys,ref,body,direct):'unknown'
      if(result==='passed')known=true
      else if(result==='member'){
        if(!affected||affected(provider,consumer))return 'member'
      }else if(result==='unknown'&&!uncertain&&direct&&provider.object&&(!affected||affected(provider,consumer)))uncertain=true
    }
  }
  return uncertain?'unknown':known?'passed':'unrelated'
}

export function missingMember(path,text,strict=false,direct=false){
  const status=mergeShape(path,text,undefined,direct)
  if(status==='member')return true
  if(status==='passed'||!strict)return false
}
