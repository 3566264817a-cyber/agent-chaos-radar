import { afterEach, describe, expect, it } from 'vitest';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  buildOtelSpan,
  createChaosProxyServer,
  evaluateFlightTrace,
  parseJsonlTrace,
} from '../cli/chaos-proxy.mjs';

const activeClosers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (activeClosers.length > 0) {
    const closeFn = activeClosers.pop();
    if (closeFn) await closeFn();
  }
});

function startMockUpstream(handler: (req: IncomingMessage, res: ServerResponse, body: string) => void) {
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks: Uint8Array[] = [];
      req.on('data', (c: Uint8Array) => chunks.push(c));
      req.on('end', () => handler(req, res, Buffer.concat(chunks).toString('utf8')));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      const close = () => new Promise<void>((r) => server.close(() => r()));
      activeClosers.push(close);
      resolve({ url: `http://127.0.0.1:${addr.port}`, close });
    });
  });
}

describe('Local Chaos Proxy Server & OTel Flight Blackbox CLI', () => {
  it('proxies clean mock-upstream requests and writes real-time OTel JSONL blackbox logs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chaos-radar-'));
    const logPath = path.join(tmpDir, 'flight.jsonl');

    const proxy = createChaosProxyServer({
      host: '127.0.0.1',
      port: 0,
      mockUpstream: true,
      logPath,
      rules: { fault503Rate: 0, malformedToolRate: 0 },
    });
    const port = await proxy.start();
    activeClosers.push(() => proxy.stop());

    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-agent-id': 'coder-a',
        'x-target-agent': 'upstream',
      },
      body: JSON.stringify({
        model: 'gemini-4-carbon-high',
        messages: [{ role: 'user', content: 'ping' }],
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.choices[0].message.content).toContain('AgentChaosRadar Local Mock');

    const rawLog = fs.readFileSync(logPath, 'utf8');
    const spans = parseJsonlTrace(rawLog);
    expect(spans).toHaveLength(1);
    expect(spans[0].agentId).toBe('coder-a');
    expect(spans[0].statusCode).toBe(200);
    expect(spans[0].traceId).toHaveLength(32);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('injects HTTP 503 MODEL_CAPACITY_EXHAUSTED for targeted -high models while passing fallback models', async () => {
    const proxy = createChaosProxyServer({
      host: '127.0.0.1',
      port: 0,
      mockUpstream: true,
      rules: {
        fault503Rate: 1.0,
        fault503Models: ['gemini-4-carbon-high'],
        retryAfterSeconds: 5,
      },
    });
    const port = await proxy.start();
    activeClosers.push(() => proxy.stop());

    const res503 = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-agent-id': 'coder-a' },
      body: JSON.stringify({ model: 'gemini-4-carbon-high', messages: [] }),
    });
    expect(res503.status).toBe(503);
    expect(res503.headers.get('retry-after')).toBe('5');
    expect(res503.headers.get('x-chaos-injected')).toBe('http_503_capacity_exhausted');
    const errJson = (await res503.json()) as any;
    expect(errJson.error.reason).toBe('MODEL_CAPACITY_EXHAUSTED');

    // Fallback model passes cleanly
    const resFallback = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-agent-id': 'coder-a' },
      body: JSON.stringify({ model: 'gemini-4-flash-lite', messages: [] }),
    });
    expect(resFallback.status).toBe(200);
  });

  it('injects malformed truncated tool JSON when proxying a real upstream server', async () => {
    const upstream = await startMockUpstream((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'chatcmpl_upstream_1',
          choices: [
            {
              message: {
                role: 'assistant',
                tool_calls: [
                  {
                    id: 'call_1',
                    type: 'function',
                    function: { name: 'edit_file', arguments: '{"path":"src/App.tsx"}' },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 1500, completion_tokens: 90 },
        }),
      );
    });

    const proxy = createChaosProxyServer({
      host: '127.0.0.1',
      port: 0,
      upstream: upstream.url,
      mockUpstream: false,
      rules: { malformedToolRate: 1.0 },
    });
    const port = await proxy.start();
    activeClosers.push(() => proxy.stop());

    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-agent-id': 'tool-runner' },
      body: JSON.stringify({ model: 'gemini-4-flash-lite' }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('x-chaos-injected')).toBe('malformed_tool_json');
    const payload = (await res.json()) as any;
    const rawArgs = payload.choices[0].message.tool_calls[0].function.arguments;
    expect(() => JSON.parse(rawArgs)).toThrow();
  });

  it('injects artificial latency & slow SSE streaming stall delays accurately', async () => {
    const proxy = createChaosProxyServer({
      host: '127.0.0.1',
      port: 0,
      mockUpstream: true,
      rules: { slowMs: 40, stallMs: 70, abortMidStream: false },
    });
    const port = await proxy.start();
    activeClosers.push(() => proxy.stop());

    const started = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-agent-id': 'coder-a' },
      body: JSON.stringify({ model: 'gemini-4-carbon-high', stream: true }),
    });
    const text = await res.text();
    const elapsed = Date.now() - started;

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(text).toContain('[DONE]');
    expect(elapsed).toBeGreaterThanOrEqual(90);
  });

  it('forces cache-bust perturbation (cached_tokens = 0) on proxied upstream responses', async () => {
    const upstream = await startMockUpstream((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'chatcmpl_cached',
          choices: [{ message: { role: 'assistant', content: 'ok' } }],
          usage: {
            prompt_tokens: 155000,
            completion_tokens: 120,
            prompt_tokens_details: { cached_tokens: 140000 },
          },
        }),
      );
    });

    const proxy = createChaosProxyServer({
      host: '127.0.0.1',
      port: 0,
      upstream: upstream.url,
      mockUpstream: false,
      rules: { cacheBustRate: 1.0 },
    });
    const port = await proxy.start();
    activeClosers.push(() => proxy.stop());

    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'claude-4.5-opus' }),
    });
    const body = (await res.json()) as any;
    expect(res.headers.get('x-chaos-cache-bust')).toBe('true');
    expect(body.chaos_cache_bust).toBe(true);
    expect(body.usage.prompt_tokens_details.cached_tokens).toBe(0);
  });

  it('enforces loopback-only boundary and supports hot-reloading chaos rules over /__chaos/*', async () => {
    expect(() =>
      createChaosProxyServer({ host: '0.0.0.0', port: 0 }),
    ).toThrow(/non-loopback/);

    const proxy = createChaosProxyServer({ host: '127.0.0.1', port: 0, mockUpstream: true });
    const port = await proxy.start();
    activeClosers.push(() => proxy.stop());

    const updateRes = await fetch(`http://127.0.0.1:${port}/__chaos/rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fault503Rate: 1 }),
    });
    expect(updateRes.status).toBe(200);

    const healthRes = await fetch(`http://127.0.0.1:${port}/__chaos/health`);
    const health = (await healthRes.json()) as any;
    expect(health.ok).toBe(true);
    expect(health.rules.fault503Rate).toBe(1);
  });

  it('evaluates ping-pong deadlocks and 150K mid-flight cache busts deterministically', () => {
    const pingPongSpans = [
      buildOtelSpan({ timestampMs: 1000, agentId: 'coder-b', targetAgent: 'qa-verifier' }),
      buildOtelSpan({ timestampMs: 2000, agentId: 'qa-verifier', targetAgent: 'coder-b' }),
      buildOtelSpan({ timestampMs: 3000, agentId: 'coder-b', targetAgent: 'qa-verifier' }),
      buildOtelSpan({ timestampMs: 4000, agentId: 'qa-verifier', targetAgent: 'coder-b' }),
      buildOtelSpan({ timestampMs: 5000, agentId: 'coder-b', targetAgent: 'qa-verifier' }),
      buildOtelSpan({ timestampMs: 6000, agentId: 'qa-verifier', targetAgent: 'coder-b' }),
    ];
    const loopEval = evaluateFlightTrace(pingPongSpans, { minScore: 80 });
    expect(loopEval.healthy).toBe(false);
    expect(loopEval.metrics.pingPongLoops).toBeGreaterThanOrEqual(1);

    const bustSpans = [
      buildOtelSpan({
        timestampMs: 1000,
        agentId: 'coordinator',
        model: 'gemini-4-carbon-high',
        promptTokens: 148000,
        cachedTokens: 134000,
      }),
      buildOtelSpan({
        timestampMs: 5000,
        agentId: 'coordinator',
        model: 'claude-4.5-opus',
        promptTokens: 156000,
        cachedTokens: 0,
      }),
    ];
    const bustEval = evaluateFlightTrace(bustSpans, { minScore: 80 });
    expect(bustEval.healthy).toBe(false);
    expect(bustEval.metrics.cacheBust150kEvents).toBeGreaterThanOrEqual(1);
  });

  it('CLI `replay` exits 0 for healthy trace and exits 1 for 503 collapse and zombie monitor leak', () => {
    const cliPath = path.resolve(process.cwd(), 'cli/chaos-proxy.mjs');

    const healthyOut = execFileSync(
      process.execPath,
      [cliPath, 'replay', 'examples/sample-healthy-resilient.jsonl', '--min-score', '80', '--json'],
      { encoding: 'utf8' },
    );
    const healthyJson = JSON.parse(healthyOut);
    expect(healthyJson.healthy).toBe(true);
    expect(healthyJson.score).toBeGreaterThanOrEqual(90);

    for (const failingFile of [
      'examples/sample-503-collapse.jsonl',
      'examples/sample-zombie-monitor.jsonl',
    ]) {
      let exitCode = 0;
      let stdout = '';
      try {
        stdout = execFileSync(
          process.execPath,
          [cliPath, 'replay', failingFile, '--min-score', '80', '--json'],
          { encoding: 'utf8' },
        );
      } catch (err: any) {
        exitCode = err.status ?? 1;
        stdout = err.stdout?.toString?.('utf8') ?? '';
      }
      expect(exitCode).toBe(1);
      const parsed = JSON.parse(stdout);
      expect(parsed.healthy).toBe(false);
      expect(parsed.criticalBlockers.length).toBeGreaterThan(0);
    }
  });
});
