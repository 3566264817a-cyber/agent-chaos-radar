export function buildOtelSpan(fields?: Record<string, unknown>): Record<string, any>;
export function parseJsonlTrace(rawText: string): Array<Record<string, any>>;
export function evaluateFlightTrace(
  spans: Array<Record<string, any>>,
  options?: { minScore?: number; strict?: boolean },
): {
  healthy: boolean;
  score: number;
  minScore: number;
  totalSpans: number;
  criticalBlockers: string[];
  warnings: string[];
  metrics: Record<string, number>;
};
export function createChaosProxyServer(options?: Record<string, unknown>): {
  start(): Promise<number>;
  stop(): Promise<void>;
  getPort(): number | null;
  getRules(): Record<string, any>;
  setRules(next: Record<string, unknown>): Record<string, any>;
  getTraces(): Array<Record<string, any>>;
  getStats(): Record<string, number>;
};
