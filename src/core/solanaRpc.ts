import {
  ALLOWED_OUTBOUND_HOSTS,
  MEMO_PROGRAM_ID,
  SOLANA_DEVNET_RPC_FALLBACKS,
  SOLANA_DEVNET_RPC_URL,
} from './constants';

export interface VerifiedSolanaTx {
  valid: boolean;
  signature: string;
  slot: number | null;
  blockTimeIso: string | null;
  feeLamports: number;
  hasMemoInstruction: boolean;
  reason?: string;
}

export function isSolanaPubkey(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
}

export function isSolanaSignature(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{80,92}$/.test(value);
}

export async function solanaRpcCall<T = unknown>(
  method: string,
  params: unknown[] = [],
  rpcUrl: string = SOLANA_DEVNET_RPC_URL,
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  const candidates = [rpcUrl, ...SOLANA_DEVNET_RPC_FALLBACKS.filter((u) => u !== rpcUrl)];
  let lastErr: Error = new Error('Solana RPC unreachable');

  for (const candidate of candidates) {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || !ALLOWED_OUTBOUND_HOSTS.has(parsed.hostname)) {
      throw new Error(`Blocked Solana RPC host: ${parsed.hostname}`);
    }
    try {
      const res = await fetchFn(candidate, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'hedgecast-worker/1.0' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (!res.ok) {
        lastErr = new Error(`Solana RPC HTTP ${res.status} (${parsed.hostname})`);
        continue;
      }
      const body = (await res.json()) as { result?: T; error?: { message?: string } };
      if (body.error) {
        lastErr = new Error(`Solana RPC error: ${body.error.message ?? 'unknown'}`);
        continue;
      }
      if (body.result === undefined) {
        lastErr = new Error('Solana RPC empty result');
        continue;
      }
      return body.result;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr;
}

export async function getDevnetSlot(rpcUrl: string = SOLANA_DEVNET_RPC_URL, fetchFn: typeof fetch = fetch): Promise<number> {
  return solanaRpcCall<number>('getSlot', [], rpcUrl, fetchFn);
}

export async function verifyDevnetAtomicTx(
  signature: string,
  rpcUrl: string = SOLANA_DEVNET_RPC_URL,
  fetchFn: typeof fetch = fetch,
): Promise<VerifiedSolanaTx> {
  if (!isSolanaSignature(signature)) {
    return {
      valid: false,
      signature,
      slot: null,
      blockTimeIso: null,
      feeLamports: 0,
      hasMemoInstruction: false,
      reason: 'Invalid Solana base58 transaction signature format',
    };
  }

  const tx = await solanaRpcCall<{
    slot?: number;
    blockTime?: number | null;
    meta?: { err: unknown; fee?: number };
    transaction?: {
      message?: {
        accountKeys?: string[];
      };
    };
  } | null>(
    'getTransaction',
    [signature, { encoding: 'json', maxSupportedTransactionVersion: 0 }],
    rpcUrl,
    fetchFn,
  );

  if (!tx || !tx.meta) {
    return {
      valid: false,
      signature,
      slot: null,
      blockTimeIso: null,
      feeLamports: 0,
      hasMemoInstruction: false,
      reason: 'Transaction not finalized or not found on Solana Devnet',
    };
  }

  if (tx.meta.err !== null) {
    return {
      valid: false,
      signature,
      slot: tx.slot ?? null,
      blockTimeIso: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null,
      feeLamports: tx.meta.fee ?? 0,
      hasMemoInstruction: false,
      reason: 'Solana transaction failed execution on Devnet',
    };
  }

  const keys = tx.transaction?.message?.accountKeys ?? [];
  const hasMemoInstruction = keys.includes(MEMO_PROGRAM_ID);

  return {
    valid: true,
    signature,
    slot: tx.slot ?? null,
    blockTimeIso: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null,
    feeLamports: tx.meta.fee ?? 0,
    hasMemoInstruction,
  };
}
