import { ALLOWED_OUTBOUND_HOSTS, PERP_LABELS, type PerpSymbol } from './constants';

export interface LivePredictionMarket {
  id: string;
  question: string;
  slug: string;
  probYes: number;
  probNo: number;
  volume24hrUsd: number;
  liquidityUsd: number;
  endDate: string;
  correlatedPerp: PerpSymbol;
}

export interface LivePerpFeed {
  symbol: PerpSymbol;
  ticker: string;
  markPrice: number;
  indexPrice: number;
  lastFundingRate8h: number;
  annualizedFundingPct: number;
  nextFundingTimeIso: string;
}

function assertAllowedHost(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_OUTBOUND_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked non-allowlisted host: ${parsed.hostname}`);
  }
}

function inferCorrelatedPerp(question: string): PerpSymbol {
  const q = question.toLowerCase();
  if (q.includes('solana') || q.includes('sol ') || q.includes('pump')) return 'SOLUSDT';
  if (q.includes('ethereum') || q.includes('eth ')) return 'ETHUSDT';
  return 'BTCUSDT';
}

interface RawGammaMarket {
  id?: string;
  question?: string;
  slug?: string;
  outcomePrices?: string;
  volume24hr?: number | string;
  liquidity?: number | string;
  endDate?: string;
}

let cachedMarkets: { at: number; items: LivePredictionMarket[] } | null = null;
let cachedPerps: { at: number; items: LivePerpFeed[] } | null = null;

export async function fetchLivePredictionMarkets(fetchFn: typeof fetch = fetch): Promise<LivePredictionMarket[]> {
  const now = Date.now();
  if (cachedMarkets && now - cachedMarkets.at < 45_000) {
    return cachedMarkets.items;
  }
  const url =
    'https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=10&order=volume24hr&ascending=false';
  assertAllowedHost(url);
  const res = await fetchFn(url, { headers: { 'User-Agent': 'hedgecast-worker/1.0' } });
  if (!res.ok) {
    throw new Error(`Polymarket Gamma API HTTP ${res.status}`);
  }
  const raw = (await res.json()) as RawGammaMarket[];
  const items: LivePredictionMarket[] = [];

  for (const m of raw) {
    if (!m.id || !m.question || !m.outcomePrices) continue;
    let prices: unknown;
    try {
      prices = JSON.parse(m.outcomePrices);
    } catch {
      continue;
    }
    if (!Array.isArray(prices) || prices.length < 2) continue;
    const pYes = Number(prices[0]);
    const pNo = Number(prices[1]);
    if (!Number.isFinite(pYes) || pYes <= 0.01 || pYes >= 0.99) continue;

    items.push({
      id: m.id,
      question: m.question,
      slug: m.slug ?? m.id,
      probYes: Number(pYes.toFixed(4)),
      probNo: Number((Number.isFinite(pNo) ? pNo : 1 - pYes).toFixed(4)),
      volume24hrUsd: Math.round(Number(m.volume24hr ?? 0)),
      liquidityUsd: Math.max(5000, Math.round(Number(m.liquidity ?? 25000))),
      endDate: m.endDate ?? '',
      correlatedPerp: inferCorrelatedPerp(m.question),
    });
  }

  cachedMarkets = { at: now, items };
  return items;
}

interface HyperliquidUniverseItem {
  name: string;
}

interface HyperliquidAssetCtx {
  funding: string;
  oraclePx: string;
  markPx: string;
}

interface OkxTickerRow {
  instId: string;
  last: string;
}

interface OkxFundingRow {
  fundingRate: string;
  fundingTime: string;
}

async function fetchOkxPerps(fetchFn: typeof fetch): Promise<LivePerpFeed[]> {
  const urlTick = 'https://www.okx.com/api/v5/market/tickers?instType=SWAP';
  assertAllowedHost(urlTick);
  const pairs: Array<{ instId: string; symbol: PerpSymbol }> = [
    { instId: 'SOL-USDT-SWAP', symbol: 'SOLUSDT' },
    { instId: 'BTC-USDT-SWAP', symbol: 'BTCUSDT' },
    { instId: 'ETH-USDT-SWAP', symbol: 'ETHUSDT' },
  ];

  const [tickRes, ...fundResponses] = await Promise.all([
    fetchFn(urlTick, { headers: { 'User-Agent': 'hedgecast-worker/1.0' } }),
    ...pairs.map(({ instId }) => {
      const fUrl = `https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`;
      assertAllowedHost(fUrl);
      return fetchFn(fUrl, { headers: { 'User-Agent': 'hedgecast-worker/1.0' } });
    }),
  ]);

  if (!tickRes.ok) throw new Error(`OKX Swap HTTP ${tickRes.status}`);
  const tickData = (await tickRes.json()) as { data?: OkxTickerRow[] };
  const rows = tickData.data ?? [];

  const results: LivePerpFeed[] = [];
  for (let i = 0; i < pairs.length; i++) {
    const { instId, symbol } = pairs[i]!;
    const tick = rows.find((r) => r.instId === instId);
    const fRes = fundResponses[i];
    if (!tick || !fRes || !fRes.ok) {
      throw new Error(`Missing OKX perp data for ${instId}`);
    }
    const fJson = (await fRes.json()) as { data?: OkxFundingRow[] };
    const fRow = fJson.data?.[0];
    const mark = Number(tick.last);
    const rate8h = fRow ? Number(fRow.fundingRate) : 0;
    results.push({
      symbol,
      ticker: PERP_LABELS[symbol].ticker,
      markPrice: mark,
      indexPrice: mark,
      lastFundingRate8h: rate8h,
      annualizedFundingPct: Number((rate8h * 3 * 365 * 100).toFixed(2)),
      nextFundingTimeIso: fRow?.fundingTime ? new Date(Number(fRow.fundingTime)).toISOString() : new Date().toISOString(),
    });
  }
  return results;
}

export async function fetchLivePerpFeeds(fetchFn: typeof fetch = fetch): Promise<LivePerpFeed[]> {
  const now = Date.now();
  if (cachedPerps && now - cachedPerps.at < 20_000) {
    return cachedPerps.items;
  }
  try {
    const items = await fetchOkxPerps(fetchFn);
    cachedPerps = { at: now, items };
    return items;
  } catch {
    const url = 'https://api.hyperliquid.xyz/info';
    assertAllowedHost(url);
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'hedgecast-worker/1.0' },
      body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
    });
    if (!res.ok) {
      throw new Error(`Hyperliquid Perps HTTP ${res.status}`);
    }
    const [meta, ctxs] = (await res.json()) as [
      { universe: HyperliquidUniverseItem[] },
      HyperliquidAssetCtx[],
    ];
    const mapping: Array<{ coin: string; symbol: PerpSymbol }> = [
      { coin: 'SOL', symbol: 'SOLUSDT' },
      { coin: 'BTC', symbol: 'BTCUSDT' },
      { coin: 'ETH', symbol: 'ETHUSDT' },
    ];
    const nextHourIso = new Date(Math.ceil(now / 3_600_000) * 3_600_000).toISOString();
    const items: LivePerpFeed[] = mapping.map(({ coin, symbol }) => {
      const idx = meta.universe.findIndex((u) => u.name === coin);
      const ctx = idx >= 0 ? ctxs[idx] : undefined;
      if (!ctx) throw new Error(`Missing perp context for ${coin}`);
      const hourlyFunding = Number(ctx.funding);
      return {
        symbol,
        ticker: PERP_LABELS[symbol].ticker,
        markPrice: Number(ctx.markPx),
        indexPrice: Number(ctx.oraclePx),
        lastFundingRate8h: hourlyFunding * 8,
        annualizedFundingPct: Number((hourlyFunding * 24 * 365 * 100).toFixed(2)),
        nextFundingTimeIso: nextHourIso,
      };
    });
    cachedPerps = { at: now, items };
    return items;
  }
}
