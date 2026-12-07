import type { PayoffCurvePoint, PerpHedgePlan } from '../../core/pmAmm';

interface PayoffCurveChartProps {
  points: PayoffCurvePoint[];
  hedge: PerpHedgePlan | null;
}

export function PayoffCurveChart({ points, hedge }: PayoffCurveChartProps) {
  const width = 760;
  const height = 240;
  const padL = 62;
  const padR = 24;
  const padT = 26;
  const padB = 34;

  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = points.flatMap((p) => [p.unhedgedPnlUsd, p.netAtomicPnlUsd]);
  const minVal = allVals.length ? Math.min(...allVals, -50) : -300;
  const maxVal = allVals.length ? Math.max(...allVals, 50) : 300;
  const span = Math.max(10, maxVal - minVal);

  const toX = (idx: number) =>
    points.length > 1 ? padL + (idx / (points.length - 1)) * plotW : padL + plotW / 2;
  const toY = (v: number) => padT + ((maxVal - v) / span) * plotH;

  const unhedgedPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.unhedgedPnlUsd).toFixed(1)}`)
    .join(' ');

  const hedgedPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.netAtomicPnlUsd).toFixed(1)}`)
    .join(' ');

  const zeroY = toY(0);

  return (
    <section className="panel" aria-labelledby="payoff-chart-heading">
      <div className="panel-head">
        <div>
          <div className="panel-kicker">ATOMIC DELTA-NEUTRALIZATION TELEMETRY</div>
          <h2 id="payoff-chart-heading" className="panel-title">
            Spot Shock Stress Curve (-20% to +20% {hedge ? hedge.perpTicker : 'PERP'})
          </h2>
          <p className="panel-sub">
            Compares Unhedged Binary pm-AMM Mark PnL vs Atomic Perp-Hedged Portfolio PnL in USD
          </p>
        </div>

        <div className="preset-row">
          <span className="pill pill-verified mono">Atomic Hedged (Mint)</span>
          <span className="pill pill-danger mono">Unhedged Binary (Coral)</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label="Spot shock payoff comparison chart"
        style={{
          display: 'block',
          backgroundColor: 'var(--surface-rail)',
          borderRadius: '6px',
          border: '1px solid var(--border-subtle)',
        }}
      >
        {/* Zero PnL reference line */}
        <line
          x1={padL}
          y1={zeroY}
          x2={width - padR}
          y2={zeroY}
          stroke="var(--border-strong)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <text x="12" y={zeroY + 4} fill="var(--text-muted)" fontSize="11" fontFamily="IBM Plex Mono, monospace">
          $0
        </text>
        <text x="12" y={padT + 8} fill="var(--text-muted)" fontSize="11" fontFamily="IBM Plex Mono, monospace">
          +${Math.round(maxVal)}
        </text>
        <text x="12" y={height - padB} fill="var(--text-muted)" fontSize="11" fontFamily="IBM Plex Mono, monospace">
          -${Math.round(Math.abs(minVal))}
        </text>

        {points.length > 1 ? (
          <>
            <path d={unhedgedPath} fill="none" stroke="var(--status-danger-fg)" strokeWidth="2.4" strokeDasharray="5 4" />
            <path d={hedgedPath} fill="none" stroke="var(--status-verified-fg)" strokeWidth="3" />
          </>
        ) : null}

        {points.map((pt, idx) => {
          const cx = toX(idx);
          const cy = toY(pt.netAtomicPnlUsd);
          return (
            <g key={pt.spotShockPct}>
              <circle cx={cx} cy={cy} r="3.5" fill="var(--status-verified-fg)" />
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                fill="var(--text-muted)"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
              >
                {pt.spotShockPct > 0 ? `+${pt.spotShockPct}%` : `${pt.spotShockPct}%`}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}
