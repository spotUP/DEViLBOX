/**
 * vibeView.tsx - the four views of the open-firmware synths, as the VIBE FM web player's "View" select has them
 * (js/host.js #tb-view: editor, full, rack, display; thoughts/spot/openfw-ui-modes.md). One choice for every
 * open-firmware synth, as in the player: it keeps Editor / Full / Rack in localStorage and never the Display view.
 */
import React, { useSyncExternalStore } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';

export type VibeView = 'editor' | 'full' | 'rack' | 'display';
/** the player's order and labels */
// eslint-disable-next-line react-refresh/only-export-components
export const VIBE_VIEWS: Array<{ value: VibeView; label: string }> = [
  { value: 'editor', label: 'Editor' }, { value: 'full', label: 'Full' },
  { value: 'rack', label: 'Rack' }, { value: 'display', label: 'Display' },
];

const KEY = 'devilbox.vibe.view';
type Base = Exclude<VibeView, 'display'>;
const readBase = (): Base => {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'full' || v === 'rack') return v;
  } catch { /* storage off */ }
  return 'editor';   // the synths open on their knob panel
};
let base: Base = readBase();
let big = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const current = (): VibeView => (big ? 'display' : base);

// eslint-disable-next-line react-refresh/only-export-components
export const getVibeView = current;
/** Display lies over the view it was opened from: leaving it (setVibeView(lastVibeBaseView())) goes back there */
// eslint-disable-next-line react-refresh/only-export-components
export const lastVibeBaseView = (): Base => base;
// eslint-disable-next-line react-refresh/only-export-components
export const setVibeView = (v: VibeView): void => {
  big = v === 'display';
  if (v !== 'display') {
    base = v;
    try { localStorage.setItem(KEY, v); } catch { /* storage off */ }
  }
  listeners.forEach(fn => fn());
};
// eslint-disable-next-line react-refresh/only-export-components
export const useVibeView = (): VibeView => useSyncExternalStore(subscribe, current, current);

/** the editor header's view select: the one place the view is chosen */
export const VibeViewSelect: React.FC = () => {
  const view = useVibeView();
  return (
    <label className="flex items-center gap-1 text-[10px] font-mono text-text-muted">
      View
      <CustomSelect
        value={view} onChange={v => setVibeView(v as VibeView)} options={VIBE_VIEWS} title="Panel view"
        className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs"
      />
    </label>
  );
};
