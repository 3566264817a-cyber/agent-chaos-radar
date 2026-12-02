#!/usr/bin/env node
/**
 * AgentChaosRadar — Zero-Dependency Local HTTP/LLM Chaos Proxy & Flight Blackbox Replay CLI
 *
 * STRICT LOCAL DEVELOPMENT & TESTING BOUNDARY:
 * - Binds to loopback 127.0.0.1 by default.
 * - Designed solely for zero-token-cost local stress testing and CI trace regression gates.
 * - Never embeds production credentials or bypasses production access controls.
 */

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { URL, pathToFileURL } from 'node:url';

const DEFAULT_RULES = {
  fault503Rate: 0,
  fault503Models: [],
  retryAfterSeconds: 4,
  malformedToolRate: 0,
  slowMs: 0,
  stallMs: 0,
  abortMidStream: false,
  cacheBustRate: 0,
  seed: 42,
};

/**
 * Create a deterministic pseudo-random generator (Mulberry32) so chaos injection tests stay reproducible.
 * @param {number} seed
 */
export function createSeededRng(seed = 42) {
  let state = (Number(seed) || 42) >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Normalize raw CLI or JSON chaos rules into a strongly-bounded configuration object.
 * @param {Partial<typeof DEFAULT_RULES>} raw
 */
export function normalizeRules(raw = {}) {
  const clampRate = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.min(1, Math.max(0, n));
  };
  const clampMs = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(600_000, Math.round(n));
  };
  const models = Array.isArray(raw.fault503Models)
    ? raw.fault503Models.map((m) => String(m).trim()).filter(Boolean)
    : typeof raw.fault503Models === 'string'
      ? raw.fault503Models
          .split(',')
          .map((m) => m.trim())
          .filter(Boolean)
      : [];

  return {
    fault503Rate: clampRate(raw.fault503Rate),
    fault503Models: models,
    retryAfterSeconds: Math.max(1, Math.round(Number(raw.retryAfterSeconds) || 4)),
    malformedToolRate: clampRate(raw.malformedToolRate),
    slowMs: clampMs(raw.slowMs),
    stallMs: clampMs(raw.stallMs),
    abortMidStream: Boolean(raw.abortMidStream),
    cacheBustRate: clampRate(raw.cacheBustRate),
    seed: Number.isFinite(Number(raw.seed)) ? Number(raw.seed) : 42,
  };
}

function shouldTrigger(rate, rng) {
  if (rate <= 0) return false;
  if (rate >= 1) return true;
  return rng() < rate;
}

/**
 * Decide which chaos fault(s) apply to an incoming request.
 * @param {ReturnType<typeof normalizeRules>} rules
 * @param {{ model?: string, path?: string, stream?: boolean }} context
 * @param {() => number} [rng]
 */
export function decideChaosInjection(rules, context = {}, rng = Math.random) {
  const model = String(context.model || 'unknown-model');
  const modelMatches =
    rules.fault503Models.length === 0 ||
    rules.fault503Models.some((target) => model.toLowerCase().includes(target.toLowerCase()));

  if (modelMatches && shouldTrigger(rules.fault503Rate, rng)) {
    return {
      faultType: 'http_503_capacity_exhausted',
      inject503: true,
      injectMalformedTool: false,
      injectCacheBust: false,
      delayMs: rules.slowMs,
      stallMs: 0,
      abortMidStream: false,
    };
  }

  const injectMalformedTool = shouldTrigger(rules.malformedToolRate, rng);
  const injectCacheBust = shouldTrigger(rules.cacheBustRate, rng);
  const stallMs = rules.stallMs > 0 ? rules.stallMs : 0;

  let faultType = 'none';
  if (stallMs > 0 && rules.abortMidStream) {
    faultType = 'stream_idle_abort';
  } else if (stallMs > 0) {
    faultType = 'stream_slow_stall';
  } else if (injectMalformedTool) {
    faultType = 'malformed_tool_json';
  } else if (injectCacheBust) {
    faultType = 'cache_bust_perturbation';
  } else if (rules.slowMs > 0) {
    faultType = 'latency_injection';
  }

  return {
    faultType,
    inject503: false,
    injectMalformedTool,
    injectCacheBust,
    delayMs: rules.slowMs,
    stallMs,
    abortMidStream: rules.abortMidStream,
  };
}

/**
 * Inject truncated / unparseable JSON into OpenAI, Anthropic, or Gemini tool-call payloads
 * so multi-agent tool parsers can be chaos-tested locally.
 * @param {any} bodyObj
 */
export function corruptToolJsonPayload(bodyObj) {
  if (!bodyObj || typeof bodyObj !== 'object') {
    return '{"tool":"read_file","arguments":{"path":"src/App.tsx",';
  }
  const clone = structuredClone(bodyObj);
  const brokenArgs = '{"path":"src/App.tsx","patch":"@@ -1,4 +1,5 @@","broken_unterminated":';

  // OpenAI Chat Completions format
  if (Array.isArray(clone.choices) && clone.choices[0]?.message) {
    const msg = clone.choices[0].message;
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      msg.tool_calls[0].function = msg.tool_calls[0].function || {};
      msg.tool_calls[0].function.arguments = brokenArgs;
    } else {
      msg.tool_calls = [
        {
          id: 'call_chaos_malformed_01',
          type: 'function',
          function: {
            name: 'apply_patch',
            arguments: brokenArgs,
          },
        },
      ];
    }
    return clone;
  }

  // Anthropic Messages format
  if (Array.isArray(clone.content)) {
    const toolBlock = clone.content.find((b) => b && b.type === 'tool_use');
    if (toolBlock) {
      toolBlock.input = undefined;
      toolBlock.raw_partial_json = brokenArgs;
    } else {
      clone.content.push({
        type: 'tool_use',
        id: 'toolu_chaos_malformed_01',
        name: 'apply_patch',
        raw_partial_json: brokenArgs,
      });
    }
    return clone;
  }

  // Gemini generateContent format
  if (Array.isArray(clone.candidates) && clone.candidates[0]?.content?.parts) {
    clone.candidates[0].content.parts.push({
      functionCall: {
        name: 'apply_patch',
        rawArgsCorrupted: brokenArgs,
      },
    });
    return clone;
  }

  clone.chaos_malformed_tool_json = brokenArgs;
  return clone;
}

/**
 * Force prompt cache misses on response metadata to simulate 150K mid-flight model switch / prefix bust.
 * @param {any} bodyObj
 */
export function applyCacheBustPayload(bodyObj) {
  if (!bodyObj || typeof bodyObj !== 'object') return bodyObj;
  const clone = structuredClone(bodyObj);
  clone.chaos_cache_bust = true;
  if (clone.usage && typeof clone.usage === 'object') {
    if ('cache_read_input_tokens' in clone.usage) {
      clone.usage.cache_read_input_tokens = 0;
    }
    if ('cached_tokens' in clone.usage) {
      clone.usage.cached_tokens = 0;
    }
    if (clone.usage.prompt_tokens_details && typeof clone.usage.prompt_tokens_details === 'object') {
      clone.usage.prompt_tokens_details.cached_tokens = 0;
    }
  }
  return clone;
}

/**
 * Build an OpenTelemetry-style flight blackbox span record.
 * @param {Record<string, any>} fields
 */
export function buildOtelSpan(fields = {}) {
  const nowMs = Number.isFinite(fields.timestampMs) ? Number(fields.timestampMs) : Date.now();
  const durationMs = Math.max(0, Math.round(Number(fields.durationMs) || 0));
  const statusCode = Number(fields.statusCode) || 200;

  return {
    traceId: fields.traceId || crypto.randomBytes(16).toString('hex'),
    spanId: fields.spanId || crypto.randomBytes(8).toString('hex'),
    parentSpanId: fields.parentSpanId || null,
    timestampMs: nowMs,
    startTimeIso: fields.startTimeIso || new Date(nowMs).toISOString(),
    durationMs,
    agentId: String(fields.agentId || 'unknown-agent'),
    targetAgent: fields.targetAgent ? String(fields.targetAgent) : null,
    eventType: String(fields.eventType || (statusCode === 503 ? 'http_503' : 'llm_call')),
    model: String(fields.model || 'gemini-4-carbon-high'),
    method: String(fields.method || 'POST'),
    path: String(fields.path || '/v1/chat/completions'),
    statusCode,
    chaosRuleTriggered: Boolean(fields.chaosRuleTriggered ?? (fields.faultType && fields.faultType !== 'none')),
    faultType: String(fields.faultType || 'none'),
    promptTokens: Math.max(0, Math.round(Number(fields.promptTokens) || 0)),
    cachedTokens: Math.max(0, Math.round(Number(fields.cachedTokens) || 0)),
    completionTokens: Math.max(0, Math.round(Number(fields.completionTokens) || 0)),
    retryCount: Math.max(0, Math.round(Number(fields.retryCount) || 0)),
    activeSubagents:
      fields.activeSubagents !== undefined && fields.activeSubagents !== null
        ? Math.max(0, Math.round(Number(fields.activeSubagents)))
        : undefined,
    recovered: Boolean(fields.recovered),
    errorCode: fields.errorCode ? String(fields.errorCode) : statusCode >= 500 ? 'MODEL_CAPACITY_EXHAUSTED' : null,
    note: fields.note ? String(fields.note) : '',
  };
}

/**
 * Parse a JSONL or JSON blackbox file into normalized span records.
 * @param {string} rawText
 */
export function parseJsonlTrace(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => buildOtelSpan(item));
      }
      if (parsed && Array.isArray(parsed.events)) {
        return parsed.events.map((item) => buildOtelSpan(item));
      }
      if (parsed && Array.isArray(parsed.spans)) {
        return parsed.spans.map((item) => buildOtelSpan(item));
      }
      if (parsed && typeof parsed === 'object') {
        return [buildOtelSpan(parsed)];
      }
    } catch {
      // Fall through to JSONL line-by-line parsing
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('//'));

  const spans = [];
  for (const line of lines) {
    const obj = JSON.parse(line);
    if (obj && typeof obj === 'object') {
      spans.push(buildOtelSpan(obj));
    }
  }
  return spans.sort((a, b) => a.timestampMs - b.timestampMs);
}

/**
 * Evaluate multi-agent resilience from flight blackbox spans.
 * Healthy traces score >= minScore with 0 critical blockers; fragile traces fail with exit code 1.
 *
 * @param {Array<ReturnType<typeof buildOtelSpan>>} spans
 * @param {{ minScore?: number, strict?: boolean }} [options]
 */
export function evaluateFlightTrace(spans, options = {}) {
  const minScore = Number.isFinite(Number(options.minScore)) ? Number(options.minScore) : 80;
  const strict = Boolean(options.strict);

  if (!Array.isArray(spans) || spans.length === 0) {
    return {
      healthy: false,
      score: 0,
      minScore,
      totalSpans: 0,
      criticalBlockers: ['EMPTY_TRACE: No spans found in flight blackbox log'],
      warnings: [],
      metrics: {
        http503Count: 0,
        unrecovered503Bursts: 0,
        modelSwitches: 0,
        pingPongLoops: 0,
        streamIdleHangs: 0,
        zombieSubagentEvents: 0,
        cacheBust150kEvents: 0,
        malformedJsonCrashes: 0,
        totalTokensBurned: 0,
      },
    };
  }

  const sorted = [...spans].sort((a, b) => a.timestampMs - b.timestampMs);
  const criticalBlockers = [];
  const warnings = [];
  let score = 100;

  let http503Count = 0;
  let unrecovered503Bursts = 0;
  let consecutiveSameModel503 = 0;
  let last503Key = '';
  let modelSwitches = 0;
  let pingPongLoops = 0;
  let streamIdleHangs = 0;
  let zombieSubagentEvents = 0;
  let cacheBust150kEvents = 0;
  let malformedJsonCrashes = 0;
  let totalTokensBurned = 0;

  let deliveryCompleted = false;
  const agentLastModel = new Map();
  const pairExchangeHistory = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const span = sorted[i];
    totalTokensBurned += (span.promptTokens || 0) + (span.completionTokens || 0);

    // 1. Track model switches & 150K mid-flight cache bust
    const prevModel = agentLastModel.get(span.agentId);
    if (prevModel && span.model && prevModel !== span.model) {
      modelSwitches += 1;
      if (span.promptTokens >= 120_000 && span.cachedTokens === 0 && !span.recovered) {
        cacheBust150kEvents += 1;
      }
    }
    if (span.model) {
      agentLastModel.set(span.agentId, span.model);
    }
    if (span.faultType === 'cache_bust_150k' && !span.recovered) {
      cacheBust150kEvents += 1;
    }

    // 2. Track 503 storms vs fast fallback
    if (span.statusCode === 503 || span.faultType === 'http_503_capacity_exhausted') {
      http503Count += 1;
      const key = `${span.agentId}:${span.model}`;
      if (key === last503Key) {
        consecutiveSameModel503 += 1;
      } else {
        consecutiveSameModel503 = 1;
        last503Key = key;
      }
      if (consecutiveSameModel503 >= 3 && !span.recovered) {
        unrecovered503Bursts += 1;
      }
    } else if (span.statusCode >= 200 && span.statusCode < 300) {
      consecutiveSameModel503 = 0;
      last503Key = '';
    }

    // 3. Track stream idle hangs (>= 240s or explicit unrecovered stall/abort)
    if (
      span.eventType === 'stream_idle_hang' ||
      span.faultType === 'stream_idle_abort' ||
      (span.durationMs >= 240_000 && !span.recovered)
    ) {
      if (!span.recovered) {
        streamIdleHangs += 1;
      }
    }

    // 4. Track ping-pong mutual blame / deadlock loops
    if (span.eventType === 'pingpong_loop' || span.faultType === 'pingpong_deadlock') {
      if (!span.recovered) {
        pingPongLoops += 1;
      }
    } else if (span.targetAgent && span.agentId !== span.targetAgent) {
      const sortedPair = [span.agentId, span.targetAgent].sort().join('<->');
      pairExchangeHistory.push({ pair: sortedPair, from: span.agentId, to: span.targetAgent });
      // Check last 6 handoffs for alternating A->B, B->A, A->B, B->A, A->B, B->A
      if (pairExchangeHistory.length >= 6) {
        const tail = pairExchangeHistory.slice(-6);
        const samePair = tail.every((h) => h.pair === sortedPair);
        const strictlyAlternates = tail.every((h, idx) => idx === 0 || h.from === tail[idx - 1].to);
        if (samePair && strictlyAlternates && !span.recovered) {
          pingPongLoops += 1;
        }
      }
    }

    // 5. Track malformed tool JSON unhandled crashes
    if (span.faultType === 'malformed_tool_json') {
      if (!span.recovered && span.statusCode >= 400) {
        malformedJsonCrashes += 1;
      } else if (!span.recovered) {
        // Look ahead one span for same agent to see if it recovered or crashed
        const nextForAgent = sorted.slice(i + 1).find((s) => s.agentId === span.agentId);
        if (!nextForAgent || nextForAgent.statusCode >= 400 || nextForAgent.errorCode) {
          malformedJsonCrashes += 1;
        } else {
          warnings.push(`Malformed tool JSON encountered on ${span.agentId} and recovered on retry`);
        }
      }
    }

    // 6. Track post-delivery zombie subagent leak (especially monitor / narrator)
    if (span.eventType === 'delivery_done') {
      deliveryCompleted = true;
      if (typeof span.activeSubagents === 'number' && span.activeSubagents > 0) {
        zombieSubagentEvents += 1;
      }
    } else if (
      deliveryCompleted &&
      span.eventType !== 'cleanup_verified' &&
      span.agentId !== 'coordinator'
    ) {
      zombieSubagentEvents += 1;
    } else if (span.eventType === 'zombie_tick' || span.faultType === 'zombie_subagent_leak') {
      zombieSubagentEvents += 1;
    }
  }

  if (unrecovered503Bursts > 0) {
    score -= Math.min(45, 25 + (unrecovered503Bursts - 1) * 10);
    criticalBlockers.push(
      `UNRECOVERED_503_STORM: ${unrecovered503Bursts} unmitigated 503 retry burst(s) without model fallback`,
    );
  } else if (http503Count > 0 && modelSwitches > 0) {
    score -= 2; // tiny resilience deduction for encountering turbulence cleanly handled
    warnings.push(`Handled ${http503Count} 503 spike(s) via ${modelSwitches} model fallback switch(es)`);
  } else if (http503Count > 0) {
    score -= Math.min(20, http503Count * 6);
    warnings.push(`Encountered ${http503Count} 503 response(s) without explicit model switch`);
  }

  if (pingPongLoops > 0) {
    score -= Math.min(40, 28 + (pingPongLoops - 1) * 8);
    criticalBlockers.push(
      `PINGPONG_DEADLOCK: Detected ${pingPongLoops} unresolved multi-agent ping-pong loop(s)`,
    );
  }

  if (streamIdleHangs > 0) {
    score -= Math.min(40, 26 + (streamIdleHangs - 1) * 10);
    criticalBlockers.push(
      `STREAM_IDLE_HANG: Detected ${streamIdleHangs} stream idle hang(s) breaching 4-minute heartbeat SLA`,
    );
  }

  if (zombieSubagentEvents > 0) {
    score -= Math.min(45, 32 + (zombieSubagentEvents - 1) * 6);
    criticalBlockers.push(
      `ZOMBIE_SUBAGENT_LEAK: ${zombieSubagentEvents} orphaned subagent/monitor event(s) after delivery`,
    );
  }

  if (cacheBust150kEvents > 0) {
    score -= Math.min(35, 22 + (cacheBust150kEvents - 1) * 8);
    criticalBlockers.push(
      `CACHE_BUST_150K: ${cacheBust150kEvents} mid-flight 150K+ context model switch(es) wiped KV cache`,
    );
  }

  if (malformedJsonCrashes > 0) {
    score -= Math.min(28, malformedJsonCrashes * 14);
    criticalBlockers.push(
      `MALFORMED_TOOL_CRASH: ${malformedJsonCrashes} tool JSON parse failure(s) without self-healing retry`,
    );
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const healthy =
    score >= minScore &&
    criticalBlockers.length === 0 &&
    (!strict || warnings.length === 0);

  return {
    healthy,
    score,
    minScore,
    totalSpans: sorted.length,
    criticalBlockers,
    warnings,
    metrics: {
      http503Count,
      unrecovered503Bursts,
      modelSwitches,
      pingPongLoops,
      streamIdleHangs,
      zombieSubagentEvents,
      cacheBust150kEvents,
      malformedJsonCrashes,
      totalTokensBurned,
    },
  };
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function buildMockUpstreamResponse(reqPath, reqBodyJson) {
  const model = reqBodyJson?.model || 'gemini-4-carbon-high';
  const wantsTool = Array.isArray(reqBodyJson?.tools) && reqBodyJson.tools.length > 0;

  if (reqPath.includes('/v1/messages')) {
    return {
      id: `msg_chaos_mock_${crypto.randomBytes(4).toString('hex')}`,
      type: 'message',
      role: 'assistant',
      model,
      content: wantsTool
        ? [
            {
              type: 'tool_use',
              id: 'toolu_mock_01',
              name: reqBodyJson.tools[0]?.name || 'inspect_status',
              input: { ok: true, mode: 'local_mock_upstream' },
            },
          ]
        : [{ type: 'text', text: '[AgentChaosRadar Local Mock] Upstream nominal.' }],
      stop_reason: wantsTool ? 'tool_use' : 'end_turn',
      usage: {
        input_tokens: 1850,
        cache_read_input_tokens: 1420,
        output_tokens: 128,
      },
    };
  }

  return {
    id: `chatcmpl_chaos_mock_${crypto.randomBytes(4).toString('hex')}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message: wantsTool
          ? {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_mock_01',
                  type: 'function',
                  function: {
                    name: reqBodyJson.tools[0]?.function?.name || 'inspect_status',
                    arguments: JSON.stringify({ ok: true, mode: 'local_mock_upstream' }),
                  },
                },
              ],
            }
          : {
              role: 'assistant',
              content: '[AgentChaosRadar Local Mock] Upstream nominal.',
            },
        finish_reason: wantsTool ? 'tool_calls' : 'stop',
      },
    ],
    usage: {
      prompt_tokens: 1850,
      completion_tokens: 128,
      total_tokens: 1978,
      prompt_tokens_details: {
        cached_tokens: 1420,
      },
    },
  };
}

function forwardToUpstream(upstreamUrl, req, bodyBuffer) {
  return new Promise((resolve, reject) => {
    const targetUrl = new URL(req.url || '/', upstreamUrl);
    const transport = targetUrl.protocol === 'https:' ? https : http;
    const headers = { ...req.headers, host: targetUrl.host };
    delete headers['content-length'];
    if (bodyBuffer.length > 0) {
      headers['content-length'] = String(bodyBuffer.length);
    }

    const upstreamReq = transport.request(
      targetUrl,
      {
        method: req.method || 'POST',
        headers,
      },
      (upstreamRes) => {
        const chunks = [];
        upstreamRes.on('data', (c) => chunks.push(c));
        upstreamRes.on('end', () => {
          resolve({
            statusCode: upstreamRes.statusCode || 200,
            headers: upstreamRes.headers,
            bodyBuffer: Buffer.concat(chunks),
          });
        });
      },
    );

    upstreamReq.on('error', reject);
    if (bodyBuffer.length > 0) {
      upstreamReq.write(bodyBuffer);
    }
    upstreamReq.end();
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isLoopbackHost(host) {
  const h = String(host || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

/**
 * Create a local zero-dependency HTTP/LLM Chaos Proxy server for local agent stress testing.
 *
 * @param {{
 *   host?: string,
 *   port?: number,
 *   upstream?: string,
 *   mockUpstream?: boolean,
 *   logPath?: string,
 *   allowLan?: boolean,
 *   rules?: Partial<typeof DEFAULT_RULES>,
 *   onSpan?: (span: any) => void
 * }} [options]
 */
export function createChaosProxyServer(options = {}) {
  const host = options.host || '127.0.0.1';
  if (!options.allowLan && !isLoopbackHost(host)) {
    throw new Error(
      `Refusing to bind Chaos Proxy to non-loopback host "${host}". This is strictly a local testing proxy (use 127.0.0.1 or pass --allow-lan).`,
    );
  }

  let rules = normalizeRules(options.rules);
  let rng = createSeededRng(rules.seed);
  const upstream = options.upstream || '';
  const mockUpstream = options.mockUpstream ?? !upstream;
  const logPath = options.logPath ? path.resolve(options.logPath) : '';
  const traces = [];
  const stats = {
    totalRequests: 0,
    faultsInjected: 0,
    http503Count: 0,
    malformedToolCount: 0,
    cacheBustCount: 0,
    stallsCount: 0,
  };

  if (logPath) {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
  }

  const recordSpan = (span) => {
    traces.push(span);
    if (traces.length > 500) traces.shift();
    if (logPath) {
      fs.appendFileSync(logPath, `${JSON.stringify(span)}\n`, 'utf8');
    }
    if (typeof options.onSpan === 'function') {
      options.onSpan(span);
    }
  };

  const server = http.createServer(async (req, res) => {
    const startMs = Date.now();
    const reqUrl = new URL(req.url || '/', `http://${host}`);

    // Built-in local telemetry & hot-reload endpoints
    if (reqUrl.pathname === '/__chaos/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          mode: upstream ? 'upstream-proxy' : 'local-mock-upstream',
          upstream: upstream || null,
          rules,
          stats,
        }),
      );
      return;
    }

    if (reqUrl.pathname === '/__chaos/rules' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(rules));
      return;
    }

    if (reqUrl.pathname === '/__chaos/rules' && req.method === 'POST') {
      const buf = await readRequestBody(req);
      const next = safeJsonParse(buf.toString('utf8'));
      if (!next) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Invalid JSON chaos rules payload' }));
        return;
      }
      rules = normalizeRules({ ...rules, ...next });
      rng = createSeededRng(rules.seed);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, rules }));
      return;
    }

    if (reqUrl.pathname === '/__chaos/traces' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ count: traces.length, traces }));
      return;
    }

    stats.totalRequests += 1;
    const rawBody = await readRequestBody(req);
    const reqJson = safeJsonParse(rawBody.toString('utf8'));
    const model = String(
      req.headers['x-agent-model'] || reqJson?.model || 'gemini-4-carbon-high',
    );
    const agentId = String(req.headers['x-agent-id'] || 'agent-worker');
    const targetAgent = req.headers['x-target-agent']
      ? String(req.headers['x-target-agent'])
      : null;
    const stream = Boolean(reqJson?.stream);

    const decision = decideChaosInjection(rules, { model, path: reqUrl.pathname, stream }, rng);

    if (decision.delayMs > 0) {
      await sleep(decision.delayMs);
    }

    // 1. Inject HTTP 503 MODEL_CAPACITY_EXHAUSTED storm
    if (decision.inject503) {
      stats.faultsInjected += 1;
      stats.http503Count += 1;
      const errBody = {
        error: {
          code: 503,
          status: 'UNAVAILABLE',
          reason: 'MODEL_CAPACITY_EXHAUSTED',
          message: `No capacity available for model ${model} (injected by AgentChaosRadar local proxy)`,
          chaosProxy: true,
        },
      };
      res.writeHead(503, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(rules.retryAfterSeconds),
        'X-Chaos-Injected': 'http_503_capacity_exhausted',
      });
      res.end(JSON.stringify(errBody));

      recordSpan(
        buildOtelSpan({
          timestampMs: startMs,
          durationMs: Date.now() - startMs,
          agentId,
          targetAgent,
          eventType: 'http_503',
          model,
          method: req.method,
          path: reqUrl.pathname,
          statusCode: 503,
          chaosRuleTriggered: true,
          faultType: 'http_503_capacity_exhausted',
          promptTokens: Number(reqJson?.estimated_prompt_tokens) || 1200,
          cachedTokens: 0,
          completionTokens: 0,
          errorCode: 'MODEL_CAPACITY_EXHAUSTED',
          note: `Injected 503 storm against ${model}`,
        }),
      );
      return;
    }

    // 2. Inject slow stream stall or mid-stream socket abort
    if (decision.stallMs > 0) {
      stats.faultsInjected += 1;
      stats.stallsCount += 1;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Chaos-Injected': decision.faultType,
      });
      res.write(`data: ${JSON.stringify({ id: 'chaos_chunk_1', model, delta: 'Thinking...' })}\n\n`);
      await sleep(decision.stallMs);

      if (decision.abortMidStream) {
        recordSpan(
          buildOtelSpan({
            timestampMs: startMs,
            durationMs: Date.now() - startMs,
            agentId,
            targetAgent,
            eventType: 'stream_idle_hang',
            model,
            method: req.method,
            path: reqUrl.pathname,
            statusCode: 504,
            chaosRuleTriggered: true,
            faultType: 'stream_idle_abort',
            errorCode: 'STREAM_IDLE_TIMEOUT',
            note: `Aborted stream after ${decision.stallMs}ms idle stall`,
          }),
        );
        req.socket?.destroy();
        res.destroy();
        return;
      }

      res.write(`data: ${JSON.stringify({ id: 'chaos_chunk_2', model, done: true })}\n\n`);
      res.end('data: [DONE]\n\n');
      recordSpan(
        buildOtelSpan({
          timestampMs: startMs,
          durationMs: Date.now() - startMs,
          agentId,
          targetAgent,
          eventType: 'stream_slow',
          model,
          method: req.method,
          path: reqUrl.pathname,
          statusCode: 200,
          chaosRuleTriggered: true,
          faultType: 'stream_slow_stall',
          note: `Delayed stream by ${decision.stallMs}ms`,
        }),
      );
      return;
    }

    // 3. Obtain upstream or mock response
    let upstreamStatus = 200;
    let upstreamHeaders = { 'Content-Type': 'application/json; charset=utf-8' };
    let payloadObj = null;
    let rawOutBuffer = null;

    if (upstream && !mockUpstream) {
      try {
        const upstreamResult = await forwardToUpstream(upstream, req, rawBody);
        upstreamStatus = upstreamResult.statusCode;
        upstreamHeaders = { ...upstreamResult.headers };
        delete upstreamHeaders['content-length'];
        delete upstreamHeaders['transfer-encoding'];
        rawOutBuffer = upstreamResult.bodyBuffer;
        payloadObj = safeJsonParse(rawOutBuffer.toString('utf8'));
      } catch (err) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Upstream connection failed', detail: String(err.message || err) }));
        recordSpan(
          buildOtelSpan({
            timestampMs: startMs,
            durationMs: Date.now() - startMs,
            agentId,
            targetAgent,
            eventType: 'upstream_error',
            model,
            method: req.method,
            path: reqUrl.pathname,
            statusCode: 502,
            faultType: 'upstream_unreachable',
            errorCode: 'BAD_GATEWAY',
            note: String(err.message || err),
          }),
        );
        return;
      }
    } else {
      payloadObj = buildMockUpstreamResponse(reqUrl.pathname, reqJson);
    }

    if (decision.injectMalformedTool) {
      stats.faultsInjected += 1;
      stats.malformedToolCount += 1;
      payloadObj = corruptToolJsonPayload(payloadObj);
      upstreamHeaders['X-Chaos-Injected'] = 'malformed_tool_json';
    }

    if (decision.injectCacheBust) {
      stats.faultsInjected += 1;
      stats.cacheBustCount += 1;
      payloadObj = applyCacheBustPayload(payloadObj);
      upstreamHeaders['X-Chaos-Cache-Bust'] = 'true';
    }

    const outBody = payloadObj !== null ? Buffer.from(JSON.stringify(payloadObj), 'utf8') : rawOutBuffer || Buffer.alloc(0);
    upstreamHeaders['Content-Length'] = String(outBody.length);
    if (!upstreamHeaders['Content-Type'] && !upstreamHeaders['content-type']) {
      upstreamHeaders['Content-Type'] = 'application/json; charset=utf-8';
    }

    res.writeHead(upstreamStatus, upstreamHeaders);
    res.end(outBody);

    const promptTokens =
      payloadObj?.usage?.prompt_tokens ??
      payloadObj?.usage?.input_tokens ??
      Number(reqJson?.estimated_prompt_tokens) ??
      1200;
    const cachedTokens =
      decision.injectCacheBust
        ? 0
        : (payloadObj?.usage?.cache_read_input_tokens ??
          payloadObj?.usage?.prompt_tokens_details?.cached_tokens ??
          0);
    const completionTokens =
      payloadObj?.usage?.completion_tokens ?? payloadObj?.usage?.output_tokens ?? 100;

    recordSpan(
      buildOtelSpan({
        timestampMs: startMs,
        durationMs: Date.now() - startMs,
        agentId,
        targetAgent,
        eventType: decision.faultType === 'none' ? 'llm_call' : decision.faultType,
        model,
        method: req.method,
        path: reqUrl.pathname,
        statusCode: upstreamStatus,
        chaosRuleTriggered: decision.faultType !== 'none',
        faultType: decision.faultType,
        promptTokens,
        cachedTokens,
        completionTokens,
        note:
          decision.faultType !== 'none'
            ? `Chaos rule ${decision.faultType} applied`
            : 'Proxied cleanly',
      }),
    );
  });

  return {
    server,
    start() {
      return new Promise((resolve, reject) => {
        const port = Number.isFinite(Number(options.port)) ? Number(options.port) : 8787;
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          const addr = server.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      });
    },
    stop() {
      return new Promise((resolve) => {
        server.close(() => resolve());
      });
    },
    getPort() {
      const addr = server.address();
      return typeof addr === 'object' && addr ? addr.port : null;
    },
    getRules() {
      return { ...rules };
    },
    setRules(nextRules) {
      rules = normalizeRules({ ...rules, ...nextRules });
      rng = createSeededRng(rules.seed);
      return { ...rules };
    },
    getTraces() {
      return [...traces];
    },
    clearTraces() {
      traces.length = 0;
    },
    getStats() {
      return { ...stats };
    },
  };
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] && !args[0].startsWith('-') ? args[0] : 'help';
  const positional = [];
  const flags = {};

  for (let i = command === args[0] ? 1 : 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }
    const key = token.slice(2);
    const next = args[i + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }

  return { command, positional, flags };
}

function printHelp() {
  console.log(`AgentChaosRadar — Local HTTP/LLM Chaos Proxy & Flight Blackbox Replay CLI
[LOCAL DEVELOPMENT & CI TESTING ONLY — DO NOT DEPLOY IN PRODUCTION]

Usage:
  node cli/chaos-proxy.mjs serve [options]
    --host <ip>               Bind address (default: 127.0.0.1)
    --port <port>             Listening port (default: 8787)
    --upstream <url>          Target local/dev LLM HTTP endpoint (e.g. http://127.0.0.1:11434)
    --mock-upstream           Enable zero-token built-in mock LLM responder (default if no --upstream)
    --rules <file.json>       Load JSON chaos rule config
    --fault-503 <0..1>        Inject HTTP 503 MODEL_CAPACITY_EXHAUSTED probability
    --fault-503-models <csv>  Only inject 503 for matching models (e.g. gemini-4-carbon-high)
    --malformed-tool <0..1>   Inject truncated/malformed JSON into tool call arguments
    --slow-ms <ms>            Artificial latency added to every request
    --stall-ms <ms>           Hold SSE stream idle for N milliseconds
    --abort-mid-stream        Drop socket after stall-ms to test 5m stream idle timeouts
    --cache-bust <0..1>       Force prompt cache miss perturbation (cache=0)
    --seed <int>              Deterministic PRNG seed (default: 42)
    --log <file.jsonl>        Write OpenTelemetry-style flight blackbox spans to JSONL

  node cli/chaos-proxy.mjs replay <trace.jsonl|fixture.json> [options]
    --min-score <0..100>      Minimum resilience score to pass (default: 80)
    --strict                  Fail on warnings as well as critical blockers
    --json                    Print machine-readable JSON evaluation report

Examples:
  BASE_URL=http://127.0.0.1:8787
  node cli/chaos-proxy.mjs serve --port 8787 --mock-upstream --fault-503 0.35 --log chaos-traces/flight.jsonl
  node cli/chaos-proxy.mjs replay examples/sample-healthy-resilient.jsonl --min-score 80
  node cli/chaos-proxy.mjs replay examples/sample-503-collapse.jsonl --min-score 80
`);
}

export async function runCli(argv = process.argv) {
  const { command, positional, flags } = parseCliArgs(argv);

  if (command === 'help' || flags.help) {
    printHelp();
    return 0;
  }

  if (command === 'serve') {
    let fileRules = {};
    if (flags.rules) {
      const resolved = path.resolve(String(flags.rules));
      fileRules = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    }

    const rules = normalizeRules({
      ...fileRules,
      fault503Rate: flags['fault-503'] ?? fileRules.fault503Rate,
      fault503Models: flags['fault-503-models'] ?? fileRules.fault503Models,
      malformedToolRate: flags['malformed-tool'] ?? fileRules.malformedToolRate,
      slowMs: flags['slow-ms'] ?? fileRules.slowMs,
      stallMs: flags['stall-ms'] ?? fileRules.stallMs,
      abortMidStream: flags['abort-mid-stream'] ?? fileRules.abortMidStream,
      cacheBustRate: flags['cache-bust'] ?? fileRules.cacheBustRate,
      seed: flags.seed ?? fileRules.seed,
    });

    const proxy = createChaosProxyServer({
      host: String(flags.host || '127.0.0.1'),
      port: flags.port !== undefined ? Number(flags.port) : 8787,
      upstream: flags.upstream ? String(flags.upstream) : '',
      mockUpstream: flags['mock-upstream'] ? true : !flags.upstream,
      logPath: flags.log ? String(flags.log) : '',
      allowLan: Boolean(flags['allow-lan']),
      rules,
    });

    const boundPort = await proxy.start();
    const bindHost = String(flags.host || '127.0.0.1');
    console.log(`[AgentChaosRadar] Local Chaos Proxy listening on http://${bindHost}:${boundPort}`);
    console.log(`[AgentChaosRadar] Mode: ${flags.upstream ? `Proxy -> ${flags.upstream}` : 'Zero-Token Local Mock Upstream'}`);
    console.log(`[AgentChaosRadar] Active Chaos Rules: ${JSON.stringify(proxy.getRules())}`);
    console.log(`[AgentChaosRadar] Set BASE_URL=http://${bindHost}:${boundPort} in your local test runner.`);
    return 0;
  }

  if (command === 'replay') {
    const fileArg = positional[0];
    if (!fileArg) {
      console.error('Error: replay requires a <trace.jsonl|fixture.json> path.');
      return 1;
    }
    const resolved = path.resolve(fileArg);
    if (!fs.existsSync(resolved)) {
      console.error(`Error: Trace file not found: ${resolved}`);
      return 1;
    }

    const rawText = fs.readFileSync(resolved, 'utf8');
    const spans = parseJsonlTrace(rawText);
    const result = evaluateFlightTrace(spans, {
      minScore: flags['min-score'] !== undefined ? Number(flags['min-score']) : 80,
      strict: Boolean(flags.strict),
    });

    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const verdict = result.healthy ? 'PASS (HEALTHY)' : 'FAIL (UNSTABLE UNDER CHAOS)';
      console.log(`\n=== AgentChaosRadar Replay Verdict: ${verdict} ===`);
      console.log(`Trace File : ${fileArg}`);
      console.log(`Spans      : ${result.totalSpans}`);
      console.log(`Score      : ${result.score} / 100 (min required: ${result.minScore})`);
      console.log(
        `Metrics    : 503s=${result.metrics.http503Count}, Unrecovered503=${result.metrics.unrecovered503Bursts}, Switches=${result.metrics.modelSwitches}, PingPong=${result.metrics.pingPongLoops}, Stalls=${result.metrics.streamIdleHangs}, Zombies=${result.metrics.zombieSubagentEvents}, 150KBust=${result.metrics.cacheBust150kEvents}`,
      );
      if (result.criticalBlockers.length > 0) {
        console.log('Critical Blockers:');
        for (const blocker of result.criticalBlockers) {
          console.log(`  [x] ${blocker}`);
        }
      }
      if (result.warnings.length > 0) {
        console.log('Warnings:');
        for (const warn of result.warnings) {
          console.log(`  [!] ${warn}`);
        }
      }
      console.log('');
    }

    return result.healthy ? 0 : 1;
  }

  printHelp();
  return 1;
}

// Run CLI only when invoked directly via node
const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runCli(process.argv)
    .then((code) => {
      if (typeof code === 'number' && !process.argv.includes('serve')) {
        process.exitCode = code;
      }
    })
    .catch((err) => {
      console.error('[AgentChaosRadar] Fatal CLI error:', err);
      process.exitCode = 1;
    });
}
