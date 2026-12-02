export type Language = 'zh' | 'en';

export type AgentRole = 'coordinator' | 'builder' | 'qa' | 'monitor' | 'tool';

export type AgentRuntimeState =
  | 'idle'
  | 'working'
  | 'warning'
  | 'fault503'
  | 'deadlock'
  | 'stalled'
  | 'zombie'
  | 'terminated'
  | 'recovered';

export type ChaosEventType =
  | 'dispatch'
  | 'llm_call'
  | 'http_503'
  | 'model_switch'
  | 'pingpong_loop'
  | 'malformed_tool_json'
  | 'tool_self_heal'
  | 'stream_idle_hang'
  | 'heartbeat_probe'
  | 'cache_bust_150k'
  | 'delivery_done'
  | 'zombie_tick'
  | 'cleanup_verified';

export interface ChaosControls {
  inject503Storm: boolean;
  injectMalformedJson: boolean;
  enableHeartbeatShield: boolean;
  enableDeliveryZeroCheck: boolean;
}

export interface RadarAgent {
  id: string;
  nameZh: string;
  nameEn: string;
  role: AgentRole;
  initialModel: string;
  fallbackModel: string;
  ring: 0 | 1 | 2;
  angleDeg: number;
}

export interface FlightEvent {
  id: string;
  timestampMs: number;
  durationMs: number;
  fromAgent: string;
  toAgent: string;
  eventType: ChaosEventType;
  severity: 'info' | 'warn' | 'critical' | 'recovery';
  statusCode: number;
  model: string;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  titleZh: string;
  titleEn: string;
  detailZh: string;
  detailEn: string;
  causalTag?: 'root_cause' | 'cascade' | 'mitigation';
  activeSubagentsAfter?: number;
  recovered?: boolean;
}

export type ScenarioCategory =
  | 'storm_503'
  | 'deadlock'
  | 'idle_hang'
  | 'zombie_leak'
  | 'cache_bust_150k'
  | 'benchmark_98'
  | 'imported';

export interface ChaosScenario {
  id: string;
  shortLabelZh: string;
  shortLabelEn: string;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  category: ScenarioCategory;
  durationMs: number;
  defaultControls: ChaosControls;
  agents: RadarAgent[];
  baseEvents: FlightEvent[];
  sourceBadge?: 'built-in' | 'imported-jsonl';
}

export interface SimulationMetrics {
  fault503Resilience: number;
  loopConvergence: number;
  heartbeatCoverage: number;
  cleanupCompliance: number;
  totalTokensBurned: number;
  wastedTokens: number;
  idleWaitSeconds: number;
  activeSubagentsAtEnd: number;
  http503Hits: number;
  malformedJsonHits: number;
}

export interface SimulationResult {
  score: number;
  verdict: 'critical' | 'warning' | 'healthy';
  events: FlightEvent[];
  durationMs: number;
  rootCauseTimeMs: number | null;
  metrics: SimulationMetrics;
  causalSummaryZh: string;
  causalSummaryEn: string;
  prescriptionZh: string;
  prescriptionEn: string;
}

export interface ActiveFlightArc {
  id: string;
  fromAgent: string;
  toAgent: string;
  severity: 'info' | 'warn' | 'critical' | 'recovery';
  eventType: ChaosEventType;
  progress: number;
  label: string;
}

export interface AgentSnapshot {
  agent: RadarAgent;
  state: AgentRuntimeState;
  currentModel: string;
  tokensBurned: number;
  maxContextTokens: number;
  cachedTokens: number;
  errorCount: number;
  pulseAlert: string | null;
  lastNoteZh: string;
  lastNoteEn: string;
}

export interface FrameSnapshot {
  currentTimeMs: number;
  agentSnapshots: Record<string, AgentSnapshot>;
  activeArcs: ActiveFlightArc[];
  currentEvent: FlightEvent | null;
  recentEvents: FlightEvent[];
  activeSubagents: number;
}
