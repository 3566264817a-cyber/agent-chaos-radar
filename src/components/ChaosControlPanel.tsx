import React, { useState } from 'react';
import {
  Check,
  Copy,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import type { ChaosControls, Language, SimulationResult } from '../types/chaos';
import { TRANSLATIONS } from '../i18n/translations';
import { buildProxyCommand } from '../engine/chaosEngine';

interface ChaosControlPanelProps {
  sim: SimulationResult;
  controls: ChaosControls;
  onToggleControl: (key: keyof ChaosControls) => void;
  onResetDefaults: () => void;
  lang: Language;
}

export const ChaosControlPanel: React.FC<ChaosControlPanelProps> = ({
  sim,
  controls,
  onToggleControl,
  onResetDefaults,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const [copiedCmd, setCopiedCmd] = useState(false);
  const proxyCommand = buildProxyCommand(controls, 8787);

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText(
        `BASE_URL=http://127.0.0.1:8787\n${proxyCommand}`,
      );
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      setCopiedCmd(false);
    }
  };

  const scoreTone =
    sim.verdict === 'healthy'
      ? {
          ring: 'border-emerald-500/40 bg-emerald-500/8',
          text: 'text-emerald-400',
          badge: 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200',
          label: t.verdictHealthy,
        }
      : sim.verdict === 'warning'
        ? {
            ring: 'border-amber-500/40 bg-amber-500/8',
            text: 'text-amber-400',
            badge: 'border-amber-500/50 bg-amber-500/20 text-amber-200',
            label: t.verdictWarning,
          }
        : {
            ring: 'border-rose-500/50 bg-rose-500/10',
            text: 'text-rose-400',
            badge: 'border-rose-500/50 bg-rose-500/20 text-rose-200',
            label: t.verdictCritical,
          };

  const switches: Array<{
    key: keyof ChaosControls;
    title: string;
    desc: string;
    kind: 'fault' | 'shield';
  }> = [
    {
      key: 'inject503Storm',
      title: t.switch503Title,
      desc: t.switch503Desc,
      kind: 'fault',
    },
    {
      key: 'injectMalformedJson',
      title: t.switchJsonTitle,
      desc: t.switchJsonDesc,
      kind: 'fault',
    },
    {
      key: 'enableHeartbeatShield',
      title: t.switchShieldTitle,
      desc: t.switchShieldDesc,
      kind: 'shield',
    },
    {
      key: 'enableDeliveryZeroCheck',
      title: t.switchZeroTitle,
      desc: t.switchZeroDesc,
      kind: 'shield',
    },
  ];

  const subMetrics = [
    { label: t.sub503, val: sim.metrics.fault503Resilience },
    { label: t.subLoop, val: sim.metrics.loopConvergence },
    { label: t.subHeartbeat, val: sim.metrics.heartbeatCoverage },
    { label: t.subCleanup, val: sim.metrics.cleanupCompliance },
  ];

  return (
    <aside className="flex flex-col gap-3">
      {/* 1. Resilience Health Score Card */}
      <div className={`rounded-2xl border p-3.5 ${scoreTone.ring}`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-400">{t.scoreCardTitle}</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span
                data-testid="resilience-score"
                className={`font-mono text-3xl font-extrabold tabular-nums ${scoreTone.text}`}
              >
                {sim.score}
              </span>
              <span className="font-mono text-sm text-slate-500">/ 100</span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <span className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${scoreTone.badge}`}>
              {scoreTone.label}
            </span>
            <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
              <span>
                {t.wastedTokensLabel}:{' '}
                <strong className="text-slate-200">
                  {Math.round(sim.metrics.wastedTokens / 1000)}K
                </strong>
              </span>
              <span>
                {t.idleWaitLabel}:{' '}
                <strong className="text-slate-200">{sim.metrics.idleWaitSeconds}s</strong>
              </span>
            </div>
          </div>
        </div>

        {/* 4 compact sub-metrics */}
        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {subMetrics.map((m) => (
            <div
              key={m.label}
              className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#060c17]/90 px-2.5 py-1 text-[11px]"
            >
              <span className="truncate text-slate-400">{m.label}</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  m.val >= 85
                    ? 'text-emerald-400'
                    : m.val >= 60
                      ? 'text-amber-400'
                      : 'text-rose-400'
                }`}
              >
                {m.val}%
              </span>
            </div>
          ))}
        </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-300">
          {lang === 'zh' ? sim.prescriptionZh : sim.prescriptionEn}
        </p>
      </div>

      {/* 2. Chaos Injection & Defense Shield Switches */}
      <div className="rounded-2xl border border-slate-800 bg-[#08101e]/95 p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
            <Zap className="h-3.5 w-3.5 text-amber-400" />
            {t.switchesTitle}
          </div>
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            {t.resetDefaults}
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {switches.map((sw) => {
            const active = controls[sw.key];
            const isFault = sw.kind === 'fault';
            const borderCls = active
              ? isFault
                ? 'border-rose-500/45 bg-rose-500/10'
                : 'border-emerald-500/45 bg-emerald-500/10'
              : 'border-slate-800 bg-[#060c17] hover:border-slate-700';

            const knobTrackCls = active
              ? isFault
                ? 'bg-rose-500'
                : 'bg-emerald-500'
              : 'bg-slate-700';

            return (
              <button
                key={sw.key}
                type="button"
                role="switch"
                aria-checked={active}
                data-testid={`switch-${sw.key}`}
                onClick={() => onToggleControl(sw.key)}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${borderCls}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {isFault ? (
                      <Zap className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-rose-400' : 'text-slate-500'}`} />
                    ) : (
                      <ShieldCheck
                        className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-500'}`}
                      />
                    )}
                    <span className="truncate text-xs font-semibold text-slate-100">
                      {sw.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">{sw.desc}</p>
                </div>

                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${knobTrackCls}`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      active ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. One-Click Local Chaos Proxy Launch Command */}
      <div className="rounded-2xl border border-cyan-500/25 bg-[#070e1b] p-3.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-200">
            <Terminal className="h-3.5 w-3.5 text-cyan-400" />
            {t.proxyLauncherTitle}
          </div>
          <button
            type="button"
            onClick={handleCopyCmd}
            data-testid="copy-proxy-cmd"
            className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/25 cursor-pointer"
          >
            {copiedCmd ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                {t.copiedCmd}
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                {t.copyCmd}
              </>
            )}
          </button>
        </div>

        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#040810] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-emerald-300">
          <code>{`BASE_URL=http://127.0.0.1:8787\n${proxyCommand}`}</code>
        </pre>

        <p className="mt-1.5 text-[11px] text-amber-300/90">{t.proxyBoundaryWarning}</p>
      </div>
    </aside>
  );
};
