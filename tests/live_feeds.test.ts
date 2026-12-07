import { describe, expect, it } from 'vitest';
import {
  fetchLivePerpFeeds,
  fetchLivePredictionMarkets,
} from '../src/core/marketFeeds';
import { getDevnetSlot, isSolanaSignature } from '../src/core/solanaRpc';

describe('Live Solana Devnet, Polymarket & Binance Perp Feeds', () => {
  it('reads live Solana Devnet slot and validates base58 signature format', async () => {
    const slot = await getDevnetSlot();
    expect(slot).toBeGreaterThan(100_000_000);
    expect(isSolanaSignature('bad-sig')).toBe(false);
  }, 15_000);

  it('fetches live active binary markets and perpetual mark/funding feeds', async () => {
    const [markets, perps] = await Promise.all([
      fetchLivePredictionMarkets(),
      fetchLivePerpFeeds(),
    ]);
    expect(markets.length).toBeGreaterThan(0);
    expect(markets[0]!.probYes).toBeGreaterThan(0.01);
    expect(markets[0]!.probYes).toBeLessThan(0.99);

    expect(perps.length).toBe(3);
    for (const p of perps) {
      expect(p.markPrice).toBeGreaterThan(0);
      expect(Number.isFinite(p.lastFundingRate8h)).toBe(true);
    }
  }, 15_000);
});
