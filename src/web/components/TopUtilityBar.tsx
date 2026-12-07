import { Command, RefreshCw, Wallet } from 'lucide-react';
import type { ConnectedSolanaWallet, WorkspaceView } from '../types';

interface TopUtilityBarProps {
  activeView: WorkspaceView;
  wallet: ConnectedSolanaWallet | null;
  walletError: string | null;
  refreshing: boolean;
  onOpenCommandPalette: () => void;
  onRefresh: () => void;
  onConnectWallet: () => void;
}

const VIEW_TITLES: Record<WorkspaceView, string> = {
  overview: 'Overview',
  desk: 'Atomic Hedge Desk',
  markets: 'Live Markets & Perps',
  proofs: 'Devnet Proofs & Anchor',
};

export function TopUtilityBar({
  activeView,
  wallet,
  walletError,
  refreshing,
  onOpenCommandPalette,
  onRefresh,
  onConnectWallet,
}: TopUtilityBarProps) {
  return (
    <header className="topbar">
      <div className="breadcrumb">
        <span className="breadcrumb-root">HedgeCast</span>
        <span className="breadcrumb-sep">/</span>
        <span className="breadcrumb-active">{VIEW_TITLES[activeView]}</span>
      </div>

      <div className="topbar-actions">
        {walletError ? (
          <span className="pill pill-warn" role="status">
            {walletError}
          </span>
        ) : null}

        <button
          type="button"
          className="btn mono"
          aria-label="Open command palette (Ctrl+K)"
          onClick={onOpenCommandPalette}
        >
          <Command size={14} aria-hidden="true" />
          <span>K</span>
        </button>

        <button
          type="button"
          className="btn"
          aria-label="Refresh live Solana and Perp feeds"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw size={15} aria-hidden="true" />
        </button>

        <button type="button" className="btn btn-primary" onClick={onConnectWallet}>
          <Wallet size={15} aria-hidden="true" />
          <span>
            {wallet
              ? `${wallet.pubkey.slice(0, 5)}…${wallet.pubkey.slice(-4)} (${wallet.solBalance} SOL)`
              : 'Connect Solana Wallet'}
          </span>
        </button>
      </div>
    </header>
  );
}
