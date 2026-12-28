# 主会话人工操作与已读归档

## 主任务进度和异常处理

1. 在左侧团队会话行点击状态标记，选择「进行中」「暂缓」「已完成」或「自动」。长线任务选「进行中」后，单轮结束不会取消标记。选「暂缓」只改标记，正在执行的任务照常运行。真实运行、失败与待处理数量仍会提醒。恢复「自动」后根据执行记录和未处理事项显示状态。
2. 进入主会话，处理卡位于输入框上方。点「稍后处理」后，可在「待你处理」或右侧「概览 → 负责人待办 → 在主会话处理」重新打开。常规确认卡为青绿色边框，异常卡为琥珀色边框。
3. 「失败原因」展示校验要求和缺失的证据。「实际执行」展示接单情况、最后进度、工具回执与可读取的交付。「解决建议」按异常种类列出核对办法。「完整日志」按每页 50 条倒序读取脱敏事件，不含原始命令参数、密钥、模型原始输入或完整输出。旧版本已经截掉的记录无法恢复。
4. 对结果不明的命令，不会在后台重跑。可选「请负责人核对现有记录」，编辑预填内容后再发送。只读核对文件只在原分工具备条件时提供，外部操作是否完成仍需核实。问答选择「不再跟进，归档待办」会收起该问题下的待办，保留原失败状态。计划失败可在主会话检查对应步骤和后续依赖。
5. 失败、超时与验收卡最下方有「请输入回答」。可输入文字、粘贴截图、预览和移除，回车发送，Shift + Enter 换行。主会话已有草稿时不会覆盖。回答发给负责人，不会替代验收、授权或重试确认。多个失败步骤请先选对应步骤。
6. 要让负责人复验，请选「补充并重验」，逐项填写依据，可选附截图。确认现有交付足够时，选「人工验收并继续」。图片最多 3 张，支持 PNG、JPEG，每张原图最大 6 MiB，发送前压缩。复验图提交后由 DSH 附件库保存，复验失败也可能保留。请先遮盖敏感内容。负责人模型需支持图片，附图复验还需要读图权限。
7. 团队级授权统一在「工具 → 配置中心 → 团队默认 → 负责人默认授权」中调整。主会话授权卡仍有「本会话默认允许」，不会改变其他会话。

## 使用方式

- 在团队主会话的输入框上方切换「问答轮次」和「整体计划」。在整体计划中选择「新建计划」或「计划操作」来安排工作。需要修改、确认或推进时，直接在该处处理。分步计划在右侧展示简短状态、步骤图和协作图，可查看历史轮次、展开图或定位到原消息。
- 需要介入时，主会话输入框上方出现选择卡。多条请求可切换查看。点「稍后处理」收起当前这批提醒，再点「待你处理」可重新打开。新到的事项仍会提醒。成员会话、插件管理页面和其他团队会话不会弹出该卡。
- 普通委派可选「仅允许本次」「本会话默认允许」「拒绝本次」。本会话授权可以撤销，保存后只适用于同一会话绑定、团队和负责人档案版本。团队级默认委派权限可在团队设置中单独修改。要单独确认的操作、交付审批和 DSH 工具授权仍按各自规则执行。已被拦截且未生成审批请求的派单需要重新发起，避免自动重复执行。
- 自动验收未通过时可核对失败原因，补充依据后提交复验，也可人工确认当前交付后继续。保留原验收记录，按依赖启动后续步骤。其他执行失败可用操作取决于该步骤的状态和权限。停止计划会保留历史记录。
- 「负责人待办」中的普通问答在最终答复末尾于前台主会话连续可见 1.8 秒后自动归档。切走会话、遮挡或折叠不计入阅读。归档只移动提醒，原答复、交付状态和执行记录保留。手动恢复后同一版本不会再次自动归档。新的交付、审批或告警可再次提醒。
- 仍在执行、需要补充、要求人工验收、存在操作风险或属于分步计划的事项会保留。系统无法判断已读或无法确定是普通问答时也会保留。回执发送失败时，仅在再次满足可见条件后重试一次。

## 本次验证

在临时 DSH 工作区中使用 Chrome 和模拟模型执行以下场景。测试仅使用测试数据，未连接实际生产项目。

| 脚本场景 | 核对内容 |
| --- | --- |
| `read143` | 另一会话收到答复不归档，回到原会话阅读后归档，恢复并刷新后仍保留，交付没有被代为验收 |
| `session143` | 同团队不同主会话分别授权，本会话后续委派沿用选择，最终交付仍需审批，撤销后重新询问 |
| `consent` | 主会话底部显示委派授权，稍后处理、重新打开和交付审批可用 |
| `approval` | 需要用户授权的修复任务保留暂停状态并支持批准 |
| `unblock` | 自动验收失败后分开验证补充复验、人工确认继续及停止，检查后续步骤没有重复运行 |
| `step143` | 主会话逐步验收、推进、回退、归档与状态同步 |
| `change` | 变更登记、历史轮次和计划状态 |

对应浏览器脚本为 `tests/check-read143.mjs`、`tests/check-progress97.mjs` 和 `tests/check-picker.mjs`，由 `tests/stress-host.mjs` 在隔离目录运行。另有服务端、组件和事件计时回归测试。浏览器场景使用可重复的模拟答复，不覆盖真实模型对任意自然语言的判定。

## 附录 · 改造前排查记录

以下为改造前的代码位置、风险与当时待验证项，供维护时追溯。原控件位置、行号和脚本选择器可能已变化，当前入口与实测范围以上文为准。

### 判断用户是否需要介入

按原问题归集待处理事项，主会话保留简短原因和处理入口，具体选项放在弹窗里。用户选择稍后处理后仍能找到原事项。右侧分步计划只显示图及图上功能，文档、确认表单和分工控制都要核查是否仍会进入右栏。

- `plugin/inbox-model.js` 的 `leaderInbox80` 按原问题聚合分工、计划、追加和交付。可复用 `pending`、`rows`、`plans`、`follow`、`ready`，并参考其对已替代分支、已停止任务、已删除消息和已归档待办的过滤。归档待办只收起提醒，不能代表用户批准了操作。
- `plugin/session-activity.js` 的 `pendingActivity` 还识别变更选择、待验收、待推进、待归档与待核对的计划。侧栏计数按问题合并，不能直接当作弹窗条数。一次提问可能有多个不同成员的独立审批。
- 排查初期的 `frontend/composer/approvals.js` 主要从审批槽位、确认型暂停、部分草案、步骤授权原因和近期派单失败生成提示。以下清单同时列出其他来源。具备某个按钮并不等于需要主动打断用户。

### 计划之外的人工操作

| 场景 | 识别依据及已有入口 | 需要核对的选择 |
| --- | --- | --- |
| 发送前无法确定关联任务 | `frontend/composer/target-picker.js` 的 `ambiguous79`、`gate79`、`TopicDock79` | 选择原任务、作为独立问题或关闭后继续编辑。仅在用户已按发送且草稿版本一致时恢复原发送操作 |
| 模型、附件检查未通过或发送异常 | `frontend/composer/main-delivery.js` 的 `MainDelivery96`，`data.mainDelivery.items` | 重新检查、切换至负责人模型、恢复文字或忽略。已进入执行的消息只核对原记录。恢复文字不能自动重发，附件需重新添加。历史异常与新失败分开 |
| 派发前需要确认范围或补充信息 | `frontend/chat/contract.js` 的 `contract93`、`TaskContract93`，检查 `intent.requiresConfirmation`、`intent.state === 'confirm'`、`scheduler.state === 'blocked'` 和负责人 `leaderReview.action === 'ask'` | 展示实际问题，补充说明或在允许时撤销登记。没有任何成员分工时也可能触发。已有草稿、引用或输入法组合文字须保留 |
| 指定成员不唯一或委派被拒 | `plugin/delegation-scope.js` 的 `ambiguous`，`frontend/chat/change-receipt.js` 的 `requirementNotices`，`plugin/group-chat.js` 的 `dispatchAlerts` | 明确成员或操作目标、查看权限设置、稍后处理。默认委派权限与本次写入、发布授权分别核对。不能自动重放失败请求 |
| 暂停、停止或解除限制的对象不明确，指令执行失败 | `data.workNotices` 中有 `choices` 或 `failed` 且有 `version`，`frontend/tasks/controls.js` 的 `WorkNotice1201` | 选择目标、取消本次指令或重新核对并执行。指令尚未生效时可能没有对应的 `workControls` |
| 需批准修复或恢复已暂停工作 | 同文件的 `WorkControls`，检查 `mode`、`scope`、`confirmation`、`released` 和 `version` | 按范围批准、单独继续或全部继续。用户主动暂停时保留恢复入口。停止后解除限制不会自动重试已取消的分支 |
| 追加要求待归属、追查或修复未启动 | `frontend/chat/followups.js` 的 `Followup62`，检查 `state === 'choose'`、`restorable`、`blockedReason` 及原任务是否还在等待负责人 | 选择原问题、不追加、恢复接续或核对原回复。修复与独立回归各自可能需要审批。已被替代的追查不能再次触发 |
| 委派与最终交付审批 | `frontend/tasks/overview.js` 的 `TaskView`，按 `thread`、`run`、`waiting.slot` 读取详情 | 批准、拒绝、填写备注。若 `waiting.controlHeld` 禁止批准，需能核对暂停原因并转到正确的解除入口。更换槽位后清空旧备注 |
| 分工失败、中断、回执未确认 | `frontend/tasks/controls.js` 的 `GroupControls`，`frontend/tasks/alerts.js` 的 `RunAlert80`，检查 `receipt.actions`、`recovery.allowed`、`mayVerify` | 依据服务端能力提供核对修改、仅继续剩余工作、重试、改派、接管或返工。先核对已写入内容和未知结果。执行较慢时延期是可选项 |
| 负责人汇总失败、结论或证据待核对 | `plugin/summary-alerts.js`、`frontend/composer/main-delivery.js` 的 `review`，另查 `summaryGap`、`summaryReview`、`leaderTasks.items` | 按批次处理 `summaryAlerts`。可重试时重新检查汇总，否则核对原交付或忽略提醒。缺少依据时保留补充入口，不重复派发成员任务 |
| 原问题交付待验收 | `round.prompt.delivery80` 存在且未关闭，`frontend/delivery/acceptance.js` 的 `DeliveryClose80` | 确认归档、选择分工提出修改或稍后处理。已自动结束的交付可主动重新打开。核对交付版本、修订号和缺失文件 |

### 分步计划与图上的入口

| 场景 | 定位与复核重点 |
| --- | --- |
| 新草案、追加、基于原交付的后续计划 | `plugin/group-workflow.js` 第 375、483 行可产生 `u:`、`r:`、`w:` 三类锚点。检查 `draft`、`basis.error`、委派权限和逐步验收冲突，保留确认、调整、丢弃和允许时跳过的选择 |
| 多个计划或分项都能接收同一要求 | `frontend/chat/change-receipt.js` 的 `ResolveRequirement135` 单独消费 `data.requirementChoices`。选择目标、重试登记或忽略。过期目标禁用，保留同一消息中尚未处理的其他条款 |
| 当前步骤已验收后又有变更 | `frontend/chat/requirements.js` 的 `stepDecision`、`IncludeStepQuestion` 按当前阶段和来源定位。确认采纳新要求或沿用已验收版本。普通讨论仅提供主动纳入入口 |
| 步骤失败、验收未过、资料版本变化 | `frontend/chat/task-card.js` 的 `planRecoveryAlert`、`frontend/tasks/controls.js` 的 `QualityReview`、`frontend/workflow/plan.js` 的 `MaterialReview`。区分补依据重验、人工验收、核对版本、预览重跑范围。过期依据不能直接放行 |
| 步骤验收、推进、回退后返回、最终归档 | `frontend/workflow/plan.js` 的 `stageControl` 和 `reviewStep`。按 `focus.following`、`ready`、`accepted`、`returning`、`next` 判断。即使 `state === 'done'`，也可能还要验收或归档。提交流程需匹配阶段、版本、修订号和资料凭据 |
| 图内残留的文字和分工操作 | `frontend/workflow/plan.js` 的 `detailGraph` 在 `frame.source` 存在时走 `turnDetail`，需单独检查原文、负责人回复和执行日志。另查 `frontend/workflow/graph.js` 的 `FlowMenu` 是否通过 `manage` 带入暂停、停止等分工操作。内嵌、全屏、历史轮次和从消息跳转都需覆盖 |

### 容易混淆的边界

- `plugin/group-workflow.js` 的并行名额、成员空闲、前置步骤等待，以及 `plugin/inbox-model.js` 的负责人自动重试，都可能自行解除。只显示进展，避免对每一个下游等待步骤重复弹窗。
- 独立工作区任务另有 `plugin/attention.js` 的 `unclaimed`、`verification`、`code` 等提醒。对应 `frontend/tasks/window.js`、`frontend/tasks/stage-controls.js` 和 `frontend/projects/review.js`。认领、恢复、验证和合入各有独立权限与版本，需与群聊分工区分。提醒已读不能代替审批或合入。
- 主动维护类操作包括团队设置、知识导入、定时任务启用和历史整理。保留操作时的确认流程，避免把所有可用操作都算作任务受阻。定时任务 `needsReview` 的成员、权限或时区变化可在 `frontend/manager/automation.js` 核对。

### 回归测试缺口

1. `tests/check-progress97.mjs` 的 `--consent143` 覆盖委派、稍后、重开、最终审批。还需核对并发审批的下一项、拒绝、失效槽位、逃逸键关闭、只读会话、切换绑定、其他弹窗占用和后台会话回到前台。稍后处理一项时不得漏掉新到事项。
2. `tests/check-progress97.mjs` 的 `--unblock143` 与逐步验收段、`tests/check-picker.mjs` 第 523、1353、1476、1490 行及 `tests/check-worker-monitor.mjs` 第 91、101 行依赖原位置或按钮。复核选择器能分别验证主会话提示、弹窗可操作和右栏无表单。右栏仍应能缩放、展开、切换步骤和暂停回放。
3. `tests/contract93.test.mjs`、`tests/leader-inbox81.test.mjs`、`tests/combined138.test.mjs`、`tests/sidebar-inbox97.test.mjs` 有状态或组件用例。另需串联验证无分工的澄清、工作指令选择、多条款归属、恢复接续、汇总失败和整题交付验收，确保不打开右栏也能处理。
4. 在弹窗已打开时变更分工版本、重派成员、撤回原消息或改变资料版本。核对旧表单无法提交、草稿未被覆盖、同一操作没有重复发出。发送前检查只挂载一次，尤其留意 `MainDelivery96` 注册的 `gate79`。
