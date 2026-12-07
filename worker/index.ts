import { z } from 'zod';
import {
  ALLOWED_OUTBOUND_HOSTS,
  NULL_AI_GATEWAY_URL,
  PERP_LABELS,
  SOLANA_CLUSTER,
  SOLANA_DEVNET_RPC_URL,
  type PerpSymbol,
} from '../src/core/constants';
import {
  fetchLivePerpFeeds,
  fetchLivePredictionMarkets,
} from '../src/core/marketFeeds';
import {
  computeAtomicPerpHedge,
  quotePmAmmTrade,
} from '../src/core/pmAmm';
import {
  getDevnetSlot,
  verifyDevnetAtomicTx,
} from '../src/core/solanaRpc';
import devnetProofs from '../src/data/devnet_proofs.json';

export interface Env {
  ASSETS: Fetcher;
  NULL_AI_GATEWAY?: Fetcher;
  GATEWAY_TOKEN?: string;
  SOLANA_RPC_URL?: string;
  ESCROW_VAULT_PUBKEY?: string;
  PUBLIC_APP_URL?: string;
}

const ALLOWED_ORIGINS = new Set<string>([
  'https://hedgecast.admin-null0.workers.dev',
  'http://localhost:5174',
  'http://127.0.0.1:8788',
]);

const AtomicQuoteSchema = z
  .object({
    probYes: z.number().finite().min(0.02).max(0.98),
    liquidityL: z.number().finite().min(500).max(50_000_000).default(50_000),
    stakeUsd: z.number().finite().min(5).max(500_000).default(1_000),
    side: z.enum(['YES', 'NO']).default('YES'),
    perpSymbol: z.enum(['SOLUSDT', 'BTCUSDT', 'ETHUSDT']).default('BTCUSDT'),
    correlationBeta: z.number().finite().min(-1).max(1).optional(),
    leverage: z.number().finite().min(1).max(20).default(5),
    marketQuestion: z.string().max(240).default('Selected Binary Outcome'),
  })
  .strict();

const VerifyTxSchema = z
  .object({
    signature: z.string().min(80).max(96),
  })
  .strict();

const AiRiskBriefSchema = z
  .object({
    marketQuestion: z.string().min(3).max(240),
    probYes: z.number().finite().min(0.02).max(0.98),
    side: z.enum(['YES', 'NO']),
    stakeUsd: z.number().finite().min(5).max(500_000),
    perpSymbol: z.enum(['SOLUSDT', 'BTCUSDT', 'ETHUSDT']).default('BTCUSDT'),
    correlationBeta: z.number().finite().min(-1).max(1).default(0.75),
    leverage: z.number().finite().min(1).max(20).default(5),
  })
  .strict();

const rateWindows = new Map<string, { count: number; windowStart: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs = 60_000): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (rateWindows.size > 2_000) {
    for (const [k, v] of rateWindows) {
      if (now - v.windowStart > windowMs) rateWindows.delete(k);
    }
  }
  const entry = rateWindows.get(key);
  if (!entry || now - entry.windowStart >= windowMs) {
    rateWindows.set(key, { count: 1, windowStart: now });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - entry.windowStart)) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function buildSecurityHeaders(request: Request, extra: Record<string, string> = {}): Headers {
  const headers = new Headers({
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://api.devnet.solana.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    Vary: 'Origin',
    ...extra,
  });

  const origin = request.headers.get('Origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    headers.set('Access-Control-Expose-Headers', 'Retry-After');
  }
  return headers;
}

function jsonResponse(request: Request, body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildSecurityHeaders(request, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    }),
  });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function generateNullAiRiskBrief(
  env: Env,
  gatewayToken: string,
  summaryInput: string,
): Promise<{ ok: true; model: string; advisory: string } | { ok: false; status: number; reason: string }> {
  const url = new URL(NULL_AI_GATEWAY_URL);
  if (!ALLOWED_OUTBOUND_HOSTS.has(url.hostname)) {
    return { ok: false, status: 500, reason: 'Blocked AI gateway host' };
  }

  const gwReq = new Request(NULL_AI_GATEWAY_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gatewayToken}`,
      'Content-Type': 'application/json',
      'User-Agent': 'hedgecast-worker/1.0',
      'x-null-fallback': 'true',
      'x-null-route': 'triage',
    },
    body: JSON.stringify({
      model: 'cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      max_tokens: 180,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'You are a Solana quantitative risk engine analyzing Paradigm pm-AMM prediction positions hedged with perpetual futures. Be factual, concise (<= 65 words, 3 short bullets), and cite only supplied numbers.',
        },
        { role: 'user', content: summaryInput },
      ],
    }),
  });

  const res = env.NULL_AI_GATEWAY ? await env.NULL_AI_GATEWAY.fetch(gwReq) : await fetch(gwReq);
  if (!res.ok) {
    return { ok: false, status: res.status, reason: `Null AI Gateway returned HTTP ${res.status}` };
  }
  const data = (await res.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const advisory = data.choices?.[0]?.message?.content?.trim();
  if (!advisory) {
    return { ok: false, status: 502, reason: 'Null AI Gateway returned empty completion' };
  }
  return {
    ok: true,
    model: data.model ?? 'cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    advisory,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch (err) {
      return jsonResponse(
        request,
        {
          error: 'UPSTREAM_ERROR',
          message: err instanceof Error ? err.message : 'Unexpected worker error',
        },
        502,
      );
    }
  },
};

async function handleRequest(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const rpcUrl = env.SOLANA_RPC_URL ?? SOLANA_DEVNET_RPC_URL;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildSecurityHeaders(request) });
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      const [slot, perps] = await Promise.all([getDevnetSlot(rpcUrl), fetchLivePerpFeeds()]);
      return jsonResponse(request, {
        status: 'ok',
        cluster: SOLANA_CLUSTER,
        slot,
        escrowVaultPubkey: env.ESCROW_VAULT_PUBKEY ?? devnetProofs.escrowVaultPubkey,
        aiGatewayConfigured: Boolean(env.GATEWAY_TOKEN?.trim()),
        perpsCount: perps.length,
        timestampIso: new Date().toISOString(),
      });
    }

    if (url.pathname === '/api/markets' && request.method === 'GET') {
      const [markets, perps] = await Promise.all([fetchLivePredictionMarkets(), fetchLivePerpFeeds()]);
      return jsonResponse(request, {
        cluster: SOLANA_CLUSTER,
        fetchedAtIso: new Date().toISOString(),
        markets,
        perps,
      });
    }

    if (url.pathname === '/api/quote/atomic' && request.method === 'POST') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: 'INVALID_JSON' }, 400);
      }
      const parsed = AtomicQuoteSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse(request, { error: 'VALIDATION_ERROR', issues: parsed.error.issues }, 400);
      }

      const d = parsed.data;
      const perps = await fetchLivePerpFeeds();
      const perp = perps.find((p) => p.symbol === d.perpSymbol) ?? perps[0]!;
      const beta = d.correlationBeta ?? PERP_LABELS[d.perpSymbol].defaultBeta;

      const quote = quotePmAmmTrade(d.probYes, d.liquidityL, d.stakeUsd, d.side);
      const { hedge, payoffCurve } = computeAtomicPerpHedge(
        quote,
        perp.ticker,
        perp.markPrice,
        perp.lastFundingRate8h,
        beta,
        d.leverage,
      );

      const commitmentPayload = JSON.stringify({
        protocol: 'HedgeCast-v1',
        market: d.marketQuestion.slice(0, 72),
        side: quote.side,
        stakeUsd: quote.stakeUsd,
        shares: quote.sharesMinted,
        perp: `${hedge.perpDirection} ${hedge.hedgeSizeBase} ${hedge.perpTicker} @ ${hedge.leverage}x`,
        ts: Math.floor(Date.now() / 1000),
      });
      const commitmentSha256 = await sha256Hex(commitmentPayload);

      return jsonResponse(request, {
        quote,
        hedge,
        payoffCurve,
        solanaCommitment: {
          programMemo: commitmentPayload,
          commitmentSha256,
          escrowVaultPubkey: env.ESCROW_VAULT_PUBKEY ?? devnetProofs.escrowVaultPubkey,
        },
      });
    }

    if (url.pathname === '/api/verify-tx' && request.method === 'POST') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: 'INVALID_JSON' }, 400);
      }
      const parsed = VerifyTxSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse(request, { error: 'VALIDATION_ERROR', issues: parsed.error.issues }, 400);
      }
      const verified = await verifyDevnetAtomicTx(parsed.data.signature.trim(), rpcUrl);
      return jsonResponse(request, verified, verified.valid ? 200 : 400);
    }

    if (url.pathname === '/api/ai/risk-brief' && request.method === 'POST') {
      const gatewayToken = env.GATEWAY_TOKEN?.trim();
      if (!gatewayToken) {
        return jsonResponse(
          request,
          { error: 'AI_GATEWAY_UNCONFIGURED', message: 'Null AI Gateway token is not configured.' },
          503,
        );
      }
      const clientIp = request.headers.get('CF-Connecting-IP') ?? 'local';
      const rl = checkRateLimit(`ai:${clientIp}`, 12);
      if (!rl.allowed) {
        return jsonResponse(request, { error: 'RATE_LIMITED' }, 429, { 'Retry-After': String(rl.retryAfterSec) });
      }

      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: 'INVALID_JSON' }, 400);
      }
      const parsed = AiRiskBriefSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse(request, { error: 'VALIDATION_ERROR', issues: parsed.error.issues }, 400);
      }

      const d = parsed.data;
      const perps = await fetchLivePerpFeeds();
      const perp = perps.find((p) => p.symbol === d.perpSymbol) ?? perps[0]!;
      const quote = quotePmAmmTrade(d.probYes, 50_000, d.stakeUsd, d.side);
      const { hedge } = computeAtomicPerpHedge(
        quote,
        perp.ticker,
        perp.markPrice,
        perp.lastFundingRate8h,
        d.correlationBeta,
        d.leverage,
      );

      const prompt = [
        `Event: "${d.marketQuestion}" (${d.side} stake $${d.stakeUsd}, preProb ${(quote.preProbYes * 100).toFixed(1)}%, postProb ${(quote.postProbYes * 100).toFixed(1)}%, pm-AMM impact ${quote.priceImpactBps} bps).`,
        `Atomic Hedge: ${hedge.perpDirection} ${hedge.hedgeSizeBase} ${hedge.perpTicker} ($${hedge.hedgeNotionalUsd} @ ${hedge.leverage}x, mark $${hedge.perpMarkPrice}, 8h funding ${(hedge.fundingRate8h * 100).toFixed(4)}%, annualized carry ${hedge.annualizedFundingCarryPct}%, beta ${hedge.correlationBeta}).`,
        `Max drawdown reduction across +/-20% shock: ${hedge.maxDrawdownReductionPct}%.`,
        `Summarize delta neutralization, funding carry impact, and basis/gap tail risk in 3 tight bullets.`,
      ].join(' ');

      const ai = await generateNullAiRiskBrief(env, gatewayToken, prompt);
      if (!ai.ok) {
        return jsonResponse(request, { error: 'AI_GATEWAY_ERROR', message: ai.reason }, ai.status);
      }
      return jsonResponse(request, {
        provider: 'null-ai-gateway',
        model: ai.model,
        perpTicker: hedge.perpTicker,
        hedgeDirection: hedge.perpDirection,
        hedgeNotionalUsd: hedge.hedgeNotionalUsd,
        advisory: ai.advisory,
        generatedAtIso: new Date().toISOString(),
      });
    }

    if (url.pathname === '/api/proofs' && request.method === 'GET') {
      return jsonResponse(request, devnetProofs);
    }

    if (url.pathname.startsWith('/api/')) {
      return jsonResponse(request, { error: 'NOT_FOUND' }, 404);
    }

    return env.ASSETS.fetch(request);
}
