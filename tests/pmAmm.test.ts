import { describe, expect, it } from 'vitest';
import {
  computeAtomicPerpHedge,
  normCdf,
  normInvCdf,
  normPdf,
  quotePmAmmTrade,
} from '../src/core/pmAmm';

describe('Paradigm pm-AMM & Binary Delta-Hedge Math', () => {
  it('accurately computes normal PDF, CDF, and inverse CDF roundtrips', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normPdf(0)).toBeCloseTo(0.398942, 5);
    for (const p of [0.1, 0.25, 0.5, 0.72, 0.91]) {
      expect(normCdf(normInvCdf(p))).toBeCloseTo(p, 5);
    }
  });

  it('prices pm-AMM fills monotonically with positive slippage and preserved L*phi invariant', () => {
    const q = quotePmAmmTrade(0.45, 50_000, 1_500, 'YES');
    expect(q.postProbYes).toBeGreaterThan(q.preProbYes);
    expect(q.executionPrice).toBeGreaterThanOrEqual(q.preProbYes);
    expect(q.sharesMinted).toBeGreaterThan(1_500);
    expect(q.lvrInvariant).toBeGreaterThan(0);

    const qNo = quotePmAmmTrade(0.45, 50_000, 1_500, 'NO');
    expect(qNo.postProbYes).toBeLessThan(qNo.preProbYes);
  });

  it('reduces worst-case correlated spot shock drawdown via atomic perp delta-hedge', () => {
    const q = quotePmAmmTrade(0.55, 60_000, 2_000, 'YES');
    const { hedge, payoffCurve } = computeAtomicPerpHedge(
      q,
      'BTC-PERP',
      60_000,
      0.0001,
      0.8,
      5,
    );
    expect(hedge.perpDirection).toBe('SHORT');
    expect(hedge.hedgeNotionalUsd).toBeGreaterThan(0);
    expect(hedge.hedgeSizeBase).toBeGreaterThan(0);
    expect(hedge.maxDrawdownReductionPct).toBeGreaterThan(15);
    expect(payoffCurve).toHaveLength(9);
  });
});
