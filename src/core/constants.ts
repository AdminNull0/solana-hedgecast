export const SOLANA_CLUSTER = 'devnet' as const;
export const SOLANA_DEVNET_RPC_URL = 'https://solana-devnet.api.onfinality.io/public' as const;
export const SOLANA_DEVNET_RPC_FALLBACKS = [
  'https://solana-devnet.api.onfinality.io/public',
  'https://solana-devnet.gateway.tatum.io',
  'https://api.devnet.solana.com',
] as const;
export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr' as const;
export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111' as const;
export const NULL_AI_GATEWAY_URL = 'https://null-ai-gateway.admin-null0.workers.dev/v1/chat/completions' as const;

export const ALLOWED_OUTBOUND_HOSTS = new Set<string>([
  'solana-devnet.api.onfinality.io',
  'solana-devnet.gateway.tatum.io',
  'api.devnet.solana.com',
  'gamma-api.polymarket.com',
  'www.okx.com',
  'api.hyperliquid.xyz',
  'null-ai-gateway.admin-null0.workers.dev',
]);

export type PerpSymbol = 'SOLUSDT' | 'BTCUSDT' | 'ETHUSDT';

export const PERP_LABELS: Record<PerpSymbol, { ticker: string; baseAsset: string; defaultBeta: number }> = {
  SOLUSDT: { ticker: 'SOL-PERP', baseAsset: 'SOL', defaultBeta: 0.72 },
  BTCUSDT: { ticker: 'BTC-PERP', baseAsset: 'BTC', defaultBeta: 0.78 },
  ETHUSDT: { ticker: 'ETH-PERP', baseAsset: 'ETH', defaultBeta: 0.75 },
};
