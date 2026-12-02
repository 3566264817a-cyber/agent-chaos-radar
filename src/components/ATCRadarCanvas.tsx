import React from 'react';
import { Activity, AlertTriangle, CheckCircle2, Cpu, Skull } from 'lucide-react';
import type {
  AgentRuntimeState,
  ChaosScenario,
  FrameSnapshot,
  Language,
  RadarAgent,
  SimulationResult,
} from '../types/chaos';
import { TRANSLATIONS } from '../i18n/translations';
import { formatDurationMs } from '../engine/chaosEngine';

interface ATCRadarCanvasProps {
  scenario: ChaosScenario;
  sim: SimulationResult;
  frame: FrameSnapshot;
  isPlaying: boolean;
  selectedAgentId: string;
  onSelectAgent: (id: string) => void;
  lang: Language;
}

const CX = 310;
const CY = 225;
const RING_RADII: Record<0 | 1 | 2, number> = {
  0: 0,
  1: 96,
  2: 166,
};

function getAgentXY(agent: RadarAgent): { x: number; y: number } {
  const r = RING_RADII[agent.ring];
  if (r === 0) return { x: CX, y: CY };
  const rad = ((agent.angleDeg - 90) * Math.PI) / 180;
  return {
    x: CX + r * Math.cos(rad),
    y: CY + r * Math.sin(rad),
  };
}

function getArcPath(x1: number, y1: number, x2: number, y2: number, idx: number): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const sign = idx % 2 === 0 ? 1 : -1;
  const offset = Math.min(44, len * 0.22) * sign;
  const cx = mx - (dy / len) * offset;
  const cy = my + (dx / len) * offset;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function getStateColors(state: AgentRuntimeState): {
  stroke: string;
  fill: string;
  text: string;
  isCritical: boolean;
} {
  switch (state) {
    case 'fault503':
    case 'deadlock':
    case 'stalled':
    case 'zombie':
      return {
        stroke: '#ef4444',
        fill: '#2a0d14',
        text: '#fecaca',
        isCritical: true,
      };
    case 'warning':
      return {
        stroke: '#f59e0b',
        fill: '#261a08',
        text: '#fde68a',
        isCritical: false,
      };
    case 'recovered':
      return {
        stroke: '#10b981',
        fill: '#08241d',
        text: '#a7f3d0',
        isCritical: false,
      };
    case 'working':
      return {
        stroke: '#22d3ee',
        fill: '#082032',
        text: '#cffafe',
        isCritical: false,
      };
    case 'terminated':
      return {
        stroke: '#475569',
        fill: '#0f172a',
        text: '#94a3b8',
        isCritical: false,
      };
    default:
      return {
        stroke: '#34d399',
        fill: '#081826',
        text: '#d1fae5',
        isCritical: false,
      };
  }
}

function getBadgeCode(agentId: string): string {
  switch (agentId) {
    case 'coordinator':
      return 'ATC';
    case 'coder-a':
      return 'W-A';
    case 'coder-b':
      return 'W-B';
    case 'tool-runner':
      return 'JSON';
    case 'upstream':
      return 'LLM';
    case 'qa-verifier':
      return 'QA';
    case 'monitor':
      return 'MON';
    default:
      return agentId.slice(0, 3).toUpperCase();
  }
}

function getLabelOffset(agent: RadarAgent): { dx: number; dy: number; anchor: 'middle' | 'start' | 'end' } {
  if (agent.id === 'upstream') return { dx: 0, dy: -22, anchor: 'middle' };
  if (agent.id === 'coordinator') return { dx: 0, dy: 28, anchor: 'middle' };
  if (agent.id === 'tool-runner') return { dx: 0, dy: 30, anchor: 'middle' };
  if (agent.id === 'coder-a' || agent.id === 'monitor') return { dx: -24, dy: 4, anchor: 'end' };
  if (agent.id === 'coder-b' || agent.id === 'qa-verifier') return { dx: 24, dy: 4, anchor: 'start' };
  return { dx: 0, dy: 28, anchor: 'middle' };
}

export const ATCRadarCanvas: React.FC<ATCRadarCanvasProps> = ({
  scenario,
  sim,
  frame,
  isPlaying,
  selectedAgentId,
  onSelectAgent,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const selectedSnap = frame.agentSnapshots[selectedAgentId] || Object.values(frame.agentSnapshots)[0];

  // Outer bezel ticks (72 ticks = every 5 degrees)
  const ticks = Array.from({ length: 72 }, (_, idx) => {
    const deg = idx * 5;
    const rad = ((deg - 90) * Math.PI) / 180;
    const major = idx % 3 === 0;
    const rInner = major ? 196 : 200;
    const rOuter = 207;
    return {
      x1: CX + rInner * Math.cos(rad),
      y1: CY + rInner * Math.sin(rad),
      x2: CX + rOuter * Math.cos(rad),
      y2: CY + rOuter * Math.sin(rad),
      major,
    };
  });

  const positions = new Map<string, { x: number; y: number }>();
  for (const agent of scenario.agents) {
    positions.set(agent.id, getAgentXY(agent));
  }

  const sweepConePath = (() => {
    const r = 198;
    const a1 = (-52 * Math.PI) / 180;
    const a2 = (-8 * Math.PI) / 180;
    const x1 = CX + r * Math.cos(a1);
    const y1 = CY + r * Math.sin(a1);
    const x2 = CX + r * Math.cos(a2);
    const y2 = CY + r * Math.sin(a2);
    return `M ${CX} ${CY} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
  })();

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-emerald-500/25 bg-[#070e1a]/95 shadow-[0_0_40px_rgba(6,78,59,0.2)]">
      {/* Top radar title bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            <h2 className="truncate text-sm font-bold text-slate-100">
              {lang === 'zh' ? scenario.titleZh : scenario.titleEn}
            </h2>
          </div>
          <p className="truncate text-xs text-slate-400">
            {lang === 'zh' ? scenario.subtitleZh : scenario.subtitleEn}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            data-testid="active-subagents-pill"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold ${
              frame.activeSubagents > 0 &&
              frame.currentEvent?.eventType === 'zombie_tick'
                ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                : frame.activeSubagents === 0 &&
                    (frame.currentEvent?.eventType === 'cleanup_verified' ||
                      frame.currentEvent?.eventType === 'delivery_done')
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200'
            }`}
          >
            {frame.currentEvent?.eventType === 'zombie_tick' ? (
              <Skull className="h-3.5 w-3.5 text-rose-400" />
            ) : (
              <Cpu className="h-3.5 w-3.5" />
            )}
            {t.activeSubagentsLabel}: {frame.activeSubagents}
          </span>
        </div>
      </div>

      {/* Main SVG Radar Screen */}
      <div className="relative flex items-center justify-center bg-[radial-gradient(circle_at_50%_48%,rgba(16,185,129,0.07),#050a12_72%)] px-2 pt-1">
        <svg
          viewBox="0 0 620 450"
          className="h-[360px] w-full max-w-[660px] select-none sm:h-[390px]"
          role="img"
          aria-label={t.radarTitle}
        >
          <defs>
            <radialGradient id="radarCoreBg" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.16" />
              <stop offset="65%" stopColor="#0f766e" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#050a12" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="sweepCone" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#34d399" stopOpacity="0.02" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.28" />
            </linearGradient>
            <filter id="glowEmerald" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="glowRed" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Ambient radar disc */}
          <circle cx={CX} cy={CY} r={206} fill="url(#radarCoreBg)" />

          {/* Crosshairs */}
          <line x1={CX - 216} y1={CY} x2={CX + 216} y2={CY} stroke="#134e4a" strokeOpacity="0.45" strokeWidth="1" />
          <line x1={CX} y1={CY - 212} x2={CX} y2={CY + 212} stroke="#134e4a" strokeOpacity="0.45" strokeWidth="1" />
          <line
            x1={CX - 146}
            y1={CY - 146}
            x2={CX + 146}
            y2={CY + 146}
            stroke="#134e4a"
            strokeOpacity="0.25"
            strokeDasharray="4 6"
          />
          <line
            x1={CX - 146}
            y1={CY + 146}
            x2={CX + 146}
            y2={CY - 146}
            stroke="#134e4a"
            strokeOpacity="0.25"
            strokeDasharray="4 6"
          />

          {/* Concentric rings */}
          <circle cx={CX} cy={CY} r={46} fill="none" stroke="#10b981" strokeOpacity="0.28" strokeWidth="1" />
          <circle
            cx={CX}
            cy={CY}
            r={96}
            fill="none"
            stroke="#10b981"
            strokeOpacity="0.38"
            strokeDasharray="4 4"
            strokeWidth="1.2"
          />
          <circle cx={CX} cy={CY} r={166} fill="none" stroke="#10b981" strokeOpacity="0.42" strokeWidth="1.2" />
          <circle cx={CX} cy={CY} r={198} fill="none" stroke="#22d3ee" strokeOpacity="0.45" strokeWidth="1.5" />

          {/* Outer degree tick bezel */}
          {ticks.map((tk, i) => (
            <line
              key={i}
              x1={tk.x1}
              y1={tk.y1}
              x2={tk.x2}
              y2={tk.y2}
              stroke={tk.major ? '#34d399' : '#115e59'}
              strokeWidth={tk.major ? 1.8 : 1}
              strokeOpacity={tk.major ? 0.85 : 0.6}
            />
          ))}

          {/* Cardinal degree bearings */}
          <text x={CX} y={13} textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="monospace">
            000°
          </text>
          <text x={542} y={CY + 4} textAnchor="start" fill="#64748b" fontSize="10" fontFamily="monospace">
            090°
          </text>
          <text x={CX} y={444} textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="monospace">
            180°
          </text>
          <text x={78} y={CY + 4} textAnchor="end" fill="#64748b" fontSize="10" fontFamily="monospace">
            270°
          </text>

          {/* Rotating radar sweep cone */}
          <g className={`animate-radar-sweep ${isPlaying ? '' : 'animate-radar-paused'}`}>
            <path d={sweepConePath} fill="url(#sweepCone)" />
            <line
              x1={CX}
              y1={CY}
              x2={CX + 198 * Math.cos((-8 * Math.PI) / 180)}
              y2={CY + 198 * Math.sin((-8 * Math.PI) / 180)}
              stroke="#34d399"
              strokeWidth="1.8"
              strokeOpacity="0.7"
            />
          </g>

          {/* Subtle baseline topology spokes */}
          {scenario.agents
            .filter((a) => a.id !== 'coordinator')
            .map((a) => {
              const p = positions.get(a.id)!;
              return (
                <line
                  key={`spoke-${a.id}`}
                  x1={CX}
                  y1={CY}
                  x2={p.x}
                  y2={p.y}
                  stroke="#1e293b"
                  strokeWidth="1"
                  strokeOpacity="0.6"
                />
              );
            })}

          {/* Active Flight Message Arcs */}
          {frame.activeArcs.map((arc, idx) => {
            const p1 = positions.get(arc.fromAgent);
            const p2 = positions.get(arc.toAgent);
            if (!p1 || !p2) return null;
            const d = getArcPath(p1.x, p1.y, p2.x, p2.y, idx);
            const color =
              arc.severity === 'critical'
                ? '#ef4444'
                : arc.severity === 'warn'
                  ? '#f59e0b'
                  : arc.severity === 'recovery'
                    ? '#10b981'
                    : '#22d3ee';

            return (
              <g key={arc.id}>
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={arc.severity === 'critical' ? 3 : 2.2}
                  strokeOpacity={0.35}
                />
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={arc.severity === 'critical' ? 2.6 : 2}
                  strokeDasharray="8 6"
                  className="animate-arc-flow"
                  filter={arc.severity === 'critical' ? 'url(#glowRed)' : 'url(#glowEmerald)'}
                />
              </g>
            );
          })}

          {/* Agent Waypoints */}
          {scenario.agents.map((agent) => {
            const pos = positions.get(agent.id)!;
            const snap = frame.agentSnapshots[agent.id];
            const state = snap?.state || 'idle';
            const colors = getStateColors(state);
            const isSelected = selectedAgentId === agent.id;
            const labelOffset = getLabelOffset(agent);
            const radius = agent.id === 'coordinator' ? 19 : 15;

            return (
              <g
                key={agent.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                onClick={() => onSelectAgent(agent.id)}
                className="cursor-pointer"
              >
                {/* Critical crimson pulse ring */}
                {colors.isCritical && (
                  <circle
                    cx={0}
                    cy={0}
                    r={radius + 6}
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth="2.5"
                    className="animate-pulse-ring"
                  />
                )}

                {/* Selection ring */}
                {isSelected && (
                  <circle
                    cx={0}
                    cy={0}
                    r={radius + 6}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                  />
                )}

                {/* Node body */}
                <circle
                  cx={0}
                  cy={0}
                  r={radius}
                  fill={colors.fill}
                  stroke={colors.stroke}
                  strokeWidth={isSelected ? 2.8 : 2}
                  filter={colors.isCritical ? 'url(#glowRed)' : undefined}
                />

                {/* Short glyph inside node */}
                <text
                  x={0}
                  y={4}
                  textAnchor="middle"
                  fill={colors.text}
                  fontSize={agent.id === 'coordinator' ? '10' : '9'}
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  {getBadgeCode(agent.id)}
                </text>

                {/* Agent label & live model */}
                <text
                  x={labelOffset.dx}
                  y={labelOffset.dy}
                  textAnchor={labelOffset.anchor}
                  fill="#e2e8f0"
                  fontSize="11.5"
                  fontWeight="600"
                >
                  {lang === 'zh' ? agent.nameZh : agent.nameEn}
                </text>
                <text
                  x={labelOffset.dx}
                  y={labelOffset.dy + 13}
                  textAnchor={labelOffset.anchor}
                  fill={
                    snap?.currentModel.includes('flash') || snap?.currentModel.includes('sonnet')
                      ? '#34d399'
                      : '#64748b'
                  }
                  fontSize="9.5"
                  fontFamily="monospace"
                >
                  {snap?.currentModel.replace('gemini-4-', '') || agent.initialModel}
                  {snap && snap.maxContextTokens >= 100_000
                    ? ` · ${Math.round(snap.maxContextTokens / 1000)}K`
                    : ''}
                </text>

                {/* Floating Crimson/Amber Alert Callout */}
                {snap?.pulseAlert && (
                  <g
                    transform={`translate(${
                      agent.id === 'upstream'
                        ? 24
                        : labelOffset.anchor === 'end'
                          ? -16
                          : labelOffset.anchor === 'start'
                            ? 16
                            : 0
                    }, ${agent.id === 'upstream' ? -4 : -26})`}
                  >
                    <rect
                      x={
                        agent.id === 'upstream'
                          ? 0
                          : labelOffset.anchor === 'end'
                            ? -104
                            : labelOffset.anchor === 'start'
                              ? 0
                              : -52
                      }
                      y={-11}
                      width={104}
                      height={19}
                      rx={6}
                      fill={colors.isCritical ? '#450a0a' : '#451a03'}
                      stroke={colors.isCritical ? '#ef4444' : '#f59e0b'}
                      strokeWidth="1.2"
                    />
                    <text
                      x={
                        agent.id === 'upstream'
                          ? 52
                          : labelOffset.anchor === 'end'
                            ? -52
                            : labelOffset.anchor === 'start'
                              ? 52
                              : 0
                      }
                      y={2}
                      textAnchor="middle"
                      fill={colors.isCritical ? '#fecaca' : '#fde68a'}
                      fontSize="9.5"
                      fontWeight="700"
                    >
                      {snap.pulseAlert}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Bottom Causal Frame Strip & Selected Agent Telemetry */}
      <div className="grid grid-cols-1 gap-2 border-t border-slate-800/90 bg-[#060c17] px-4 py-2.5 md:grid-cols-12">
        {/* Active Causal Verdict */}
        <div className="flex items-start gap-2.5 md:col-span-7">
          {sim.verdict === 'healthy' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : sim.verdict === 'warning' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <span>{t.causalRootLabel}:</span>
              <span className="font-mono text-[11px] text-cyan-300">
                [{formatDurationMs(frame.currentTimeMs)}]
              </span>
            </div>
            <p className="line-clamp-2 text-xs text-slate-300">
              {frame.currentEvent
                ? lang === 'zh'
                  ? `${frame.currentEvent.titleZh} — ${frame.currentEvent.detailZh}`
                  : `${frame.currentEvent.titleEn} — ${frame.currentEvent.detailEn}`
                : lang === 'zh'
                  ? sim.causalSummaryZh
                  : sim.causalSummaryEn}
            </p>
          </div>
        </div>

        {/* Selected Node Telemetry */}
        {selectedSnap && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 md:col-span-5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                <Activity className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                <span className="truncate">
                  {lang === 'zh' ? selectedSnap.agent.nameZh : selectedSnap.agent.nameEn}
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  {selectedSnap.currentModel}
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-400">
                {lang === 'zh' ? selectedSnap.lastNoteZh : selectedSnap.lastNoteEn}
              </p>
            </div>
            <div className="shrink-0 text-right font-mono text-[11px]">
              <div className="text-slate-300">
                {Math.round(selectedSnap.tokensBurned / 1000)}K tok
              </div>
              <div className={selectedSnap.errorCount > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                err: {selectedSnap.errorCount}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
