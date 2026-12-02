import React from 'react';
import type { ChaosScenario, Language } from '../types/chaos';

interface ScenarioTabsProps {
  scenarios: ChaosScenario[];
  activeId: string;
  activeScore: number;
  baselineScores: Record<string, number>;
  lang: Language;
  onSelect: (id: string) => void;
}

export const ScenarioTabs: React.FC<ScenarioTabsProps> = ({
  scenarios,
  activeId,
  activeScore,
  baselineScores,
  lang,
  onSelect,
}) => {
  return (
    <nav
      aria-label="Chaos Scenarios"
      className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6"
    >
      {scenarios.map((scenario) => {
        const isActive = scenario.id === activeId;
        const score = isActive ? activeScore : (baselineScores[scenario.id] ?? 50);
        const isHealthy = score >= 85;
        const isWarn = score >= 60 && score < 85;

        const scoreBadgeClass = isHealthy
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
          : isWarn
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
            : 'bg-rose-500/20 text-rose-300 border-rose-500/40';

        const dotClass = isHealthy
          ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
          : isWarn
            ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
            : 'bg-rose-500 shadow-[0_0_8px_#f43f5e]';

        return (
          <button
            key={scenario.id}
            type="button"
            data-testid={`scenario-tab-${scenario.id}`}
            onClick={() => onSelect(scenario.id)}
            className={`group flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
              isActive
                ? 'border-emerald-400/70 bg-emerald-500/12 shadow-[0_0_20px_rgba(16,185,129,0.14)]'
                : 'border-slate-800/90 bg-[#09111f]/80 hover:border-slate-600/80 hover:bg-[#0c1729]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
              <span
                className={`truncate text-xs font-semibold ${
                  isActive ? 'text-white' : 'text-slate-300 group-hover:text-white'
                }`}
              >
                {lang === 'zh' ? scenario.shortLabelZh : scenario.shortLabelEn}
              </span>
            </div>
            <span
              className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${scoreBadgeClass}`}
            >
              {score}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
