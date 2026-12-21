// Regression: two edits of an Amiga synth before a render were each merged into the config of the last render, so the
// second undid the first, in the store and in the playing engine. All formats go through updateAmigaSynth.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { SynthTypeDispatcher, type EditorMode } from '@components/instruments/editors/SynthTypeDispatcher';
import type { InstrumentConfig } from '@/types';

const { controls, updateNativeSynthConfig } = vi.hoisted(() => ({
  updateNativeSynthConfig: vi.fn(),
  controls: ({ onChange }: { onChange: (u: object) => void }) => (
    <>
      <button onClick={() => { onChange({ probeA: 9 }); onChange({ probeB: 8 }); }}>turn both</button>
      <button onClick={() => onChange({ probeB: 7 })}>turn second</button>
    </>
  ),
}));

vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => ({ updateNativeSynthConfig }),
}));
vi.mock('@components/instruments/controls/JamCrackerControls', () => ({ JamCrackerControls: controls }));
vi.mock('@components/instruments/controls/SoundMonControls', () => ({ SoundMonControls: controls }));
vi.mock('@components/instruments/controls/SidMonControls', () => ({ SidMonControls: controls }));
vi.mock('@components/instruments/controls/RonKlarenControls', () => ({ RonKlarenControls: controls }));
vi.mock('@components/instruments/controls/DigMugControls', () => ({ DigMugControls: controls }));
vi.mock('@components/instruments/controls/FCControls', () => ({ FCControls: controls }));
vi.mock('@components/instruments/controls/DeltaMusic1Controls', () => ({ DeltaMusic1Controls: controls }));
vi.mock('@components/instruments/controls/DeltaMusic2Controls', () => ({ DeltaMusic2Controls: controls }));
vi.mock('@components/instruments/controls/FuturePlayerControls', () => ({ FuturePlayerControls: controls }));
vi.mock('@components/instruments/controls/FredControls', () => ({ FredControls: controls }));
vi.mock('@components/instruments/controls/OctaMEDControls', () => ({ OctaMEDControls: controls }));
vi.mock('@components/instruments/controls/SidMon1Controls', () => ({ SidMon1Controls: controls }));
vi.mock('@components/instruments/controls/HippelCoSoControls', () => ({ HippelCoSoControls: controls }));
vi.mock('@components/instruments/controls/RobHubbardControls', () => ({ RobHubbardControls: controls }));
vi.mock('@components/instruments/controls/SteveTurnerControls', () => ({ SteveTurnerControls: controls }));
vi.mock('@components/instruments/controls/DavidWhittakerControls', () => ({ DavidWhittakerControls: controls }));
vi.mock('@components/instruments/controls/SonicArrangerControls', () => ({ SonicArrangerControls: controls }));
vi.mock('@components/instruments/controls/SymphonieControls', () => ({ SymphonieControls: controls, SymphonieTemplateSeed: controls }));

const FORMATS: [EditorMode, keyof InstrumentConfig][] = [
  ['jamcracker', 'jamCracker'], ['soundmon', 'soundMon'], ['sidmon', 'sidMon'], ['ronklaren', 'ronKlaren'],
  ['digmug', 'digMug'], ['fc', 'fc'], ['deltamusic1', 'deltaMusic1'], ['deltamusic2', 'deltaMusic2'],
  ['futureplayer', 'futurePlayer'], ['fred', 'fred'], ['octamed', 'octamed'], ['sidmon1', 'sidmon1'],
  ['hippelcoso', 'hippelCoso'], ['robhubbard', 'robHubbard'], ['steveturner', 'steveTurner'],
  ['davidwhittaker', 'davidWhittaker'], ['sonic-arranger', 'sonicArranger'], ['symphonie', 'symphonie'],
];

const noop = vi.fn();
const editor = (editorMode: EditorMode, instrument: InstrumentConfig, handleChange: (u: Partial<InstrumentConfig>) => void) => (
  <SynthTypeDispatcher editorMode={editorMode} instrument={instrument} handleChange={handleChange} onChange={noop}
    vizMode={'oscilloscope' as never} setVizMode={noop} uiMode="simple" setUIMode={noop} vstUiMode="custom"
    setVstUiMode={noop} isBaked={false} isBaking={false} handleBake={async () => {}} handleBakePro={async () => {}}
    handleUnbake={noop} />
);
const make = (id: number, key: keyof InstrumentConfig, config: object) =>
  ({ id, name: `i${id}`, synthType: 'Sampler', [key]: config }) as unknown as InstrumentConfig;
const click = async (name: string) => {
  const button = await screen.findByText(name);
  act(() => { fireEvent.click(button); });
};

describe('Amiga synth editors', () => {
  afterEach(() => { cleanup(); updateNativeSynthConfig.mockClear(); });

  it.each(FORMATS)('%s: keeps both of two edits made before a render', async (mode, key) => {
    let instrument = make(4, key, { probeA: 1, probeB: 1, kept: 1 });
    render(editor(mode, instrument, (u) => { instrument = { ...instrument, ...u }; }));
    await click('turn both');
    const both = { probeA: 9, probeB: 8, kept: 1 };
    expect(instrument[key]).toEqual(both);
    expect(updateNativeSynthConfig).toHaveBeenLastCalledWith(4, both);
  });

  it('builds the next edit on the shown instrument after an undo and after another instrument is selected', async () => {
    const original = make(4, 'fred', { probeA: 1, probeB: 1 });
    const changes: Partial<InstrumentConfig>[] = [];
    const onEdit = (u: Partial<InstrumentConfig>) => { changes.push(u); };
    const view = render(editor('fred', original, onEdit));
    await click('turn both');
    view.rerender(editor('fred', { ...original, ...changes[1] }, onEdit));
    view.rerender(editor('fred', original, onEdit));
    await click('turn second');
    expect(changes.at(-1)).toEqual({ fred: { probeA: 1, probeB: 7 } });
    view.rerender(editor('fred', make(5, 'fred', { probeA: 5, probeB: 5 }), onEdit));
    await click('turn second');
    expect(changes.at(-1)).toEqual({ fred: { probeA: 5, probeB: 7 } });
  });
});
