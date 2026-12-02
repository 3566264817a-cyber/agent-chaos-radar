// Minimal ambient declarations for Node built-ins and CLI module used in Vitest tests
// so `tsc --noEmit` passes strictly without needing extra @types/node packages.

declare module 'node:fs' {
  const fs: {
    readFileSync(path: string, encoding: 'utf8'): string;
    mkdtempSync(prefix: string): string;
    rmSync(path: string, opts?: { recursive?: boolean; force?: boolean }): void;
  };
  export default fs;
}

declare module 'node:os' {
  const os: {
    tmpdir(): string;
  };
  export default os;
}

declare module 'node:path' {
  const path: {
    resolve(...paths: string[]): string;
    join(...paths: string[]): string;
  };
  export default path;
}

declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: readonly string[],
    options: { encoding: 'utf8' },
  ): string;
}

declare module 'node:http' {
  export interface IncomingMessage {
    url?: string;
    method?: string;
    headers: Record<string, string | string[] | undefined>;
    on(event: string, listener: (chunk: Uint8Array) => void): void;
  }
  export interface ServerResponse {
    writeHead(statusCode: number, headers?: Record<string, string>): void;
    end(chunk?: string): void;
  }
  export interface Server {
    listen(port: number, host: string, cb: () => void): void;
    address(): { port: number } | string | null;
    close(cb: () => void): void;
  }
  const http: {
    createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server;
  };
  export default http;
}

declare module '../cli/chaos-proxy.mjs' {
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
}

declare const process: {
  cwd(): string;
  execPath: string;
};

declare const Buffer: {
  concat(list: Uint8Array[]): { toString(encoding?: string): string };
};
