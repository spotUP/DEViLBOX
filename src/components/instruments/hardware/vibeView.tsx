/**
 * vibeView.tsx - the four views of the open-firmware synths, as the VIBE FM web player's "View" select has them
 * (js/host.js #tb-view: editor, full, rack, display; thoughts/spot/openfw-ui-modes.md). One choice for every
 * open-firmware synth, as in the player: it keeps Editor / Full / Rack in localStorage and never the Display view.
 */
import React, { useSyncExternalStore } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import type { SynthType } from '@typedefs/instrument';

/** the synths with the player's views: Editor is their knob panel, Full / Rack / Display the hardware panel (one list) */
// eslint-disable-next-line react-refresh/only-export-components
export const VIBE_VIEW_SYNTHS: ReadonlySet<SynthType> = new Set<SynthType>([
  'Fm1Amb', 'Fm1Dub', 'KWasub', 'Chordism', 'Monk', 'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'VibeHost', 'Tulle', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303',
]);
/** Eurorack modules: their own faceplate, not the FM-1 device panel, so only Editor and Faceplate (shown as 'full') */
// eslint-disable-next-line react-refresh/only-export-components
export const MODULE_VIEW_SYNTHS: ReadonlySet<SynthType> = new Set<SynthType>(['Plaits', 'Elements', 'Rings', 'Braids', 'Lace', 'VibeHost']);
const MODULE_VIEWS: Array<{ value: VibeView; label: string }> = [
  { value: 'editor', label: 'Editor' }, { value: 'full', label: 'Faceplate' },
];
// eslint-disable-next-line react-refresh/only-export-components
export const hasVibeView = (synthType: SynthType): boolean => VIBE_VIEW_SYNTHS.has(synthType);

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
export const VibeViewSelect: React.FC<{ synthType?: SynthType }> = ({ synthType }) => {
  const viewNow = useVibeView();
  const isModule = synthType !== undefined && MODULE_VIEW_SYNTHS.has(synthType);
  const view = isModule && viewNow !== 'editor' ? 'full' : viewNow;
  return (
    <label className="flex items-center gap-1 text-[10px] font-mono text-text-muted">
      View
      <CustomSelect
        value={view} onChange={v => setVibeView(v as VibeView)} options={isModule ? MODULE_VIEWS : VIBE_VIEWS} title="Panel view"
        className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs"
      />
    </label>
  );
};
