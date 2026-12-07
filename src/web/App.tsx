import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Cpu, Layers, Shield, Sparkles } from 'lucide-react';
import type { LivePredictionMarket } from '../core/marketFeeds';
import { SidebarNav } from './components/SidebarNav';
import { TopUtilityBar } from './components/TopUtilityBar';
import { CommandPalette } from './components/CommandPalette';
import { PayoffCurveChart } from './components/PayoffCurveChart';
import { AtomicHedgeDesk } from './components/AtomicHedgeDesk';
import { LiveMarketsTable } from './components/LiveMarketsTable';
import { DevnetProofsView } from './components/DevnetProofsView';
import type {
  AtomicQuoteResponse,
  ConnectedSolanaWallet,
  DevnetProofBundle,
  HealthResponse,
  MarketsResponse,
  WorkspaceView,
} from './types';

interface AiRiskResponse {
  model: string;
  perpTicker: string;
  hedgeDirection: string;
  hedgeNotionalUsd: number;
  advisory: string;
}

export function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [marketsData, setMarketsData] = useState<MarketsResponse | null>(null);
  const [selectedMarket, setSelectedMarket] = useState<LivePredictionMarket | null>(null);
  const [latestQuote, setLatestQuote] = useState<AtomicQuoteResponse | null>(null);
  const [proofs, setProofs] = useState<DevnetProofBundle | null>(null);

  const [rpcLatencyMs, setRpcLatencyMs] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [aiBrief, setAiBrief] = useState<AiRiskResponse | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [wallet, setWallet] = useState<ConnectedSolanaWallet | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  const bootstrap = useCallback(async () => {
    setRefreshing(true);
    const t0 = performance.now();
    const [hRes, mRes, pRes] = await Promise.allSettled([
      fetch('/api/health').then((r) => r.json()),
      fetch('/api/markets').then((r) => r.json()),
      fetch('/api/proofs').then((r) => r.json()),
    ]);
    setRpcLatencyMs(Math.round(performance.now() - t0));

    if (hRes.status === 'fulfilled') setHealth(hRes.value as HealthResponse);
    if (pRes.status === 'fulfilled') setProofs(pRes.value as DevnetProofBundle);
    if (mRes.status === 'fulfilled') {
      const mJson = mRes.value as MarketsResponse;
      setMarketsData(mJson);
      const firstM = mJson.markets[0];
      if (firstM) {
        setSelectedMarket((prev) => prev ?? firstM);
        const qRes = await fetch('/api/quote/atomic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            probYes: firstM.probYes,
            liquidityL: firstM.liquidityUsd,
            stakeUsd: 1000,
            side: 'YES',
            perpSymbol: firstM.correlatedPerp,
            leverage: 5,
            marketQuestion: firstM.question,
          }),
        });
        if (qRes.ok) {
          setLatestQuote((await qRes.json()) as AtomicQuoteResponse);
        }
      }
    }
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((p) => !p);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function runAiBrief() {
    if (!selectedMarket) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/risk-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          marketQuestion: selectedMarket.question,
          probYes: selectedMarket.probYes,
          side: 'YES',
          stakeUsd: 1000,
          perpSymbol: selectedMarket.correlatedPerp,
          correlationBeta: 0.78,
          leverage: 5,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError((data as { message?: string }).message ?? `HTTP ${res.status}`);
      } else {
        setAiBrief(data as AiRiskResponse);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI brief failed');
    } finally {
      setAiBusy(false);
    }
  }

  async function connectSolanaWallet() {
    setWalletError(null);
    const provider = (window as unknown as {
      solana?: { connect: () => Promise<{ publicKey: { toString: () => string } }> };
    }).solana;
    if (!provider) {
      setWalletError('Install Phantom / Solflare to connect');
      return;
    }
    try {
      const resp = await provider.connect();
      const pubkey = resp.publicKey.toString();
      const rpcRes = await fetch('https://api.devnet.solana.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [pubkey] }),
      }).then((r) => r.json() as Promise<{ result?: { value?: number } }>);
      const solBal = ((rpcRes.result?.value ?? 0) / 1e9).toFixed(3);
      setWallet({ pubkey, solBalance: solBal });
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet connection declined');
    }
  }

  const btcPerp = marketsData?.perps.find((p) => p.symbol === 'BTCUSDT');

  return (
    <div className="app-shell">
      <SidebarNav
        activeView={activeView}
        onSelectView={setActiveView}
        health={health}
        rpcLatencyMs={rpcLatencyMs}
      />

      <div className="main-col">
        <TopUtilityBar
          activeView={activeView}
          wallet={wallet}
          walletError={walletError}
          refreshing={refreshing}
          onOpenCommandPalette={() => setCmdOpen(true)}
          onRefresh={() => void bootstrap()}
          onConnectWallet={() => void connectSolanaWallet()}
        />

        <main className="workspace-body">
          {activeView === 'overview' ? (
            <>
              <div className="hero-headline-row">
                <h1 className="hero-title">
                  Atomic Paradigm pm-AMM prediction markets &amp; perpetual delta-hedging on Solana
                </h1>
                <span className={`pill ${health?.status === 'ok' ? 'pill-verified' : 'pill-warn'}`}>
                  {health?.status === 'ok' ? 'DEVNET LIVE · 1-SLOT ATOMIC' : 'SYNCING SOLANA'}
                </span>
              </div>

              <section className="kpi-unified" aria-label="Live quantitative KPIs">
                <div className="kpi-cell">
                  <div className="kpi-label">BTC-PERP LIVE MARK</div>
                  <div className="kpi-val kpi-val-mint mono num">
                    {btcPerp ? `$${btcPerp.markPrice.toLocaleString()}` : '—'}
                  </div>
                  <div className="kpi-sub">
                    {btcPerp ? `Funding ${btcPerp.annualizedFundingPct}% APR` : 'Live perp telemetry'}
                  </div>
                </div>

                <div className="kpi-cell">
                  <div className="kpi-label">DELTA DRAWDOWN CUT</div>
                  <div className="kpi-val kpi-val-accent mono num">
                    {latestQuote ? `-${latestQuote.hedge.maxDrawdownReductionPct}%` : '—'}
                  </div>
                  <div className="kpi-sub">Across ±20% correlated spot shock</div>
                </div>

                <div className="kpi-cell">
                  <div className="kpi-label">ACTIVE POLYMARKET FEEDS</div>
                  <div className="kpi-val mono num">
                    {marketsData ? marketsData.markets.length : '—'}
                  </div>
                  <div className="kpi-sub">Gaussian LVR pm-AMM reserve model</div>
                </div>

                <div className="kpi-cell">
                  <div className="kpi-label">SOLANA DEVNET SLOT</div>
                  <div className="kpi-val mono num">
                    {health ? `#${health.slot.toLocaleString()}` : '—'}
                  </div>
                  <div className="kpi-sub">Single-slot v0 transfer + Memo proof</div>
                </div>
              </section>

              <div className="two-col">
                <section className="panel" aria-labelledby="ai-risk-heading">
                  <div className="panel-head">
                    <div>
                      <div className="panel-kicker">
                        <Sparkles size={13} aria-hidden="true" />
                        <span>NULL AI GATEWAY · QUANT PRE-FLIGHT</span>
                      </div>
                      <h2 id="ai-risk-heading" className="panel-title">
                        Tail-Risk &amp; Funding Carry Screen
                      </h2>
                      <p className="panel-sub">
                        Evaluates pm-AMM impact, perp beta, and 8h funding carry prior to Solana v0 signing.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={aiBusy || !selectedMarket}
                      onClick={() => void runAiBrief()}
                    >
                      {aiBusy ? 'Analyzing…' : 'Run AI Screen'}
                    </button>
                  </div>

                  {aiError ? (
                    <div className="callout-box callout-danger" role="alert">
                      {aiError}
                    </div>
                  ) : aiBrief ? (
                    <div className="callout-box">
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBlockEnd: '6px' }}>
                        <strong className="mono">
                          {aiBrief.hedgeDirection} ${aiBrief.hedgeNotionalUsd} {aiBrief.perpTicker}
                        </strong>
                        <span className="pill mono">{aiBrief.model}</span>
                      </div>
                      <div>{aiBrief.advisory}</div>
                    </div>
                  ) : (
                    <div className="callout-box">
                      Click <strong>Run AI Screen</strong> for a live Null AI Gateway quant evaluation of the
                      active binary prediction + perp delta hedge.
                    </div>
                  )}
                </section>

                <section className="panel" aria-labelledby="solana-coords-heading">
                  <div className="panel-head">
                    <div>
                      <div className="panel-kicker">
                        <Cpu size={13} aria-hidden="true" />
                        <span>SOLANA ATOMIC COORDINATES</span>
                      </div>
                      <h2 id="solana-coords-heading" className="panel-title">
                        Live Execution &amp; Proof Architecture
                      </h2>
                    </div>
                    <button type="button" className="btn btn-sm btn-mint" onClick={() => setActiveView('desk')}>
                      <span>Open Desk</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="kv-list">
                    <div className="kv-row">
                      <span className="kv-key">AMM Invariant</span>
                      <span className="kv-val mono">L · phi(Phi^-1(p)) Gaussian pm-AMM</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Atomic Execution</span>
                      <span className="kv-val mono">VersionedTransaction v0 (Escrow + Memo)</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Devnet Escrow Vault</span>
                      <span className="kv-val mono">{health?.escrowVaultPubkey ?? 'Resolving…'}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Finalized Proofs</span>
                      <span className="kv-val mono">{proofs?.proofs.length ?? 0} verified on Devnet</span>
                    </div>
                  </div>
                </section>
              </div>

              <section className="pipeline-strip" aria-label="Three-stage atomic hedge pipeline">
                <div className="pipe-node pipe-node-active">
                  <div className="panel-kicker">
                    <Layers size={13} aria-hidden="true" />
                    <span>1 · GAUSSIAN PM-AMM</span>
                  </div>
                  <div className="mono" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    {latestQuote ? `${latestQuote.quote.sharesMinted} YES @ $${latestQuote.quote.executionPrice}` : 'Quoting…'}
                  </div>
                  <div className="kpi-sub">Minimizes LP LVR across event odds</div>
                </div>
                <div className="pipe-arrow" aria-hidden="true">
                  <ArrowRight size={18} />
                </div>
                <div className="pipe-node">
                  <div className="panel-kicker">
                    <Shield size={13} aria-hidden="true" />
                    <span>2 · BINARY DELTA SIZER</span>
                  </div>
                  <div className="mono" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    {latestQuote ? `${latestQuote.hedge.perpDirection} $${latestQuote.hedge.hedgeNotionalUsd} ${latestQuote.hedge.perpTicker}` : 'Sizing…'}
                  </div>
                  <div className="kpi-sub">Matched to live Perp mark &amp; funding</div>
                </div>
                <div className="pipe-arrow" aria-hidden="true">
                  <ArrowRight size={18} />
                </div>
                <div className="pipe-node">
                  <div className="panel-kicker">
                    <Cpu size={13} aria-hidden="true" />
                    <span>3 · 1-SLOT SOLANA V0 TX</span>
                  </div>
                  <div className="mono" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    Atomic Stake + Memo Digest
                  </div>
                  <div className="kpi-sub">Zero leg execution gap on Devnet</div>
                </div>
              </section>

              <PayoffCurveChart
                points={latestQuote?.payoffCurve ?? []}
                hedge={latestQuote?.hedge ?? null}
              />
            </>
          ) : null}

          {activeView === 'desk' ? (
            <AtomicHedgeDesk
              markets={marketsData?.markets ?? []}
              perps={marketsData?.perps ?? []}
              selectedMarket={selectedMarket}
              onSelectMarket={setSelectedMarket}
              wallet={wallet}
              health={health}
              latestQuote={latestQuote}
              onQuoteUpdated={setLatestQuote}
            />
          ) : null}

          {activeView === 'markets' ? (
            <LiveMarketsTable
              markets={marketsData?.markets ?? []}
              perps={marketsData?.perps ?? []}
              selectedMarketId={selectedMarket?.id ?? null}
              onHedgeMarket={(m) => {
                setSelectedMarket(m);
                setActiveView('desk');
              }}
            />
          ) : null}

          {activeView === 'proofs' ? <DevnetProofsView proofsBundle={proofs} /> : null}
        </main>
      </div>

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        markets={marketsData?.markets ?? []}
        onSelectView={setActiveView}
        onSelectMarket={setSelectedMarket}
        onRunAiBrief={() => {
          setActiveView('overview');
          void runAiBrief();
        }}
      />
    </div>
  );
}
