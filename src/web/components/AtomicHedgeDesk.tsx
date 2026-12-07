import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  ExternalLink,
  Layers,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  Connection,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { MEMO_PROGRAM_ID, SOLANA_DEVNET_RPC_URL, type PerpSymbol } from '../../core/constants';
import type { LivePerpFeed, LivePredictionMarket } from '../../core/marketFeeds';
import type { OutcomeSide } from '../../core/pmAmm';
import type {
  AtomicQuoteResponse,
  ConnectedSolanaWallet,
  HealthResponse,
} from '../types';

interface AtomicHedgeDeskProps {
  markets: LivePredictionMarket[];
  perps: LivePerpFeed[];
  selectedMarket: LivePredictionMarket | null;
  onSelectMarket: (m: LivePredictionMarket) => void;
  wallet: ConnectedSolanaWallet | null;
  health: HealthResponse | null;
  latestQuote: AtomicQuoteResponse | null;
  onQuoteUpdated: (q: AtomicQuoteResponse) => void;
}

interface VerifiedReceiptState {
  valid: boolean;
  signature: string;
  slot: number | null;
  feeLamports: number;
  hasMemoInstruction: boolean;
  reason?: string;
}

export function AtomicHedgeDesk({
  markets,
  perps,
  selectedMarket,
  onSelectMarket,
  wallet,
  health,
  latestQuote,
  onQuoteUpdated,
}: AtomicHedgeDeskProps) {
  const [side, setSide] = useState<OutcomeSide>('YES');
  const [stakeUsd, setStakeUsd] = useState<string>('1000');
  const [perpSymbol, setPerpSymbol] = useState<PerpSymbol>(
    selectedMarket?.correlatedPerp ?? 'BTCUSDT',
  );
  const [leverage, setLeverage] = useState<string>('5');
  const [txSignature, setTxSignature] = useState<string>('');
  const [verifiedReceipt, setVerifiedReceipt] = useState<VerifiedReceiptState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    if (selectedMarket) {
      setPerpSymbol(selectedMarket.correlatedPerp);
    }
  }, [selectedMarket]);

  async function computeAtomicQuote() {
    if (!selectedMarket) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/quote/atomic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          probYes: selectedMarket.probYes,
          liquidityL: selectedMarket.liquidityUsd,
          stakeUsd: Math.max(5, Number(stakeUsd) || 1000),
          side,
          perpSymbol,
          leverage: Math.min(20, Math.max(1, Number(leverage) || 5)),
          marketQuestion: selectedMarket.question,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg('Failed to compute atomic pm-AMM quote');
      } else {
        onQuoteUpdated(data as AtomicQuoteResponse);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Quote computation error');
    } finally {
      setBusy(false);
    }
  }

  async function verifySignature(sigOverride?: string) {
    const targetSig = (sigOverride ?? txSignature).trim();
    if (!targetSig) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/verify-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signature: targetSig }),
      });
      const data = (await res.json()) as VerifiedReceiptState;
      setVerifiedReceipt(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification request failed');
    } finally {
      setBusy(false);
    }
  }

  async function signAtomicDevnetTx() {
    const provider = (window as unknown as {
      solana?: {
        signAndSendTransaction: (tx: VersionedTransaction) => Promise<{ signature: string }>;
      };
    }).solana;
    if (!provider || !wallet || !latestQuote) {
      setErrorMsg('Connect Phantom/Solflare wallet and generate an Atomic Quote first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const conn = new Connection(SOLANA_DEVNET_RPC_URL, 'confirmed');
      const payer = new PublicKey(wallet.pubkey);
      const vault = new PublicKey(
        latestQuote.solanaCommitment.escrowVaultPubkey ??
          health?.escrowVaultPubkey ??
          wallet.pubkey,
      );
      const { blockhash } = await conn.getLatestBlockhash('confirmed');
      const ix1 = SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: vault,
        lamports: 100_000, // 0.0001 SOL Devnet commitment stake
      });
      const ix2 = new TransactionInstruction({
        keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
        programId: new PublicKey(MEMO_PROGRAM_ID),
        data: new TextEncoder().encode(latestQuote.solanaCommitment.programMemo) as unknown as Buffer,
      });
      const msg = new TransactionMessage({
        payerKey: payer,
        recentBlockhash: blockhash,
        instructions: [ix1, ix2],
      }).compileToV0Message();
      const vtx = new VersionedTransaction(msg);
      const { signature } = await provider.signAndSendTransaction(vtx);
      setTxSignature(signature);
      await conn.confirmTransaction(signature, 'confirmed');
      await verifySignature(signature);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Wallet signing cancelled');
    } finally {
      setBusy(false);
    }
  }

  const activePerp = perps.find((p) => p.symbol === perpSymbol);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="three-col">
        {/* Card 1: Binary Event Selection */}
        <section className="panel" aria-labelledby="hc-step-1">
          <div className="panel-kicker">
            <Coins size={13} aria-hidden="true" />
            <span>1 · BINARY PREDICTION LEG</span>
          </div>
          <h2 id="hc-step-1" className="panel-title">
            Paradigm pm-AMM Order
          </h2>
          <p className="panel-sub" style={{ marginBlockEnd: '12px' }}>
            Live market probabilities fetched from Polymarket Gamma API
          </p>

          <div className="field-stack">
            <div>
              <label className="field-label" htmlFor="hc-market-select">
                Active Prediction Market
              </label>
              <select
                id="hc-market-select"
                className="select-ctrl"
                value={selectedMarket?.id ?? ''}
                onChange={(e) => {
                  const found = markets.find((m) => m.id === e.target.value);
                  if (found) onSelectMarket(found);
                }}
              >
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {(m.probYes * 100).toFixed(1)}% · {m.question.slice(0, 56)}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-row-2">
              <div>
                <span className="field-label">Outcome Side</span>
                <div className="preset-row">
                  <button
                    type="button"
                    className={`btn btn-sm ${side === 'YES' ? 'btn-mint' : ''}`}
                    onClick={() => setSide('YES')}
                  >
                    YES ({selectedMarket ? `${(selectedMarket.probYes * 100).toFixed(1)}¢` : '—'})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${side === 'NO' ? 'btn-primary' : ''}`}
                    onClick={() => setSide('NO')}
                  >
                    NO ({selectedMarket ? `${(selectedMarket.probNo * 100).toFixed(1)}¢` : '—'})
                  </button>
                </div>
              </div>

              <div>
                <label className="field-label" htmlFor="hc-stake-usd">
                  Stake Size (USD)
                </label>
                <input
                  id="hc-stake-usd"
                  className="input-ctrl mono"
                  type="number"
                  min="5"
                  max="500000"
                  value={stakeUsd}
                  onChange={(e) => setStakeUsd(e.target.value)}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Correlated Perp Hedge */}
        <section className="panel" aria-labelledby="hc-step-2">
          <div className="panel-kicker">
            <Layers size={13} aria-hidden="true" />
            <span>2 · PERP DELTA-HEDGE LEG</span>
          </div>
          <h2 id="hc-step-2" className="panel-title">
            Perp Mark &amp; Delta Sizing
          </h2>
          <p className="panel-sub" style={{ marginBlockEnd: '12px' }}>
            Neutralizes correlated crypto spot shocks atomically
          </p>

          <div className="field-stack">
            <div className="field-row-2">
              <div>
                <label className="field-label" htmlFor="hc-perp-select">
                  Perp Pair
                </label>
                <select
                  id="hc-perp-select"
                  className="select-ctrl"
                  value={perpSymbol}
                  onChange={(e) => setPerpSymbol(e.target.value as PerpSymbol)}
                >
                  <option value="BTCUSDT">BTC-PERP</option>
                  <option value="SOLUSDT">SOL-PERP</option>
                  <option value="ETHUSDT">ETH-PERP</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="hc-leverage">
                  Hedge Leverage
                </label>
                <input
                  id="hc-leverage"
                  className="input-ctrl mono"
                  type="number"
                  min="1"
                  max="20"
                  value={leverage}
                  onChange={(e) => setLeverage(e.target.value)}
                />
              </div>
            </div>

            {activePerp ? (
              <div className="callout-box mono" style={{ fontSize: '0.76rem' }}>
                Mark ${activePerp.markPrice.toLocaleString()} · 8h funding {(activePerp.lastFundingRate8h * 100).toFixed(4)}%
              </div>
            ) : null}

            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !selectedMarket}
              onClick={() => void computeAtomicQuote()}
            >
              {busy ? 'Computing Delta Hedge…' : 'Compute Atomic pm-AMM + Perp Quote'}
            </button>
          </div>
        </section>

        {/* Card 3: Atomic Solana v0 Settlement & Verifier */}
        <section className="panel" aria-labelledby="hc-step-3">
          <div className="panel-kicker">
            <Send size={13} aria-hidden="true" />
            <span>3 · SOLANA DEVNET ATOMIC TX</span>
          </div>
          <h2 id="hc-step-3" className="panel-title">
            Execute or Verify VersionedTx (v0)
          </h2>
          <p className="panel-sub" style={{ marginBlockEnd: '12px' }}>
            Single-slot System Transfer + Memo commitment proof
          </p>

          <div className="field-stack">
            <div>
              <label className="field-label" htmlFor="hc-sig-input">
                Solana Devnet Signature
              </label>
              <input
                id="hc-sig-input"
                className="input-ctrl mono"
                type="text"
                value={txSignature}
                onChange={(e) => setTxSignature(e.target.value)}
                placeholder="Paste base58 Devnet tx signature…"
              />
            </div>

            <button
              type="button"
              className="btn"
              disabled={busy || !txSignature.trim()}
              onClick={() => void verifySignature()}
            >
              Verify Transaction on Devnet RPC
            </button>

            <button
              type="button"
              className="btn btn-mint"
              disabled={busy || !wallet || !latestQuote}
              onClick={() => void signAtomicDevnetTx()}
            >
              {wallet ? 'Sign Atomic v0 Tx (Phantom/Solflare)' : 'Connect Wallet to Sign Tx'}
            </button>
          </div>
        </section>
      </div>

      {errorMsg ? (
        <div className="callout-box callout-danger" role="alert">
          {errorMsg}
        </div>
      ) : null}

      {/* Structured Decision & Atomic Execution Receipt Card */}
      {latestQuote ? (
        <section className="panel" aria-labelledby="atomic-receipt-heading">
          <div className="panel-head">
            <div>
              <div className="panel-kicker">
                <CheckCircle2 size={13} aria-hidden="true" />
                <span>ATOMIC EXECUTION RECEIPT BLUEPRINT</span>
              </div>
              <h3 id="atomic-receipt-heading" className="panel-title">
                {latestQuote.quote.side} ${latestQuote.quote.stakeUsd} pm-AMM + {latestQuote.hedge.perpDirection}{' '}
                {latestQuote.hedge.hedgeSizeBase} {latestQuote.hedge.perpTicker}
              </h3>
            </div>
            <span className="pill pill-verified mono">
              Max Drawdown Cut: -{latestQuote.hedge.maxDrawdownReductionPct}%
            </span>
          </div>

          <div className="decision-grid">
            <div className="decision-cell">
              <div className="kpi-label">PM-AMM FILL &amp; LVR</div>
              <div className="kpi-val mono num">
                {latestQuote.quote.sharesMinted} sh @ ${latestQuote.quote.executionPrice}
              </div>
              <div className="kpi-sub mono">
                Impact: {latestQuote.quote.priceImpactBps} bps · Inv L*phi: {latestQuote.quote.lvrInvariant}
              </div>
            </div>

            <div className="decision-cell">
              <div className="kpi-label">PERP HEDGE NOTIONAL &amp; CARRY</div>
              <div className="kpi-val mono num">
                {latestQuote.hedge.perpDirection} ${latestQuote.hedge.hedgeNotionalUsd}
              </div>
              <div className="kpi-sub mono">
                Margin ${latestQuote.hedge.marginRequiredUsd} ({latestQuote.hedge.leverage}x) · Carry{' '}
                {latestQuote.hedge.annualizedFundingCarryPct}% APR
              </div>
            </div>

            <div className="decision-cell">
              <div className="kpi-label">SOLANA COMMITMENT SHA-256</div>
              <div className="kpi-val mono">
                {latestQuote.solanaCommitment.commitmentSha256.slice(0, 14)}…
              </div>
              <div className="kpi-sub mono">MemoSq4g…fcHr atomic digest</div>
            </div>
          </div>

          {verifiedReceipt ? (
            <div
              className={`callout-box ${verifiedReceipt.valid ? '' : 'callout-danger'}`}
              style={{ marginBlockStart: '12px' }}
            >
              <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginInlineEnd: '6px' }} aria-hidden="true" />
              {verifiedReceipt.valid ? (
                <span>
                  Verified finalized on Devnet slot{' '}
                  <strong className="mono">#{verifiedReceipt.slot}</strong> ·{' '}
                  <a
                    className="link-ext mono"
                    href={`https://explorer.solana.com/tx/${verifiedReceipt.signature}?cluster=devnet`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open on Solana Explorer <ExternalLink size={11} style={{ verticalAlign: 'middle' }} aria-hidden="true" />
                  </a>
                </span>
              ) : (
                <span>{verifiedReceipt.reason}</span>
              )}
            </div>
          ) : null}

          <details className="raw-disclosure">
            <summary>Inspect raw pm-AMM, Perp Hedge &amp; Solana Memo JSON</summary>
            <pre className="code-block">{JSON.stringify(latestQuote, null, 2)}</pre>
          </details>
        </section>
      ) : null}
    </div>
  );
}
