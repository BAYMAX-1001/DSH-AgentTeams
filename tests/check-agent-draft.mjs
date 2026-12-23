import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'

export async function checkAgentDraftLocal({api,model}){
  const generate=(requirement,more)=>api('generateAgent',{provider:'lab',model,requirement,...more})
  const request='我想创建一个写作助手。'
  const first=await generate(request)
  assert.ok(first.questions?.length,'expected clarification on vague writing needs')
  console.log('Local model questions',first.questions)
  const answers=first.questions.map(({question,options})=>({question,answer:options[0]}))
  const result=await generate(request,{answers,supplement:'交付时必须使用标题“修改清单”。'})
  assert.ok(result.profile?.name)
  assert.match(result.profile.role,/修改清单/)
  console.log('Local draft',result.profile.name,result.profile.role.slice(0,140))
  const direct=await generate('创建一名叫“中文校对员”的智能体。工作是为中学生校对输入的中文作文，只纠正错别字，使用简体中文。只输出原句、改后句、改动理由三列表格。仅对话，不用任何工具。')
  assert.equal(direct.profile?.name,'中文校对员')
  assert.equal(direct.profile.policy,'none')
  assert.equal((await api('list')).profiles.length,0)
  console.log('Local direct draft verified. No profiles saved.')
}

// Drive the real Web plugin against the temporary fixture provider.
export async function checkAgentDraft({send,read,until,click,button,api}){
  const query=s=>'document.querySelector('+JSON.stringify(s)+')'
  const type=async(s,text)=>{
    await click(query(s))
    await send('Input.insertText',{text})
  }
  const select=async(label,index)=>{
    await read('(()=>{const el='+query('select[aria-label="'+label+'"]')+';el.selectedIndex='+index+';el.dispatchEvent(new Event("change",{bubbles:true}))})()')
  }
  const shot=async stage=>{
    const png=await send('Page.captureScreenshot',{format:'png'})
    await writeFile('.sandbox/agent-draft-'+stage+'.png',Buffer.from(png.data,'base64'))
  }
  const profiles=async()=>(await api('list')).profiles
  const start=(await profiles()).length
  const open=async text=>{
    await click(button('AI 创建智能体'))
    await type('.at54-request',text)
    await select('生成模型',1)
    await until(button('分析需求')+'?.disabled===false')
    await click(button('分析需求'))
  }
  const enter='[...document.querySelectorAll("button,a,[role=button]")].find(e=>e.clientWidth&&e.innerText.trim()==="智能体与团队")'
  await click(enter)
  await until(button('AI 创建智能体')+'?.disabled===false')
  await open('我想要一名需求评审助手，帮我找出设计文档里遗漏的场景。')
  await until('document.querySelectorAll(".at54-question").length===2')
  assert.equal(await read(button('生成智能体草稿')+'.disabled'),true)
  await click(button('全部采用推荐'))
  await shot('questions')
  await click(query('input[name="answer-1"][value="-1"]'))
  await type('.at54-question textarea','按业务模块分组，附上验收标准')
  await type('.at54-form label.at-field textarea','只用中文')
  await click(button('生成智能体草稿'))
  const preview=query('.at54-preview')
  await until(preview+'!=null')
  await shot('preview')
  const role=await read(query('.at54-preview textarea')+'.value')
  assert.match(role,/开发和测试人员/)
  assert.match(role,/按业务模块分组，附上验收标准/)
  assert.match(role,/只用中文/)
  assert.doesNotMatch(role,/按优先级列出建议/)
  assert.equal((await profiles()).length,start)
  await click(button('调整需求'))
  await until(query('.at54-question textarea')+'?.value==="按业务模块分组，附上验收标准"')
  await click(button('返回原草稿'))
  await select('绑定模型',2)
  await click(button('保存智能体'))
  await until(query('.at-grid')+'?.innerText.includes("需求评审助手")')
  const saved=await profiles()
  assert.equal(saved.length,start+1)
  const agent=saved.find(a=>a.name==='需求评审助手')
  assert.equal(agent.model,'vision')
  assert.equal(agent.role,role)
  assert.equal(agent.policy,'read')
  console.log('Suggested choices + freeform + extra instructions → preview → revise → save verified')
  await open('只写中文测试报告，不需要追问')
  await until(preview+'?.innerText.includes("已有同名智能体")')
  await click(button('取消'))
  await until(button('AI 创建智能体')+'?.disabled===false')
  await open('格式恢复测试')
  await until(query('.at54-preview textarea')+'?.value==="整理文档中的操作步骤。"')
  await click(button('取消'))
  await until(button('AI 创建智能体')+'?.disabled===false')
  await open('手动转入测试')
  await click(button('全部采用推荐'))
  await type('.at54-form label.at-field textarea','用中文写建议')
  await click(button('生成智能体草稿'))
  await until(query('.at54-form [role="alert"]')+'?.innerText.includes("输入已保留")')
  await click(button('用已有要求手动填写'))
  await until(preview+'?.innerText.includes("手动填写")')
  const original=await read(query('.at54-preview textarea')+'.value')
  assert.match(original,/手动转入测试/)
  assert.match(original,/开发和测试人员/)
  assert.match(original,/用中文写建议/)
  assert.equal(await read(button('保存智能体')+'.disabled'),true)
  await click(button('取消'))
  await until(button('AI 创建智能体')+'?.disabled===false')
  console.log('Structured failure recovered as text and manual review keeps answers without saving')
  assert.equal((await profiles()).length,start+1)
  await click(button('＋ 新建智能体'))
  await until(query('.at-form h1')+'?.innerText==="新建智能体"')
  assert.equal(await read(preview+'==null'),true)
  console.log('Direct generation, duplicate warning, discard and manual creation verified')
}
