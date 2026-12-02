import React from 'react';
import {
  Crosshair,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { FlightEvent, Language } from '../types/chaos';
import { TRANSLATIONS } from '../i18n/translations';
import { formatDurationMs } from '../engine/chaosEngine';

interface TimeTravelScrubBarProps {
  currentTimeMs: number;
  durationMs: number;
  events: FlightEvent[];
  rootCauseTimeMs: number | null;
  isPlaying: boolean;
  speed: number;
  onScrub: (ms: number) => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onStepEvent: (dir: -1 | 1) => void;
  onJumpRootCause: () => void;
  onResetTime: () => void;
  lang: Language;
}

export const TimeTravelScrubBar: React.FC<TimeTravelScrubBarProps> = ({
  currentTimeMs,
  durationMs,
  events,
  rootCauseTimeMs,
  isPlaying,
  speed,
  onScrub,
  onTogglePlay,
  onCycleSpeed,
  onStepEvent,
  onJumpRootCause,
  onResetTime,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const pct = durationMs > 0 ? Math.min(100, Math.max(0, (currentTimeMs / durationMs) * 100)) : 0;

  return (
    <section
      aria-label="Time-Travel Scrub Bar"
      className="rounded-2xl border border-emerald-500/25 bg-[#070f1d]/95 px-4 py-3 shadow-[0_0_24px_rgba(16,185,129,0.1)]"
    >
      <div className="flex flex-wrap items-center gap-3">
        {/* Playback controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onResetTime}
            title="00:00.000"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-slate-500 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onStepEvent(-1)}
            title="Prev Event"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-slate-500 hover:text-white cursor-pointer"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            data-testid="play-pause-btn"
            onClick={onTogglePlay}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-3 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30 cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                {t.pauseLabel}
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                {t.playLabel}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onStepEvent(1)}
            title="Next Event"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-slate-500 hover:text-white cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onCycleSpeed}
            className="h-8 rounded-lg border border-slate-700 bg-slate-900 px-2.5 font-mono text-xs font-bold text-cyan-300 transition hover:border-cyan-500/50 cursor-pointer"
          >
            {speed}x
          </button>

          {rootCauseTimeMs !== null && (
            <button
              type="button"
              onClick={onJumpRootCause}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-500/15 px-2.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 cursor-pointer"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {t.jumpFaultLabel}
            </button>
          )}
        </div>

        {/* Scrubber Track with Event Incident Markers */}
        <div className="relative min-w-[240px] flex-1 py-2">
          <div className="relative h-2 w-full rounded-full bg-slate-800/90">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400"
              style={{ width: `${pct}%` }}
            />
            {events.map((ev) => {
              const markerPct =
                durationMs > 0 ? Math.min(99.5, Math.max(0.5, (ev.timestampMs / durationMs) * 100)) : 0;
              const markerColor =
                ev.severity === 'critical'
                  ? 'bg-rose-500'
                  : ev.severity === 'warn'
                    ? 'bg-amber-400'
                    : ev.severity === 'recovery'
                      ? 'bg-emerald-400'
                      : 'bg-cyan-400/70';

              return (
                <button
                  key={ev.id}
                  type="button"
                  title={`${formatDurationMs(ev.timestampMs)} · ${lang === 'zh' ? ev.titleZh : ev.titleEn}`}
                  onClick={() => onScrub(ev.timestampMs)}
                  style={{ left: `${markerPct}%` }}
                  className={`absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm ${markerColor} cursor-pointer transition hover:scale-125`}
                />
              );
            })}
          </div>

          <input
            type="range"
            min={0}
            max={durationMs}
            step={500}
            value={currentTimeMs}
            onChange={(e) => onScrub(Number(e.target.value))}
            aria-label="Time-travel scrubber"
            className="chaos-scrubber absolute inset-x-0 top-1/2 z-10 w-full -translate-y-1/2"
          />
        </div>

        {/* Digital Clock Readout */}
        <div className="shrink-0 font-mono text-xs font-bold tabular-nums text-emerald-300">
          {formatDurationMs(currentTimeMs)}{' '}
          <span className="text-slate-500">/ {formatDurationMs(durationMs)}</span>
        </div>
      </div>
    </section>
  );
};
