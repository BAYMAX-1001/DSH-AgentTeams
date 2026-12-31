// A tool error may contain prompts, arguments or secrets. Only display
// fixed diagnostics. Never use a message or a historical event as a grant.
export const dispatchReasons={
  interruptedFile:'同一文件的原分工已中断，本次派单未提交。请先核对原分工和文件。单独派单时，在主会话 @成员 并写明具体文件，按提示核对占用。',
  pendingWrite:'写入回执缺失，本次派单未提交。请先在原团队会话重新读取并核对文件。',
  busyFile:'其他分工正在修改文件，本次派单未提交。文件释放后请核对任务进度，避免重复派发。',
  dispatchFailed:'DSH 没有返回可识别的派单原因。请展开本轮执行日志查看失败的工具调用，核对是否已接单。',
  conversation:'负责人处于仅对话模式，请先在智能体档案中调整工具权限。',
  grant:'负责人尚未获得本团队的委派权限。可为当前会话开启默认允许，其他会话不变。',
  operation:'需要单独授权的操作已合并，请在主会话的「操作授权」中核对操作和目标。若未显示，请补充明确的授权范围和发布环境。',
  forbidden:'用户已明确禁止本次操作。默认委派授权不会改变这项限制。',
  confirmation:'本次操作需要你确认，请在原问题下明确可执行的范围。',
  permission:'当前工具权限或审批规则不允许本次操作。请核对本轮工具授权和审批记录。',
  direct:'本轮没有可用于派单的用户指令。请在主会话发送要完成的任务和范围，历史消息不能代替本轮指令。',
  scope:'本次任务范围尚未确认或已暂停。请先回答待确认问题，或在主会话恢复该任务。',
  solo:'原要求指定负责人亲自处理，未转派给其他成员。如需委派，请在主会话明确更改要求。',
  readOnly:'原要求只允许分析，当前分工包含修改。请改为只读排查，或明确允许修改的范围。',
  receipt:'当前轮次正在核对成员回执，不能借回执新派任务。请核对原交付，另有任务请在主会话发出新指令。',
  member:'未匹配到唯一可用的固定成员。请检查成员名称、启用状态及是否重复委派给本人。',
  disabled:'目标成员已停用或被移出团队。请启用成员或指定其他成员。',
  designated:'分工与用户指定的成员不符。请在主会话用唯一名称明确由谁执行。',
  incomplete:'派单内容不完整或格式不正确。请负责人检查成员名称、任务内容和每批 1 至 3 项的限制。',
  model:'当前模型在 DSH 中不可用。请核对成员的模型配置和服务连接。',
  vision:'成员当前模型不支持本次图片输入。请改派给支持图片的成员。',
  budget:'成员、团队或模型的用量预算已用尽。请核对用量和预算上限。',
  price:'设置了费用预算但模型缺少单价，请先补全模型单价。',
  stale:'会话、负责人或团队配置已变化，请回到当前团队主会话重新核对分工。',
  duplicate:'本次请求已有相同分工，已拦截重复派单。请先查看原任务。',
  planned:'本次请求已有多步计划，请在原计划中调整分工。',
  draft:'当前只允许拟定草案。请先确认计划，再启动分工。',
  limit:'本条消息已达分工上限，请在主会话确认剩余任务后继续。',
  refused:'你已拒绝本次委派，未执行。需要继续时请重新提出任务。',
  cancelled:'本次派单确认已取消，未执行。需要继续时请重新提出任务。',
  unavailable:'DSH 暂时无法打开派单确认。可先开启本会话授权，再请负责人继续原任务。',
  hostDisabled:'DSH 已关闭本会话的工具审批，需要审批的派单会被自动拒绝。请检查本会话的 DSH 工具权限。团队操作授权不能更改此设置。',
  operationSkipped:'本次操作授权未完成，分工尚未提交。请重新发起分工并答完授权范围和发布目标。',
  operationUnavailable:'DSH 原生问答暂时不可用，本次操作未获授权。恢复后请重新提交原分工。',
  operationDenied:'本次操作已被明确拒绝，未提交对应分工。',
  host:'DSH 已拒绝本次工具调用。请检查宿主的工具授权，团队默认委派权限无法替代它。',
  pending:'相同的派单确认正在等待处理，请先回答当前问题。'
}
export function dispatchReason(value){
  const reason=String(value||'').slice(0,1400).replace(/^(?:(?:Error|Notice|ToolError|Tool execution failed):\s*|["\s])+/i,'')
  if(/^同一文件已有并行修改/.test(reason))return /原分工已中断/.test(reason)?'interruptedFile':'busyFile'
  if(/^写入回执待核对/.test(reason))return 'pendingWrite'
  if(/仅允许文本|仅文本和图片对话|仅对话/.test(reason))return 'conversation'
  if(/仅可按本轮用户的明确请求|请从团队群发起请求|缺少本轮用户|没有明确的?(?:派单|委派|用户|执行)?指令/.test(reason))return 'direct'
  if(/已拒绝本次委派/.test(reason))return 'refused'
  if(/派单确认已取消|approval .*cancelled/i.test(reason))return 'cancelled'
  if(/无法打开派单确认/.test(reason))return 'unavailable'
  if(/相同的派单确认/.test(reason))return 'pending'
  if(/approval prompts are disabled|approvals? (?:are |is )?disabled|审批(?:提示)?(?:已|被)?禁用/i.test(reason))return 'hostDisabled'
  if(/^已跳过操作授权/.test(reason))return 'operationSkipped'
  if(/^操作未获授权，.*原生问答不可用/.test(reason))return 'operationUnavailable'
  if(/^已拒绝本次操作/.test(reason))return 'operationDenied'
  if(/user rejected tool|permission denied|approval denied|user denied|user declined|rejected by (?:the )?user/i.test(reason))return 'host'
  if(/亲自处理|不可转派|不要转派/.test(reason))return 'solo'
  if(/任务回执仅|正在核验成员回执|不能在回执中重新派单/.test(reason))return 'receipt'
  if(/未授权委派|未获委派权限|未授权唤醒空闲成员|委派授权已失效|已获委派权限的负责人/.test(reason))return 'grant'
  if(/本次群聊中已启用的固定成员|未找到指定成员/.test(reason))return 'member'
  if(/已停用或|成员已移出/.test(reason))return 'disabled'
  if(/用户指定的成员|唯一确定指定成员/.test(reason))return 'designated'
  if(/只要求分析|不能扩大到修复/.test(reason))return 'readOnly'
  if(/已提交相同分工|同一成员已有相同分工|重复请求内容不一致|重复提交同一项任务/.test(reason))return 'duplicate'
  if(/本次请求已有计划/.test(reason))return 'planned'
  if(/本次只拟草案|计划有待确认的草案|已关闭自动多步计划/.test(reason))return 'draft'
  if(/接力上限/.test(reason))return 'limit'
  if(/请填写必填项|一次可派发|派单内容过长|请提供历史附件所属|验收条件|invalid (?:tool )?(?:input|arguments)|validation failed/i.test(reason))return 'incomplete'
  if(/模型未在 DSH 中启用|不支持所选推理强度|模型不可用/.test(reason))return 'model'
  if(/模型不支持图片|没有可接收图片/.test(reason))return 'vision'
  if(/已达到 (?:Token|费用)预算/.test(reason))return 'budget'
  if(/填写该模型单价/.test(reason))return 'price'
  if(/群聊或成员已变更|团队会话或派单已变更|授权确认已失效|负责人配置已更新/.test(reason))return 'stale'
  if(/^用户已禁止/.test(reason))return 'forbidden'
  if(/发布|推送|提交|外发/.test(reason)&&/获准|授权|批准|目标环境|目标不明确|等待你确认/.test(reason))return 'operation'
  if(/尚待确认或已暂停|已暂停后续操作/.test(reason))return 'scope'
  if(/待确认|等待明确批准|等待你确认|请用户确认/.test(reason))return 'confirmation'
  if(/权限|未授权|未获准|授权已|审批|批准|禁止切换远程执行主机|无权操作/.test(reason))return 'permission'
}
