# AgentTeams v0.144.21 侧栏与文件写入回归

2026-12-30，基于 v0.144.20（e0bbe51）。在 Windows、Node.js 24.24.0、DSH 0.3.0-rc.2 上使用隔离的 SQLite 数据库、工作目录、端口和模拟模型。写入回归使用 DSH 原生文件工具。历史读取的延迟、丢回执和用户选择由测试控制。

**验证结果**　发布构建的 3,274 项自动化测试全部通过，失败、取消、跳过均为 0。22 个隔离 Web 场景全部通过，覆盖上下文压缩、授权与审批、跨会话占用、读取失败、中断恢复、历史切换、归档、百轮历史及派单。118 个前端源片段与构建产物一致。专项压力测试另行统计。全部测试使用临时数据，未向真实模型发送请求。

## 两个独立问题

**历史读取排队**　12 个休眠会话中，前 4 个读取直到收到取消才返回。旧逻辑每次从同一批开始，2 个并发槽连等两轮就超过了 1.6 秒的排队预算，余下 8 个一直得不到机会。新逻辑让超时项退避 4 秒，未读项优先。即使轮询相隔 60 秒，或某行有已过期的旧缓存，仍会先处理没有读过的行。长历史沿原偏移继续。测试中第二次轮询读完其余 8 个，模拟宿主恢复后 12 个全部完成。

每批仍最多启动 10 个历史读取，同时最多 2 个有效读取，含已取消但宿主尚未返回的调用最多 4 个。若 4 个宿主调用均永久无响应，界面提示“读取较慢”，保留并发上限并等待宿主释放槽位。迟到的结果不会覆盖较新的状态。侧栏只读状态，不触发任何写入授权或解锁。

**多窗口下长历史反复重读**　进一步压测把每个会话的最后一轮扩展到 4,504 个事件。每轮最多读 4 页，每页 512 个事件，系统可保留 80 个未完成的读取位置。初版优先读取所有新行，两个窗口共 160 行轮流淘汰对方的进度。第一次修复预留 10 个位置，六窗口同时请求时仍会争用。最终在缓存达到一半时优先续读版本未变化的已有进度，为同时到来的新读取留出空间。没有增加缓存、并发上限或常规启动时的历史读取量。

| 长历史场景 | 轮询轮数 | 完成会话 | 从头读取次数 | 读取页数 |
| --- | ---: | ---: | ---: | ---: |
| 初版，两个窗口交替 | 36 | 0 / 160 | 720 | 2,880 |
| 第一次调整后，六个窗口并发 | 36 | 360 / 480 | 960 | 6,760 |
| 发布版，两个窗口交替 | 24 | 160 / 160 | 160 | 1,440 |
| 发布版，六个窗口并发 | 24 | 480 / 480 | 480 | 4,320 |

上述窗口由测试夹具按窗口分组调用侧栏接口。发布版每个会话只从头读取一次，观察器全部关闭，峰值并发 2，未唤醒代理。轮数用于衡量进度，不代表用户等待的秒数。

**无路径任务误占整个仓库**　旧逻辑把绑定仓库中未具体指明文件的修改推定为 `.`，任一中断文件都能拦下整次派单。具备原生写入保护时，新任务可以先派发。写工具确定目标后，实际写入前核对占用、路径别名、权限、版本与回执，并把文件登记到原分工。实际写入被中断占用或缺回执拦截时，成员的完成消息不能代替交付证明。

保留明确声明、已识别的路径、旧占用、接手与无原生保护环境的保守检查。未指定目标的写任务真正执行不透明命令前提升为整库保护，预检不占用。命令和外部进程仍受原宿主能力限制。多个原生工具操作没有跨文件原子性。

升级仅向 `group_writer_claims` 追加可空的 `onDemand` 列。已有记录保持原范围，不根据侧栏状态、时间或重启自动释放。旧任务占用仍需在主会话点名具体文件或继续计划，按提示核对。仅核对用户确认的目标。

## 冷启动对照

使用 `node --no-warnings tests/sidebar-benchmark21.mjs ../AgentTeams-0.144.20`。每个版本预热两轮，再交替运行 15 轮。每轮重开真实 SQLite 和团队运行时，清空活跃代理，模拟宿主提供短历史。下表为毫秒中位数。首批与全部读完从服务就绪算起，均不计前端定时器、浏览器绘制和网络耗时。

| 场景 | v0.144.20 | v0.144.21 |
| --- | ---: | ---: |
| 80 个直接会话，重开与恢复 | 4.73 | 4.72 |
| 80 个直接会话，首批完成 | 130.03 | 130.42 |
| 80 个直接会话，8 批全部完成 | 291.31 | 293.56 |
| 80 个已交付点名，重开与恢复 | 4.77 | 4.82 |
| 80 个已交付点名，首批全部完成 | 74.07 | 74.68 |

两版完成直接会话首批各读取 10 次历史，共读取 80 次，峰值并发为 2。已交付点名均为零次历史读取。全部场景均未唤醒休眠代理。发布版首批直接会话比基线多 0.39 毫秒，全部完成多 2.25 毫秒，差幅均低于 1%。计时会受本机负载影响。

## 并行写入

- `tests/checking-writers21.test.mjs` 覆盖正常交付和中断时的侧栏轮询、未写即中断、首次发现路径后中断、写入后丢失回执、取消和确认解除、命令排他、旧库迁移与同一行冲突。核对磁盘结果、写入声明、回执、解除范围与实际交付状态。
- `tests/isolated-pressure20.mjs` 分别使用明确声明和 `ROOM_ON_DEMAND=1` 未声明路径。Git 仓库和普通目录共四组，每组 10 个主会话、30 个成员分支，6 轮不同位置修改和 1 轮同一位置竞争。每组完成 181 次写入，29 次冲突均被拒绝，压缩 10 次，峰值 30 份独立草稿。逐次核对版本链、磁盘内容与回执，结束时无残留草稿、写入检查或等待记录。Git HEAD、暂存区、无关本地修改和未跟踪文件均保留。
- 未声明路径的扩展压力测试在 Git 仓库和普通目录各运行 18 个主会话、54 个分支。每组完成 433 次写入，53 次同位置冲突按预期被拦截，54 份草稿同时存在。两类目录另分别完成 96 个同名计划，数据库重开 23 次，压缩 288 次，最终版本均为 96。

## v0.144.16 至 v0.144.21 的组合压力测试

| 场景 | 结果 |
| --- | --- |
| 主会话授权与撤销 | 36 个主会话、108 个成员分支、36 轮共 12,960 次请求，其中 1,728 次继承授权，11,232 次需要人工确认 |
| 多轮压缩与中断 | 每次压缩 10 轮，在写前、已写未回执和已回执未交付三个时点各强制结束测试进程 15 次。每次并发恢复 32 次，共 1,440 次请求，磁盘内容均符合预期，未误重跑或启动后继 |
| 大文件并行修改 | 30 个会话、90 个分支、160 KiB 填充，连续压缩 8 轮。720 次更新均保留，720 次重复提交均被拦截。测试进程 V8 老生代上限 1,024 MiB，RSS 采样峰值 926.25 MiB，回收后 680.72 MiB，含压缩引擎与模拟宿主开销 |
| 8 路交错编辑和整稿写入 | 测试工具支持的最大 224 轮，1,792 次提交中 1,736 次成功，56 次预设冲突被拦截。逐次核对磁盘版本和既有修改 |
| 多步计划争用共享文件 | 两种原生观察策略各完成 128 个节点、42 波，每波 6 轮。每组 504 次直接成功，126 次冲突逐项纠正，704 次唤醒没有产生重复派单 |
| 混合交付与历史 | 96 组编辑、整稿、顺序、缺漏和业务约束组合通过。归档后 10,000 轮历史，128 次并发冷读和 500 次热轮询共读取 1 页。20,000 条防重记录在回合结束并重开后归零 |

## 复测命令

从源码目录运行，`DSH_BIN` 指向本机 DSH 入口。Web 场景使用独立测试配置，三个通道分别占用回环端口。每组压力测试可在独立的 PowerShell 进程中执行。

```powershell
$env:DSH_BIN=(Resolve-Path ..\..\node_modules\@deepseek-ai\dsh\lib\bin.js).Path
node frontend/build.mjs --check
node --no-warnings --expose-gc --test --test-reporter=spec --test-concurrency=5 "tests/*.test.mjs"
node --no-warnings tests/sidebar-benchmark21.mjs ../AgentTeams-0.144.20
$env:ACTIVITY_WINDOWS='6'
node --test --test-name-pattern="full sidebars" tests/history149.test.mjs
$env:ROOM_ON_DEMAND='0'
node --test tests/isolated-pressure20.mjs
$env:SEQUENCE_PLANS='96'
$env:ROOM_COUNT='18'
$env:ROOM_ROUNDS='8'
$env:ROOM_ON_DEMAND='1'
node --expose-gc --test --test-concurrency=1 tests/isolated-pressure20.mjs tests/sequence-pressure20.mjs
$env:ROOM_COUNT='30'
$env:ROOM_REFRESH='1'
$env:ROOM_COMPACT='1'
$env:ROOM_DROP_REQUESTS='1'
$env:ROOM_PADDING_KIB='160'
node --expose-gc --max-old-space-size=1024 --test --test-concurrency=1 tests/audit-parallel19.mjs tests/audit-growth19.mjs tests/mixed-pressure154.mjs
$env:FAULT_ROUNDS='15'
$env:FAULT_COMPACTIONS='10'
$env:GRANT_ROOMS='36'
$env:GRANT_WAVES='36'
$env:MERGE_ROUNDS='224'
node --expose-gc --test --test-concurrency=1 tests/audit-crash19.mjs tests/member-defaults-pressure16.mjs tests/merge-pressure144.mjs tests/plan-stress144.mjs tests/session-archive-pressure144.mjs
node --expose-gc --test tests/plan-files-pressure145.mjs
node tests/stress-host.mjs 3 release21 mentionRecovery writerCross writerOrphanCross writerBlocked writerFailedRead writerInspect writerResume writerOrphan
node tests/stress-host.mjs 4 release21 session143 archive144 history100 direct145 dispatchOnce152 decline152 retry152
node tests/stress-host.mjs 5 release21 compact17 branchApproval16 branchDefaults nativePlan144 continue144 consent approval
```
