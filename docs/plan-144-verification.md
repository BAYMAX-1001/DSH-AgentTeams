# AgentTeams v0.144.0 本地验证记录

本次在 Windows 上使用隔离 DSH、Chrome、测试模型和临时 SQLite 数据库。压力测试没有向用户的团队发送任务。浏览器中的耗时包含界面更新，模型响应由固定测试数据提供，不代表真实推理速度。

## 回归结果

| 范围 | 实测结果 |
| --- | --- |
| 全量自动化 | 2,031 项通过，失败、取消和跳过均为 0 |
| 新会话 | 未发送草稿不出现计划入口，打开加号菜单也不提供制定计划。首问发出后可主动新建或从消息菜单转为计划 |
| 手动创建 | 取消无写入。授权返回后保留输入，保存草案保留原问题，确认前无派发。720 和 1,258 像素宽度无表单水平溢出 |
| 任务进度页签 | 去掉重复的标题后，执行中和历史分组独立折叠。概览已收起时仍能打开进度页签 |
| 配置中心 | 切换范围、刷新及关闭时，未保存更改的提醒居中显示。继续编辑或按 Esc 保留草稿，放弃操作不写入设置。360 像素宽度无横向溢出 |
| 主会话与侧栏 | 三阶段自动推进无需额外点击，侧栏关闭时主会话显示三次交付。逐步验收、单独验收、回退、项目变更、重新打开和归档均有覆盖 |
| 失败处理 | 补证复验、人工确认、明确停止分别验证。原失败记录保留，前序任务未重复派发。单步超时可在主会话查看日志和处理 |
| 授权 | 本会话授权不传递到其他会话，撤销后再次审批。最终交付的独立审批保留 |
| 兼容性 | 0.143.3 升到 0.144.0、退回旧版、再次升级。两份草案、两轮历史、阶段签收和授权范围保留，跨会话读取被拒，恢复过程没有产生新作业 |

## 压力测试

| 场景 | 负载 | 结果 |
| --- | --- | --- |
| DSH 实际页面 | 1 万轮提问记录，其中 1 轮现场执行，9,999 轮预置。另有 100 份两步草案。连续展开和收起历史 1,000 次 | 中位 16.7 ms，P95 为 18.7 ms，最大 27.9 ms。页面 JS 堆采样峰值 68 MiB，强制回收后由 53.6 升至 54.3 MiB，最后三次持平。DOM 节点 69,487、事件监听器 2,178，六次采样不变 |
| 原生批处理 | 100 项，8 路并发 | 达到 8 路，越界输入被拒，仅重试失败的 4 项 |
| 团队计划 | 128 个节点，两条 SQLite 连接同时确认，32 路唤醒 | 确认生效 1 次，并发峰值 3。重启只重试失败的 1 项，总计 129 次派发 |
| 模拟长时间运行 | 前端虚拟时钟加速 8 小时，1 万轮、4 万事件、100 份计划、1,000 次定位与切换 | 模拟 DOM 的 Node 堆基线 39.17 MiB，峰值 126.42 MiB，关闭后 39.45 MiB，重复挂载后 39.49 MiB。订阅、观察器与定时器关闭后均为 0，15 个弱引用全部回收 |

8 小时是加速测试，未做真实 8 小时浏览器驻留。JS 堆不包含整个浏览器或系统进程的内存。

## 复测

先指定本机 DSH 的 `DSH_BIN`，在仓库根目录运行。各浏览器用例使用同一组本地端口，须串行执行。升级用例最后一个参数指向保留的旧版插件目录。

```powershell
node frontend/build.mjs --check
node --test --test-concurrency=4 tests/*.test.mjs
node --expose-gc --test tests/plan-stress144.mjs
node tests/plan-upgrade144.mjs <旧版插件目录>
node tests/integration.mjs --picker --conversation58 --plan-settings --screenshots
node tests/integration.mjs --picker --conversation58 --settings95 --screenshots
node tests/integration.mjs --picker --conversation58 --progress97 --stage121 --changes109
node tests/integration.mjs --picker --conversation58 --progress97 --auto101
node tests/integration.mjs --picker --conversation58 --progress97 --unblock143
node tests/integration.mjs --picker --conversation58 --progress97 --timeout143
node tests/integration.mjs --picker --conversation58 --progress97 --manual143
node tests/integration.mjs --picker --conversation58 --session143
node tests/integration.mjs --picker --conversation58 --history97 --deep142 --turns138=10000 --seed-history --plan-bench144
```
