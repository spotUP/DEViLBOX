// Regression: two edits of a synth before a render were each merged into the config of the last render, so the second
// undid the first. Sibling of amigaSynthQuickEditsKeepBoth: every other handler and inline editor of the dispatcher.
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { SynthTypeDispatcher, type EditorMode } from '@components/instruments/editors/SynthTypeDispatcher';
import { setVibeView } from '@components/instruments/hardware/vibeView';
import type { InstrumentConfig } from '@/types';

const { controls, given } = vi.hoisted(() => {
  // The callback the controls got last: a test can keep one and fire it after a later render.
  const given: { onChange?: (u: object) => void } = {};
  return {
    given,
    controls: ({ onChange }: { onChange: (u: object) => void }) => {
      given.onChange = onChange;
      return <button onClick={() => { onChange({ probeA: 9 }); onChange({ probeB: 8 }); }}>turn both</button>;
    },
  };
});

vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));
vi.mock('@components/instruments/controls/TB303Controls', async (original) => ({ ...(await original<object>()), TB303Controls: controls }));
vi.mock('@components/instruments/controls/DubSirenControls', async (original) => ({ ...(await original<object>()), DubSirenControls: controls }));
vi.mock('@components/instruments/controls/HivelyControls', async (original) => ({ ...(await original<object>()), HivelyControls: controls }));
vi.mock('@components/instruments/controls/PreTrackerControls', async (original) => ({ ...(await original<object>()), PreTrackerControls: controls }));
vi.mock('@components/instruments/controls/SawteethControls', async (original) => ({ ...(await original<object>()), SawteethControls: controls }));
vi.mock('@components/instruments/controls/FmplayerControls', async (original) => ({ ...(await original<object>()), FmplayerControls: controls }));
vi.mock('@components/instruments/controls/EupminiControls', async (original) => ({ ...(await original<object>()), EupminiControls: controls }));
vi.mock('@components/instruments/controls/GTUltraControls', async (original) => ({ ...(await original<object>()), GTUltraControls: controls }));
vi.mock('@components/instruments/controls/SF2Controls', async (original) => ({ ...(await original<object>()), SF2Controls: controls }));
vi.mock('@components/instruments/controls/SpaceLaserControls', async (original) => ({ ...(await original<object>()), SpaceLaserControls: controls }));
vi.mock('@components/instruments/controls/GranularControls', async (original) => ({ ...(await original<object>()), GranularControls: controls }));
vi.mock('@components/instruments/controls/V2Controls', async (original) => ({ ...(await original<object>()), V2Controls: controls }));
vi.mock('@components/instruments/controls/ReBirth808Controls', async (original) => ({ ...(await original<object>()), ReBirth808Controls: controls }));
vi.mock('@components/instruments/controls/ReBirth909Controls', async (original) => ({ ...(await original<object>()), ReBirth909Controls: controls }));
vi.mock('@components/instruments/controls/ReBirth303Controls', async (original) => ({ ...(await original<object>()), ReBirth303Controls: controls }));
vi.mock('@components/instruments/controls/SynareControls', async (original) => ({ ...(await original<object>()), SynareControls: controls }));
vi.mock('@components/instruments/controls/FurnaceControls', async (original) => ({ ...(await original<object>()), FurnaceControls: controls }));
vi.mock('@components/instruments/controls/MAMEControls', async (original) => ({ ...(await original<object>()), MAMEControls: controls }));
vi.mock('@components/instruments/controls/MdaEPianoControls', async (original) => ({ ...(await original<object>()), MdaEPianoControls: controls }));
vi.mock('@components/instruments/controls/MdaJX10Controls', async (original) => ({ ...(await original<object>()), MdaJX10Controls: controls }));
vi.mock('@components/instruments/controls/MdaDX10Controls', async (original) => ({ ...(await original<object>()), MdaDX10Controls: controls }));
vi.mock('@components/instruments/controls/BraidsControls', async (original) => ({ ...(await original<object>()), BraidsControls: controls }));
vi.mock('@components/instruments/controls/PlaitsControls', async (original) => ({ ...(await original<object>()), PlaitsControls: controls }));
vi.mock('@components/instruments/controls/ElementsControls', async (original) => ({ ...(await original<object>()), ElementsControls: controls }));
vi.mock('@components/instruments/controls/RingsControls', async (original) => ({ ...(await original<object>()), RingsControls: controls }));
vi.mock('@components/instruments/controls/VibeHostControls', async (original) => ({ ...(await original<object>()), VibeHostControls: controls }));
vi.mock('@components/instruments/controls/LaceControls', async (original) => ({ ...(await original<object>()), LaceControls: controls }));
vi.mock('@components/instruments/controls/TulleControls', async (original) => ({ ...(await original<object>()), TulleControls: controls }));
vi.mock('@components/instruments/controls/Bass303Controls', async (original) => ({ ...(await original<object>()), Bass303Controls: controls }));
vi.mock('@components/instruments/controls/DfdAcidControls', async (original) => ({ ...(await original<object>()), DfdAcidControls: controls }));
vi.mock('@components/instruments/controls/Atek303Controls', async (original) => ({ ...(await original<object>()), Atek303Controls: controls }));
vi.mock('@components/instruments/controls/MiniTone303Controls', async (original) => ({ ...(await original<object>()), MiniTone303Controls: controls }));
vi.mock('@components/instruments/controls/Fm1DubControls', async (original) => ({ ...(await original<object>()), Fm1DubControls: controls }));
vi.mock('@components/instruments/controls/DubplateControls', async (original) => ({ ...(await original<object>()), DubplateControls: controls }));
vi.mock('@components/instruments/controls/KWasubControls', async (original) => ({ ...(await original<object>()), KWasubControls: controls }));
vi.mock('@components/instruments/controls/LoafBreakerControls', async (original) => ({ ...(await original<object>()), LoafBreakerControls: controls }));
vi.mock('@components/instruments/controls/Fm1AmbControls', async (original) => ({ ...(await original<object>()), Fm1AmbControls: controls }));
vi.mock('@components/instruments/controls/ChordismControls', async (original) => ({ ...(await original<object>()), ChordismControls: controls }));
vi.mock('@components/instruments/controls/MonkControls', async (original) => ({ ...(await original<object>()), MonkControls: controls }));
vi.mock('@components/instruments/controls/AMSynthControls', async (original) => ({ ...(await original<object>()), AMSynthControls: controls }));
vi.mock('@components/instruments/controls/RaffoSynthControls', async (original) => ({ ...(await original<object>()), RaffoSynthControls: controls }));
vi.mock('@components/instruments/controls/CalfMonoControls', async (original) => ({ ...(await original<object>()), CalfMonoControls: controls }));
vi.mock('@components/instruments/controls/SetBfreeControls', async (original) => ({ ...(await original<object>()), SetBfreeControls: controls }));
vi.mock('@components/instruments/controls/SynthV1Controls', async (original) => ({ ...(await original<object>()), SynthV1Controls: controls }));
vi.mock('@components/instruments/controls/MoniqueControls', async (original) => ({ ...(await original<object>()), MoniqueControls: controls }));
vi.mock('@components/instruments/controls/VL1Controls', async (original) => ({ ...(await original<object>()), VL1Controls: controls }));
vi.mock('@components/instruments/controls/TalNoizeMakerControls', async (original) => ({ ...(await original<object>()), TalNoizeMakerControls: controls }));
vi.mock('@components/instruments/controls/AeolusControls', async (original) => ({ ...(await original<object>()), AeolusControls: controls }));
vi.mock('@components/instruments/controls/FluidSynthControls', async (original) => ({ ...(await original<object>()), FluidSynthControls: controls }));
vi.mock('@components/instruments/controls/SfizzControls', async (original) => ({ ...(await original<object>()), SfizzControls: controls }));
vi.mock('@components/instruments/controls/ZynAddSubFXControls', async (original) => ({ ...(await original<object>()), ZynAddSubFXControls: controls }));
vi.mock('@components/instruments/controls/SAMControls', async (original) => ({ ...(await original<object>()), SAMControls: controls }));
vi.mock('@components/instruments/controls/NarratorControls', async (original) => ({ ...(await original<object>()), NarratorControls: controls }));
vi.mock('@components/instruments/controls/PinkTromboneControls', async (original) => ({ ...(await original<object>()), PinkTromboneControls: controls }));
vi.mock('@components/instruments/controls/DECtalkControls', async (original) => ({ ...(await original<object>()), DECtalkControls: controls }));
vi.mock('@components/instruments/controls/GeonkickControls', async (original) => ({ ...(await original<object>()), GeonkickControls: controls }));
vi.mock('@components/instruments/controls/UpRoughSoftsynthControls', async (original) => ({ ...(await original<object>()), UpRoughSoftsynthControls: controls }));
vi.mock('@components/instruments/controls/HarmonicSynthControls', async (original) => ({ ...(await original<object>()), HarmonicSynthControls: controls }));
vi.mock('@components/instruments/controls/InStereo2Controls', async (original) => ({ ...(await original<object>()), InStereo2Controls: controls }));
vi.mock('@components/instruments/controls/V2SpeechControls', async (original) => ({ ...(await original<object>()), V2SpeechControls: controls }));

const SYNTHS: [keyof InstrumentConfig, EditorMode][] = [
  ['tb303', 'tb303'], ['dubSiren', 'dubsiren'], ['hively', 'hively'], ['pretracker', 'pretracker'],
  ['sawteeth', 'sawteeth'], ['fmplayer', 'fmplayer'], ['eupmini', 'eupmini'], ['gtUltra', 'gtultra'],
  ['sf2', 'sidfactory2'], ['spaceLaser', 'spacelaser'], ['granular', 'granular'], ['v2', 'v2'],
  ['rebirth808', 'rebirth808'], ['rebirth909', 'rebirth909'], ['rebirth303', 'rebirth303'], ['synare', 'synare'],
  ['furnace', 'furnace'], ['mame', 'mame'], ['mdaEPiano', 'mdaEPiano'], ['mdaJX10', 'mdaJX10'],
  ['mdaDX10', 'mdaDX10'], ['braids', 'braids'], ['plaits', 'plaits'], ['elements', 'elements'], ['rings', 'rings'],
  ['vibeHost', 'vibeHost'], ['lace', 'lace'], ['tulle', 'tulle'], ['bass303', 'bass303'], ['dfdAcid', 'dfdAcid'],
  ['atek303', 'atek303'], ['miniTone303', 'miniTone303'], ['fm1dub', 'fm1dub'], ['dubplate', 'dubplate'],
  ['kwasub', 'kwasub'], ['loafbreaker', 'loafbreaker'], ['fm1amb', 'fm1amb'], ['chordism', 'chordism'],
  ['monk', 'monk'], ['amsynth', 'amsynth' as EditorMode], ['raffo', 'raffo'], ['calfMono', 'calfMono'], ['setbfree', 'setbfree'],
  ['synthv1', 'synthv1'], ['monique', 'moniqueSynth'], ['vl1', 'vl1Synth'], ['talNoizeMaker', 'talNoizeMaker'],
  ['aeolus', 'aeolus'], ['fluidsynth', 'fluidsynth'], ['sfizz', 'sfizz'], ['zynaddsubfx', 'zynaddsubfx'],
  ['sam', 'sam'], ['narrator', 'narrator'], ['pinkTrombone', 'pinktrombone'], ['dectalk', 'dectalk'],
  ['geonkick', 'geonkick'], ['upRoughSoftsynth', 'uproughsoftsynth'], ['harmonicSynth', 'harmonicsynth'],
  ['inStereo2', 'instereo2'], ['v2Speech', 'v2'],
];

const noop = vi.fn();
const editor = (
  editorMode: EditorMode, instrument: InstrumentConfig, handleChange: (u: Partial<InstrumentConfig>) => void,
) => (
  <SynthTypeDispatcher editorMode={editorMode} instrument={instrument} handleChange={handleChange} onChange={noop}
    vizMode={'oscilloscope' as never} setVizMode={noop} uiMode="simple" setUIMode={noop} vstUiMode="custom"
    setVstUiMode={noop} isBaked={false} isBaking={false} handleBake={async () => {}} handleBakePro={async () => {}}
    handleUnbake={noop} />
);
const turnBoth = async () => {
  const button = await screen.findByText('turn both', {}, { timeout: 15000 });
  act(() => { fireEvent.click(button); });
};

describe('synth editors', () => {
  beforeAll(() => setVibeView('editor'));   // the knob panel, not the drawn faceplate
  afterEach(cleanup);

  it.each(SYNTHS)('%s: keeps both of two edits made before a render', async (key, mode) => {
    let instrument = { id: 4, name: 'x', synthType: key === 'furnace' ? 'Furnace' : 'Sampler', [key]: { probeA: 1, probeB: 1, kept: 1 } } as unknown as InstrumentConfig;
    render(editor(mode, instrument, (u) => { instrument = { ...instrument, ...u }; }));
    await turnBoth();
    expect(instrument[key]).toMatchObject({ probeA: 9, probeB: 8, kept: 1 });
  });

  it('an edit after a switch of instrument builds on the new one, and a late edit of the old one on the old one', async () => {
    const make = (id: number, kept: number) => ({ id, name: 'x', synthType: 'Sampler', braids: { probeA: 1, probeB: 1, kept } }) as unknown as InstrumentConfig;
    const song: Record<number, InstrumentConfig> = { 1: make(1, 11), 2: make(2, 22) };
    const show = (id: number) => editor('braids', song[id], (u) => { song[id] = { ...song[id], ...u }; });
    const view = render(show(1));
    await screen.findByText('turn both', {}, { timeout: 15000 });
    const editFirst = given.onChange!;
    act(() => editFirst({ probeA: 5 }));
    view.rerender(show(2));
    act(() => given.onChange!({ probeB: 6 }));
    act(() => editFirst({ probeB: 7 }));
    expect(song[1].braids).toMatchObject({ probeA: 5, probeB: 7, kept: 11 });
    expect(song[2].braids).toMatchObject({ probeA: 1, probeB: 6, kept: 22 });
  });
});
