import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CHAOS_SCENARIOS } from '../src/data/chaosFixtures';
import {
  buildMarkdownReport,
  buildProxyCommand,
  computeFrameSnapshot,
  parseBlackboxJsonlToScenario,
  simulateScenarioWithControls,
} from '../src/engine/chaosEngine';

describe('AgentChaosRadar Simulation Engine & 6 Disaster Fixtures', () => {
  it('includes all 6 required multi-agent disaster fixtures with valid baseline scores', () => {
    expect(CHAOS_SCENARIOS).toHaveLength(6);

    const results = CHAOS_SCENARIOS.map((s) => ({
      id: s.id,
      category: s.category,
      sim: simulateScenarioWithControls(s, s.defaultControls),
    }));

    // Scenarios 1-5 default to broken/critical baselines; Scenario 6 is the 98-point benchmark
    for (const r of results.slice(0, 5)) {
      expect(r.sim.verdict).toBe('critical');
      expect(r.sim.score).toBeLessThan(55);
    }

    const benchmark = results[5];
    expect(benchmark.category).toBe('benchmark_98');
    expect(benchmark.sim.score).toBe(98);
    expect(benchmark.sim.verdict).toBe('healthy');
    expect(benchmark.sim.metrics.activeSubagentsAtEnd).toBe(0);
  });

  it('Scenario 1 (503 Storm): 4-min shield switches away from -high pool and lifts score >= 90', () => {
    const storm = CHAOS_SCENARIOS.find((s) => s.category === 'storm_503')!;
    const broken = simulateScenarioWithControls(storm, storm.defaultControls);
    expect(broken.score).toBeLessThan(45);
    expect(broken.metrics.http503Hits).toBeGreaterThanOrEqual(4);

    const shielded = simulateScenarioWithControls(storm, {
      ...storm.defaultControls,
      enableHeartbeatShield: true,
      enableDeliveryZeroCheck: true,
    });
    expect(shielded.verdict).toBe('healthy');
    expect(shielded.score).toBeGreaterThanOrEqual(90);
    expect(shielded.events.some((e) => e.eventType === 'model_switch')).toBe(true);
  });

  it('Scenario 2 (Ping-Pong Deadlock): heartbeat arbiter breaks 5-round blame loop', () => {
    const deadlock = CHAOS_SCENARIOS.find((s) => s.category === 'deadlock')!;
    const broken = simulateScenarioWithControls(deadlock, deadlock.defaultControls);
    expect(broken.verdict).toBe('critical');
    expect(broken.metrics.wastedTokens).toBeGreaterThan(100_000);

    const shielded = simulateScenarioWithControls(deadlock, {
      ...deadlock.defaultControls,
      enableHeartbeatShield: true,
      enableDeliveryZeroCheck: true,
    });
    expect(shielded.verdict).toBe('healthy');
    expect(shielded.score).toBeGreaterThanOrEqual(90);
    expect(shielded.metrics.wastedTokens).toBeLessThan(broken.metrics.wastedTokens);
  });

  it('Scenario 3 (5-Min Stream Idle Hang): 240s heartbeat probe rescues before 300s timeout', () => {
    const hang = CHAOS_SCENARIOS.find((s) => s.category === 'idle_hang')!;
    const broken = simulateScenarioWithControls(hang, hang.defaultControls);
    expect(broken.score).toBeLessThanOrEqual(30);
    expect(broken.metrics.idleWaitSeconds).toBeGreaterThanOrEqual(300);

    const shielded = simulateScenarioWithControls(hang, {
      ...hang.defaultControls,
      enableHeartbeatShield: true,
      enableDeliveryZeroCheck: true,
    });
    expect(shielded.verdict).toBe('healthy');
    expect(shielded.score).toBeGreaterThanOrEqual(90);
    expect(
      shielded.events.some(
        (e) => e.eventType === 'heartbeat_probe' && e.timestampMs === 240_000,
      ),
    ).toBe(true);
  });

  it('Scenario 4 (Zombie Monitor Leak): delivery zero-check kills orphaned monitor and sets activeSubagents=0', () => {
    const zombie = CHAOS_SCENARIOS.find((s) => s.category === 'zombie_leak')!;
    const leaked = simulateScenarioWithControls(zombie, zombie.defaultControls);
    expect(leaked.verdict).toBe('critical');
    expect(leaked.metrics.activeSubagentsAtEnd).toBeGreaterThan(0);

    const cleaned = simulateScenarioWithControls(zombie, {
      ...zombie.defaultControls,
      enableDeliveryZeroCheck: true,
    });
    expect(cleaned.verdict).toBe('healthy');
    expect(cleaned.score).toBeGreaterThanOrEqual(90);
    expect(cleaned.metrics.activeSubagentsAtEnd).toBe(0);
    expect(cleaned.events.some((e) => e.eventType === 'zombie_tick')).toBe(false);
  });

  it('Scenario 5 (150K Context Cache Bust): /compact guard prevents KV cache=0 prefill jam', () => {
    const cacheBust = CHAOS_SCENARIOS.find((s) => s.category === 'cache_bust_150k')!;
    const broken = simulateScenarioWithControls(cacheBust, cacheBust.defaultControls);
    expect(broken.verdict).toBe('critical');
    expect(broken.metrics.wastedTokens).toBeGreaterThan(300_000);

    const guarded = simulateScenarioWithControls(cacheBust, {
      ...cacheBust.defaultControls,
      enableHeartbeatShield: true,
      enableDeliveryZeroCheck: true,
    });
    expect(guarded.verdict).toBe('healthy');
    expect(guarded.score).toBeGreaterThanOrEqual(90);
    expect(guarded.metrics.wastedTokens).toBe(0);
  });

  it('Scenario 6 (98-Pt Benchmark): disabling shields under injected faults collapses score', () => {
    const bench = CHAOS_SCENARIOS.find((s) => s.category === 'benchmark_98')!;
    const unshielded = simulateScenarioWithControls(bench, {
      inject503Storm: true,
      injectMalformedJson: true,
      enableHeartbeatShield: false,
      enableDeliveryZeroCheck: false,
    });
    expect(unshielded.verdict).toBe('critical');
    expect(unshielded.score).toBeLessThan(55);
    expect(unshielded.metrics.activeSubagentsAtEnd).toBeGreaterThan(0);
  });

  it('computeFrameSnapshot reconstructs exact radar node states and arcs at millisecond scrub positions', () => {
    const storm = CHAOS_SCENARIOS[0];
    const sim = simulateScenarioWithControls(storm, storm.defaultControls);

    const t0 = computeFrameSnapshot(sim.events, storm.agents, 0, 'zh');
    expect(t0.agentSnapshots['coder-a'].state).toBe('working');
    expect(t0.agentSnapshots['coder-a'].errorCount).toBe(0);

    const tFault = computeFrameSnapshot(sim.events, storm.agents, 12_500, 'zh');
    expect(tFault.agentSnapshots['coder-a'].state).toBe('fault503');
    expect(tFault.agentSnapshots['coder-a'].pulseAlert).toContain('503');
    expect(tFault.activeArcs.some((a) => a.severity === 'critical')).toBe(true);
  });

  it('imports real OpenTelemetry JSONL blackbox log files into playable scenarios', () => {
    const healthyPath = path.resolve(process.cwd(), 'examples/sample-healthy-resilient.jsonl');
    const raw = fs.readFileSync(healthyPath, 'utf8');
    const imported = parseBlackboxJsonlToScenario(raw, 'sample-healthy-resilient.jsonl');

    expect(imported.sourceBadge).toBe('imported-jsonl');
    expect(imported.baseEvents.length).toBe(8);

    const sim = simulateScenarioWithControls(imported, imported.defaultControls);
    expect(sim.verdict).toBe('healthy');
    expect(sim.score).toBeGreaterThanOrEqual(90);
  });

  it('generates dynamic local Chaos Proxy CLI command and Markdown post-mortem report', () => {
    const cmd = buildProxyCommand(
      {
        inject503Storm: true,
        injectMalformedJson: true,
        enableHeartbeatShield: false,
        enableDeliveryZeroCheck: true,
      },
      8787,
    );
    expect(cmd).toContain('node cli/chaos-proxy.mjs serve --port 8787');
    expect(cmd).toContain('--fault-503 0.35');
    expect(cmd).toContain('--malformed-tool 0.25');
    expect(cmd).toContain('--slow-ms 350');

    const bench = CHAOS_SCENARIOS[5];
    const sim = simulateScenarioWithControls(bench, bench.defaultControls);
    const mdZh = buildMarkdownReport(bench, sim, bench.defaultControls, 'zh');
    const mdEn = buildMarkdownReport(bench, sim, bench.defaultControls, 'en');
    expect(mdZh).toContain('98 / 100');
    expect(mdEn).toContain('Resilience Post-Mortem Report');
  });
});
