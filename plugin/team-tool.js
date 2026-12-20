import { getTeamsState } from './state.js'

export function installTeamTool(ctx, teamId) {
  const single=ctx.tools.register({
    name: 'team_dispatch',
    description: '把任务交给固定团队中的一位成员执行，并等待并返回该成员的最终文字结果。成员必须来自本团队名单；每次发起独立任务，所需资料须写入任务说明。待审批不等于完成，不要重复提交。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['member', 'task'],
      properties: {
        member: { type: 'string', description: '团队成员名称，必须与团队名单一致' },
        task: { type: 'string', description: '清楚、可独立执行的任务说明与交付要求' },
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const controller = getTeamsState()?.controller
      if (!controller) throw new Error('智能体与团队服务尚未就绪')
      return await controller.delegate(teamId, args, exec?.signal, exec?.agent?.session, exec?.callId)
    },
  })
  const batch=ctx.tools.register({
    name:'team_dispatch_batch',
    description:'为多名成员发起同一个协作项目，成员可并行工作、互相提问。task 为整体需求，tasks 按依赖顺序排列，每名成员一次，after 只填排在前面的成员名。如需写文件，请在各任务的 writeScopes 里声明相对路径。不要分派给自己。等待验收或用户审批，不重复提交。',
    parameters:{
      type:'object',additionalProperties:false,required:['task','tasks'],
      properties:{task:{type:'string'},tasks:{type:'array',items:{
        type:'object',additionalProperties:false,required:['member','task','after'],
        properties:{member:{type:'string'},task:{type:'string'},after:{type:'array',items:{type:'string'}},
          writeScopes:{type:'array',items:{type:'string'},description:'计划写入的相对文件或目录，最多 16 项'}}
      }}}
    },
    output:{schema:{type:'string'},render:(_,value)=>[{type:'text',text:value}]},
    async execute(args,exec){
      const controller=getTeamsState()?.controller
      if(!controller)throw new Error('智能体与团队服务尚未就绪')
      return controller.delegate(teamId,args,exec?.signal,exec?.agent?.session,exec?.callId,true)
    }
  })
  return ()=>{batch();single()}
}
