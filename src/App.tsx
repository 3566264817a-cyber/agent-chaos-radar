import { useEffect, useMemo, useState } from 'react';
import { CHAOS_SCENARIOS } from './data/chaosFixtures';
import {
  buildMarkdownReport,
  computeFrameSnapshot,
  parseBlackboxJsonlToScenario,
  simulateScenarioWithControls,
} from './engine/chaosEngine';
import type { ChaosControls, ChaosScenario, Language } from './types/chaos';
import { HeaderBar } from './components/HeaderBar';
import { ScenarioTabs } from './components/ScenarioTabs';
import { ATCRadarCanvas } from './components/ATCRadarCanvas';
import { ChaosControlPanel } from './components/ChaosControlPanel';
import { TimeTravelScrubBar } from './components/TimeTravelScrubBar';
import { CausalTimelinePanel } from './components/CausalTimelinePanel';

const SPEEDS = [1, 2, 4, 0.5];

export function App() {
  const [lang, setLang] = useState<Language>('zh');
  const [scenarios, setScenarios] = useState<ChaosScenario[]>(CHAOS_SCENARIOS);
  const [activeScenarioId, setActiveScenarioId] = useState<string>(CHAOS_SCENARIOS[0].id);

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0],
    [scenarios, activeScenarioId],
  );

  const [controls, setControls] = useState<ChaosControls>(activeScenario.defaultControls);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('coder-a');
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(activeScenario.durationMs);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speedIdx, setSpeedIdx] = useState<number>(1); // default 2x playback
  const [copiedReport, setCopiedReport] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);

  const baselineScores = useMemo(() => {
    const out: Record<string, number> = {};
    for (const sc of scenarios) {
      out[sc.id] = simulateScenarioWithControls(sc, sc.defaultControls).score;
    }
    return out;
  }, [scenarios]);

  const sim = useMemo(
    () => simulateScenarioWithControls(activeScenario, controls),
    [activeScenario, controls],
  );

  const frame = useMemo(
    () => computeFrameSnapshot(sim.events, activeScenario.agents, currentTimeMs, lang),
    [sim.events, activeScenario.agents, currentTimeMs, lang],
  );

  const handleSelectScenario = (id: string) => {
    const next = scenarios.find((s) => s.id === id);
    if (!next) return;
    setActiveScenarioId(id);
    setControls(next.defaultControls);
    const nextSim = simulateScenarioWithControls(next, next.defaultControls);
    // Park initial scrub position on final dramatic/healthy frame so fault pulses are immediately crisp
    setCurrentTimeMs(nextSim.durationMs);
    setIsPlaying(false);
    setImportError(null);
  };

  const handleToggleControl = (key: keyof ChaosControls) => {
    setControls((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const nextSim = simulateScenarioWithControls(activeScenario, next);
      setCurrentTimeMs(nextSim.durationMs);
      return next;
    });
  };

  const handleResetDefaults = () => {
    setControls(activeScenario.defaultControls);
    const nextSim = simulateScenarioWithControls(activeScenario, activeScenario.defaultControls);
    setCurrentTimeMs(nextSim.durationMs);
  };

  const handleImportJsonl = (rawText: string, fileName: string) => {
    try {
      const imported = parseBlackboxJsonlToScenario(rawText, fileName);
      setScenarios((prev) => [...prev.filter((s) => s.sourceBadge !== 'imported-jsonl'), imported]);
      setActiveScenarioId(imported.id);
      setControls(imported.defaultControls);
      const nextSim = simulateScenarioWithControls(imported, imported.defaultControls);
      setCurrentTimeMs(nextSim.durationMs);
      setIsPlaying(false);
      setImportError(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid JSONL trace');
    }
  };

  const handleCopyReport = async () => {
    const md = buildMarkdownReport(activeScenario, sim, controls, lang);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 1800);
    } catch {
      setCopiedReport(false);
    }
  };

  const handleStepEvent = (dir: -1 | 1) => {
    setIsPlaying(false);
    if (dir > 0) {
      const nextEv = sim.events.find((e) => e.timestampMs > currentTimeMs + 50);
      setCurrentTimeMs(nextEv ? nextEv.timestampMs : sim.durationMs);
    } else {
      const prevEvs = sim.events.filter((e) => e.timestampMs < currentTimeMs - 50);
      setCurrentTimeMs(prevEvs.length > 0 ? prevEvs[prevEvs.length - 1].timestampMs : 0);
    }
  };

  const speed = SPEEDS[speedIdx];

  useEffect(() => {
    if (!isPlaying) return;
    const stepMs = 80;
    const timer = window.setInterval(() => {
      setCurrentTimeMs((prev) => {
        const next = prev + Math.round(6500 * speed * (stepMs / 1000));
        if (next >= sim.durationMs) {
          setIsPlaying(false);
          return sim.durationMs;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, sim.durationMs]);

  const handleTogglePlay = () => {
    if (!isPlaying && currentTimeMs >= sim.durationMs) {
      setCurrentTimeMs(0);
    }
    setIsPlaying((p) => !p);
  };

  return (
    <div className="min-h-screen bg-[#050a12] text-slate-100">
      <HeaderBar
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'zh' ? 'en' : 'zh'))}
        onImportJsonl={handleImportJsonl}
        onCopyReport={handleCopyReport}
        copiedReport={copiedReport}
        importError={importError}
      />

      <main className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3">
        <ScenarioTabs
          scenarios={scenarios}
          activeId={activeScenario.id}
          activeScore={sim.score}
          baselineScores={baselineScores}
          lang={lang}
          onSelect={handleSelectScenario}
        />

        {/* Primary 12-Col Command Deck */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <ATCRadarCanvas
              scenario={activeScenario}
              sim={sim}
              frame={frame}
              isPlaying={isPlaying}
              selectedAgentId={selectedAgentId}
              onSelectAgent={setSelectedAgentId}
              lang={lang}
            />
          </div>

          <div className="lg:col-span-5">
            <ChaosControlPanel
              sim={sim}
              controls={controls}
              onToggleControl={handleToggleControl}
              onResetDefaults={handleResetDefaults}
              lang={lang}
            />
          </div>
        </div>

        {/* Bottom Time-Travel Scrub Bar */}
        <TimeTravelScrubBar
          currentTimeMs={currentTimeMs}
          durationMs={sim.durationMs}
          events={sim.events}
          rootCauseTimeMs={sim.rootCauseTimeMs}
          isPlaying={isPlaying}
          speed={speed}
          onScrub={(ms) => {
            setIsPlaying(false);
            setCurrentTimeMs(ms);
          }}
          onTogglePlay={handleTogglePlay}
          onCycleSpeed={() => setSpeedIdx((idx) => (idx + 1) % SPEEDS.length)}
          onStepEvent={handleStepEvent}
          onJumpRootCause={() => {
            if (sim.rootCauseTimeMs !== null) {
              setIsPlaying(false);
              setCurrentTimeMs(sim.rootCauseTimeMs);
            }
          }}
          onResetTime={() => {
            setIsPlaying(false);
            setCurrentTimeMs(0);
          }}
          lang={lang}
        />

        {/* Deep Causal Blackbox Log Table */}
        <CausalTimelinePanel
          events={sim.events}
          currentTimeMs={currentTimeMs}
          onJumpToTime={(ms) => {
            setIsPlaying(false);
            setCurrentTimeMs(ms);
          }}
          lang={lang}
        />
      </main>
    </div>
  );
}

export default App;
