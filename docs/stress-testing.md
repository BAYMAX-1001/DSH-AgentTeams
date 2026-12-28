# AgentTeams 全量回归与压力测试

适用于 v0.142.0 后的工作树。执行前记录 Git 提交、未提交的改动、Node、DSH、Chrome 版本和本次运行批次名。使用 Node 24，真实 DSH 场景还需要本机 DSH 和兼容的 Chrome。所有数据均应来自隔离实例和合成文件。

## 复现方法

在仓库根目录的 PowerShell 中执行以下命令。不要使用生产配置或真实模型密钥。

```powershell
node frontend/build.mjs --check
node --test --test-concurrency=4 "tests/*.test.mjs"
$env:STRESS_REPEAT='20'
node --test tests/stress-collaboration.test.mjs
Remove-Item Env:STRESS_REPEAT
node tests/bench-frontend.mjs
$env:AGENTTEAMS_SUMMARY_STRESS='1'
node --test tests/stress-summary-results.test.mjs
Remove-Item Env:AGENTTEAMS_SUMMARY_STRESS
```

需要每项耗时、结果及源代码位置时用双报告器。NDJSON 文件每行一个测试。参数化循环的检查次数不计为新的 Node 测试。

```powershell
node --test --test-concurrency=4 --test-reporter=spec --test-reporter-destination=stdout --test-reporter=./tests/stress-reporter.mjs --test-reporter-destination=cases.ndjson "tests/*.test.mjs"
```

用本机安装的 DSH 命令行入口运行集成测试。默认路径为仓库的 node_modules/@deepseek-ai/dsh/lib/bin.js，也可设置 DSH_BIN。测试把插件和夹具复制到 .sandbox，在临时 DSH_HOME 中运行。仅使用本机回环地址的模拟模型。每条链路单独启停宿主，耗时包含服务启动、回执等待和截图。不要在同一时刻复用同一通道或用相同的批次名重复输出同一用例。通道 0 至 7 各自使用 39340 + 2 × 通道号及后一个端口。

```powershell
node tests/stress-host.mjs 0 quick core worker extend auto incompatible
node tests/stress-host.mjs 1 history deep100 deep500 cold1000
node tests/stress-host.mjs 2 complete all
node tests/check-profiles-stress.mjs
node tests/check-files-stress.mjs
```

第三条执行运行器中登记的所有宿主用例。最后两项分别独立核验负责人交接、文件菜单与预览，使用端口 39518 至 39521。要分批并行，可在多个终端使用不同通道并传入下列场景名。日志和截图位于 .sandbox/stress-host/批次名。日志开头记录真实执行命令和插件内容哈希，末尾记录退出码。非零或超时都属失败。核对失败发生在模型模拟、浏览器定位、宿主、插件逻辑还是脚本预期后，再用相同场景复测。不要把失败记录覆盖成成功。

## 测试边界与判断依据

| 场景名 | 准备和触发 | 通过条件及反例 |
|---|---|---|
| smoke core nested | 临时宿主加载，创建团队，并发打开、委派、审批、重派、重启，改变宿主允许的嵌套深度 | 主会话复用，审批状态有效，重放没有第二份工单，嵌套受限时有说明 |
| workspace picker draft model settings | 工作区绑定、从入口切换、创建草稿，切换模型和预设 | 当前会话、成员权限和实际使用的模型一致，不吞消息或修改无关团队 |
| plain inbox | 先派 A 后派 B，B 先完成，归档一条并恢复，给原问题追加修复与追问，调整既有计划 | 两个问答独立，待办计数与左侧一致，分支截断准确，追加只进原问题，原分工不重复执行 |
| graph cycle defects navigation popups | 节点菜单、面板标签、需求切换、历史定位及弹层退出 | 单击只看详情，显式定位才跳转，页签、草稿与返回位置保留，弹层可关闭 |
| worker extend leader | 让成员等模型、制造停滞，分别不续时和续时，观察负责人和成员 | 75% 与 90% 告警可见，超时有检查点，续时后同一次运行可在原截止时间之后交付 |
| parallel recovery retry restart checkpoints deadline | 模拟并发启动、进程重启、剩余步骤恢复、重试与时限 | 同一结果不重复消费，保留已提交交付和权限约束，重试次数不超预算 |
| auto stages change effective combined field adoption | 建立三阶段计划，关闭进度页，分阶段追加、改口、确认及撤销 | 满足依赖才推进，主会话展示各阶段交付，旧版本不继续进入下游 |
| approval pause restrict isolation handoff | 待审批、暂停、限定人员，交接前后交换指令 | 审批未完成的分工不能启动，旧授权和另一问题不能被借用 |
| review closure points store table area amount proof | 成员回执包含数字、表格、区域、口径和文件，负责人尝试结案 | 主张必须有对应证据，冲突要求核对，证据充分时正常结束 |
| search versions files repos clipboard followup incompatible | 多版本、同名及跨来源文件，黏贴图片与文档，分别发给负责人和执行成员 | 预览、搜索和版本对应原件，图文模型收到正确附件，纯文本模型提示并保留草稿 |
| history history100 deep100 deep500 deep1000 cold1000 | 实际写入分页历史，跨会话定位早期提问、交付，恢复草稿和附件 | 验证指定消息文本、选中项、视口坐标、返回位置。单列已加载与重新加载耗时，不能只判断出现“已定位” |

## 多智能体高压矩阵

1. **并发重放和乱序交付**。每轮处理 3 条分工的全部 6 种返回顺序，每次同一请求并发提交 8 份，同时穿插另一问题。交替让同一成员或不同成员领取分工。核对分支数、成员、交付集合、通知数量和数据库记录。重启和并发唤醒后仍应只有 4 条执行记录。
2. **依赖拓扑**。每轮分别建立 16 个节点的多路汇合、顺序串联、菱形、同成员、混合依赖计划。轮换 8 名成员，计划最多并行 3 项。每次交付前并发唤醒 3 次，检查每个上游唯一凭据、派发时序、人员互斥和最终状态。混合依赖用独立阶段，避免将组内顺序误认为阶段依赖。
3. **输入边界**。空步骤、重复编号或成员、自依赖、不存在的依赖、职责数量不符、过长任务、展开超限、重复上游均应整体拒绝。8 人并行汇合到与生成编号相似的节点时，全部 ID 唯一且最后一个节点不抢跑。
4. **四轮授权**。11 种指令全排列，逐条对生产、测试、预发、开发四个目标判定。另测改期、撤权、部分失败、带参数的目标、在途变更、并发恢复和重复工具调用，只使用模拟工具。
5. **交付与收尾**。交换平台、地区、金额、增减、计量单位和正负结论。用正确结果和矛盾结果成对验证。长报告超过可核实范围时保留人工核对。实际发送纠正时须只读且不重复。
6. **资料与需求**。改 90 天为 30 天、撤销第二条、恢复原值，检查当前有效要求和原始历史。打乱人员、文件、版本和标题顺序，插入未知人名，验证无串发。检查第 1,024 和 1,025 次变更边界与失败提示，并验证重启后仍阻止未登记的交接。
7. **定位与干预**。在 1,000 轮历史中加载开头 30 个不同问题。模拟宿主滚动偏移、目标一直不可见、切换会话、滚轮与键盘干预。恢复滚动仅在目标会话仍有效时执行，用户干预应终止自动纠偏。

重复次数 R 的协作矩阵执行 11 × R + 1 个 Node 子测试，对应 104 × R + 9 次有效分工。拒绝的批次与重复请求不计入有效分工。单个参数值不是一个独立智能体或一条真实模型调用。

## v0.142.2 分级高压

测试启动前记录宿主版本、源码散列和可用内存。使用上一节的宿主配置，保留隔离进程的日志，不向生产会话写入测试数据。以下命令中每组环境变量只控制对应的测试。为避免改变下一次默认回归的规模，可在单独的终端中运行。

```powershell
$env:INDEX_PRESSURE='1'
node tests/bench-frontend.mjs
$env:STRESS_REPEAT='100'
$env:REPLAY_PRESSURE='32'
node --test tests/stress-collaboration.test.mjs

$env:PLAN_PRESSURE='16,32,64,96,128'
$env:DISPATCH_PRESSURE='128'
$env:WAKE_PRESSURE='48'
node --test tests/stress-scale.test.mjs

$env:PLAN_PRESSURE='128'
$env:DISPATCH_PRESSURE='512'
$env:WAKE_PRESSURE='128'
$env:DAG_PRESSURE='8'
node --test tests/stress-scale.test.mjs

$env:STRESS_CHANGE_COUNT='1024'
$env:AUTH_PRESSURE='1024'
$env:AUTH_HISTORY_DEPTH='5'
$env:CRASH_PRESSURE='32'
node --test tests/storage-scale.test.mjs tests/stress-authorization.test.mjs tests/stress-changes-integration.test.mjs tests/stress-changes.test.mjs tests/1241-focus.test.mjs
$env:AGENTTEAMS_SUMMARY_STRESS='5'
node --test tests/stress-summary-results.test.mjs tests/stress-summary-scale.test.mjs
$env:FAULT_REPEATS='32'
node --test tests/resume-runtime.test.mjs

$env:AUTH_PRESSURE='4096'
$env:CRASH_PRESSURE='128'
$env:FAULT_REPEATS='64'
node --test --test-concurrency=2 tests/storage-scale.test.mjs tests/stress-authorization.test.mjs tests/stress-changes-integration.test.mjs tests/resume-runtime.test.mjs

node tests/stress-host.mjs 0 long cold1000
node tests/stress-host.mjs 1 deep seed1000 seed3000 seed5000 seed10000
```

| 场景 | 施压方法 | 必须断言 |
|---|---|---|
| 同一请求多次到达 | 同时提交相同工单，逆序交付，交替唤醒与恢复，重启 | 每次返回同一组标识，只派三份工作，汇总一次 |
| 链、汇合、随机依赖 | 最多 16 名成员，每批同时触发多次唤醒，混合图使用固定种子打乱依赖和交付顺序 | 并行最多三项，每位成员同时只有一项工作。每个节点在本批之前已收到所有依赖的正确结果，只执行一次。重启后无新增派发 |
| 频繁改口 | 重放每条变更两次，越过容量边界，制造入库失败，重启后处理失败项 | 已登记版本保留，不重复，末条生效。未登记的变更不能让对应步骤静默按旧要求继续 |
| 授权与恢复 | 模拟五轮指令组合，四种目标，重启时并发消耗同一许可 | 撤回有效，跨目标不继承，未执行真实发布，竞争者中仅一次获准 |
| 故障中断 | 将已提交和未提交的记录写入临时 SQLite，事务中途退出子进程。另行注入临时网络故障和权限变更 | 恢复后数据库完整，只保留已提交的数据，未确认操作不自动重复 |
| 批量交付 | 递增至 16,384 条可拆分事实，故意遗漏、篡改或冲突 | 有完整证据才自动收尾，不可安全拆分的输入转待核对 |
| 千轮定位 | 真实 DSH 在模拟模型下顺序发出 1,000 轮，30 次刷新后定位和 30 次已有记录定位 | 分开记录原文可读时间和原生行真实可见时间。后者检查原生行 ID、正文和视口交集 |
| 超长历史 | 在停止后的临时 DSH 数据目录中追加有独立 ID 和校验的事件帧，重启，确认轮数与附件 | 在 3,000、5,000、10,000 轮中远距离选择只加载目标轮，不能声称原生行已定位。逐项验证正文、汇总、返回、草稿、弹层、跨会话、交付及模式切换。确认原生行数量没有膨胀 |

大历史测试中，一轮普通问答通过宿主生成，其余普通问答由脚本构造。初始委派和附件使用宿主执行。超过 1,500 个问题且目标离当前页超过 9,600 个宿主事件时，用主会话里的单轮原文窗口避免全量展开。无法取得事件游标时用轮次距离判断。窗口耗时从触发筛选到原文首次可见，不含重载整个页面。原生定位统计仍将窗口计为回退。不要将两类耗时计算成同一个提速比例。

## v0.142.3 六项缺陷复测

在独立 PowerShell 窗口中运行。最后两项使用前文的 DSH_BIN 和 Chrome，创建临时 DSH 配置。Windows 文件隔离用例需要能在测试工作目录创建临时硬链接。

```powershell
$env:CHANGE_PRESSURE='4096'
$env:EDITOR_PRESSURE='4096'
node --test tests/stress-changes.test.mjs tests/stress-changes-integration.test.mjs tests/requirements139.test.mjs tests/plan-members1423.test.mjs tests/history142.test.mjs
$env:PLAN_PRESSURE='128'
$env:DAG_PRESSURE='12'
$env:WAKE_PRESSURE='128'
$env:DISPATCH_PRESSURE='512'
node --test tests/stress-scale.test.mjs
node tests/stress-host.mjs 0 regression1423 cold1000
node tests/stress-host.mjs 1 replay1423 seed1000 seed10000
```

| 场景 | 核对内容 |
|---|---|
| 导出、查询和统计时间范围 | 六种有序组合分别覆盖 4,096 组数值。分别修改同一范围、对另一范围提要求和只说天数。在两个范围之间无法唯一定位时应出现确认。 |
| 修改可见角色 | 三种替换措辞分别覆盖 4,096 个字段，保留其他列和退款例外。另测「也能看」的追加语义。这里核验的是业务要求文本，未改变 DSH 工具授权。 |
| 撤销最近一次修订 | 在 4,096 组变更里先改低编号项再撤销，核对旧版恢复、高编号项保留、原消息丢失后不会转移目标。在自动推进及逐步验收中核对实际下游输入。 |
| 单步协作人数 | 4,096 次满员换人，检查延迟到达的勾选事件、保存按钮、成员和分工对应关系。单独调用服务端验证 16 人可保存，17、19 人被拒绝。 |
| 首次定位与返回 | 逐轮生成 1,000 轮，分别记录冷、热定位和原文预览。确认旧消息已滚入视口，取消或失败后恢复布局。万轮远距离使用历史窗口，分开记录。 |
| 复杂依赖 | 128 项分工、16 名成员、每批 128 路唤醒，运行串行、汇合及 12 组固定种子混合图。前置全部合格、授权有效的夹具中应只领取校验 128 次，检查重复派发、前置输入和重启恢复。 |

## v0.142.5 成员页签、历史负载与计划控制

在临时 Web profile 运行，设置 DSH_BIN 指向宿主入口。下列命令按 PowerShell 书写，多个 DSH 进程需选不同通道。

~~~powershell
$env:MEMBER_TAB_BATCHES='30'
node tests/stress-host.mjs 3 tabs1425 tabs20
Remove-Item Env:MEMBER_TAB_BATCHES
node tests/stress-host.mjs 3 history1425 seed1000 seed3000 deep500
$env:REFRESH_PLANS='128'
$env:PLAN_PRESSURE='128'
$env:WAKE_PRESSURE='128'
$env:DISPATCH_PRESSURE='512'
$env:DAG_PRESSURE='3'
$env:CHANGE_PRESSURE='4096'
$env:EDITOR_PRESSURE='4096'
node --test --test-concurrency=2 tests/stress-scale.test.mjs tests/stress-changes.test.mjs tests/stress-changes-integration.test.mjs tests/history142.test.mjs tests/plan-members1423.test.mjs tests/snapshot49.test.mjs tests/frontend-native.test.mjs
~~~

- tabs20 使用 3 位成员、20 个不同会话。最多保留 5 个原生页签，在第 6 至 20 次分别验证提示、满额复用、关闭后释放名额和新开成功。每批按顺序切换 200 次，默认 1 批，以上命令运行 30 批。每次检查成员会话 ID、主会话与草稿。每 5 批采集垃圾回收后的节点、监听器及 JS 堆，关闭后检查没有挂载成员页面。计时从点击到目标会话可见，不含模型响应。原生页签由宿主管理，限制并发数量不能清除宿主保存的布局操作历史。
- 1,000 轮和 3,000 轮测试核对目标消息、每页不超过 24 条、翻页与回到定位消息、返回单轮及草稿恢复。深历史不应触发宿主把中间所有消息挂载到主会话。
- 暂停、停止分别覆盖自动推进和逐步验收、单句和复合指令、10 种前缀，共 80 组。核对实际控制事件和下一步调用次数。改名后再修改可见范围，撤销改名时核对下游实际收到的要求。
- 空闲增量请求逐次检查权限和当前事件。测试变更优先级、协议字段、待处理控制和新消息后是否重新投影。对照单项操作回执签名。
- 以 128 个双步骤计划重复读取同一会话，先预热一次再采样 5 次。核对数据库调用次数、实际操作签名、异常退出清理和下一次读取的新优先级。增量协议另测消息编辑、删除、截断、旧客户端和只变动计时的响应。
- 千轮远距离问题用历史窗口定位，验证原文、回复、交付、草稿、跨会话返回和手动加载完整上下文。单轮窗口的显示时间和原生加载完整上下文的耗时分开看。
- 自动推进和逐步验收分别核对删除、改名、同义撤销、连续撤销后交给下一位成员的正文。另测 4,096 组带无关字段的修订序列，并验证明确提出的整项暂停仍有效。

## v0.142.6 完成状态、委派与会话资源

- 在团队工作区中让负责人直接回复，不派发分工。检查运行中的标识、成功回复后的「已完成」和刷新后的标识。另测冷读、空会话、失败、中止、待验收。运行 `node --test tests/session-activity56.test.mjs tests/permission495.test.mjs` 和 `node tests/integration.mjs --leader-progress`。
- 在同一会话关闭负责人委派、核对拒绝、保存开启并再次派单。区分主会话、成员、回执三种上下文。验证委派调研和撰写发布会纪要能够执行，夹带生产发布仍需单独授权。
- 运行 `node --test tests/history142.test.mjs tests/snapshot49.test.mjs tests/stress-scale.test.mjs tests/stress-changes-integration.test.mjs`。检查否定句没有落库暂停或停止事件，直接指令只生效一次。对比增量还原数据与完整快照，确认跨会话、权限变化和被修改的当前记录不能复用旧状态。
- 在隔离 DSH 和 Chrome 内，500 轮和 3,000 轮分别定位历史、原位返回，核对目标、草稿、原生消息数和空闲两分钟后的占用。对 3 名成员的 20 个会话轮换开关，每组最多 5 个原生页签。另对静置、高频切换、整组关闭再打开分别取样，区分主动回收后的 JS 堆与 Chrome 进程峰值。压力测量使用模拟模型与构造任务，不能代表整夜运行或真实服务商响应。

## 判定和留证

- 所有断言、构建一致性和回归必须通过。保留首次失败、修复差异、复测日志和异常截图。若测试目标是按设计拒绝，必须同时核对没有新增运行、没有越权副作用且能恢复。
- 对比相同函数、输入规模和分位数。报告中位数、P95、最大值和样本数。首屏绘制、加载历史、已有记录定位、索引微基准和模型等待分别记录。
- 使用隔离夹具可以检验业务规则和事件顺序。真实供应商、网络限流、整机掉电、真实超大文件、用户私有项目与跨版本宿主兼容性，需单列环境验证，不能根据本地自动化推断通过。

### v0.142.7 复查

- 会话刷新覆盖同版本的 20 个并发读取、跨会话验收写入、同一会话的优先级更新和完成，确认请求结束后不缓存答复正文。运行分工没有变化时展示快照最多复用 3 秒，仍检查事件、成员、权限和执行时限。
- 冷会话覆盖 80 条同批订阅，每 5.05 秒模拟一次采样共 49 次，同时读取不超过两个。另测工具步骤跨越多个 512 事件页，以及首次读取失败后的重试。
- 历史定位对照 150、500 和 3,000 轮。先跳最早问题，再选择若干当前页之前的消息。核对目标 ID、草稿、返回位置和空闲两分钟后的原生行数。
- 使用 tests/member-history1427.test.mjs 分别执行 60,000 次聚焦与关开操作，并覆盖跨窗格、混合结构操作及撤销分支。在临时宿主副本安装可选兼容脚本后，用原生侧栏引擎核对反向与正向重放。Chrome 另测静置、每秒一次切换、连续切换和整组关开。分开记录回收后的页面 JS 堆与 Windows 单进程私有内存，进程峰值不能当成泄漏量。
