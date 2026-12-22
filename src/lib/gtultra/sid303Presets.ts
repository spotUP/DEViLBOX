/**
 * SID 303 presets: the acid modes and the Devil Fish starting points as one list, loaded as a whole sound.
 * Used by the PRESET menu of the SID 303 voice panel and by the editor header of a standalone SID 303 instrument.
 */
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { notify } from '@stores/useNotificationStore';
import { ACID_MODES } from './sid303AcidModes';
import { DEVILFISH_PRESETS } from './sid303DevilFish';
import { DEFAULT_SID303, createSid303, getSid303, installSid303, sid303FirstSlot, sid303Names, sid303SetsOnChip, type Sid303Config } from './sid303';
import { centreSid303VoiceKnobs, sid303PanelSlot } from './sid303KnobAdapter';

export type Sid303PresetGroup = 'Sound Modes' | 'Squelches' | 'Screams' | 'Devil Fish';
export interface Sid303Preset { name: string; group: Sid303PresetGroup; cfg: Sid303Config }

const ACID_GROUPS = { Sound: 'Sound Modes', Squelch: 'Squelches', Scream: 'Screams' } as const;
const acidNames = new Set(ACID_MODES.map((m) => m.name));

/** Names are unique (they are the menu values): a Devil Fish preset that shares an acid mode's name says which it is. */
export const SID303_PRESETS: readonly Sid303Preset[] = [
  ...ACID_MODES.map((m): Sid303Preset => ({ name: m.name, group: ACID_GROUPS[m.group], cfg: { ...DEFAULT_SID303, flat: true, ...m.knobs, acid: m.acid } })),
  ...DEVILFISH_PRESETS.map((p): Sid303Preset => ({
    name: acidNames.has(p.name) ? `${p.name} (Devil Fish)` : p.name, group: 'Devil Fish',
    cfg: { ...DEFAULT_SID303, flat: true, ...p.knobs, devilFish: p.devilFish },
  })),
];

export const SID303_PRESET_OPTIONS = (['Sound Modes', 'Squelches', 'Screams', 'Devil Fish'] as const).map((group) => ({
  label: group,
  options: SID303_PRESETS.filter((p) => p.group === group).map((p) => ({ value: p.name, label: p.name })),
}));

/** A preset on a set: the whole sound changes; the channel its filter follows, the DevilSID filter and the gate style stay. */
export const sid303PresetConfig = (preset: Sid303Preset, now?: Sid303Config): Sid303Config =>
  ({ ...preset.cfg, filterType: now?.filterType, original: now?.original });

/** The set a preset goes to: the one the current instrument belongs to, else the one the panel shows. */
const targetSlot = (sid: number, voice: number): number | undefined =>
  sid303FirstSlot(useGTUltraStore.getState().currentInstrument) ?? sid303PanelSlot(sid, voice);

/** Name of the preset a config holds, '' when a knob was moved since. Compared as stored: knobs are saved in 8 bits. */
export function matchSid303Preset(cfg: Sid303Config | undefined): string {
  if (!cfg) return '';
  const stored = sid303Names(cfg, 0).join();
  return SID303_PRESETS.find((p) => sid303Names(sid303PresetConfig(p, cfg), 0).join() === stored)?.name ?? '';
}

export function shownSid303Preset(sid: number, voice: number): string {
  const slot = targetSlot(sid, voice);
  return matchSid303Preset(slot ? getSid303(slot)?.cfg : undefined);
}

/** Loads a preset on the SID 303 set in use; with no set in the song it makes one. False when there is no room. */
export function loadSid303Preset(name: string, sid: number, voice: number, slot = targetSlot(sid, voice)): boolean {
  const preset = SID303_PRESETS.find((p) => p.name === name);
  if (!preset) return false;
  const now = slot ? getSid303(slot) : undefined;
  let setVoice = voice, chips = [sid];
  if (slot && now) {
    installSid303(slot, sid303PresetConfig(preset, now.cfg), now.voice);
    setVoice = now.voice;
    const playedOn = Array.from({ length: useGTUltraStore.getState().sidCount }, (_, n) => n).filter((n) => sid303SetsOnChip(n).includes(slot));
    if (playedOn.length) chips = playedOn;
  } else {
    const made = createSid303(preset.cfg, voice);
    if (!made) {
      notify.warning('Preset not loaded: the SID 303 needs four empty instruments in a row. Clear four instruments to make room.');
      return false;
    }
    useGTUltraStore.getState().setCurrentInstrument(made.slot);
  }
  for (const chip of chips) centreSid303VoiceKnobs(chip, setVoice);
  return true;
}
