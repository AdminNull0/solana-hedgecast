/**
 * Paradigm-style Gaussian pm-AMM (Loss-Versus-Rebalancing minimizing Prediction Market AMM)
 * paired with Black-Scholes binary option delta-hedge math for correlated perpetuals.
 */

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

/** Standard Normal PDF phi(z) */
export function normPdf(z: number): number {
  return INV_SQRT_2PI * Math.exp(-0.5 * z * z);
}

/** Standard Normal CDF Phi(z) — Abramowitz & Stegun 7.1.26 (error < 7.5e-8) */
export function normCdf(z: number): number {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

/** Inverse Standard Normal CDF Phi^-1(p) — Acklam rational approximation */
export function normInvCdf(p: number): number {
  const clamped = Math.min(0.9999, Math.max(0.0001, p));
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ] as const;
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ] as const;
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ] as const;
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
  ] as const;

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

export type OutcomeSide = 'YES' | 'NO';

export interface PmAmmQuote {
  side: OutcomeSide;
  stakeUsd: number;
  preProbYes: number;
  postProbYes: number;
  executionPrice: number;
  sharesMinted: number;
  priceImpactBps: number;
  liquidityL: number;
  lvrInvariant: number;
}

/**
 * Quote a Paradigm pm-AMM fill using Gaussian reserve dynamics:
 * Pool inventory reserves follow x(z) = L * phi(z) - L * (1 - Phi(z)) * ...
 * With local depth L * phi(Phi^-1(p)), the marginal price moves smoothly in probability space
 * without hitting boundary exhaustion seen in constant-product x*y=k pools.
 */
export function quotePmAmmTrade(
  probYes: number,
  liquidityL: number,
  stakeUsd: number,
  side: OutcomeSide,
): PmAmmQuote {
  const preProbYes = Math.min(0.985, Math.max(0.015, probYes));
  const safeL = Math.max(500, liquidityL);
  const zPre = normInvCdf(preProbYes);
  const densityPre = normPdf(zPre);

  // Gaussian pm-AMM invariant C = L * phi(Phi^-1(p))
  const lvrInvariant = Number((safeL * densityPre).toFixed(4));

  // Integrate marginal impact across 16 trapezoidal slices in probability-z space
  const slices = 16;
  const ds = stakeUsd / slices;
  let p = preProbYes;
  let totalShares = 0;

  for (let i = 0; i < slices; i++) {
    const spotPrice = side === 'YES' ? p : 1 - p;
    const z = normInvCdf(p);
    const localDepth = Math.max(safeL * normPdf(z), safeL * 0.04);
    const sharesSlice = ds / Math.max(0.01, spotPrice);
    totalShares += sharesSlice;
    const dp = (sharesSlice / localDepth) * 0.35;
    p = side === 'YES' ? Math.min(0.992, p + dp) : Math.max(0.008, p - dp);
  }

  const executionPrice = stakeUsd / Math.max(0.0001, totalShares);
  const preSidePrice = side === 'YES' ? preProbYes : 1 - preProbYes;
  const priceImpactBps = Math.max(0, Math.round(((executionPrice - preSidePrice) / preSidePrice) * 10_000));

  return {
    side,
    stakeUsd,
    preProbYes: Number(preProbYes.toFixed(4)),
    postProbYes: Number(p.toFixed(4)),
    executionPrice: Number(executionPrice.toFixed(4)),
    sharesMinted: Number(totalShares.toFixed(2)),
    priceImpactBps,
    liquidityL: safeL,
    lvrInvariant,
  };
}

export interface PerpHedgePlan {
  perpTicker: string;
  perpDirection: 'SHORT' | 'LONG';
  perpMarkPrice: number;
  fundingRate8h: number;
  annualizedFundingCarryPct: number;
  correlationBeta: number;
  binaryDeltaUsdPer10PctMove: number;
  hedgeNotionalUsd: number;
  hedgeSizeBase: number;
  leverage: number;
  marginRequiredUsd: number;
  totalAtomicOutlayUsd: number;
  maxDrawdownReductionPct: number;
}

export interface PayoffCurvePoint {
  spotShockPct: number;
  spotPrice: number;
  unhedgedPnlUsd: number;
  perpHedgePnlUsd: number;
  netAtomicPnlUsd: number;
}

/**
 * Derive correlated Perp Delta-Hedge parameters and spot-shock payoff curves (-20% .. +20%).
 */
export function computeAtomicPerpHedge(
  quote: PmAmmQuote,
  perpTicker: string,
  perpMarkPrice: number,
  fundingRate8h: number,
  correlationBeta: number,
  leverage: number,
): { hedge: PerpHedgePlan; payoffCurve: PayoffCurvePoint[] } {
  const safeBeta = Math.min(1, Math.max(-1, correlationBeta));
  const safeLev = Math.min(20, Math.max(1, leverage));
  const p = quote.postProbYes;
  const z = normInvCdf(p);
  const gammaDensity = normPdf(z);

  // Digital delta wrt correlated log-spot move assuming implied 30d vol sigma = 0.55
  const sigmaRootT = 0.55 * Math.sqrt(30 / 365);
  const sign = quote.side === 'YES' ? 1 : -1;
  // Exposure sensitivity of binary mark value in USD per 100% spot log-move
  const exposureSlopeUsd = sign * quote.sharesMinted * (gammaDensity / sigmaRootT) * safeBeta;
  const binaryDeltaUsdPer10PctMove = Number((exposureSlopeUsd * 0.1).toFixed(2));

  // Hedge opposes unwanted spot sensitivity
  const perpDirection: 'SHORT' | 'LONG' = exposureSlopeUsd >= 0 ? 'SHORT' : 'LONG';
  const hedgeNotionalUsd = Number(Math.min(quote.stakeUsd * 4, Math.abs(exposureSlopeUsd)).toFixed(2));
  const hedgeSizeBase = Number((hedgeNotionalUsd / Math.max(1, perpMarkPrice)).toFixed(4));
  const marginRequiredUsd = Number((hedgeNotionalUsd / safeLev).toFixed(2));
  const totalAtomicOutlayUsd = Number((quote.stakeUsd + marginRequiredUsd).toFixed(2));

  // Shorts receive positive funding when fundingRate8h > 0; Longs pay positive funding
  const fundingSign = perpDirection === 'SHORT' ? 1 : -1;
  const annualizedFundingCarryPct = Number((fundingSign * fundingRate8h * 3 * 365 * 100).toFixed(2));

  const shocks = [-20, -15, -10, -5, 0, 5, 10, 15, 20];
  let worstUnhedged = 0;
  let worstHedged = 0;

  const payoffCurve: PayoffCurvePoint[] = shocks.map((shockPct) => {
    const logMove = Math.log(1 + shockPct / 100);
    const shiftedZ = z + (safeBeta * logMove) / sigmaRootT;
    const newProbYes = normCdf(shiftedZ);
    const markSidePrice = quote.side === 'YES' ? newProbYes : 1 - newProbYes;
    const unhedgedPnlUsd = Number((quote.sharesMinted * markSidePrice - quote.stakeUsd).toFixed(2));

    const perpMoveSign = perpDirection === 'LONG' ? 1 : -1;
    const perpHedgePnlUsd = Number((perpMoveSign * hedgeNotionalUsd * (shockPct / 100)).toFixed(2));
    const netAtomicPnlUsd = Number((unhedgedPnlUsd + perpHedgePnlUsd).toFixed(2));

    if (unhedgedPnlUsd < worstUnhedged) worstUnhedged = unhedgedPnlUsd;
    if (netAtomicPnlUsd < worstHedged) worstHedged = netAtomicPnlUsd;

    return {
      spotShockPct: shockPct,
      spotPrice: Number((perpMarkPrice * (1 + shockPct / 100)).toFixed(2)),
      unhedgedPnlUsd,
      perpHedgePnlUsd,
      netAtomicPnlUsd,
    };
  });

  const maxDrawdownReductionPct =
    worstUnhedged < 0
      ? Number(Math.max(0, ((Math.abs(worstUnhedged) - Math.abs(worstHedged)) / Math.abs(worstUnhedged)) * 100).toFixed(1))
      : 0;

  return {
    hedge: {
      perpTicker,
      perpDirection,
      perpMarkPrice: Number(perpMarkPrice.toFixed(2)),
      fundingRate8h,
      annualizedFundingCarryPct,
      correlationBeta: Number(safeBeta.toFixed(2)),
      binaryDeltaUsdPer10PctMove,
      hedgeNotionalUsd,
      hedgeSizeBase,
      leverage: safeLev,
      marginRequiredUsd,
      totalAtomicOutlayUsd,
      maxDrawdownReductionPct,
    },
    payoffCurve,
  };
}
