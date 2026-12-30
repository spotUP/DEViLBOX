// Regression PANEL-KEYS-PLAY (owner 2026-12-26, Rhodes panel: "it has a keyboard that isnt clickable"). The keys were a
// picture. They play the instrument through the engine, over the range of the real pianos.
// PANEL-KEYS-PLAY-ALL (owner 2026-12-26: "the pianos needs to be playable in all hw ui's"): every panel of the
// dispatch table is listed here by what it draws; a new panel fails until it is listed, and a listed piano is played.
// Inventory: thoughts/shared/research/panel-keyboards-audit-2026-12-26.md
import { beforeAll, describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { DEDICATED_UI_MAP, HardwareUIWrapper } from '../HardwareUIWrapper';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { preloadPackagePanels } from './preloadPackagePanels';
import { AcidStepRow } from '../AcidStepRow';
import { readdirSync, readFileSync } from 'node:fs';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const engine = vi.hoisted(() => ({ ensureInstrumentReady: vi.fn(async () => undefined), triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => engine }));
beforeAll(preloadPackagePanels, 120_000);
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const played = () => engine.triggerNoteAttack.mock.calls.map((c) => (c as unknown[])[1]);
const released = () => engine.triggerNoteRelease.mock.calls.map((c) => (c as unknown[])[1]);

/** Panels with a drawn piano of named keys: [synth, keys, lowest, highest]. Each one is played below. */
const PIANOS: Array<[SynthType, number, string, string]> = [
  ['MdaEPiano', 73, 'E1', 'E7'], ['MdaJX10', 61, 'C2', 'C7'], ['Melodica', 37, 'F3', 'F6'], ['Aeolus', 61, 'C2', 'C7'],
  ['OpenWurli', 64, 'A1', 'C7'], ['SetBfree', 61, 'C2', 'C7'], ['TonewheelOrgan', 61, 'C2', 'C7'],
  ['D50', 61, 'C2', 'C7'], ['MAMEES5503', 61, 'C2', 'C7'], ['CZ101', 49, 'C2', 'C6'], ['ZynAddSubFX', 97, 'C0', 'C8'],
];
/** The FM-1 device panel (VibePanel): 27 keys from F3, played in openFirmwareHardwareUI.test.tsx and vibeHostHardwareUI.test.tsx. */
const FM1_KEYBEDS: SynthType[] = ['Chordism', 'Fm1Amb', 'Monk', 'Tulle', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303', 'KWasub', 'Fm1Dub', 'VibeHost'];
/** A drawn piano that makes no sound yet, each with the reason it is still open. Adding to this list needs the owner's word. */
const DEAD_PIANOS: Partial<Record<SynthType, string>> = {};
/** Views drawn by the plugin itself (WASM): pluginPianosPlay.test.tsx plays those that draw a keyboard. */
const PLUGIN_VIEWS: SynthType[] = ['DX7', 'OBXf', 'Odin2', 'Helm', 'Surge', 'Monique', 'Amsynth', 'LemusMinimoog', 'LemusMs20', 'LemusProOne', 'LemusSH101', 'LemusTB303', 'LemusTR808', 'LemusTR909', 'LemusTR606', 'LemusTR707', 'LemusDrumulator', 'LemusSP12', 'LemusHR16', 'LemusHR16B', 'LemusRY30', 'LemusR100'];
/** Panels that draw no piano: drum machines, rack modules, pads, step keys, letter keys, screens. */
const NO_PIANO: SynthType[] = [
  'MAMETR707', 'TR808', 'TR909', 'Synare', 'MAMETMS5220', 'MAMECMI', 'TB303', 'RaffoSynth', 'MAMERSA', 'MAMEVFX', 'MAMEDOC',
  'MAMEFZPCM', 'MAMEPS1SPU', 'MAMEZSG2', 'MAMEKS0164', 'MAMESWP00', 'MAMESWP20', 'MAMERolandGP',
  'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'VL1', 'V2', 'TunefishSynth', 'WaveSabreSynth', 'OidosSynth',
  'Matrix1000', 'OberheimDMX', 'RetroDX7',
];

it('every hardware panel is listed by what it draws, once', () => {
  const listed = [...PIANOS.map(([t]) => t), ...FM1_KEYBEDS, ...(Object.keys(DEAD_PIANOS) as SynthType[]), ...PLUGIN_VIEWS, ...NO_PIANO];
  expect([...listed].sort()).toEqual(Object.keys(DEDICATED_UI_MAP).sort());
  expect(Object.keys(DEAD_PIANOS)).toEqual([]);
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

// The 303 panels (TB303, Bass303, MiniTone303, Atek303) draw one octave of note keys in their step row. They were
// switched off while the chosen step lay past the end of the pattern (a 24 row pattern, second page), so they were silent.
it('the note keys of a 303 step row play on every page, also past the end of the pattern', async () => {
  const length = useTrackerStore.getState().patterns[0].length;
  act(() => useTrackerStore.getState().resizePattern(0, 24));
  useInstrumentStore.setState({ instruments: [{ id: 7, name: 'Test', synthType: 'TB303' } as InstrumentConfig] });
  const view = render(<AcidStepRow instrumentId={7} />);
  fireEvent.click(view.getByRole('button', { name: /^Step 12, / }));
  fireEvent.click(view.getByRole('button', { name: 'Page Forward' }));
  const keys = view.getAllByRole('button', { name: /^Note / }) as HTMLButtonElement[];
  expect(keys.length).toBe(13);
  expect(keys.filter((k) => k.disabled)).toEqual([]);
  await act(async () => { fireEvent.pointerDown(keys[2]); });
  expect(played()).toEqual(['D2']);
  expect(keys[2].getAttribute('aria-pressed')).toBe('true');
  fireEvent.pointerLeave(keys[2]);
  await act(async () => { fireEvent.pointerEnter(keys[3], { buttons: 1 }); });
  expect(released()).toEqual(['D2']);
  expect(played()).toEqual(['D2', 'D#2']);
  view.unmount();
  expect(released()).toEqual(['D2', 'D#2']);
  act(() => useTrackerStore.getState().resizePattern(0, length));
});

// The guard for a drawing: a panel file that names piano keys in its source must play them through the one mechanism.
// It reads words, not pictures: keys drawn without any of these words still pass (ZynAddSubFX is caught by PIANOS above).
const DRAWS_KEYS = /isBlackKey|blackKey|whiteKey|KEY_NAMES|KeyBed|keybed|MidiKeyboard/;
const PLAYS_KEYS = /usePanelKeys|usePluginKeys|<KeyBed/;
/** Files that name keys and need not play them here, each with the reason. */
const KEYS_PLAYED_ELSEWHERE: Record<string, string> = {
  'HardwareUIWrapper.tsx': 'the dispatch table: it names the test keyboard of the editor, and draws nothing',
  'VibePanel.tsx': 'draws the FM-1 keybed and hands each key to its panel through onKey; FM1Panel, KWasub and Fm1Dub play it',
  'VL1Hardware.tsx': 'blackKey and whiteKey are colour names of its sound and rhythm buttons; the note buttons of the VL-1 are not drawn',
  'up-rough-ting/UpRoughTingDesktop.tsx': 'the desktop around the panel; UpRoughTingPanel plays the keys',
  'up-rough-ting/UpRoughTingKeysEditor.tsx': 'the editor of the key zones, not a piano',
};
it('every panel file that draws piano keys plays them through usePanelKeys or KeyBed', () => {
  const root = 'src/components/instruments/hardware';
  const files = (readdirSync(root, { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/'))
    .filter((f) => f.endsWith('.tsx') && !f.includes('__tests__'));
  expect(files.length).toBeGreaterThan(60);
  const silent = files.filter((f) => {
    const source = readFileSync(`${root}/${f}`, 'utf8');
    return DRAWS_KEYS.test(source) && !PLAYS_KEYS.test(source) && !(f in KEYS_PLAYED_ELSEWHERE);
  });
  expect(silent).toEqual([]);
});
