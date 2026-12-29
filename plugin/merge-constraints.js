// Deliberately small grammar. A comparison can validate a literal range,
// never an arbitrary expression, function, type or object returned by code.
const compare={
  '<=':(a,b)=>a<=b,'<':(a,b)=>a<b,'>=':(a,b)=>a>=b,'>':(a,b)=>a>b
}
const literal=/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/iu
// Leave the right operand available as the next left operand in a chain.
const comparison=/(?<![\w$.])([a-z_$][\w$]{0,63})\s*(?:[\x60"']\s*)?(<=|>=|≤|≥|<|>)\s*(?:[\x60"']\s*)?(?=([a-z_$][\w$]{0,63})(?![\w$]|\s*[.?\[(+*/%-]))/giu
const operators=/<=|>=|≤|≥|<|>/gu
const pure=/^\s*[\x60"']?\w+(?:[\x60"']?\s*(?:<=|>=|≤|≥|<|>)\s*[\x60"']?\w+)+[\x60"']?\s*$/u
const verbal=/不(?:得|应|能|可|允许)?(?:超过|超出|高于|大于|低于|小于)|(?:应(?:该|当)?|必须|需(?:要)?)?(?:小于等于|大于等于|小于|大于|低于|高于)/u
const namedWords=new RegExp(/(?<![\w$.])([a-z_$][\w$]{0,63}[\x60"']?)\s*/u.source+
  '('+verbal.source+')'+/\s*(?=[\x60"']?[a-z_$])/u.source,'giu')
const lower='(?:最低|最小|下限|起始|下界|最少)'
const upper='(?:最高|最大|上限|结束|上界|最多)'
const ordered=(left,right)=>new RegExp(left+'[^，,。；;\\n]{0,24}?('+verbal.source+'|<=|>=|≤|≥|<|>)[^，,。；;\\n]{0,12}?'+right,'u')
const lowFirst=ordered(lower,upper),highFirst=ordered(upper,lower)
const relevant=/最低|最小|下限|起始|下界|最少|最高|最大|上限|结束|上界|最多|\b(?:min|max|low|high|lower|upper|start|end)/iu
const reverse={'<=':'>=','>=':'<=','<':'>','>':'<'}
function relation(op){
  op=op.replace(/^(?:应(?:该|当)?|必须|需(?:要)?)/u,'')
  if(op==='≤'||op==='小于等于'||/^不.*(?:超过|超出|大于|高于)$/u.test(op))return '<='
  if(op==='≥'||op==='大于等于'||/^不.*(?:小于|低于)$/u.test(op))return '>='
  return ({小于:'<',低于:'<',大于:'>',高于:'>'})[op]||op
}

// Strip prose only at a clause boundary. A decimal, property access,
// arithmetic expression or function call must never turn into a field.
function* clauses(source){
  const prepared=source.replace(/(约束[ \t]*[:：])[ \t]*\r?\n\s*(?:[-*][ \t]+)?/gu,'$1 ')
    .replace(/[（(]([^()（）\n]{1,256})[)）]/gu,(all,note,at,whole)=>{
      // A parenthesized example ends at its closing delimiter. It must
      // never swallow the next independent condition after a comma.
      if(/^\s*(?:例如|示例|举例|比如|譬如|e\.g\.|for example)/iu.test(note))return ' '
      if((all[0]==='（'||/\s/u.test(whole[at-1])||/^(?:含边界|含等号|含端点)$/u.test(note))&&
        /\p{Script=Han}|^inclusive$/iu.test(note)&&
        !/[<>≤≥]/u.test(note)&&!verbal.test(note))return ' '
      return all
    })
  for(const sentence of prepared.split(/[。；;\n]/u)){
    let example=false,declared=false
    for(const raw of sentence.split(/[，,]|(?:并且|且|同时|以及)(?=\s{0,16}[\x60"'a-zA-Z_$])/u)){
      if(/(?:业务|合并)约束|合并后必须|约束\s*[:：]/u.test(raw))example=false
      if(example)continue
      const sample=raw.search(/例如|示例|举例|比如|譬如|\/\/|\be\.g\.|\bfor example\b/iu)
      example=sample>=0
      let clause=(example?raw.slice(0,sample):raw).trim().replace(/\.$/u,'')
      if(example&&!/[<>≤≥]|大于|小于|高于|低于|超过|超出/u.test(clause))continue
      if(!clause||/无需|不用|不要求|不必|可选|^>|^(?:业务|合并)?约束\s*[:：]$/u.test(clause))continue
      // Scope an explicit constraint across related clauses, but do not
      // turn unrelated prose or other tasks into a numeric requirement.
      const continued=declared&&(/[<>≤≥]|超过|超出|大于|小于|高于|低于|不低|不高/u.test(clause)||
        /^[\x60"']?[a-z_$][\w$]{0,63}[\x60"']?\s*(?:须|应|必须|需|不得|不可|不允许|不能|按|根据|依据|随|位于|保持)/iu.test(clause))
      const marked=continued||/(?:业务|合并)约束\s*[:：]|^(?:业务|合并)约束\s+\S|^约束\s*[:：]/u.test(clause)
      if(marked)declared=true
      const explicit=marked||/业务约束|合并约束|合并后必须|约束\s*[:：]/u.test(clause)
      const named=clause.replace(namedWords,(_,key,op)=>key+' '+relation(op)+' ')
      if(named!==clause&&(explicit||relevant.test(clause)||pure.test(named)))clause=named
      yield {clause,explicit,marked}
    }
  }
}

// Plan goals can describe other steps. Apply a goal-only rule only to a
// matching file or a step that names a corresponding bound.
export function mergeRules(text,acceptance=[],goal=''){
  const rules=[]
  for(const [source,shared] of [[text,false],...acceptance.map(s=>[s,false]),[goal,true]]){
    for(const {clause,explicit,marked} of clauses(source)){
      if(rules.length>16)return [{unknown:true}]
      const low=lowFirst.exec(clause),high=highFirst.exec(clause)
      if((low||high)&&clause.search(comparison)<0){
        const op=low?relation(low[1]):reverse[relation(high[1])]
        rules.push({op,optional:shared&&!relevant.test(text)})
        continue
      }
      const onlyComparison=pure.test(clause)
      let count=0,sharedOperand=-1,partial=false
      for(const match of clause.matchAll(comparison)){
        const [,a,op,b]=match
        if(!explicit&&match.index!==sharedOperand&&!/(?:<=|>=|≤|≥)/.test(op)&&!relevant.test(a+' '+b)&&!onlyComparison)continue
        if(/[+*/%-]\s*[\x60"']?$/u.test(clause.slice(0,match.index)))partial=true
        sharedOperand=match.index+match[0].length
        rules.push({a,b,op:relation(op),optional:shared&&!text.includes(a)&&!text.includes(b)})
        if(++count>16)return [{unknown:true}]
      }
      const signs=clause.match(operators)?.length||0
      if(partial||!count&&(marked||explicit&&signs)||count&&(count!==signs||explicit&&verbal.test(clause)))rules.push({unknown:true})
    }
  }
  return rules.length>16?[{unknown:true}]:rules
}

function values(path,source){
  if(path.toLowerCase().endsWith('.json')){
    let root
    try{root=JSON.parse(source)}catch{return}
    if(!root||Array.isArray(root)||typeof root!=='object')return
    return new Map(Object.entries(root))
  }
  // Accept a sequence of simple declarations. Reject strings, templates,
  // comments containing code, redeclarations and computed initializers.
  const fields=new Map()
  for(const line of source.split(/[;\r\n]/u)){
    if(!line.trim())continue
    const match=/^\s*(?:(?:export\s+)?(?:const|let|var)\s+)?([a-z_$][\w$]{0,63})\s*(?::\s*number\s*)?[:=]\s*(\S+)\s*$/iu.exec(line)
    if(!match||fields.has(match[1])||!literal.test(match[2])||fields.size>=1024)return
    fields.set(match[1],Number(match[2]))
  }
  return fields
}

const edges=[['minimum','maximum'],['min','max'],['lower','upper'],['low','high'],['start','end']]
function bounds(fields){
  const pairs=[]
  for(const a of fields.keys()){
    for(const [lo,hi] of edges){
      const name=a.toLowerCase()
      const b=name.startsWith(lo)?hi+name.slice(lo.length):name.endsWith(lo)?name.slice(0,-lo.length)+hi:null
      if(b&&fields.has(b))pairs.push([fields.get(a),fields.get(b)])
    }
  }
  return pairs
}
const numeric=x=>Number.isFinite(x)&&Math.abs(x)<=Number.MAX_SAFE_INTEGER
export function mergeVerdict(rules,path,text){
  if(typeof text!=='string'||text.length>1048576)return 'unknown'
  const source=text.replace(/^\ufeff/u,'')
  const fields=values(path,source)
  let pairs,matched=false
  for(const {a,b,op,unknown,optional} of rules){
    if(unknown)return 'unknown'
    if(optional&&!(a?source.includes(a)||source.includes(b):relevant.test(source)))continue
    if(!fields)return 'unknown'
    if(!a&&!pairs){
      const lowerCase=new Map([...fields].map(([k,v])=>[k.toLowerCase(),v]))
      if(lowerCase.size!==fields.size||fields.size>1024)return 'unknown'
      pairs=bounds(lowerCase)
    }
    const list=a?[[fields.get(a),fields.get(b)]]:pairs
    if(list.length!==1)return 'unknown'
    const [x,y]=list[0]
    if(!numeric(x)||!numeric(y))return 'unknown'
    if(!compare[op](x,y))return 'conflict'
    matched=true
  }
  return matched?'passed':'unrelated'
}
