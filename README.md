# 多 Agent 防卡死演练雷达 · 本地混沌压测台（AgentChaosRadar）

![AgentChaosRadar Cover](./docs/assets/cover.jpg)

> **让多智能体开发者在上线前「本地零 Token 费用」演练 503 算力雪崩、5 分钟假死超时、互骂死循环、150K 切模缓存击穿与僵尸子代理泄漏！**  
> **100% 本地开发/CI 代理边界 · 零侵入接管 `BASE_URL` · 暗黑航空管制雷达（ATC Radar）时间旅行复盘工作台**

- **在线工作台（GitHub Pages）**：[https://3566264817a-cyber.github.io/agent-chaos-radar/](https://3566264817a-cyber.github.io/agent-chaos-radar/)
- **开源仓库主页**：[https://github.com/3566264817a-cyber/agent-chaos-radar](https://github.com/3566264817a-cyber/agent-chaos-radar)

---

## 为什么做 AgentChaosRadar？

多 Agent 编排最难调试的故障，往往只在真实并发或长会话高峰期才爆发：

- **高峰期 `503 No Capacity` 连环雪崩**：主模型池返回 `MODEL_CAPACITY_EXHAUSTED`，工人却死磕同一个 `-high` 池原地重试或盲切另一个同样爆满的 `-high` 池，拖垮整条流水线；
- **两 Agent 互相甩锅修错死循环**：编码 Agent 与 QA Agent 围绕接口格式反复互相打回 5 轮，狂烧 18 万+ Token 零交付；
- **静默 5 分钟流空闲假死**：SSE 响应吐出几百字后静默冻结，调度器盲等跨过 `stream idle timeout (5m0s)` 全盘作废；
- **交付后遗留 `monitor` 僵尸子代理**：主任务宣告交付，却忘杀后台巡检定时器，导致子代理在后台无限撞 `503` 刷屏烧配额；
- **150K 超长上下文中途热切模型**：未压缩直接切模导致 Prompt Cache 瞬间归零（`cache=0`），引发全线 Prefill 堵车。

**AgentChaosRadar** 把混沌工程搬到你的本地回环端口（`127.0.0.1:8787`），配合电影级**暗黑航空管制雷达 + 时间旅行回放轴**，让你不花一分线上 Token 费，把所有防卡死护盾在上线前压测到位！

---

## 本地测试边界声明（重要）

- 本工具中的 `cli/chaos-proxy.mjs` **仅限本地开发、单元测试与 CI 回归流水线使用**，默认强制绑定回环地址 `127.0.0.1`（拒绝非回环暴露），**严禁部署到生产环境**。
- 开发者只需在本地测试脚本中修改一行 `BASE_URL=http://127.0.0.1:8787`，即可零侵入注入故障并录制 OpenTelemetry 风格 `.jsonl` 飞行黑匣子日志。

---

## 核心功能

### 1. 科幻暗黑航空管制雷达（ATC Radar）时间旅行工作台

- **动态 SVG 航空管制雷达**：翠绿扫描光束 + 多 Agent 航点拓扑 + 动态发光消息航线 + 失控 / `503` / 死循环 / 僵尸节点爆发绯红告警脉冲。
- **底部时间旅行回放轴（Time-Travel Scrub Bar）**：支持播放/暂停、倍速（`0.5x ~ 4x`）、逐事件步进、「一键跳到事故爆点」与毫秒级拖动回放因果链。
- **右侧混沌注入与护盾演练开关**：实时勾选 `注入 503 风暴`、`注入工具畸形 JSON`、`开启 4 分钟心跳护盾`、`开启交付清零检查`，即时重跑抗压评分（`0–100`）并生成对应的本地代理启动命令。
- **中英一键切换 + `.jsonl` 飞行黑匣子导入**：默认大白话中文，右上角一键切换 `EN`；可直接拖入本地 `chaos-proxy.mjs` 生成的真实 `.jsonl` 日志并在雷达上逐毫秒回放。

### 2. 内置 6 套真实多 Agent 灾难飞行黑匣子回放夹具

| 编号 | 演练场景 | 考察核心防线 |
| --- | --- | --- |
| **场景 1** | 高峰期 `503 No Capacity` 连环风暴 | 首跳命中 `503` 自动避障切备用池 vs 原地死磕崩溃 |
| **场景 2** | 两 Agent 互相甩锅修错 5 轮死循环 | 互怼 2 轮熔断仲裁锁定契约，防止 18 万 Token 打水漂 |
| **场景 3** | 静默 5 分钟流空闲假死 | 第 240 秒（4 分钟）心跳护盾主动探活救场，避开 300s 断流 |
| **场景 4** | 项目交付后遗留 `monitor` 僵尸刷屏 | 交付清零检查强制 `kill("monitor")` 并核验 `activeSubagents === 0` |
| **场景 5** | 150K 超长上下文中途切模缓存归零 | 切模前先执行 `/compact` 或独立子会话，防止全量 Prefill 堵车 |
| **场景 6** | 满级抗压演练（98 分标杆） | 同时承受 `503` 风暴 + 畸形 Tool JSON，依靠全员降级与清零拿到 **98 分** |

### 3. 本地零侵入 HTTP/LLM Chaos Proxy (`cli/chaos-proxy.mjs`)

零外部运行时依赖（纯 Node.js 原生 `http`/`fs`/`crypto` 实现），内置 **0 Token 本地 Mock 上游**（也可 `--upstream` 转发到本地模型/测试服务）：

```bash
# 1. 启动本地混沌代理（零 Token 费用模拟 503 风暴 + 工具畸形 JSON，并落盘黑匣子日志）
BASE_URL=http://127.0.0.1:8787
node cli/chaos-proxy.mjs serve --port 8787 --mock-upstream --fault-503 0.35 --malformed-tool 0.25 --log chaos-traces/flight.jsonl

# 2. 使用 JSON 规则文件启动并转发至本地测试上游
node cli/chaos-proxy.mjs serve --port 8787 --upstream http://127.0.0.1:11434 --rules examples/sample-chaos-rules.json --log chaos-traces/flight.jsonl

# 3. 离线黑匣子回归评分门禁（健康返回退出码 0，扛不住混沌返回退出码 1！）
node cli/chaos-proxy.mjs replay examples/sample-healthy-resilient.jsonl --min-score 80
node cli/chaos-proxy.mjs replay examples/sample-503-collapse.jsonl --min-score 80
node cli/chaos-proxy.mjs replay examples/sample-zombie-monitor.jsonl --min-score 80
```

支持实时热更新与遥测接口：
- `GET http://127.0.0.1:8787/__chaos/health`：查看代理状态与注入统计
- `POST http://127.0.0.1:8787/__chaos/rules`：压测中途热调整 `fault503Rate` / `malformedToolRate` / `stallMs` / `cacheBustRate`
- `GET http://127.0.0.1:8787/__chaos/traces`：实时拉取最近录制的 OpenTelemetry 跨度记录

---

## 本地开发与全套验证

```bash
# 安装依赖
npm install

# 启动暗黑航空管制雷达工作台
npm run dev

# 类型检查 + 18 条 Vitest 严格单测（含真实本地 HTTP 代理联调）+ 生产构建
npm run typecheck && npm test && npm run build
```

---

## 许可证

本项目基于 [MIT License](./LICENSE) 开源，归属 [3566264817a-cyber](https://github.com/3566264817a-cyber)。

## 📸 界面预览

| 503 连环风暴红闪告警（8 / 100 高危卡死） | 开启心跳与清零护盾后（98 / 100 抗压通关） |
| :---: | :---: |
| ![503风暴雷达](./docs/assets/demo-radar-503.png) | ![护盾98分通关](./docs/assets/demo-shields-98.png) |

| 场景 4：交付后遗留僵尸 Monitor 刷屏泄漏定位 |
| :---: |
| ![僵尸Monitor告警](./docs/assets/demo-zombie-monitor.png) |
