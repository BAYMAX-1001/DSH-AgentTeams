import {fingerprint} from './workspace-knowledge.js'
import {projectLayer,projectPath} from './project-locator.js'
import {recallRanker} from './project-recall.js'

export const versionLabel=stamp=>typeof stamp==='number'?'v'+stamp:fingerprint(stamp).slice(0,10)
const material=node=>['test','doc','knowledge','delivery'].includes(node.layer)
const uncertain='静态推断可能遗漏动态加载、运行时路由和跨服务调用。'

// Topic links are deliberately separate from the static graph. They must
// never count as callers, verified tests, or proof that a feature works.
export function topicEdges(nodes,edges){
  const connected=new Set(edges.flatMap(e=>[e.from,e.to]))
  const sources=nodes.filter(n=>!material(n))
  const keys=new Map(sources.map(n=>[n.id,recallRanker(n.name.split('/').at(-1))]))
  const related=[]
  for(const n of nodes){
    if(connected.has(n.id)||!material(n))continue
    let best,score=0
    for(const source of sources){
      const rank=keys.get(source.id).rank(n.name).score
      if(rank>score){score=rank;best=source}
    }
    if(best)related.push({from:n.id,to:best.id,kind:'topic',evidence:'名称含相同业务词，需核对原件',confidence:'low'})
  }
  return related
}

export function graphResult(nodes,edges,partial=false,gaps=[]){
  const reasons=new Set(gaps)
  if(!edges.some(e=>e.kind!=='topic'))reasons.add('暂无已解析的静态依赖，名称匹配仅供定位。')
  else reasons.add(uncertain)
  if(partial)reasons.add('仅展示当前可用范围内的部分候选。')
  return {nodes,edges,partial,gaps:[...reasons]}
}

// Present the neighborhood in both directions, including downstream tables
// and tests of a dependency. A visited set bounds joins and import cycles.
export function impactGraph(index,targets,forward,reverse,issues,records,coverage,limit,repo){
  const files=new Map(index.files.map(f=>[f.name,f]))
  const types=new Map(index.modules?.map(m=>[m.path,m.type]))
  const node=file=>({id:file.name,name:file.name,version:versionLabel(file.version),repo,
    layer:projectLayer(file,types.get(file.module))})
  const reached=new Set(targets.filter(name=>records.has(name)))
  const edges=new Set(),gaps=new Set()
  let partial=coverage.partial
  for(const name of reached){
    if(issues.has(name))gaps.add(issues.get(name))
    for(const list of [forward.get(name),reverse.get(name)]){
      for(const edge of list||[]){
        if(edges.size>=limit){partial=true;break}
        edges.add(edge)
        reached.add(edge.from)
        reached.add(edge.to)
      }
    }
  }
  const nodes=[...reached].map(name=>node(files.get(name)))
  const result=[...edges]
  // Documents supply only their names. Static analysis never reads their
  // bodies, nor does it treat a documentation-only source as executable.
  if(nodes.length){
    const rankers=nodes.filter(n=>!material(n)).map(n=>recallRanker(n.name.split('/').at(-1)))
    const candidates=[]
    for(const file of index.files){
      if(reached.has(file.name)||!(file.kind==='doc'||file.kind==='test'&&records.has(file.name))||
        !projectPath(file.name))continue
      if(rankers.some(r=>r.rank(file.name).score)){
        candidates.push(node(file))
        if(candidates.length>=limit){partial=true;break}
      }
    }
    const related=topicEdges(nodes.concat(candidates),result)
    const picked=related.slice(0,Math.max(0,limit-result.length))
    if(picked.length<related.length)partial=true
    const ids=new Set(picked.map(e=>e.from))
    nodes.push(...candidates.filter(n=>ids.has(n.id)))
    result.push(...picked)
  }
  return graphResult(nodes,result,partial,gaps)
}
