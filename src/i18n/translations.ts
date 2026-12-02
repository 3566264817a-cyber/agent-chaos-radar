import type { Language } from '../types/chaos';

export interface CopyBundle {
  brandTitle: string;
  brandSubtitle: string;
  localBoundaryBadge: string;
  importJsonl: string;
  exportReport: string;
  copiedReport: string;
  radarTitle: string;
  radarSubtitle: string;
  activeSubagentsLabel: string;
  selectedNodeLabel: string;
  clickNodeHint: string;
  causalRootLabel: string;
  scoreCardTitle: string;
  verdictHealthy: string;
  verdictWarning: string;
  verdictCritical: string;
  sub503: string;
  subLoop: string;
  subHeartbeat: string;
  subCleanup: string;
  wastedTokensLabel: string;
  idleWaitLabel: string;
  switchesTitle: string;
  switch503Title: string;
  switch503Desc: string;
  switchJsonTitle: string;
  switchJsonDesc: string;
  switchShieldTitle: string;
  switchShieldDesc: string;
  switchZeroTitle: string;
  switchZeroDesc: string;
  resetDefaults: string;
  proxyLauncherTitle: string;
  proxyBoundaryWarning: string;
  copyCmd: string;
  copiedCmd: string;
  playLabel: string;
  pauseLabel: string;
  jumpFaultLabel: string;
  timelineTitle: string;
  timelineSubtitle: string;
  colTime: string;
  colRoute: string;
  colStatus: string;
  colEvent: string;
  colTokens: string;
}

export const TRANSLATIONS: Record<Language, CopyBundle> = {
  zh: {
    brandTitle: 'AgentChaosRadar',
    brandSubtitle: '多 Agent 防卡死演练雷达 · 本地混沌压测台',
    localBoundaryBadge: '零 Token 费用 · 仅限本地开发/CI 代理',
    importJsonl: '导入黑匣子 .jsonl',
    exportReport: '复制体检报告',
    copiedReport: '已复制报告',
    radarTitle: '航空管制演练雷达（ATC Topology）',
    radarSubtitle: '点击任意节点查看模型/报错，拖动底部时间轴逐毫秒回溯事故因果链',
    activeSubagentsLabel: '活跃子代理',
    selectedNodeLabel: '节点遥测详情',
    clickNodeHint: '点击雷达航点查看状态',
    causalRootLabel: '因果诊断',
    scoreCardTitle: '抗压体检总分',
    verdictHealthy: '抗压通关 · 可上线',
    verdictWarning: '存在隐患 · 需加固',
    verdictCritical: '高危卡死 · 禁上线',
    sub503: '503 避障切模',
    subLoop: '死循环收敛',
    subHeartbeat: '心跳防假死',
    subCleanup: '交付清零核验',
    wastedTokensLabel: '无效烧币估算',
    idleWaitLabel: '空耗等待',
    switchesTitle: '混沌注入与防卡死护盾演练',
    switch503Title: '注入 503 风暴',
    switch503Desc: '模拟高峰期 MODEL_CAPACITY_EXHAUSTED 连环报错',
    switchJsonTitle: '注入工具畸形 JSON',
    switchJsonDesc: '截断 Tool Call 参数括号，考验解析容错自愈',
    switchShieldTitle: '开启 4 分钟心跳护盾',
    switchShieldDesc: '240s 主动巡检破僵 + 首跳 503 自动切备用池',
    switchZeroTitle: '开启交付清零检查',
    switchZeroDesc: '完结前强杀 monitor 哨兵并核验残余子代理 = 0',
    resetDefaults: '恢复场景默认',
    proxyLauncherTitle: '一键复制本地 Chaos Proxy 启动命令',
    proxyBoundaryWarning: '改一行 BASE_URL=http://127.0.0.1:8787 零侵入接入测试 · 严禁用于生产',
    copyCmd: '复制命令',
    copiedCmd: '已复制',
    playLabel: '播放',
    pauseLabel: '暂停',
    jumpFaultLabel: '跳到事故爆点',
    timelineTitle: 'OpenTelemetry 飞行黑匣子因果流水账（点击任意行瞬移时间轴）',
    timelineSubtitle: '精确记录每条跨 Agent 请求的时间戳、状态码、缓存命中与救场动作',
    colTime: '时间戳',
    colRoute: '航线 (源 → 宿)',
    colStatus: '状态 / 模型',
    colEvent: '事件与因果说明',
    colTokens: 'Token / 缓存',
  },
  en: {
    brandTitle: 'AgentChaosRadar',
    brandSubtitle: 'Local Multi-Agent Chaos Proxy & ATC Replay Radar',
    localBoundaryBadge: 'Zero Token Cost · Local Dev/CI Proxy Only',
    importJsonl: 'Import .jsonl',
    exportReport: 'Copy Report',
    copiedReport: 'Copied!',
    radarTitle: 'Air Traffic Control Topology Radar',
    radarSubtitle: 'Click any node for live telemetry; scrub bottom timeline to replay millisecond causality',
    activeSubagentsLabel: 'Active Subagents',
    selectedNodeLabel: 'Node Telemetry',
    clickNodeHint: 'Click a radar waypoint',
    causalRootLabel: 'Causal Verdict',
    scoreCardTitle: 'Resilience Score',
    verdictHealthy: 'RESILIENT · PASS',
    verdictWarning: 'FRAGILE · WARN',
    verdictCritical: 'CRITICAL · BLOCK',
    sub503: '503 Fallback',
    subLoop: 'Loop Convergence',
    subHeartbeat: 'Heartbeat Guard',
    subCleanup: 'Zero-Leak Gate',
    wastedTokensLabel: 'Wasted Tokens',
    idleWaitLabel: 'Idle Stall',
    switchesTitle: 'Chaos Fault Injectors & Defense Shields',
    switch503Title: 'Inject 503 Storm',
    switch503Desc: 'Simulates peak MODEL_CAPACITY_EXHAUSTED bursts',
    switchJsonTitle: 'Inject Malformed Tool JSON',
    switchJsonDesc: 'Truncates tool call arguments to test self-healing parsers',
    switchShieldTitle: 'Enable 4-Min Heartbeat Shield',
    switchShieldDesc: '240s stall rescue + instant 503 fallback model switch',
    switchZeroTitle: 'Enable Delivery Zero-Check',
    switchZeroDesc: 'Enforces monitor kill & 0 active subagents before sign-off',
    resetDefaults: 'Reset Scenario',
    proxyLauncherTitle: 'One-Click Local Chaos Proxy Launch Command',
    proxyBoundaryWarning: 'Set BASE_URL=http://127.0.0.1:8787 in local tests only · Never use in prod',
    copyCmd: 'Copy CLI',
    copiedCmd: 'Copied',
    playLabel: 'Play',
    pauseLabel: 'Pause',
    jumpFaultLabel: 'Jump to Root Cause',
    timelineTitle: 'OpenTelemetry Flight Blackbox Causal Log (Click any row to time-travel)',
    timelineSubtitle: 'Exact timestamp, HTTP status, model switch, cache hits, and recovery actions',
    colTime: 'Time',
    colRoute: 'Flight Path',
    colStatus: 'Status / Model',
    colEvent: 'Event & Causal Detail',
    colTokens: 'Tokens / Cache',
  },
};
