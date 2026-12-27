import test from 'node:test'
import assert from 'node:assert/strict'
import {leaderRoute} from '../plugin/leader-routing.js'

const route=(text,options)=>leaderRoute(text,{policy:{autoPlan:true},names:['甲','乙','Alice','Bob'],...options})
function expect(mode,texts,options){
  for(const text of texts)assert.equal(route(text,options)?.mode,mode,text.slice(0,90))
}

test('127 routing reproduces review cases 28–32',()=>{
  expect('answer',['介绍一下这两个模型的区别','不用分工，告诉我这两个版本有何区别','不要委派，解释这两个模型的区别'])
  expect('collaborate',['让甲和乙分别分析优缺点'])
  expect('plan',['先排查订单遗漏原因，然后修复，再测试'])
})

test('127 objects and questions about roles, teamwork or dependencies are not assignments',()=>{
  expect('answer',['分别介绍这三个版本','这两个模型分别适合什么任务？','比较甲和乙的优缺点','两位成员有什么区别？',
    '甲和乙分别负责什么？','这两名成员各自的调查结果有什么区别？','分工和并行有什么区别？','依赖关系是什么？',
    '如何先排查问题再修复？','What is a DAG?','Compare the two models.','What is the difference between Alice and Bob?'])
  expect('lookup',['请分别检查这两个文件','核对甲和乙分别提交的两份数据','查一下这两位成员的排班',
    '请甲核对乙的两份报告','核对 3 个接口的结果，分别给出结论','Check both versions separately.',
    'Ask Alice to check Bob’s two reports.'])
  expect(undefined,['给这两个按钮换色','修复这两个文件','尝试另一个方案'])
})

test('127 parallel work needs actual workers or an explicit collaboration request',()=>{
  expect('collaborate',['安排两位成员分别核对','让 3 名成员并行检查订单','请两人分别分析优缺点','请分工完成数据核对',
    '甲排查订单，乙检查发票','@甲 @乙 分别核对金额','甲负责接口，乙负责数据','让甲和乙分别介绍两个模型','分别委派甲和乙调查',
    'Ask Alice and Bob to compare both models.','Have two agents review the changes independently.',
    'Alice checks the logs, Bob reviews the tests.'])
  expect('collaborate',['让林一和林二分别调查','Ask Alice and Bob to check the data.'],{names:[]})
})

test('127 explicit limits override defaults, preserve an allowed lookup and keep follow-ups on the original work',()=>{
  const plan={policy:{progress:'plan',autoPlan:true}}
  const solo=['我只要你回答，甲和乙分别负责什么？','你自己排查，再修复','请勿分派，核查这两份记录',
    '不需要分工，解释区别','无需委派，先排查再修复','只由你来回答','Do not delegate. First investigate, then fix.',
    "Don't delegate to Alice or Bob.",'Just answer the question.','Please handle it yourself.']
  expect('answer',solo,plan)
  expect('answer',['让甲和乙分别分析','先排查再修复'],{...plan,canSend:false})
  expect('lookup',['只让甲检查，别让乙参与','不要让乙排查，只让甲核对','只排查原因，不要改代码',
    '让甲调查，禁止修复','Ask Alice to investigate, but do not ask Bob to fix it.'])
  expect('collaborate',['让甲和乙分别排查，不要修改任何文件'])
  expect('follow',['先排查再修复','仍由甲和乙处理','不要再委派，告诉我结果'],{hasWork:true})
  assert.match(route('不要再委派，告诉我结果',{hasWork:true}).hint,/不转派/u)
  assert.match(route('让甲和乙重新排查',{hasWork:true,canSend:false}).hint,/不转派/u)
})

test('127 ordered execution respects the session plan switch and does not promote routine reporting',()=>{
  const staged=['先由甲排查，再由乙修复','甲和乙并行排查，完成后再汇总','先检查 → 修复 → 回归测试',
    '按依赖关系拟定整体计划','First investigate, then fix and test.','Ask Alice to inspect the logs, then have Bob fix the bug.']
  expect('plan',staged)
  expect('collaborate',staged,{policy:{autoPlan:false}})
  expect('collaborate',staged,{policy:{autoPlan:true,progress:'qa'}})
  expect('lookup',['先核实订单再告诉我原因','先核查记录，然后给出依据','Check the files, then tell me what you found.'])
  expect('answer',['先介绍模型再比较两个版本'])
  expect('plan',['核对两份数据'],{policy:{progress:'plan'}})
})

test('127 only the current author’s instructions contribute to a suggestion',()=>{
  const work='让甲和乙分别排查，然后修复'
  const pasted=['> '+work,'\x60\x60\x60text\n'+work+'\n\x60\x60\x60','“'+work+'”','「'+work+'」','日志：'+work,
    '附件内容：\n'+work,'转发消息：'+work,'2026-11-01 12:00 [INFO] '+work,'[文件 '+work+'.md]',
    '[图片 '+work+'.png]','Example: Ask Alice and Bob to investigate.','Attachment: '+work]
  expect(undefined,pasted)
  expect('answer',pasted.map(p=>'两个模型有什么区别？\n'+p))
  expect('lookup',['请核对两份数据\n\n回复 · 甲\n'+work,'查一下“不要转派”这句话的来源',
    '日志：'+'x'.repeat(4000)+'\n'+work+'\n我的要求：核对数据','Please check the "do not delegate" message.'])
  expect('collaborate',['“不用分工”是原话。让甲和乙分别核对','示例：不要委派\n\n让甲和乙分别核对'])
})

test('127 overlapping, punctuated and repeated roster names identify distinct actors only',()=>{
  expect('lookup',['让甲乙核对两份报告'],{names:['甲','乙','甲乙','甲乙']})
  expect('lookup',['请小明核对这两个模型'],{names:['小','小明']})
  expect('lookup',['Ask Bob to check the data.','Ask A to check the data, A should review the logs.'],{names:['A','B']})
  expect('collaborate',['Ask A and B to check the data.'],{names:['A','B']})
  expect('collaborate',['请甲+和乙(2)分别核对'],{names:['甲+','乙(2)']})
  expect('lookup',['请对订单和发票分别核对'],{names:[]})
})
