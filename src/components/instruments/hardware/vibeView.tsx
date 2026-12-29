/**
 * vibeView.tsx - the four views of the open-firmware synths, as the VIBE FM web player's "View" select has them
 * (js/host.js #tb-view: editor, full, rack, display; thoughts/spot/openfw-ui-modes.md). One choice for every
 * open-firmware synth, as in the player: it keeps Editor / Full / Rack in localStorage and never the Display view.
 */
import React, { useSyncExternalStore } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import { LEMUS_PANEL_TYPES } from '@engine/lemus/lemusMachines';
import type { SynthType } from '@typedefs/instrument';

/** the synths with the player's views: Editor is their knob panel, Full / Rack / Display the hardware panel (one list) */
// eslint-disable-next-line react-refresh/only-export-components
export const VIBE_VIEW_SYNTHS: ReadonlySet<SynthType> = new Set<SynthType>([
  'Fm1Amb', 'Fm1Dub', 'KWasub', 'Chordism', 'Monk', 'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'VibeHost', 'Tulle', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303', 'LemusMs20', ...LEMUS_PANEL_TYPES,
  ...SynthRegistry.packages().filter((p) => p.loadPanel).map((p) => p.id),
]);
/** Eurorack modules: their own faceplate, not the FM-1 device panel, so only Editor and Faceplate (shown as 'full') */
// eslint-disable-next-line react-refresh/only-export-components
export const MODULE_VIEW_SYNTHS: ReadonlySet<SynthType> = new Set<SynthType>(['Plaits', 'Elements', 'Rings', 'Braids', 'Lace', 'LemusMs20', ...LEMUS_PANEL_TYPES, ...SynthRegistry.packages().filter((p) => p.loadPanel).map((p) => p.id)]);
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

// v2: the default changed to Full (owner 2026-12-17), so old stored 'editor' picks do not keep the knob panel first
const KEY = 'devilbox.vibe.view.v2';
type Base = Exclude<VibeView, 'display'>;
const readBase = (): Base => {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'editor' || v === 'full' || v === 'rack') return v;
  } catch { /* storage off */ }
  return 'full';   // the synths open on their full VIBE FM panel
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

/** True while the VIBE FM device panel is on screen: it draws its own scope and keyboard, so the editor's are hidden */
// eslint-disable-next-line react-refresh/only-export-components
export const useVibePanelShown = (synthType: SynthType | undefined): boolean => {
  const view = useVibeView();
  return synthType !== undefined && hasVibeView(synthType) && !MODULE_VIEW_SYNTHS.has(synthType) && view !== 'editor';
};

// the rear panel: folded away until asked for, the choice remembered, as the player's "Rear panel" toolbar button
// (emulator/js/host.js showRear, localStorage 'vibe.rear')
const REAR_KEY = 'devilbox.vibe.rear.v1';
let rear = ((): boolean => { try { return localStorage.getItem(REAR_KEY) === '1'; } catch { return false; } })();
const rearNow = (): boolean => rear;
// eslint-disable-next-line react-refresh/only-export-components
export const setVibeRearShown = (on: boolean): void => {
  rear = on;
  try { localStorage.setItem(REAR_KEY, on ? '1' : '0'); } catch { /* storage off */ }
  listeners.forEach(fn => fn());
};
// eslint-disable-next-line react-refresh/only-export-components
export const useVibeRearShown = (): boolean => useSyncExternalStore(subscribe, rearNow, rearNow);

/** the editor header's view select: the one place the view is chosen */
export const VibeViewSelect: React.FC<{ synthType?: SynthType }> = ({ synthType }) => {
  const viewNow = useVibeView();
  const isModule = synthType !== undefined && MODULE_VIEW_SYNTHS.has(synthType);
  const view = isModule && viewNow !== 'editor' ? 'full' : viewNow;
  const rearOn = useVibeRearShown();
  const select = (
    <CustomSelect
      prefix="View" value={view} onChange={v => setVibeView(v as VibeView)} options={isModule ? MODULE_VIEWS : VIBE_VIEWS} title="Panel view"
    />
  );
  // only the SDK host has the rear jacks (IN 1/2, PEDAL, CV/Gate, CLK IN); the device panel must be on screen to show them
  if (synthType !== 'VibeHost' || view === 'editor') return select;
  return (
    <div className="flex items-center gap-2">
      {select}
      <Toggle label="Rear panel" value={rearOn} onChange={setVibeRearShown} size="sm" title="Show the jacks on the back of the device" />
    </div>
  );
};
