import {randomUUID} from 'node:crypto'
import {need,Notice} from './store.js'
import {locations} from './browser-locations.js'
import {approvalFor,settingsFor} from './acceptance-settings.js'
import {fingerprint} from './workspace-knowledge.js'
import {workspaceResourceRevision} from './workspace-resources.js'
import {scanApproved} from './browser-generation.js'

const projectFor=(browser,r)=>browser.project(JSON.stringify([r.workspaceId,r.workspace,r.team]))
const changed='原授权、项目位置或权限已变化，请重新核对。'
const expired='快速复测请求已过期，请重新确认。'

// Do not depend on a command receipt for any execution parameters. The
// durable stamp also protects a queued assignment after the UI has closed.
export function retestStamp(room,r,project){
  // A leader mention is a native inbox message without a task id. It cannot
  // carry the assignment lock, so keep it on the normal confirmation path.
  if(!project?.approved||project.session!==r.session||project.bindingId!==r.bindingId||project.config.tester===r.leader)return
  const {repo,homeUrl,locationVersion}=locations(room,r,project)
  if(repo!==project.approved.ai.repo||homeUrl!==project.config.url)return
  return fingerprint([r.workspaceId,r.workspace,r.team,r.session,r.bindingId,r.bindingRevision,repo,homeUrl,
    locationVersion,settingsFor(room,r).version,workspaceResourceRevision(room,r),
    project.version,project.config,project.approved.hash])
}
export function offerRetest(browser,r,proposal,state,blocked){
  const {prior,mention,tester}=proposal
  const project=projectFor(browser,r)
  const source=fingerprint(mention.requestId)
  const stamp=retestStamp(browser.room,r,project)
  const revisions=approvalFor(browser.room,r).permissionRevisions
  const reason=blocked||(state.foreign?'不能复用其他会话的授权。':
    !state.hasPlan?'本会话没有可复用的已批准用例。':
    state.config.tester!==tester?'上次批准的测试成员与本次点名不同。':
    tester===r.leader?'负责人没有独立的测试分工，请在此确认验收范围。':
    state.paused?'上次验收已暂停，请先核对执行记录。':
    state.config.repairRun?'上次验收包含开发返工授权，请重新选择范围。':
    !stamp||!prior||project.version!==state.version||project.approved.hash!==prior.hash||
      fingerprint(state.config.permissionRevisions??null)!==fingerprint(revisions)?changed:
    browser.db.get('SELECT 1 FROM qa_quick_retests WHERE session=? AND source=?',r.session,source)?'该条复测请求已处理，请查看原任务。':'')
  if(reason){proposal.quickReason=reason;return}
  proposal.requested=true
  proposal.quick={source,stamp,token:randomUUID(),expires:Date.now()+30000}
  return proposal.quick.token
}
export function cancelRetest(proposal,reason=expired){
  delete proposal.quick
  proposal.quickReason=reason
  proposal.requested=false
}

// Consume the one-shot code synchronously before any async checks. A reload,
// agent tool, refreshed form or duplicate submission cannot issue a new one.
export async function redeemRetest(proposal,p,choose){
  const quick=proposal?.quick
  need(quick&&quick.expires>Date.now()&&proposal.id===p.id&&quick.token===p.token&&
    proposal.anchor===p.anchor&&proposal.mention.requestId===p.requestId,expired)
  delete proposal.quick
  try{
    return await choose({op:'chooseProject',id:proposal.id,reuse:true,confirmed:true,hash:proposal.prior.hash},quick)
  }catch(e){
    cancelRetest(proposal,e instanceof Notice?e.message:'无法核实上次的用例及资料，请重新确认。')
    return {action:'choose',id:proposal.id,name:proposal.name,quickReason:proposal.quickReason}
  }
}
export async function verifyRetest(browser,r,quick,hash){
  const project=projectFor(browser,r)
  need(retestStamp(browser.room,r,project)===quick.stamp&&project.approved.hash===hash,changed)
  const {plan}=await scanApproved(browser.room,r,project,project.baseline)
  need(!plan.review&&plan.hash===hash&&!plan.limited&&plan.design.cases.length,
    '代码、模块或所选资料版本已变化或无法完整核实，请重新确认。')
}
export function claimRetest(browser,r,quick,request){
  need(retestStamp(browser.room,r,projectFor(browser,r))===quick.stamp,changed)
  need(browser.db.sql('INSERT OR IGNORE INTO qa_quick_retests VALUES(?,?,?,?,?)',
    r.session,r.bindingId,quick.source,JSON.stringify(['user','qa-launch-'+request]),quick.stamp).changes,
    '该条复测请求已处理，请查看原任务。')
}
