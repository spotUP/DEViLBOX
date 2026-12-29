/**
 * FxTargetList - the choice of an effect chain: a search box, the five kinds
 * (Master, Channels, Groups, Sends, Instruments) and every chain of the song
 * with the number of effects it holds. Used by the effects editor for
 * "Applies to" and for "Copy to". It chooses a chain and adds no effect: the
 * heading and the no-match text say so (owner 2026-12-29 searched it for "delay").
 */
import React, { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { getEffectsByGroup } from '@constants/unifiedEffects';
import {
  FX_KIND_TITLE, fxTargetKey, fxTargetLabel,
  type FxChainTarget, type FxTargetEntry, type FxTargetKind, type FxTargetSection,
} from './fxChainTarget';

export interface FxTargetListProps {
  sections: readonly FxTargetSection[];
  /** The chain the editor shows now: marked in the list, or left out with `hideCurrent`. */
  current: FxChainTarget;
  /** Chains edited last, newest first; listed on top while nothing is searched. */
  recent?: readonly FxChainTarget[];
  onPick: (target: FxChainTarget) => void;
  onClose: () => void;
  /** Said above the list, e.g. "Copy Reverb to"; without it the list says that it chooses where the effects go. */
  heading?: string;
  /** Leave the current chain out (a copy needs another chain). */
  hideCurrent?: boolean;
  /** Finger sized rows (44 px) and no keyboard popping up on open. */
  touch?: boolean;
}

const KINDS: readonly FxTargetKind[] = ['master', 'channel', 'group', 'send', 'instrument'];

const NOTHING_THERE: Partial<Record<FxTargetKind, string>> = {
  channel: 'This song has no channels.',
  group: 'No groups yet. Add Group in the mixer makes one.',
  instrument: 'This song has no instruments.',
};

export const FxTargetList: React.FC<FxTargetListProps> = ({
  sections, current, recent = [], onPick, onClose, heading, hideCurrent = false, touch = false,
}) => {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<FxTargetKind | 'all'>('all');
  const currentKey = fxTargetKey(current);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sections
      .filter((s) => kind === 'all' || s.kind === kind)
      .map((s) => ({
        ...s,
        entries: s.entries.filter((e) =>
          !(hideCurrent && e.key === currentKey) && (!q || fxTargetLabel(e).toLowerCase().includes(q))),
      }));
  }, [sections, kind, query, hideCurrent, currentKey]);

  const recentEntries = useMemo(() => {
    if (query.trim() || kind !== 'all') return [];
    const byKey = new Map(sections.flatMap((s) => s.entries).map((e) => [e.key, e]));
    return recent.map((t) => byKey.get(fxTargetKey(t))).filter((e): e is FxTargetEntry => !!e && e.key !== currentKey);
  }, [recent, sections, query, kind, currentKey]);

  const firstMatch = shown.flatMap((s) => s.entries)[0];
  /** Effect names the search text matches while no chain does: the owner looked for an effect here. */
  const effectNames = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || firstMatch) return [];
    return [...new Set(Object.values(getEffectsByGroup()).flat().map((e) => e.label))].filter((l) => l.toLowerCase().includes(q));
  }, [query, firstMatch]);
  const rowHeight = touch ? 'min-h-[44px]' : 'min-h-[28px]';

  const row = (e: FxTargetEntry, idPrefix: string) => {
    const isCurrent = e.key === currentKey;
    return (
      <button
        key={`${idPrefix}${e.key}`}
        type="button"
        role="option"
        aria-selected={isCurrent}
        onClick={() => onPick(e.target)}
        title={fxTargetLabel(e)}
        className={`w-full ${rowHeight} px-3 flex items-center gap-2 text-left text-[11px] font-normal transition-colors focus:outline-none focus-visible:bg-dark-bgHover ${
          isCurrent ? 'bg-accent-primary/10 text-text-primary' : e.count > 0 ? 'text-text-primary hover:bg-dark-bgHover' : 'text-text-secondary hover:bg-dark-bgHover'
        }`}
      >
        {e.tag && <span className="w-6 shrink-0 font-mono text-text-muted">{e.tag}</span>}
        <span className="flex-1 min-w-0 truncate">{e.name || (e.target.kind === 'channel' ? `Channel ${e.tag}` : '')}</span>
        {e.count > 0 && (
          <span data-ui="badge" className="shrink-0 min-w-[18px] px-1 rounded text-center text-[9px] font-mono bg-accent-primary/20 text-accent-primary" title={`${e.count} ${e.count === 1 ? 'effect' : 'effects'}`}>
            {e.count}
          </span>
        )}
        {isCurrent && <Check size={12} className="shrink-0 text-accent-primary" aria-label="Shown now" />}
      </button>
    );
  };

  return (
    <div className="flex flex-col min-h-0 h-full" data-testid="fx-target-list">
      <div className="shrink-0 p-2 space-y-2 border-b border-dark-border bg-dark-bgSecondary">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-text-primary truncate">{heading ?? 'Choose where the effects go'}</span>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close the list" className={touch ? 'min-w-[44px] min-h-[44px]' : ''}>
            <X size={14} />
          </Button>
        </div>
        <div className="relative">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
          <input
            type="text"
            autoFocus={!touch}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && firstMatch) { e.preventDefault(); onPick(firstMatch.target); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (query) setQuery(''); else onClose(); }
            }}
            placeholder="Search channels, groups, sends, instruments"
            aria-label="Search effect chains"
            className={`w-full pl-7 pr-2 ${touch ? 'h-11' : 'h-7'} bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-primary`}
          />
        </div>
        <div className={touch ? 'grid grid-cols-3 gap-1' : 'flex flex-wrap gap-1'} role="tablist" aria-label="Kind of chain">
          {(['all', ...KINDS] as const).map((k) => {
            const on = kind === k;
            const total = k === 'all' ? null : sections.find((s) => s.kind === k)?.entries.filter((e) => e.count > 0).length ?? 0;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setKind(k)}
                title={k === 'all' ? 'Every chain' : `${FX_KIND_TITLE[k]}: ${total} with effects`}
                className={`${touch ? 'min-h-[44px] px-3' : 'h-6 px-2'} rounded border text-[11px] font-normal transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary ${
                  on ? 'bg-accent-primary/10 border-accent-primary/50 text-accent-primary' : 'border-dark-borderLight text-text-secondary hover:text-text-primary hover:bg-dark-bgHover'
                }`}
              >
                {k === 'all' ? 'All' : FX_KIND_TITLE[k]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-modern py-1" role="listbox" aria-label={heading ?? 'Applies to'}>
        {recentEntries.length > 0 && (
          <div className="mb-1">
            <div className="px-3 py-1 text-[10px] text-text-muted">Last used</div>
            {recentEntries.map((e) => row(e, 'recent-'))}
          </div>
        )}
        {shown.map((s) => {
          if (s.entries.length === 0) {
            // A kind picked by hand says why it is empty; the full list leaves empty kinds out.
            if (kind !== s.kind || query.trim()) return null;
            return <p key={s.kind} className="px-3 py-3 text-[11px] text-text-muted">{NOTHING_THERE[s.kind] ?? 'Nothing here.'}</p>;
          }
          return (
            <div key={s.kind} className="mb-1">
              {s.kind !== 'master' && (
                <div className="px-3 py-1 text-[10px] text-text-muted flex items-center justify-between">
                  <span>{s.title}</span>
                  <span className="font-mono">{s.entries.length}</span>
                </div>
              )}
              {s.entries.map((e) => row(e, ''))}
            </div>
          );
        })}
        {query.trim() && !firstMatch && (
          <p className="px-3 py-3 text-[11px] text-text-muted" data-testid="fx-target-no-match">
            No channel, group, send or instrument is called "{query.trim()}". This list chooses where the effects go.{' '}
            {effectNames.length > 0
              ? `${effectNames.slice(0, 3).join(', ')}${effectNames.length > 3 ? ` and ${effectNames.length - 3} more` : ''} ${effectNames.length === 1 ? 'is an effect' : 'are effects'}: add ${effectNames.length === 1 ? 'it' : 'them'} in the effect browser.`
              : 'Effects are added in the effect browser.'}
          </p>
        )}
      </div>
    </div>
  );
};
