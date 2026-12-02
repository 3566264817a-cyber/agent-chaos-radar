import React from 'react';
import { ArrowRight, Clock } from 'lucide-react';
import type { FlightEvent, Language } from '../types/chaos';
import { TRANSLATIONS } from '../i18n/translations';
import { formatDurationMs } from '../engine/chaosEngine';

interface CausalTimelinePanelProps {
  events: FlightEvent[];
  currentTimeMs: number;
  onJumpToTime: (ms: number) => void;
  lang: Language;
}

export const CausalTimelinePanel: React.FC<CausalTimelinePanelProps> = ({
  events,
  currentTimeMs,
  onJumpToTime,
  lang,
}) => {
  const t = TRANSLATIONS[lang];

  return (
    <section className="rounded-2xl border border-slate-800 bg-[#070d19]/95 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-100">
            <Clock className="h-4 w-4 text-cyan-400" />
            {t.timelineTitle}
          </h3>
          <p className="text-xs text-slate-400">{t.timelineSubtitle}</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <th className="py-2 pr-3 font-semibold">{t.colTime}</th>
              <th className="py-2 pr-3 font-semibold">{t.colRoute}</th>
              <th className="py-2 pr-3 font-semibold">{t.colStatus}</th>
              <th className="py-2 pr-3 font-semibold">{t.colEvent}</th>
              <th className="py-2 text-right font-semibold">{t.colTokens}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {events.map((ev) => {
              const reached = ev.timestampMs <= currentTimeMs;
              const isCurrent =
                reached &&
                !events.some((other) => other.timestampMs > ev.timestampMs && other.timestampMs <= currentTimeMs);

              const badgeCls =
                ev.severity === 'critical'
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  : ev.severity === 'warn'
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : ev.severity === 'recovery'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200';

              return (
                <tr
                  key={ev.id}
                  onClick={() => onJumpToTime(ev.timestampMs)}
                  className={`cursor-pointer transition ${
                    isCurrent
                      ? 'bg-emerald-500/12'
                      : reached
                        ? 'hover:bg-slate-800/50'
                        : 'opacity-50 hover:bg-slate-800/30 hover:opacity-85'
                  }`}
                >
                  <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[11px] text-cyan-300 tabular-nums">
                    {formatDurationMs(ev.timestampMs)}
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[11px] text-slate-200">
                    <span className="inline-flex items-center gap-1">
                      {ev.fromAgent}
                      <ArrowRight className="h-3 w-3 text-slate-500" />
                      {ev.toAgent}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-3">
                    <span className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${badgeCls}`}>
                      HTTP {ev.statusCode} · {ev.model.replace('gemini-4-', '')}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-100">
                      {lang === 'zh' ? ev.titleZh : ev.titleEn}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {lang === 'zh' ? ev.detailZh : ev.detailEn}
                    </div>
                  </td>
                  <td className="whitespace-nowrap py-2.5 text-right font-mono text-[11px] tabular-nums text-slate-300">
                    <div>{ev.promptTokens.toLocaleString()}</div>
                    <div className={ev.cachedTokens === 0 && ev.promptTokens > 20_000 ? 'text-rose-400' : 'text-emerald-400'}>
                      cache {ev.cachedTokens.toLocaleString()}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
