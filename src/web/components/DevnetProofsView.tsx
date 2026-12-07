import { ExternalLink, ShieldCheck } from 'lucide-react';
import type { DevnetProofBundle } from '../types';

interface DevnetProofsViewProps {
  proofsBundle: DevnetProofBundle | null;
}

const ANCHOR_SPEC_SNIPPET = `#[program]
pub mod hedgecast {
    pub fn atomic_trade_and_hedge(
        ctx: Context<AtomicTradeAndHedge>,
        buy_yes: bool,
        stake_micro_usd: u64,
        perp_delta_notional_micro_usd: i64,
        commitment_digest: [u8; 32],
    ) -> Result<()> {
        // 1. Update Gaussian pm-AMM reserve probabilities atomically
        // 2. Record correlated perp delta-hedge commitment in same Solana slot
        // 3. Emit AtomicHedgeExecuted telemetry event
    }
}`;

export function DevnetProofsView({ proofsBundle }: DevnetProofsViewProps) {
  return (
    <div className="two-col">
      <section className="panel" aria-labelledby="devnet-proofs-heading">
        <div className="panel-head">
          <div>
            <div className="panel-kicker">
              <ShieldCheck size={13} aria-hidden="true" />
              <span>SOLANA DEVNET FINALIZED TX PROOFS</span>
            </div>
            <h2 id="devnet-proofs-heading" className="panel-title">
              Atomic Multi-Instruction v0 Settlements
            </h2>
            <p className="panel-sub mono">
              Authority: {proofsBundle?.authorityPubkey ?? 'pending'}
            </p>
          </div>
          <span className="pill pill-verified mono">{proofsBundle?.status ?? 'loading'}</span>
        </div>

        {proofsBundle && proofsBundle.proofs.length > 0 ? (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Trade &amp; Hedge</th>
                  <th>Slot</th>
                  <th>Explorer Proof</th>
                </tr>
              </thead>
              <tbody>
                {proofsBundle.proofs.map((p) => (
                  <tr key={p.signature}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.label}</div>
                      <div className="kpi-sub mono">{p.hedgeSummary}</div>
                    </td>
                    <td className="mono num">#{p.slot.toLocaleString()}</td>
                    <td className="mono">
                      <a
                        className="link-ext"
                        href={`https://explorer.solana.com/tx/${p.signature}?cluster=devnet`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {p.signature.slice(0, 8)}…{p.signature.slice(-6)}{' '}
                        <ExternalLink size={11} style={{ verticalAlign: 'middle' }} aria-hidden="true" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="callout-box callout-warn">
            <strong>No fabricated Solana signatures.</strong> Run{' '}
            <span className="mono">npm run devnet:prove</span> with Devnet SOL in the vault keypair to broadcast and
            verify real Solana Devnet <span className="mono">VersionedTransaction</span> proofs.
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="anchor-spec-heading">
        <div className="panel-head">
          <div>
            <div className="panel-kicker">ANCHOR PROGRAM SPECIFICATION</div>
            <h2 id="anchor-spec-heading" className="panel-title">
              programs/hedgecast/src/lib.rs
            </h2>
            <p className="panel-sub">Single-slot pm-AMM + Perp Delta-Hedge instruction layout</p>
          </div>
        </div>
        <pre className="code-block">{ANCHOR_SPEC_SNIPPET}</pre>
      </section>
    </div>
  );
}
