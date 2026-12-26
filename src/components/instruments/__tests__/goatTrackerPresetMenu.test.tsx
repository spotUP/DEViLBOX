/** GoatTracker presets sat in a section of the designer, away from the preset menu every other synth has in its header. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';

vi.mock('@/engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import { DEFAULT_GTULTRA, type InstrumentConfig } from '@typedefs/instrument';
import { SID_PRESETS } from '@constants/gtultraPresets';
import { TB303_PRESETS } from '@constants/tb303Presets';
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { UnifiedInstrumentEditor } from '../editors/UnifiedInstrumentEditor';
import { GTSoundDesigner } from '@components/gtultra/GTSoundDesigner';
import { Sid303VoicePanel } from '@components/gtultra/Sid303VoicePanel';
import { createSid303, getSid303, DEFAULT_SID303 } from '@/lib/gtultra/sid303';
import { SID303_PRESETS, matchSid303Preset } from '@/lib/gtultra/sid303Presets';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const engine = new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : () => undefined) });
const preset = SID_PRESETS.find((p) => p.category === 'bass')!;
const list = (gt: object) => { useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Lead', type: 'synth', synthType: 'GTUltraSynth', gtUltra: { ...DEFAULT_GTULTRA, ...gt }, effects: [], volume: -6, pan: 0 } as unknown as InstrumentConfig], currentInstrumentId: 1 }); };
/** Opens the menu by its button text (the loaded name, else the count), checks its size, opens the group, clicks the preset. */
const choose = (button: string, count: number, group: string, name: string) => {
  expect(screen.getAllByText(button)).toHaveLength(1);
  fireEvent.click(screen.getByText(button));
  const box = within(screen.getAllByText(new RegExp(`Presets \\(${count}\\)`)).at(-1)!.closest<HTMLElement>('.absolute')!);
  fireEvent.click(box.getByText(group));
  fireEvent.click(box.getByText(name));
};

beforeEach(() => {
  cleanup();
  const instrumentData = Array.from({ length: 64 }, empty);
  instrumentData[1] = { ...empty(), ad: 0x11, firstwave: 0x11, name: 'Lead' };
  useGTUltraStore.setState({
    engine: engine as ReturnType<typeof useGTUltraStore.getState>['engine'], chipEngine: 'sid', sidModel: 1, sidCount: 1, currentInstrument: 1,
    instrumentData, tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(),
  });
});

describe('the GoatTracker preset menu', () => {
  const Editor = () => {
    const instrument = useInstrumentStore((s) => s.instruments[0]);
    return <UnifiedInstrumentEditor instrument={instrument} onChange={(u) => useInstrumentStore.getState().updateInstrument(1, u)} />;
  };

  it('is in the editor header, once, and loads the preset', () => {
    list({});
    render(<Editor />);
    choose('Lead', SID_PRESETS.length, 'Bass', preset.name);
    expect(useGTUltraStore.getState().instrumentData[1]).toMatchObject({ ad: preset.ad, sr: preset.sr, firstwave: preset.waveform });
    expect(useInstrumentStore.getState().instruments[0].name).toBe(preset.name.slice(0, 15));
  });

  it('is in the Studio designer, which has no editor header', () => {
    render(<GTSoundDesigner />);
    choose('Lead', SID_PRESETS.length, 'Bass', preset.name);
    expect(useGTUltraStore.getState().instrumentData[1]).toMatchObject({ ad: preset.ad, sr: preset.sr, firstwave: preset.waveform });
  });

  it('lists SID 303 presets for a SID 303', () => {
    useGTUltraStore.setState({ instrumentData: Array.from({ length: 64 }, empty) });
    createSid303(DEFAULT_SID303, 0);
    render(<GTSoundDesigner />);
    choose(`Presets (${SID303_PRESETS.length})`, SID303_PRESETS.length, 'Sound Modes', SID303_PRESETS[4].name);
    expect(matchSid303Preset(getSid303(1)!.cfg)).toBe(SID303_PRESETS[4].name);
  });
});

it('the SID 303 panel menu loads SID 303 presets and lists no DB303 preset', () => {
  useGTUltraStore.setState({ instrumentData: Array.from({ length: 64 }, empty) });
  createSid303(DEFAULT_SID303, 0);
  const { container } = render(<Sid303VoicePanel />);
  // The drawn unit prints "Preset" inside the label that holds the menu; the silver panel prints it beside the menu
  const label = [...container.querySelectorAll('label')].find((l) => /^preset/i.test(l.textContent ?? ''))!;
  fireEvent.click((label.querySelector('button') ?? label.parentElement!.querySelector('button'))!);
  const own = new Set(SID303_PRESETS.map((p) => p.name));
  const db303 = TB303_PRESETS.map((p) => p.name ?? '').filter((n) => n && !own.has(n));
  expect(db303.filter((n) => screen.queryAllByText(n).length)).toEqual([]);
  fireEvent.mouseEnter(screen.getByText('Sound Modes').closest('[role="menuitem"]')!);
  fireEvent.click(screen.getByText(SID303_PRESETS[2].name));
  expect(matchSid303Preset(getSid303(1)!.cfg)).toBe(SID303_PRESETS[2].name);
});
