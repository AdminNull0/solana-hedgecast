# HedgeCast — Atomic pm-AMM Prediction Market & Perp Delta-Hedge Engine (Solana)

**Live Terminal & API:** https://hedgecast.admin-null0.workers.dev  
**Devnet Authority Pubkey:** `CKzUKGxVuKStbF298Au4ZdZujNXdsWCXKVHqhWhpVcNH`  
**Devnet Escrow Vault:** `6vUkWBcoPsyMrmmrthsTyqyixuzsBHXr7oZxATTxtUUt`

HedgeCast bridges **Prediction Markets** and **Perpetual Futures** on Solana in one atomic execution model:
1. **Paradigm Gaussian pm-AMM (`src/core/pmAmm.ts`):** Normal CDF/PDF pricing engine with LVR-minimized invariant $L \cdot \phi(\Phi^{-1}(p))$.
2. **Correlated Perp Delta-Hedge:** Sizes `BTC-PERP`, `SOL-PERP`, and `ETH-PERP` offsetting hedges against live Binance Perp mark/funding telemetry and live Polymarket binary odds.
3. **Single-Slot Solana `VersionedTransaction (v0)` & Anchor Program (`programs/hedgecast/src/lib.rs`):** Combines escrow commitment + SHA-256 Memo proof in one atomic Solana transaction, paired with **Null AI Gateway** quantitative tail-risk pre-flight notes.

## Quickstart & Devnet Proofs

```bash
npm install
npm test
npm run build
# Fund Devnet authority at https://faucet.solana.com, then broadcast 2 real Devnet v0 txs:
npm run devnet:prove
```
