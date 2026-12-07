import type { LivePerpFeed, LivePredictionMarket } from '../core/marketFeeds';
import type { PayoffCurvePoint, PerpHedgePlan, PmAmmQuote } from '../core/pmAmm';

export type WorkspaceView = 'overview' | 'desk' | 'markets' | 'proofs';

export interface HealthResponse {
  status: string;
  cluster: string;
  slot: number;
  escrowVaultPubkey: string | null;
  aiGatewayConfigured: boolean;
  perpsCount: number;
}

export interface MarketsResponse {
  cluster: string;
  fetchedAtIso: string;
  markets: LivePredictionMarket[];
  perps: LivePerpFeed[];
}

export interface AtomicQuoteResponse {
  quote: PmAmmQuote;
  hedge: PerpHedgePlan;
  payoffCurve: PayoffCurvePoint[];
  solanaCommitment: {
    programMemo: string;
    commitmentSha256: string;
    escrowVaultPubkey: string | null;
  };
}

export interface DevnetProofItem {
  label: string;
  signature: string;
  slot: number;
  market: string;
  hedgeSummary: string;
  memoSha256: string;
}

export interface DevnetProofBundle {
  cluster: string;
  status: string;
  authorityPubkey: string | null;
  escrowVaultPubkey: string | null;
  proofs: DevnetProofItem[];
}

export interface ConnectedSolanaWallet {
  pubkey: string;
  solBalance: string;
}
