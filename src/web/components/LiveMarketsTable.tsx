import { ArrowUpRight } from 'lucide-react';
import type { LivePerpFeed, LivePredictionMarket } from '../../core/marketFeeds';

interface LiveMarketsTableProps {
  markets: LivePredictionMarket[];
  perps: LivePerpFeed[];
  selectedMarketId: string | null;
  onHedgeMarket: (market: LivePredictionMarket) => void;
}

export function LiveMarketsTable({
  markets,
  perps,
  selectedMarketId,
  onHedgeMarket,
}: LiveMarketsTableProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="panel" aria-labelledby="live-perps-heading">
        <div className="panel-head">
          <div>
            <div className="panel-kicker">LIVE PERPETUAL FUTURES TELEMETRY</div>
            <h2 id="live-perps-heading" className="panel-title">
              Correlated Perp Mark, Index &amp; Funding Feeds
            </h2>
          </div>
        </div>

        <div className="table-wrap">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Contract</th>
                <th className="num-col">Mark Price</th>
                <th className="num-col">Index Price</th>
                <th className="num-col">8h Funding Rate</th>
                <th className="num-col">Annualized Carry</th>
              </tr>
            </thead>
            <tbody>
              {perps.map((p) => (
                <tr key={p.symbol}>
                  <td className="mono">{p.ticker}</td>
                  <td className="mono num num-col">${p.markPrice.toLocaleString()}</td>
                  <td className="mono num num-col">${p.indexPrice.toLocaleString()}</td>
                  <td className="mono num num-col">{(p.lastFundingRate8h * 100).toFixed(4)}%</td>
                  <td className="mono num num-col" style={{ color: 'var(--status-verified-fg)' }}>
                    {p.annualizedFundingPct}% APR
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel" aria-labelledby="live-pm-heading">
        <div className="panel-head">
          <div>
            <div className="panel-kicker">POLYMARKET LIVE BINARY MARKETS</div>
            <h2 id="live-pm-heading" className="panel-title">
              Active Event Liquidity Ranked by 24h Volume
            </h2>
          </div>
        </div>

        <div className="table-wrap">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Prediction Question</th>
                <th className="num-col">YES / NO</th>
                <th className="num-col">24h Volume</th>
                <th className="num-col">Liquidity (L)</th>
                <th>Hedge Pair</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {markets.map((m) => (
                <tr key={m.id} className={m.id === selectedMarketId ? 'selected-row' : undefined}>
                  <td style={{ maxInlineSize: '420px' }}>{m.question}</td>
                  <td className="mono num num-col">
                    {(m.probYes * 100).toFixed(1)}% / {(m.probNo * 100).toFixed(1)}%
                  </td>
                  <td className="mono num num-col">${m.volume24hrUsd.toLocaleString()}</td>
                  <td className="mono num num-col">${m.liquidityUsd.toLocaleString()}</td>
                  <td>
                    <span className="pill mono">{m.correlatedPerp}</span>
                  </td>
                  <td>
                    <button type="button" className="btn btn-sm btn-mint" onClick={() => onHedgeMarket(m)}>
                      <span>Hedge</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
