/**
 * Steve Turner panel edits. In a song they went to the instrument after the open one (the panel sent the 1-based id, the
 * player counts from 0). Without a song a held key did not follow them: only the next key wrote the shared template slot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InstrumentConfig } from '@/types/instrument';

vi.mock('@components/controls/Knob', () => ({
  Knob: ({ value, max, onChange }: { value: number; max: number; onChange: (v: number) => void }) =>
    <button data-testid="knob" onClick={() => onChange(value < max ? value + 1 : value - 1)} />,
}));

import { SynthTypeDispatcher } from '@components/instruments/editors/SynthTypeDispatcher';
import { SteveTurnerEngine } from '@/engine/steveturner/SteveTurnerEngine';
import { SteveTurnerSynth } from '@/engine/steveturner/SteveTurnerSynth';
import { ST_PARAM_IDS } from '@/engine/steveturner/stParams';
import { DEFAULT_STEVE_TURNER } from '@/types/instrument/defaults';
import { useFormatStore } from '@/stores/useFormatStore';
import { setDevilboxAudioContext } from '@/utils/audio-context';

const noop = () => {};
const node = () => ({ connect: noop, disconnect: noop, gain: { value: 1 } });
let engine: { setInstrumentParam: ReturnType<typeof vi.fn>; noteOn: ReturnType<typeof vi.fn> };
beforeEach(() => {
  setDevilboxAudioContext({ createGain: node } as unknown as AudioContext);
  const running = { setInstrumentParam: vi.fn(), noteOn: vi.fn(), noteOff: vi.fn(), ready: async () => {}, loadPreviewModule: async () => {}, output: node() };
  engine = running;
  vi.spyOn(SteveTurnerEngine, 'getInstance').mockReturnValue(running as unknown as SteveTurnerEngine);
  vi.spyOn(SteveTurnerEngine, 'hasInstance').mockReturnValue(true);
  vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(8)));
});
afterEach(() => { cleanup(); useFormatStore.setState({ steveTurnerFileData: null }); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function turnFirstKnob(): Promise<void> {
  const inst = { id: 3, name: '', type: 'synth', synthType: 'SteveTurnerSynth', effects: [], volume: -6, pan: 0, steveTurner: DEFAULT_STEVE_TURNER } as unknown as InstrumentConfig;
  render(
    <SynthTypeDispatcher editorMode="steveturner" instrument={inst} handleChange={noop} onChange={noop}
      vizMode={'oscilloscope' as never} setVizMode={noop} uiMode="simple" setUIMode={noop} vstUiMode="custom"
      setVstUiMode={noop} isBaked={false} isBaking={false} handleBake={async () => {}} handleBakePro={async () => {}}
      handleUnbake={noop} />);
  const knob = (await screen.findAllByTestId('knob', undefined, { timeout: 20000 }))[0];
  act(() => { fireEvent.click(knob); });
  await new Promise((r) => setTimeout(r, 50)); // the panel imports the engine on demand
}

describe('Steve Turner edits', { timeout: 60000 }, () => {
  it('in a song: the panel edits the open instrument', async () => {
    useFormatStore.setState({ steveTurnerFileData: new ArrayBuffer(8) });
    await turnFirstKnob();
    expect(engine.setInstrumentParam.mock.calls).toEqual([[2, ST_PARAM_IDS.initDelay, 1]]);
  });

  it('without a song: the panel leaves the other instruments of the template alone', async () => {
    await turnFirstKnob();
    expect(engine.setInstrumentParam).not.toHaveBeenCalled();
  });

  it('without a song: the held key follows its own instrument, and no other', async () => {
    const held = new SteveTurnerSynth(), other = new SteveTurnerSynth();
    held.setConfig(DEFAULT_STEVE_TURNER);
    held.triggerAttack(60);
    await vi.waitFor(() => expect(engine.noteOn).toHaveBeenCalled());
    engine.setInstrumentParam.mockClear();
    other.updateConfig({ ...DEFAULT_STEVE_TURNER, pitchShift: 3 });
    await new Promise((r) => setTimeout(r, 50));
    expect(engine.setInstrumentParam).not.toHaveBeenCalled();
    held.updateConfig({ ...DEFAULT_STEVE_TURNER, pitchShift: 5 });
    await vi.waitFor(() => expect(engine.setInstrumentParam).toHaveBeenCalledWith(0, ST_PARAM_IDS.pitchShift, 5));
  });
});
