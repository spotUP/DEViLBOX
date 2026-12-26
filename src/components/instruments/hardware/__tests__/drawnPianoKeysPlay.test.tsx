// Regression PANEL-KEYS-PLAY (owner 2026-12-26, Rhodes panel: "it has a keyboard that isnt clickable"). The keys were a
// picture. They play the instrument through the engine, over the range of the real pianos.
// PANEL-KEYS-PLAY-ALL (owner 2026-12-26: "the pianos needs to be playable in all hw ui's"): every panel of the
// dispatch table is listed here by what it draws; a new panel fails until it is listed, and a listed piano is played.
// Inventory: thoughts/shared/research/panel-keyboards-audit-2026-12-26.md
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { DEDICATED_UI_MAP, HardwareUIWrapper } from '../HardwareUIWrapper';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const engine = vi.hoisted(() => ({ ensureInstrumentReady: vi.fn(async () => undefined), triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => engine }));
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const played = () => engine.triggerNoteAttack.mock.calls.map((c) => (c as unknown[])[1]);
const released = () => engine.triggerNoteRelease.mock.calls.map((c) => (c as unknown[])[1]);

/** Panels with a drawn piano of named keys: [synth, keys, lowest, highest]. Each one is played below. */
const PIANOS: Array<[SynthType, number, string, string]> = [
  ['MdaEPiano', 73, 'E1', 'E7'], ['OpenWurli', 64, 'A1', 'C7'], ['SetBfree', 61, 'C2', 'C7'], ['TonewheelOrgan', 61, 'C2', 'C7'],
  ['D50', 61, 'C2', 'C7'], ['CZ101', 49, 'C2', 'C6'], ['ZynAddSubFX', 97, 'C0', 'C8'],
];
/** The FM-1 device panel (VibePanel): 27 keys from F3, played in openFirmwareHardwareUI.test.tsx and vibeHostHardwareUI.test.tsx. */
const FM1_KEYBEDS: SynthType[] = ['Chordism', 'Fm1Amb', 'Monk', 'Tulle', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303', 'KWasub', 'VibeHost'];
/** A drawn piano that makes no sound yet, each with the reason it is still open. Adding to this list needs the owner's word. */
const DEAD_PIANOS: Partial<Record<SynthType, string>> = {
  Fm1Dub: 'the keys reach the silent screen firmware only; the note of a key (firmware octave) needs a key-note export from the native screen module, as K-WASUB has',
};
/** Views drawn by the plugin itself (WASM): its own keyboard, when it has one, is the plugin's. See the inventory. */
const PLUGIN_VIEWS: SynthType[] = ['DX7', 'OBXf', 'Odin2', 'Helm', 'Surge', 'Monique', 'Amsynth'];
/** Panels that draw no piano: drum machines, rack modules, pads, step keys, letter keys, screens. */
const NO_PIANO: SynthType[] = [
  'MAMETR707', 'TR808', 'TR909', 'Synare', 'MAMETMS5220', 'MAMECMI', 'TB303', 'RaffoSynth', 'MAMERSA', 'MAMEVFX', 'MAMEDOC',
  'MAMEFZPCM', 'MAMEPS1SPU', 'MAMEZSG2', 'MAMEKS0164', 'MAMESWP00', 'MAMESWP20', 'MAMERolandGP',
  'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'VL1', 'V2', 'TunefishSynth', 'WaveSabreSynth', 'OidosSynth',
];

it('every hardware panel is listed by what it draws, once', () => {
  const listed = [...PIANOS.map(([t]) => t), ...FM1_KEYBEDS, ...(Object.keys(DEAD_PIANOS) as SynthType[]), ...PLUGIN_VIEWS, ...NO_PIANO];
  expect([...listed].sort()).toEqual(Object.keys(DEDICATED_UI_MAP).sort());
  expect(Object.keys(DEAD_PIANOS)).toEqual(['Fm1Dub']);
});

describe.each(PIANOS)('%s keys', (synthType, count, first, last) => {
  const panel = () => {
    useInstrumentStore.setState({ instruments: [{ id: 7, name: 'Test', synthType } as InstrumentConfig] });
    return render(<HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={7} />);
  };
  it(`has ${count} keys, ${first} to ${last}`, () => {
    const view = panel();
    expect(view.getAllByRole('button', { name: /^Key (?!Click)/ }).length).toBe(count);
    expect(view.getByRole('button', { name: `Key ${first}` })).toBeTruthy();
    expect(view.getByRole('button', { name: `Key ${last}` })).toBeTruthy();
  });
  it('plays while pressed, slides to the next key, and is silent when the pointer is lost or the panel closes', async () => {
    const view = panel();
    const c = view.getByRole('button', { name: 'Key C4' });
    const cSharp = view.getByRole('button', { name: 'Key C#4' });
    await act(async () => { fireEvent.pointerDown(c); });
    expect(played()).toEqual(['C4']);
    expect(c.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerLeave(c);
    await act(async () => { fireEvent.pointerEnter(cSharp, { buttons: 1 }); });
    expect(released()).toEqual(['C4']);
    expect(played()).toEqual(['C4', 'C#4']);
    fireEvent.pointerCancel(cSharp);
    expect(released()).toEqual(['C4', 'C#4']);
    expect(cSharp.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { fireEvent.pointerEnter(c, { buttons: 0 }); });
    expect(played().length).toBe(2);
    await act(async () => { fireEvent.pointerDown(c); });
    view.unmount();
    expect(released()).toEqual(['C4', 'C#4', 'C4']);
  });
});
