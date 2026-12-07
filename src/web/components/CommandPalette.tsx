import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { LivePredictionMarket } from '../../core/marketFeeds';
import type { WorkspaceView } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  markets: LivePredictionMarket[];
  onSelectView: (view: WorkspaceView) => void;
  onSelectMarket: (market: LivePredictionMarket) => void;
  onRunAiBrief: () => void;
}

export function CommandPalette({
  open,
  onClose,
  markets,
  onSelectView,
  onSelectMarket,
  onRunAiBrief,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const items = [
    { id: 'v-over', label: 'Go to Overview', hint: 'Workspace', run: () => onSelectView('overview') },
    { id: 'v-desk', label: 'Go to Atomic Hedge Desk', hint: 'pm-AMM + Perp', run: () => onSelectView('desk') },
    { id: 'v-mkt', label: 'Go to Live Markets & Perps', hint: 'Order Matrix', run: () => onSelectView('markets') },
    { id: 'v-prf', label: 'Go to Devnet Proofs & Anchor', hint: 'On-Chain', run: () => onSelectView('proofs') },
    { id: 'a-ai', label: 'Run Null AI Tail-Risk Screen', hint: 'Null AI Gateway', run: onRunAiBrief },
    ...markets.slice(0, 6).map((m) => ({
      id: `m-${m.id}`,
      label: `Hedge "${m.question.slice(0, 48)}…"`,
      hint: `${(m.probYes * 100).toFixed(1)}% · ${m.correlatedPerp}`,
      run: () => {
        onSelectMarket(m);
        onSelectView('desk');
      },
    })),
  ];

  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter((i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q))
    : items;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmdk-dialog" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="cmdk-head">
          <Search size={16} aria-hidden="true" />
          <input
            className="cmdk-input"
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to workspace view, binary market, or Null AI screen…"
          />
          <button type="button" className="btn btn-sm" aria-label="Close command palette" onClick={onClose}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="cmdk-list">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              className="cmdk-item"
              onClick={() => {
                item.run();
                onClose();
              }}
            >
              <span>{item.label}</span>
              <span className="pill mono">{item.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
