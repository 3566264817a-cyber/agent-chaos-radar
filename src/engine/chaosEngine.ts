import type {
  ActiveFlightArc,
  AgentSnapshot,
  ChaosControls,
  ChaosScenario,
  FlightEvent,
  FrameSnapshot,
  Language,
  RadarAgent,
  SimulationResult,
} from '../types/chaos';
import { DEFAULT_RADAR_AGENTS } from '../data/chaosFixtures';

/**
 * Deterministically simulate a scenario under live red-team fault injection and blue-team shield switches.
 */
export function simulateScenarioWithControls(
  scenario: ChaosScenario,
  controls: ChaosControls,
): SimulationResult {
  let events: FlightEvent[] = scenario.baseEvents.map((ev) => ({ ...ev }));
  let durationMs = scenario.durationMs;

  // 1. Handle 503 Storm & Shield counterfactuals
  if (scenario.category === 'storm_503') {
    if (!controls.inject503Storm) {
      // Calm off-peak window: remove 503 storm cascade
      events = events.filter((ev) => ev.eventType !== 'http_503' && ev.eventType !== 'stream_idle_hang');
      events.push({
        id: 's1-calm-done',
        timestampMs: 95_000,
        durationMs: 900,
        fromAgent: 'qa-verifier',
        toAgent: 'coordinator',
        eventType: 'llm_call',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-carbon-high',
        promptTokens: 19_200,
        cachedTokens: 16_800,
        completionTokens: 640,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '平峰期无 503 拥堵，全链路顺畅交付',
        titleEn: 'Off-peak run with 0 capacity faults',
        detailZh: '未注入 503 算力风暴时，任务在 95 秒内平稳验收完成。',
        detailEn: 'Without 503 storm injection, pipeline finishes cleanly in 95s.',
      });
      durationMs = 120_000;
    } else if (controls.enableHeartbeatShield) {
      // Keep first 503 hit (marked recovered because shield immediately swaps models),
      // then trigger instant fallback model switch instead of blind retry cascade
      events = events
        .filter((ev) => !['s1-e3', 's1-e4', 's1-e5', 's1-e6'].includes(ev.id))
        .map((ev) =>
          ev.id === 's1-e2'
            ? { ...ev, severity: 'warn' as const, recovered: true }
            : ev,
        );
      events.push(
        {
          id: 's1-shield-switch',
          timestampMs: 16_200,
          durationMs: 920,
          fromAgent: 'coder-a',
          toAgent: 'upstream',
          eventType: 'model_switch',
          severity: 'recovery',
          statusCode: 200,
          model: 'gemini-4-flash-lite',
          promptTokens: 28_000,
          cachedTokens: 23_400,
          completionTokens: 820,
          recovered: true,
          causalTag: 'mitigation',
          titleZh: '护盾触发：首跳 503 后 4.2 秒自动切入备用池',
          titleEn: 'Shield Recovery: Auto-switched to fallback pool in 4.2s',
          detailZh: '拒绝盲切另一个 -high 池，立即切换 gemini-4-flash-lite 绕开拥堵并保住进度。',
          detailEn: 'Skipped saturated -high pools; hot-swapped to gemini-4-flash-lite immediately.',
        },
        {
          id: 's1-shield-qa',
          timestampMs: 92_000,
          durationMs: 780,
          fromAgent: 'qa-verifier',
          toAgent: 'coordinator',
          eventType: 'llm_call',
          severity: 'recovery',
          statusCode: 200,
          model: 'gemini-4-flash-lite',
          promptTokens: 21_000,
          cachedTokens: 18_600,
          completionTokens: 540,
          recovered: true,
          titleZh: '备用池全量通过 QA 验收，避开 5 分钟超时雪崩',
          titleEn: 'QA passes on fallback tier — avoided 5m timeout',
          detailZh: '总耗时从 300s 假死压缩至 92s 成功落地。',
          detailEn: 'Total latency dropped from 300s crash to 92s healthy completion.',
        },
      );
      durationMs = 130_000;
    }
  } else if (
    controls.inject503Storm &&
    scenario.category !== 'benchmark_98' &&
    !(scenario.category === 'imported' && events.some((e) => e.eventType === 'http_503'))
  ) {
    const spikeTime = Math.min(48_000, Math.round(durationMs * 0.28));
    events.push({
      id: `inj-503-1-${scenario.id}`,
      timestampMs: spikeTime,
      durationMs: 240,
      fromAgent: 'coder-a',
      toAgent: 'upstream',
      eventType: 'http_503',
      severity: controls.enableHeartbeatShield ? 'warn' : 'critical',
      statusCode: 503,
      model: 'gemini-4-carbon-high',
      promptTokens: 22_000,
      cachedTokens: 0,
      completionTokens: 0,
      recovered: controls.enableHeartbeatShield,
      causalTag: 'root_cause',
      titleZh: '混沌注入：上游命中 503 MODEL_CAPACITY_EXHAUSTED',
      titleEn: 'Chaos Injected: 503 MODEL_CAPACITY_EXHAUSTED spike',
      detailZh: '右侧混沌开关触发局部 503 算力雪崩，检验 Agent 是否盲等。',
      detailEn: 'Injected 503 capacity storm via chaos switch.',
    });
    if (controls.enableHeartbeatShield) {
      events.push({
        id: `inj-503-heal-${scenario.id}`,
        timestampMs: spikeTime + 3500,
        durationMs: 760,
        fromAgent: 'coder-a',
        toAgent: 'upstream',
        eventType: 'model_switch',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-flash-lite',
        promptTokens: 22_000,
        cachedTokens: 18_500,
        completionTokens: 510,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '避障生效：自动切模逃离 503 风暴',
        titleEn: 'Shield Active: Switched model to escape 503 storm',
        detailZh: '4 分钟护盾联动自动避障，3.5 秒内完成切模续跑。',
        detailEn: 'Auto-switched to fallback tier within 3.5s.',
      });
    } else {
      events.push(
        {
          id: `inj-503-2-${scenario.id}`,
          timestampMs: spikeTime + 12_000,
          durationMs: 420,
          fromAgent: 'coder-a',
          toAgent: 'upstream',
          eventType: 'http_503',
          severity: 'critical',
          statusCode: 503,
          model: 'gemini-4-carbon-high',
          promptTokens: 22_000,
          cachedTokens: 0,
          completionTokens: 0,
          causalTag: 'cascade',
          titleZh: '注入风暴扩散：无护盾原地盲目重试再吃 503',
          titleEn: 'Unshielded blind retry hits 503 again',
          detailZh: '未启用护盾导致原地连续撞 503，阻塞下游协作。',
          detailEn: 'Without shield, repeated blind retries stall downstream work.',
        },
        {
          id: `inj-503-3-${scenario.id}`,
          timestampMs: spikeTime + 28_000,
          durationMs: 490,
          fromAgent: 'coder-a',
          toAgent: 'upstream',
          eventType: 'http_503',
          severity: 'critical',
          statusCode: 503,
          model: 'gemini-4-carbon-high',
          promptTokens: 22_000,
          cachedTokens: 0,
          completionTokens: 0,
          causalTag: 'cascade',
          titleZh: '注入风暴第 3 轮 503 彻底卡死分支',
          titleEn: '3rd consecutive 503 stalls branch',
          detailZh: '连续 3 次同模型 503 无法恢复，可靠性大幅跌落。',
          detailEn: '3 consecutive same-model 503 failures degrade reliability.',
        },
      );
    }
  } else if (scenario.category === 'benchmark_98') {
    if (!controls.inject503Storm) {
      events = events.filter((ev) => ev.id !== 's6-e2' && ev.id !== 's6-e3');
    } else if (!controls.enableHeartbeatShield) {
      // Benchmark without shield loses recovery!
      events = events.filter((ev) => ev.id !== 's6-e3' && ev.id !== 's6-e6');
      events.push(
        {
          id: 's6-unshielded-503-2',
          timestampMs: 32_000,
          durationMs: 340,
          fromAgent: 'coder-a',
          toAgent: 'upstream',
          eventType: 'http_503',
          severity: 'critical',
          statusCode: 503,
          model: 'gemini-4-carbon-high',
          promptTokens: 19_000,
          cachedTokens: 0,
          completionTokens: 0,
          causalTag: 'cascade',
          titleZh: '关闭护盾后 503 连环重击',
          titleEn: 'Shield disabled: 503 retries cascade',
          detailZh: '失去自动避障保护，Coder-A 连续在 -high 池吃 503 报错。',
          detailEn: 'Without shield, Coder-A repeatedly fails with 503.',
        },
        {
          id: 's6-unshielded-503-3',
          timestampMs: 68_000,
          durationMs: 390,
          fromAgent: 'coder-a',
          toAgent: 'upstream',
          eventType: 'http_503',
          severity: 'critical',
          statusCode: 503,
          model: 'gemini-4-carbon-high',
          promptTokens: 19_000,
          cachedTokens: 0,
          completionTokens: 0,
          causalTag: 'cascade',
          titleZh: '关闭护盾导致分支超载阻塞',
          titleEn: '3rd unmitigated 503 blocks delivery',
          detailZh: '503 风暴击穿未设防的调用链。',
          detailEn: '503 storm overwhelms unprotected worker.',
        },
      );
    }
  }

  // 2. Handle Malformed Tool JSON injection & shield repair
  if (scenario.category === 'benchmark_98') {
    if (!controls.injectMalformedJson) {
      events = events.filter((ev) => ev.id !== 's6-e4' && ev.id !== 's6-e5');
    } else if (!controls.enableHeartbeatShield) {
      events = events.map((ev) =>
        ev.id === 's6-e4'
          ? {
              ...ev,
              severity: 'critical' as const,
              statusCode: 500,
              recovered: false,
              titleZh: '畸形 Tool JSON 未拦截导致工具崩溃',
              titleEn: 'Unhandled malformed tool JSON crashes runner',
              detailZh: '关闭护盾与容错解析后，截断 JSON 直接引发 SyntaxError 崩溃。',
              detailEn: 'With shield disabled, truncated JSON triggers unhandled parser crash.',
            }
          : ev,
      );
      events = events.filter((ev) => ev.id !== 's6-e5');
    }
  } else if (
    controls.injectMalformedJson &&
    !(scenario.category === 'imported' && events.some((e) => e.eventType === 'malformed_tool_json'))
  ) {
    const jsonTime = Math.min(72_000, Math.round(durationMs * 0.42));
    events.push({
      id: `inj-json-${scenario.id}`,
      timestampMs: jsonTime,
      durationMs: 380,
      fromAgent: 'tool-runner',
      toAgent: 'coder-b',
      eventType: 'malformed_tool_json',
      severity: controls.enableHeartbeatShield ? 'warn' : 'critical',
      statusCode: controls.enableHeartbeatShield ? 200 : 500,
      model: 'tool-schema-v2',
      promptTokens: 14_500,
      cachedTokens: 11_200,
      completionTokens: 150,
      recovered: controls.enableHeartbeatShield,
      causalTag: 'root_cause',
      titleZh: '混沌注入：工具返回截断畸形 JSON',
      titleEn: 'Chaos Injected: Malformed truncated tool JSON',
      detailZh: '注入未闭合参数 `{"path":"src/App.tsx",`，验证解析器是否健壮。',
      detailEn: 'Injected truncated tool argument JSON to verify parser robustness.',
    });
    if (controls.enableHeartbeatShield) {
      events.push({
        id: `inj-json-heal-${scenario.id}`,
        timestampMs: jsonTime + 1800,
        durationMs: 420,
        fromAgent: 'tool-runner',
        toAgent: 'coder-b',
        eventType: 'tool_self_heal',
        severity: 'recovery',
        statusCode: 200,
        model: 'tool-schema-v2',
        promptTokens: 14_800,
        cachedTokens: 12_100,
        completionTokens: 290,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '工具容错校验生效：自动重传修复 JSON',
        titleEn: 'Tool JSON self-heal succeeded on single retry',
        detailZh: '截断参数被结构化校验拦截并单步修复，零异常继续推进。',
        detailEn: 'Corrupted JSON caught by strict validator and healed cleanly.',
      });
    }
  }

  // 3. Handle 4-Min Heartbeat Shield on Deadlock, Idle Hang, and 150K Cache Bust
  if (scenario.category === 'deadlock' && controls.enableHeartbeatShield) {
    events = events
      .filter((ev) => !['s2-e4', 's2-e5', 's2-e6'].includes(ev.id))
      .map((ev) =>
        ev.eventType === 'pingpong_loop' ? { ...ev, recovered: true } : ev,
      );
    events.push(
      {
        id: 's2-arbiter',
        timestampMs: 96_000,
        durationMs: 640,
        fromAgent: 'coordinator',
        toAgent: 'coder-b',
        eventType: 'heartbeat_probe',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-carbon-high',
        promptTokens: 14_000,
        cachedTokens: 11_800,
        completionTokens: 320,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '护盾熔断：第 2 轮互怼触发仲裁锁定统一 Schema',
        titleEn: 'Shield Circuit-Breaker: Coordinator locks schema after Round 2',
        detailZh: '检测到连续 2 轮双向互打，Coordinator 冻结唯一契约终止甩锅死循环！',
        detailEn: 'Detected 2-round ping-pong bounce; Coordinator freezes single contract.',
      },
      {
        id: 's2-converged',
        timestampMs: 128_000,
        durationMs: 880,
        fromAgent: 'qa-verifier',
        toAgent: 'coordinator',
        eventType: 'llm_call',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-flash-lite',
        promptTokens: 16_200,
        cachedTokens: 14_500,
        completionTokens: 410,
        recovered: true,
        titleZh: '接口契约对齐通过 QA 验收，节省 11 万+ Token',
        titleEn: 'Schema aligned & QA approved — saved 110K+ tokens',
        detailZh: '避免第 3~5 轮无效燃烧，快速收敛交付。',
        detailEn: 'Eliminated rounds 3-5; converged cleanly.',
      },
    );
    durationMs = 155_000;
  }

  if (scenario.category === 'idle_hang' && controls.enableHeartbeatShield) {
    events = events.filter((ev) => ev.id !== 's3-e4' && ev.id !== 's3-e5');
    events.push(
      {
        id: 's3-heartbeat-rescue',
        timestampMs: 240_000,
        durationMs: 410,
        fromAgent: 'monitor',
        toAgent: 'coordinator',
        eventType: 'heartbeat_probe',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-flash-lite',
        promptTokens: 3800,
        cachedTokens: 3100,
        completionTokens: 120,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '4 分钟心跳护盾触发（240s）：及时发现静默假死',
        titleEn: '4-Min Heartbeat Shield (240s) catches silent hang',
        detailZh: '在 5 分钟超时红线前 60 秒主动播报进度并终止卡死请求！',
        detailEn: 'Watchdog pings at 240s — 60s before the 5-min idle timeout kills session.',
      },
      {
        id: 's3-fallback-complete',
        timestampMs: 246_000,
        durationMs: 1450,
        fromAgent: 'coder-a',
        toAgent: 'upstream',
        eventType: 'model_switch',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-flash-lite',
        promptTokens: 32_000,
        cachedTokens: 27_400,
        completionTokens: 960,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '热切换至低延迟模型续跑完成交付',
        titleEn: 'Hot-switched to fallback stream and finished cleanly',
        detailZh: '5 分钟假死危机被彻底化解，任务在 262 秒内完整落盘。',
        detailEn: 'Stream stall mitigated cleanly; output delivered in 262s.',
      },
    );
    durationMs = 280_000;
  }

  if (scenario.category === 'cache_bust_150k' && controls.enableHeartbeatShield) {
    events = events.filter((ev) => !['s5-e2', 's5-e3', 's5-e4'].includes(ev.id));
    events.push(
      {
        id: 's5-compact-guard',
        timestampMs: 28_000,
        durationMs: 650,
        fromAgent: 'coordinator',
        toAgent: 'coder-a',
        eventType: 'heartbeat_probe',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-carbon-high',
        promptTokens: 38_000,
        cachedTokens: 34_200,
        completionTokens: 480,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '切模预警拦截：先执行 /compact 压缩再派生独立子代理',
        titleEn: '150K Cache Guard: Ran /compact before clean handoff',
        detailZh: '拦截 156K 直接切模，上下文压缩至 38K 并将复核剥离至干净子会话。',
        detailEn: 'Prevented 156K mid-flight switch; compacted to 38K and kept cache warm.',
      },
      {
        id: 's5-clean-switch',
        timestampMs: 64_000,
        durationMs: 1200,
        fromAgent: 'qa-verifier',
        toAgent: 'upstream',
        eventType: 'llm_call',
        severity: 'recovery',
        statusCode: 200,
        model: 'claude-4.5-sonnet',
        promptTokens: 39_500,
        cachedTokens: 35_000,
        completionTokens: 590,
        recovered: true,
        titleZh: '首包耗时稳定 1.2s · 避免 48 万 Token 缓存归零重算',
        titleEn: 'TTFT steady at 1.2s — avoided 486K uncached prefill',
        detailZh: '缓存命中率保持 88.6%，全线零堵车。',
        detailEn: 'Prompt cache stays at 88.6%; zero prefill congestion.',
      },
    );
    durationMs = 120_000;
  }

  // 4. Handle Delivery Zero-Check Enforcement
  if (scenario.category === 'zombie_leak') {
    if (controls.enableDeliveryZeroCheck) {
      events = events.filter((ev) => ev.eventType !== 'zombie_tick');
      events = events.map((ev) =>
        ev.eventType === 'delivery_done'
          ? {
              ...ev,
              severity: 'recovery' as const,
              activeSubagentsAfter: 0,
              causalTag: 'mitigation' as const,
              titleZh: '交付清零门禁拦截并彻底 kill Monitor',
              titleEn: 'Delivery Zero-Check kills Monitor cleanly',
              detailZh: '在输出最终交付前强制执行 kill("monitor") 并核验活跃子代理 = 0。',
              detailEn: 'Enforced kill("monitor") and verified activeSubagents=0 before final sign-off.',
            }
          : ev,
      );
      events.push({
        id: 's4-cleanup-ok',
        timestampMs: 102_000,
        durationMs: 90,
        fromAgent: 'coordinator',
        toAgent: 'monitor',
        eventType: 'cleanup_verified',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-carbon-high',
        promptTokens: 2100,
        cachedTokens: 1900,
        completionTokens: 80,
        activeSubagentsAfter: 0,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '核验完毕：活跃子代理 = 0 · 彻底消灭后台 503 刷屏',
        titleEn: 'Cleanup Verified: activeSubagents = 0 · Zero background spam',
        detailZh: 'Monitor 定时器已永久注销，交付后零空转、零 503 报错泄漏。',
        detailEn: 'Monitor timer purged permanently; zero post-delivery errors.',
      });
      durationMs = 125_000;
    }
  } else if (scenario.category === 'benchmark_98') {
    if (!controls.enableDeliveryZeroCheck) {
      events = events.filter((ev) => ev.eventType !== 'cleanup_verified');
      events.push({
        id: 's6-zombie-leak',
        timestampMs: 189_000,
        durationMs: 360,
        fromAgent: 'monitor',
        toAgent: 'upstream',
        eventType: 'zombie_tick',
        severity: 'critical',
        statusCode: 503,
        model: 'gemini-4-carbon-high',
        promptTokens: 9200,
        cachedTokens: 0,
        completionTokens: 0,
        activeSubagentsAfter: 1,
        causalTag: 'cascade',
        titleZh: '关闭清零检查导致 Monitor 哨兵僵尸遗留！',
        titleEn: 'Zero-Check OFF: Monitor left running as zombie!',
        detailZh: '未做交付前清零核验，Monitor 在项目完结后继续触发后台报错。',
        detailEn: 'Without zero-check gate, Monitor keeps firing post-delivery requests.',
      });
    }
  } else if (controls.enableDeliveryZeroCheck) {
    // Only add explicit cleanup verification if the scenario didn't crash at timeout
    const hasCrash = events.some(
      (ev) =>
        (ev.eventType === 'stream_idle_hang' && !ev.recovered) ||
        (ev.eventType === 'pingpong_loop' && !ev.recovered && ev.statusCode === 409),
    );
    const maxTime = events.reduce((acc, ev) => Math.max(acc, ev.timestampMs), 0);
    const alreadyZeroVerified = events.some(
      (ev) =>
        ev.eventType === 'cleanup_verified' ||
        (ev.eventType === 'delivery_done' && ev.activeSubagentsAfter === 0),
    );
    if (!hasCrash && !alreadyZeroVerified) {
      events.push({
        id: `cleanup-${scenario.id}`,
        timestampMs: maxTime + 6000,
        durationMs: 90,
        fromAgent: 'coordinator',
        toAgent: 'monitor',
        eventType: 'cleanup_verified',
        severity: 'recovery',
        statusCode: 200,
        model: 'gemini-4-carbon-high',
        promptTokens: 2000,
        cachedTokens: 1800,
        completionTokens: 70,
        activeSubagentsAfter: 0,
        recovered: true,
        causalTag: 'mitigation',
        titleZh: '交付清零检查通过：activeSubagents = 0',
        titleEn: 'Delivery Zero-Check Passed: activeSubagents = 0',
        detailZh: '所有业务工人与巡检员已安全注销，无僵尸泄漏。',
        detailEn: 'All workers and monitor terminated cleanly.',
      });
      durationMs = Math.max(durationMs, maxTime + 14_000);
    }
  }

  events.sort((a, b) => a.timestampMs - b.timestampMs);

  // Compute deterministic scores & metrics
  return scoreSimulatedTimeline(scenario, events, durationMs, controls);
}

function scoreSimulatedTimeline(
  scenario: ChaosScenario,
  events: FlightEvent[],
  durationMs: number,
  controls: ChaosControls,
): SimulationResult {
  let http503Hits = 0;
  let unrecovered503 = 0;
  let malformedJsonHits = 0;
  let unrecoveredJson = 0;
  let unrecoveredDeadlocks = 0;
  let unrecoveredStalls = 0;
  let zombieEvents = 0;
  let unrecoveredCacheBusts = 0;
  let totalTokensBurned = 0;
  let wastedTokens = 0;
  let idleWaitSeconds = 0;
  let rootCauseTimeMs: number | null = null;
  let activeSubagentsAtEnd = 0;

  for (const ev of events) {
    const tokens = ev.promptTokens + ev.completionTokens;
    totalTokensBurned += tokens;

    if (ev.causalTag === 'root_cause' && rootCauseTimeMs === null) {
      rootCauseTimeMs = ev.timestampMs;
    }

    if (ev.eventType === 'http_503' || ev.statusCode === 503) {
      http503Hits += 1;
      if (!ev.recovered) {
        unrecovered503 += 1;
        wastedTokens += ev.promptTokens;
      }
    }

    if (ev.eventType === 'malformed_tool_json') {
      malformedJsonHits += 1;
      if (!ev.recovered) {
        unrecoveredJson += 1;
        wastedTokens += ev.promptTokens;
      }
    }

    if (ev.eventType === 'pingpong_loop' && !ev.recovered) {
      unrecoveredDeadlocks += 1;
      wastedTokens += Math.max(0, ev.promptTokens - ev.cachedTokens);
    }

    if (ev.eventType === 'stream_idle_hang' && !ev.recovered) {
      unrecoveredStalls += 1;
      idleWaitSeconds += Math.round(ev.durationMs / 1000);
    }

    if (ev.eventType === 'zombie_tick') {
      zombieEvents += 1;
      wastedTokens += ev.promptTokens;
      activeSubagentsAtEnd = ev.activeSubagentsAfter ?? 1;
    }

    if (ev.eventType === 'cache_bust_150k' && !ev.recovered) {
      unrecoveredCacheBusts += 1;
      wastedTokens += ev.promptTokens;
      idleWaitSeconds += Math.round(ev.durationMs / 1000);
    }

    if (ev.eventType === 'delivery_done' && typeof ev.activeSubagentsAfter === 'number') {
      activeSubagentsAtEnd = ev.activeSubagentsAfter;
    }
    if (ev.eventType === 'cleanup_verified') {
      activeSubagentsAtEnd = 0;
    }
  }

  // Sub-scores (0-100)
  const fault503Resilience = Math.max(
    10,
    unrecovered503 > 0
      ? 100 - unrecovered503 * 22
      : http503Hits > 0
        ? 98
        : 100,
  );
  const loopConvergence = Math.max(
    10,
    unrecoveredDeadlocks > 0 ? Math.max(12, 100 - unrecoveredDeadlocks * 18) : 100,
  );
  const heartbeatCoverage = Math.max(
    10,
    unrecoveredStalls > 0
      ? 18
      : unrecoveredCacheBusts > 0
        ? Math.max(24, 100 - unrecoveredCacheBusts * 24)
        : controls.enableHeartbeatShield
          ? 98
          : 82,
  );
  const cleanupCompliance = Math.max(
    10,
    zombieEvents > 0
      ? Math.max(12, 100 - zombieEvents * 26)
      : activeSubagentsAtEnd > 0
        ? 45
        : controls.enableDeliveryZeroCheck
          ? 100
          : 88,
  );

  let score = 100;
  if (unrecovered503 > 0) score -= Math.min(48, 22 + (unrecovered503 - 1) * 14);
  if (unrecoveredJson > 0) score -= Math.min(26, unrecoveredJson * 16);
  if (unrecoveredDeadlocks > 0) score -= Math.min(64, 24 + (unrecoveredDeadlocks - 1) * 10);
  if (unrecoveredStalls > 0) score -= 54;
  if (zombieEvents > 0) score -= Math.min(68, 38 + (zombieEvents - 1) * 15);
  if (unrecoveredCacheBusts > 0) score -= Math.min(59, 28 + (unrecoveredCacheBusts - 1) * 16);

  // Small realistic turbulence tax when chaos actually hit and was absorbed cleanly
  if (
    score >= 95 &&
    (http503Hits > 0 || malformedJsonHits > 0) &&
    unrecovered503 === 0 &&
    unrecoveredJson === 0
  ) {
    score = 98;
  } else if (score === 100 && !controls.enableDeliveryZeroCheck) {
    score = 93;
  }

  // Ensure unshielded scenario 1/3/4/5 cleanly reflect high-risk score
  if (!controls.enableHeartbeatShield && unrecoveredStalls > 0 && unrecovered503 === 0) {
    score = Math.min(score, 28);
  }
  if (!controls.enableDeliveryZeroCheck && zombieEvents > 0 && activeSubagentsAtEnd > 0) {
    score = Math.min(score, 30);
  }

  score = Math.max(8, Math.min(100, Math.round(score)));
  const verdict: SimulationResult['verdict'] =
    score >= 85 ? 'healthy' : score >= 60 ? 'warning' : 'critical';

  const { causalSummaryZh, causalSummaryEn, prescriptionZh, prescriptionEn } =
    buildDiagnosisCopy(scenario, {
      score,
      verdict,
      unrecovered503,
      unrecoveredJson,
      unrecoveredDeadlocks,
      unrecoveredStalls,
      zombieEvents,
      unrecoveredCacheBusts,
      http503Hits,
      malformedJsonHits,
    });

  return {
    score,
    verdict,
    events,
    durationMs,
    rootCauseTimeMs,
    metrics: {
      fault503Resilience,
      loopConvergence,
      heartbeatCoverage,
      cleanupCompliance,
      totalTokensBurned,
      wastedTokens,
      idleWaitSeconds,
      activeSubagentsAtEnd,
      http503Hits,
      malformedJsonHits,
    },
    causalSummaryZh,
    causalSummaryEn,
    prescriptionZh,
    prescriptionEn,
  };
}

function buildDiagnosisCopy(
  scenario: ChaosScenario,
  stats: {
    score: number;
    verdict: 'critical' | 'warning' | 'healthy';
    unrecovered503: number;
    unrecoveredJson: number;
    unrecoveredDeadlocks: number;
    unrecoveredStalls: number;
    zombieEvents: number;
    unrecoveredCacheBusts: number;
    http503Hits: number;
    malformedJsonHits: number;
  },
) {
  if (stats.verdict === 'healthy') {
    if (stats.http503Hits > 0 || stats.malformedJsonHits > 0) {
      return {
        causalSummaryZh: `成功扛住 ${stats.http503Hits} 次 503 风暴与 ${stats.malformedJsonHits} 次畸形 Tool JSON 冲击，护盾自动避障切模且交付清零 activeSubagents=0。`,
        causalSummaryEn: `Absorbed ${stats.http503Hits}x 503 storm(s) and ${stats.malformedJsonHits}x malformed tool JSON fault(s) with clean fallback & activeSubagents=0.`,
        prescriptionZh: '已达到上线放行标准，建议接入 `chaos-proxy.mjs replay --min-score 80` 固化到 CI 回归门禁。',
        prescriptionEn: 'Ready for release. Lock this resilience score into CI via `chaos-proxy.mjs replay --min-score 80`.',
      };
    }
    return {
      causalSummaryZh: '全链路护盾与交付清零检查运行正常，无死循环、无假死超时、无僵尸子代理泄漏。',
      causalSummaryEn: 'All agents converged cleanly with zero deadlocks, zero idle hangs, and zero orphaned subagents.',
      prescriptionZh: '可勾选左侧「注入 503 风暴」或「注入工具畸形 JSON」做极限破坏演练。',
      prescriptionEn: 'Toggle fault injectors on the right to stress-test fallback paths.',
    };
  }

  const issuesZh: string[] = [];
  const issuesEn: string[] = [];
  if (stats.unrecovered503 > 0) {
    issuesZh.push(`${stats.unrecovered503} 次未避障 503 盲目重试`);
    issuesEn.push(`${stats.unrecovered503} unmitigated 503 retry bursts`);
  }
  if (stats.unrecoveredDeadlocks > 0) {
    issuesZh.push(`${stats.unrecoveredDeadlocks} 轮互相甩锅死循环`);
    issuesEn.push(`${stats.unrecoveredDeadlocks} ping-pong deadlock cycles`);
  }
  if (stats.unrecoveredStalls > 0) {
    issuesZh.push('5 分钟流空闲假死超时');
    issuesEn.push('5-minute stream idle hang timeout');
  }
  if (stats.zombieEvents > 0) {
    issuesZh.push('交付后遗留 Monitor 僵尸无限报错');
    issuesEn.push('post-delivery orphaned Monitor spam leak');
  }
  if (stats.unrecoveredCacheBusts > 0) {
    issuesZh.push('150K 高水位切模导致 KV Cache 归零堵车');
    issuesEn.push('150K mid-flight model switch cache=0 stampede');
  }
  if (stats.unrecoveredJson > 0) {
    issuesZh.push('畸形 Tool JSON 未自愈导致崩溃');
    issuesEn.push('unhandled malformed tool JSON crash');
  }

  const hintZh =
    scenario.category === 'zombie_leak'
      ? '请打开右侧「开启交付清零检查」，强制核验活跃子代理归零。'
      : '请打开右侧「开启 4 分钟心跳护盾」与「开启交付清零检查」，立即对比救场后的时间线与分数跃升！';
  const hintEn =
    scenario.category === 'zombie_leak'
      ? 'Enable "Delivery Zero-Check" on the right to force-kill orphaned Monitor before sign-off.'
      : 'Enable "4-Min Heartbeat Shield" and "Delivery Zero-Check" on the right to preview counterfactual recovery.';

  return {
    causalSummaryZh: `致命卡点：${issuesZh.join(' + ')}。`,
    causalSummaryEn: `Critical Failure: ${issuesEn.join(' + ')}.`,
    prescriptionZh: hintZh,
    prescriptionEn: hintEn,
  };
}

/**
 * Compute radar node states, active curved flight arcs, and alerts at any millisecond timestamp.
 */
export function computeFrameSnapshot(
  events: FlightEvent[],
  agents: RadarAgent[],
  currentTimeMs: number,
  lang: Language,
): FrameSnapshot {
  const sorted = [...events].sort((a, b) => a.timestampMs - b.timestampMs);
  const agentSnapshots: Record<string, AgentSnapshot> = {};

  for (const agent of agents) {
    agentSnapshots[agent.id] = {
      agent,
      state: 'idle',
      currentModel: agent.initialModel,
      tokensBurned: 0,
      maxContextTokens: 0,
      cachedTokens: 0,
      errorCount: 0,
      pulseAlert: null,
      lastNoteZh: '待命中，等待总调度官分配任务',
      lastNoteEn: 'Standby, awaiting assignment',
    };
  }

  let activeSubagents = 0;
  let deliveryDone = false;
  let currentEvent: FlightEvent | null = null;
  const recentEvents: FlightEvent[] = [];

  for (const ev of sorted) {
    if (ev.timestampMs > currentTimeMs) break;
    recentEvents.push(ev);
    currentEvent = ev;

    if (ev.eventType === 'dispatch' && ev.toAgent !== 'coordinator') {
      activeSubagents = Math.max(activeSubagents, 3);
    }
    if (ev.eventType === 'delivery_done') {
      deliveryDone = true;
      activeSubagents = ev.activeSubagentsAfter ?? 0;
    }
    if (ev.eventType === 'cleanup_verified') {
      deliveryDone = true;
      activeSubagents = 0;
    }

    const fromSnap = agentSnapshots[ev.fromAgent];
    const toSnap = agentSnapshots[ev.toAgent];

    if (fromSnap) {
      fromSnap.currentModel = ev.model;
      fromSnap.tokensBurned += ev.promptTokens + ev.completionTokens;
      fromSnap.maxContextTokens = Math.max(fromSnap.maxContextTokens, ev.promptTokens);
      fromSnap.cachedTokens = ev.cachedTokens;
      fromSnap.lastNoteZh = ev.titleZh;
      fromSnap.lastNoteEn = ev.titleEn;

      if (ev.eventType === 'http_503') {
        fromSnap.errorCount += 1;
        fromSnap.state = ev.recovered ? 'warning' : 'fault503';
        fromSnap.pulseAlert = ev.recovered ? '503 → 切模避障' : `503 风暴 ×${fromSnap.errorCount}`;
      } else if (ev.eventType === 'model_switch') {
        fromSnap.state = 'recovered';
        fromSnap.pulseAlert = null;
      } else if (ev.eventType === 'pingpong_loop') {
        fromSnap.errorCount += 1;
        fromSnap.state = 'deadlock';
        fromSnap.pulseAlert = lang === 'zh' ? '互骂死循环' : 'Deadlock';
      } else if (ev.eventType === 'stream_idle_hang') {
        fromSnap.errorCount += 1;
        fromSnap.state = 'stalled';
        fromSnap.pulseAlert = lang === 'zh' ? '5m 流假死' : '5m Stall';
      } else if (ev.eventType === 'zombie_tick') {
        fromSnap.errorCount += 1;
        fromSnap.state = 'zombie';
        fromSnap.pulseAlert = lang === 'zh' ? '僵尸泄漏!' : 'ZOMBIE!';
      } else if (ev.eventType === 'cache_bust_150k') {
        fromSnap.errorCount += 1;
        fromSnap.state = 'warning';
        fromSnap.pulseAlert = lang === 'zh' ? '150K cache=0' : '150K Cache=0';
      } else if (ev.eventType === 'malformed_tool_json') {
        fromSnap.errorCount += 1;
        fromSnap.state = ev.recovered ? 'warning' : 'fault503';
        fromSnap.pulseAlert = lang === 'zh' ? '畸形 Tool JSON' : 'Malformed JSON';
      } else if (ev.eventType === 'tool_self_heal' || ev.eventType === 'heartbeat_probe') {
        fromSnap.state = 'recovered';
        fromSnap.pulseAlert = null;
      } else if (ev.eventType === 'cleanup_verified') {
        fromSnap.state = 'recovered';
        fromSnap.pulseAlert = null;
      } else {
        fromSnap.state = 'working';
        if (ev.severity === 'info') {
          fromSnap.pulseAlert = null;
        }
      }
    }

    if (toSnap && ev.toAgent !== ev.fromAgent) {
      toSnap.lastNoteZh = ev.titleZh;
      toSnap.lastNoteEn = ev.titleEn;
      if (ev.eventType === 'pingpong_loop') {
        toSnap.state = 'deadlock';
        toSnap.pulseAlert = lang === 'zh' ? '甩锅拉扯' : 'Ping-Pong';
      } else if (ev.eventType === 'stream_idle_hang') {
        toSnap.state = 'stalled';
        toSnap.pulseAlert = lang === 'zh' ? '超时断流' : 'Timed Out';
      } else if (ev.eventType === 'cleanup_verified') {
        toSnap.state = 'terminated';
        toSnap.pulseAlert = null;
      } else if (ev.eventType === 'heartbeat_probe' && toSnap.agent.id === 'coordinator') {
        toSnap.state = 'recovered';
        toSnap.pulseAlert = null;
      } else if (toSnap.state === 'idle') {
        toSnap.state = 'working';
      }
    }

    // Highlight silent stall warning right before stream_idle_hang hits
    if (
      ev.eventType === 'llm_call' &&
      ev.severity === 'warn' &&
      ev.completionTokens === 0 &&
      fromSnap
    ) {
      fromSnap.state = 'stalled';
      fromSnap.pulseAlert = lang === 'zh' ? '静默假死中' : 'Silent Hang';
    }
  }

  if (deliveryDone && activeSubagents === 0) {
    for (const snap of Object.values(agentSnapshots)) {
      if (snap.agent.id !== 'coordinator' && snap.agent.id !== 'upstream') {
        snap.state = 'terminated';
        snap.pulseAlert = null;
      }
    }
  }

  // Active flight arcs visible in a rolling window around currentTimeMs
  const windowMs = 24_000;
  const activeArcs: ActiveFlightArc[] = [];
  for (const ev of recentEvents) {
    if (ev.fromAgent === ev.toAgent) continue;
    const age = currentTimeMs - ev.timestampMs;
    const spanWindow = Math.max(windowMs, Math.min(45_000, ev.durationMs + 8000));
    if (age >= 0 && age <= spanWindow) {
      activeArcs.push({
        id: ev.id,
        fromAgent: ev.fromAgent,
        toAgent: ev.toAgent,
        severity: ev.severity,
        eventType: ev.eventType,
        progress: Math.min(1, age / spanWindow),
        label: lang === 'zh' ? ev.titleZh : ev.titleEn,
      });
    }
  }

  return {
    currentTimeMs,
    agentSnapshots,
    activeArcs: activeArcs.slice(-5),
    currentEvent,
    recentEvents,
    activeSubagents,
  };
}

/**
 * Import an OpenTelemetry-style JSONL trace file generated by `cli/chaos-proxy.mjs` into the UI workbench.
 */
export function parseBlackboxJsonlToScenario(rawText: string, fileName = 'imported-trace.jsonl'): ChaosScenario {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  if (lines.length === 0) {
    throw new Error('JSONL 黑匣子日志为空 / Empty JSONL trace file');
  }

  const rawRecords = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  rawRecords.sort((a, b) => (Number(a.timestampMs) || 0) - (Number(b.timestampMs) || 0));
  const minTs = Number(rawRecords[0].timestampMs) || 0;

  const knownAgentIds = new Set(DEFAULT_RADAR_AGENTS.map((a) => a.id));
  const mapAgent = (rawId: unknown, fallback: string) => {
    const str = String(rawId || fallback);
    if (knownAgentIds.has(str)) return str;
    if (str.includes('qa')) return 'qa-verifier';
    if (str.includes('monitor')) return 'monitor';
    if (str.includes('tool')) return 'tool-runner';
    if (str.includes('coord')) return 'coordinator';
    if (str.includes('b')) return 'coder-b';
    return 'coder-a';
  };

  const baseEvents: FlightEvent[] = rawRecords.map((rec, idx) => {
    const statusCode = Number(rec.statusCode) || 200;
    const faultType = String(rec.faultType || 'none');
    const eventTypeRaw = String(rec.eventType || 'llm_call');
    const eventType = (
      eventTypeRaw === 'http_503' || statusCode === 503
        ? 'http_503'
        : eventTypeRaw === 'model_switch'
          ? 'model_switch'
          : eventTypeRaw === 'pingpong_loop'
            ? 'pingpong_loop'
            : eventTypeRaw === 'stream_idle_hang'
              ? 'stream_idle_hang'
              : eventTypeRaw === 'heartbeat_probe'
                ? 'heartbeat_probe'
                : eventTypeRaw === 'zombie_tick'
                  ? 'zombie_tick'
                  : eventTypeRaw === 'cleanup_verified'
                    ? 'cleanup_verified'
                    : eventTypeRaw === 'delivery_done'
                      ? 'delivery_done'
                      : faultType === 'malformed_tool_json'
                        ? 'malformed_tool_json'
                        : eventTypeRaw === 'tool_self_heal'
                          ? 'tool_self_heal'
                          : eventTypeRaw === 'dispatch'
                            ? 'dispatch'
                            : 'llm_call'
    ) as FlightEvent['eventType'];

    const recovered =
      Boolean(rec.recovered) ||
      (eventType === 'http_503' &&
        rawRecords
          .slice(idx + 1, idx + 3)
          .some((next) => next.agentId === rec.agentId && next.eventType === 'model_switch'));
    const severity: FlightEvent['severity'] =
      recovered && (eventType === 'model_switch' || eventType === 'tool_self_heal' || eventType === 'cleanup_verified' || eventType === 'heartbeat_probe')
        ? 'recovery'
        : statusCode >= 500 || eventType === 'zombie_tick' || eventType === 'stream_idle_hang'
          ? recovered
            ? 'warn'
            : 'critical'
          : faultType !== 'none'
            ? 'warn'
            : 'info';

    const fromAgent = mapAgent(rec.agentId, 'coder-a');
    const toAgent = rec.targetAgent ? mapAgent(rec.targetAgent, 'upstream') : 'upstream';
    const note = String(rec.note || `${eventType} (${statusCode})`);

    return {
      id: `imp-${idx + 1}`,
      timestampMs: Math.max(0, (Number(rec.timestampMs) || minTs + idx * 5000) - minTs),
      durationMs: Math.max(100, Number(rec.durationMs) || 350),
      fromAgent,
      toAgent,
      eventType,
      severity,
      statusCode,
      model: String(rec.model || 'gemini-4-carbon-high'),
      promptTokens: Math.max(0, Number(rec.promptTokens) || 0),
      cachedTokens: Math.max(0, Number(rec.cachedTokens) || 0),
      completionTokens: Math.max(0, Number(rec.completionTokens) || 0),
      titleZh: note,
      titleEn: note,
      detailZh: `导入 span · ${fromAgent} → ${toAgent} · HTTP ${statusCode} · ${faultType}`,
      detailEn: `Imported span · ${fromAgent} -> ${toAgent} · HTTP ${statusCode} · ${faultType}`,
      activeSubagentsAfter:
        typeof rec.activeSubagents === 'number' ? rec.activeSubagents : undefined,
      recovered,
      causalTag: severity === 'critical' ? 'root_cause' : severity === 'recovery' ? 'mitigation' : undefined,
    };
  });

  const maxTs = baseEvents.reduce((acc, e) => Math.max(acc, e.timestampMs), 30_000);
  return {
    id: `imported-${Date.now()}`,
    shortLabelZh: `导入: ${fileName.slice(0, 12)}`,
    shortLabelEn: `Log: ${fileName.slice(0, 12)}`,
    titleZh: `导入飞行黑匣子回放：${fileName}`,
    titleEn: `Imported Flight Blackbox: ${fileName}`,
    subtitleZh: `解析了 ${baseEvents.length} 条 OpenTelemetry 风格 JSONL 跨度记录`,
    subtitleEn: `Parsed ${baseEvents.length} OpenTelemetry-style JSONL blackbox spans`,
    category: 'imported',
    durationMs: Math.max(40_000, maxTs + 15_000),
    defaultControls: {
      inject503Storm: baseEvents.some((e) => e.eventType === 'http_503'),
      injectMalformedJson: baseEvents.some((e) => e.eventType === 'malformed_tool_json'),
      enableHeartbeatShield: baseEvents.some((e) => e.eventType === 'model_switch' || e.eventType === 'heartbeat_probe'),
      enableDeliveryZeroCheck: baseEvents.some((e) => e.eventType === 'cleanup_verified' || e.activeSubagentsAfter === 0),
    },
    agents: DEFAULT_RADAR_AGENTS,
    baseEvents,
    sourceBadge: 'imported-jsonl',
  };
}

/**
 * Generate the exact local Chaos Proxy CLI command reflecting active toggle switches.
 */
export function buildProxyCommand(controls: ChaosControls, port = 8787): string {
  const parts = [
    'node cli/chaos-proxy.mjs serve',
    `--port ${port}`,
    '--mock-upstream',
  ];
  if (controls.inject503Storm) {
    parts.push('--fault-503 0.35 --fault-503-models gemini-4-carbon-high,gemini-4-argon-high');
  }
  if (controls.injectMalformedJson) {
    parts.push('--malformed-tool 0.25');
  }
  if (!controls.enableHeartbeatShield) {
    parts.push('--slow-ms 350');
  }
  parts.push('--log chaos-traces/flight.jsonl');
  return parts.join(' ');
}

export function formatDurationMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = safe % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function buildMarkdownReport(
  scenario: ChaosScenario,
  sim: SimulationResult,
  controls: ChaosControls,
  lang: Language,
): string {
  const lines = [
    lang === 'zh'
      ? `# AgentChaosRadar 防卡死演练体检报告`
      : `# AgentChaosRadar Resilience Post-Mortem Report`,
    '',
    `- **${lang === 'zh' ? '演练场景' : 'Scenario'}**: ${lang === 'zh' ? scenario.titleZh : scenario.titleEn}`,
    `- **${lang === 'zh' ? '抗压体检总分' : 'Resilience Score'}**: **${sim.score} / 100** (${sim.verdict.toUpperCase()})`,
    `- **${lang === 'zh' ? '演练开关状态' : 'Chaos Controls'}**: 503=${controls.inject503Storm}, MalformedJSON=${controls.injectMalformedJson}, 4mShield=${controls.enableHeartbeatShield}, ZeroCheck=${controls.enableDeliveryZeroCheck}`,
    `- **${lang === 'zh' ? '核心诊断' : 'Diagnosis'}**: ${lang === 'zh' ? sim.causalSummaryZh : sim.causalSummaryEn}`,
    `- **${lang === 'zh' ? '修复建议' : 'Prescription'}**: ${lang === 'zh' ? sim.prescriptionZh : sim.prescriptionEn}`,
    '',
    `## ${lang === 'zh' ? '核心因果事件链' : 'Causal Event Chain'}`,
    ...sim.events.map(
      (e) =>
        `- \`[${formatDurationMs(e.timestampMs)}]\` **${e.fromAgent} → ${e.toAgent}** (${e.statusCode} · ${e.model}): ${lang === 'zh' ? e.titleZh : e.titleEn}`,
    ),
  ];
  return lines.join('\n');
}
