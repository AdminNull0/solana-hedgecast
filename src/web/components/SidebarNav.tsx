import {
  Activity,
  BarChart3,
  ExternalLink,
  Layers,
  LayoutGrid,
  ShieldCheck,
} from 'lucide-react';
import type { HealthResponse, WorkspaceView } from '../types';

interface SidebarNavProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  health: HealthResponse | null;
  rpcLatencyMs: number | null;
}

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string; Icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'Overview', Icon: LayoutGrid },
  { id: 'desk', label: 'Atomic Hedge Desk', Icon: Layers },
  { id: 'markets', label: 'Live Markets & Perps', Icon: BarChart3 },
  { id: 'proofs', label: 'Devnet Proofs & Anchor', Icon: ShieldCheck },
];

export function SidebarNav({
  activeView,
  onSelectView,
  health,
  rpcLatencyMs,
}: SidebarNavProps) {
  return (
    <aside className="sidebar" aria-label="Workspace navigation">
      <div>
        <div className="sidebar-brand">
          <img className="brand-mark" src="/logo.svg" alt="HedgeCast mark" />
          <div>
            <p className="brand-name">HedgeCast</p>
            <p className="brand-net">SOLANA DEVNET</p>
          </div>
        </div>

        <div className="nav-section-label">WORKSPACE</div>
        <nav className="nav-list">
          {NAV_ITEMS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              aria-current={activeView === id ? 'page' : undefined}
              onClick={() => onSelectView(id)}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="sidebar-network" aria-label="Solana Devnet telemetry">
        <div className="net-title-row">
          <span>NETWORK</span>
          <span className="net-dot" aria-hidden="true" />
        </div>
        <div className="net-name">Solana Devnet</div>
        <div className="net-meta mono">
          {health ? `slot #${health.slot.toLocaleString()}` : 'connecting…'}
          {rpcLatencyMs !== null ? ` · ${rpcLatencyMs}ms` : ''}
        </div>
        <div className="net-meta mono" style={{ marginBlockStart: '2px' }}>
          <Activity size={11} style={{ verticalAlign: 'middle', marginInlineEnd: '4px' }} aria-hidden="true" />
          perps: {health ? `${health.perpsCount} live feeds` : 'syncing'}
        </div>
        {health?.escrowVaultPubkey ? (
          <a
            className="net-link"
            href={`https://explorer.solana.com/address/${health.escrowVaultPubkey}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
          >
            <span>Devnet Vault</span>
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        ) : null}
      </div>
    </aside>
  );
}
