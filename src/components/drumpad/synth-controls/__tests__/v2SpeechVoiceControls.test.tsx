import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';

vi.mock('@components/controls/Knob', () => ({
  Knob: (p: { label: string; min: number; max: number; value: number; paramKey?: string; onChange: (v: number) => void }) => (
    <button data-testid="knob" data-label={p.label} data-min={p.min} data-max={p.max} data-value={p.value} data-key={p.paramKey}
      onClick={() => p.onChange(p.max)} />
  ),
}));
vi.mock('@components/common/CustomSelect', () => ({
  CustomSelect: (p: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }> }) => (
    <select data-testid="select" value={p.value} onChange={(e) => p.onChange(e.target.value)}>
      <option value="" />
      {p.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}));

import { V2SpeechUI, RONAN_PHONEME_HINT, V2_SPEECH_TONES } from '../V2SpeechUI';
import { STANDALONE_ROUTES } from '@/midi/performance/standalonePages';
import { V2_PRESETS } from '@constants/v2Presets';
import { DEFAULT_V2_SPEECH, NEW_V2_SPEECH } from '@typedefs/instrument';
import type { InstrumentConfig, V2SpeechConfig } from '@typedefs/instrument';

const show = (v2Speech: V2SpeechConfig) => {
  const onChange = vi.fn();
  const view = render(<V2SpeechUI config={{ synthType: 'V2Speech', v2Speech } as unknown as InstrumentConfig} onChange={onChange} />);
  const knobs = () => [...view.container.querySelectorAll<HTMLElement>('[data-testid="knob"]')];
  const knob = (label: string) => knobs().find((k) => k.dataset.label === label);
  const selects = () => [...view.container.querySelectorAll<HTMLSelectElement>('[data-testid="select"]')];
  const sent = (): V2SpeechConfig => onChange.mock.calls.at(-1)![0].v2Speech;
  return { ...view, knobs, knob, selects, sent };
};
const routes = new Map(STANDALONE_ROUTES);

// the text queries read the whole page: an editor left from the test before would answer them
afterEach(cleanup);

describe('V2 Speech editor', () => {
  it('shows the V2 voice its own controls and not the two it does not have', () => {
    const ui = show({ ...NEW_V2_SPEECH, speed: 10 });
    expect(ui.knobs().map((k) => k.dataset.label)).toEqual(['Text Line', 'Speed', 'Formant Shift']);
    const speed = ui.knob('Speed')!;
    expect([speed.dataset.min, speed.dataset.max, speed.dataset.value]).toEqual(['64', '127', '64']);
    expect(ui.knob('Text Line')!.dataset.max).toBe('62');
    expect(ui.queryByText('Loop Single Vowel')).toBeNull();
    expect(ui.getByText(/each note takes the next syllable/)).toBeTruthy();
    expect(ui.getByText('Phoneme names').getAttribute('title')).toBe(RONAN_PHONEME_HINT);
    expect(RONAN_PHONEME_HINT).toMatch(/\bdh\b.*\n.*|ng th sh dh/);
  });

  it('keeps pitch and the vowel loop for the SAM voice', () => {
    const ui = show({ ...DEFAULT_V2_SPEECH });
    expect(ui.knobs().map((k) => k.dataset.label)).toEqual(['Speed', 'Pitch', 'Formant Shift']);
    expect(ui.knob('Speed')!.dataset.min).toBe('0');
    expect(ui.getByText('Loop Single Vowel')).toBeTruthy();
    expect(ui.queryByText('Phoneme names')).toBeNull();
    expect(ui.selects()).toHaveLength(2); // voice and preset, no tone patch
  });

  it('changes the voice and keeps the text', () => {
    const sam = show({ ...DEFAULT_V2_SPEECH, text: 'hello' });
    fireEvent.change(sam.selects()[0], { target: { value: 'ronan' } });
    expect(sam.sent()).toMatchObject({ engine: 'ronan', text: 'hello' });
    const v2 = show({ ...NEW_V2_SPEECH, text: 'hello' });
    fireEvent.change(v2.selects()[0], { target: { value: 'sam' } });
    expect(v2.sent().engine).toBeUndefined();
    expect(v2.sent().text).toBe('hello');
  });

  it('chooses a V2 patch as the tone, and the plain saw again', () => {
    const first = V2_PRESETS.find((p) => p.synthType === 'V2' && p.v2)!;
    const tone = V2_SPEECH_TONES[0].voice; // the preset over the V2 defaults: a whole patch
    expect(tone).toMatchObject(first.v2 as object);
    const ui = show({ ...NEW_V2_SPEECH });
    expect(ui.selects()[1].value).toBe('saw');
    fireEvent.change(ui.selects()[1], { target: { value: '0' } });
    expect(ui.sent().voice).toEqual(tone);
    const chosen = show({ ...NEW_V2_SPEECH, voice: tone });
    expect(chosen.selects()[1].value).toBe('0');
    fireEvent.change(chosen.selects()[1], { target: { value: 'saw' } });
    expect(chosen.sent().voice).toBeUndefined();
  });

  it.each([['V2', NEW_V2_SPEECH], ['SAM', DEFAULT_V2_SPEECH]] as const)('gives every knob of the %s voice a controller route to its own value', (_name, settings) => {
    const ui = show({ ...settings });
    for (const k of ui.knobs()) {
      const route = routes.get(k.dataset.key!);
      expect(route, k.dataset.label).toBeDefined();
      expect([route!.transform(0), route!.transform(1)]).toEqual([Number(k.dataset.min), Number(k.dataset.max)]);
      k.click();
      const field = route!.path.split('.')[1] as keyof V2SpeechConfig;
      expect(ui.sent()[field]).toBe(Number(k.dataset.max));
    }
  });
});

import { V2SpeechControls } from '@components/instruments/controls/V2SpeechControls';
import { getInstrumentLayout } from '@/constants/synthLayouts';
import { getNKSParametersForSynth, knobPageOf } from '@/midi/performance/synthParameterMaps';

const labels = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-testid="knob"]')].map((k) => k.dataset.label);
const instrument = (v2Speech: V2SpeechConfig) => ({ synthType: 'V2Speech', v2Speech }) as unknown as InstrumentConfig;

describe('V2 Speech instrument editor', () => {
  it.each([['V2', NEW_V2_SPEECH], ['SAM', DEFAULT_V2_SPEECH]] as const)('shows the %s voice the same controls as the drum pad editor', (name, settings) => {
    // pitch, formant shift and vowels are not the defaults, so a value put back to its default would show
    const v2Speech: V2SpeechConfig = { ...settings, singMode: true, text: 'hello', pitch: 90, formantShift: 30, vowelLoopSingle: false, vowelSequence: ['AA', 'IY'] };
    const onChange = vi.fn();
    const drumPad = show(v2Speech);
    const drumPadLabels = drumPad.knobs().map((k) => k.dataset.label);
    drumPad.unmount();
    const editor = render(<V2SpeechControls config={v2Speech} onChange={onChange} />);
    expect(labels(editor.container)).toEqual(drumPadLabels);
    expect(editor.container.textContent).not.toMatch(/SAM engine/i);
    expect(editor.getByText('Vowel Sequence')).toBeTruthy();
    // one loop control, for the SAM voice only: the vowel editor's own switch is not drawn
    expect(editor.queryAllByText('Loop Single Vowel')).toHaveLength(name === 'SAM' ? 1 : 0);
    expect(editor.queryByText('Sustain / Loop')).toBeNull();
    expect(editor.queryAllByText('Sing Mode')).toHaveLength(1);
    expect(editor.queryByText('Convert') !== null).toBe(name === 'SAM');
    expect(editor.getByLabelText('Speech Text').tagName).toBe(name === 'V2' ? 'TEXTAREA' : 'INPUT');
    editor.container.querySelector<HTMLElement>('[data-label="Speed"]')!.click();
    // strict: every other value as saved, and no engine named in a SAM voice that was saved without one
    expect(onChange.mock.calls.at(-1)![0]).toStrictEqual({ ...v2Speech, speed: 127 });
  });

  it('gives the V2 voice its own controller page and layout, and leaves the SAM ones', () => {
    const page = getNKSParametersForSynth(knobPageOf(instrument({ ...NEW_V2_SPEECH })));
    expect(page.map((p) => p.id)).toEqual(['v2Speech.ronanSpeed', 'v2Speech.formantShift', 'v2Speech.singMode', 'v2Speech.textNumber']);
    expect([page[0].name, page[0].min, page[0].max]).toEqual(['Speed', 64, 127]);
    for (const p of page) expect(routes.get(p.id), p.id).toBeDefined();
    const samPage = getNKSParametersForSynth(knobPageOf(instrument({ ...DEFAULT_V2_SPEECH })));
    expect(samPage.map((p) => p.id)).toEqual(expect.arrayContaining(['v2Speech.speed', 'v2Speech.pitch', 'v2Speech.vowelLoopSingle']));

    const keys = (v2Speech: V2SpeechConfig) => getInstrumentLayout(instrument(v2Speech))!.sections!.flatMap((s) => s.controls);
    expect(keys({ ...NEW_V2_SPEECH }).map((c) => c.key)).toEqual(['textNumber', 'speed', 'formantShift', 'singMode']);
    expect(keys({ ...NEW_V2_SPEECH })[1]).toMatchObject({ min: 64, max: 127 });
    expect(keys({ ...DEFAULT_V2_SPEECH }).map((c) => c.key)).toEqual(['speed', 'pitch', 'formantShift', 'singMode', 'vowelLoopSingle']);
  });
});
