# 在 DSH 中运行团队计划

## 使用和排查

1. 在已有团队会话中制定一个多步计划。例如，让两名固定成员分别核对库存和订单，第三名成员等两人完成后汇总。
2. 按会话规则确认委派。DSH 的原生工作流为已就绪的同一批分工分配并行名额，后续依赖仍以计划中的实际交付和验收状态为准。
3. 在对应分工的审计记录中查看“原生工作流启动”和“原生工作流回执”。同批分工使用相同的运行编号。回执只说明调度返回，验收仍以实际文件、成员交付和原审批要求为准。
4. 如服务重启，回到主会话查看当前步骤，必要时点“继续计划”。只有从未发出、且没有执行痕迹的待派发分工可恢复启动。缺少写入回执时先核对原记录与文件。

## 调度边界

每次原生运行只处理同一个计划、同一个主会话中同时就绪的一批。计划库继续管理依赖、暂停、审批、逐步验收和恢复。工作流脚本只接收单次使用的票据及并发宽度。固定成员、上下文压缩、权限继承、独立文件工作区和合并核验均使用已有的分工流程。主会话授予的权限不因运行工作流而扩大。

同时最多启动 8 批原生工作流。每批根据 DSH 当前余量分配执行名额。原生服务不可用、主会话尚未激活、并发已满或 15 秒内没有任何成员启动时，未启动分工可沿用固定成员调度。记录中会写明原因。已开始执行的成员不会因引擎退出而自动再发一次。超时限制只适用于启动阶段。

## 外部工作流脚本

在 DSH 0.3.0-rc.2 上验证了[四份独立脚本](../examples/workflows)。测试宿主读取指定文件的 UTF-8 正文，作为 `workflowEngine.start` 的 `script` 参数，结构化输入另用 `args` 传入。脚本体可直接使用 `await`、`return` 和工作流提供的函数。传入路径字符串或带有 `export default` 的模块代码均会解析失败。脚本不是可用 Node 直接启动的程序。

| 示例 | 实测行为 |
| --- | --- |
| [并行核对](../examples/workflows/parallel-review.workflow.js) | 两项完成后才汇总，任一失败均不汇总 |
| [批量处理](../examples/workflows/batch-pipeline.workflow.js) | 三条流水线分别推进，读取失败的文件不会进入核验 |
| [条件验收](../examples/workflows/guarded-delivery.workflow.js) | 缺回执时只核对，缺审批时等待，证据齐全后验收 |
| [统计交付](../examples/workflows/summarize.workflow.js) | 无需调用成员即可计算待验收项目 |

上述示例使用真实的 DSH PTC 运行时。涉及成员的示例由测试宿主发放票据并模拟成员结果。正式的团队计划使用内置脚本，当前界面没有按路径导入或自动运行外部代码的入口。

## 本地复测

在仓库根目录，用 PowerShell 指向本机的 DSH 入口。以下测试使用临时目录。Web 联调用本机模拟模型。

```powershell
$env:DSH_BIN = (Resolve-Path '../../node_modules/@deepseek-ai/dsh/lib/bin.js').Path
node --test tests/native-scripts32.test.mjs
node tests/native-host32.mjs
node tests/native-host32.mjs --without-ptc
# 如插件已安装至用户 Documents/DSH-AgentTeams/plugin，可在临时 Web 中验证安装件
node tests/native-host32.mjs --installed
$env:NATIVE_ROUNDS = '64'
$env:NATIVE_FILE_ROUNDS = '32'
node --expose-gc --test --test-concurrency=1 tests/native-files32.mjs tests/native-pressure32.mjs
$env:NATIVE_SOAK_ROUNDS = '160'
node --expose-gc --test --test-name-pattern='long-running workflow host' tests/native-pressure32.mjs
```
