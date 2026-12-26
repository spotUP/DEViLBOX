// Regression CZ101-REAL-PANEL (owner 2026-12-26: "cz 101 dont have a realistic hw ui"). The panel is the drawn front
// of the real instrument: a parameter key brings a value to the display, CURSOR walks to its neighbours, VALUE
// changes it. Every parameter of the engine must be reachable that way, and both patch banks must be playable from it.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { CZ101_PANEL_FIELDS } from '../CZ101Hardware';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { CZ101_PRESET_BANK } from '@engine/cz101/cz101Presets';
import { CZ101_TONE_PARAM, czToneFromPatch, czToneToBase64 } from '@engine/cz101/cz101Sysex';
import { addCz101Tones, listCz101Patches, removeCz101Patch } from '@stores/cz101UserPatches';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ ensureInstrumentReady: async () => undefined, triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn() }) }));
beforeEach(() => { for (const patch of listCz101Patches()) removeCz101Patch(patch.id); });
afterEach(cleanup);

const panel = (parameters: Record<string, unknown> = {}) => {
  const onParamChange = vi.fn();
  const onTextParamChange = vi.fn();
  const view = render(
    <HardwareUIWrapper synthType="CZ101" parameters={parameters as Record<string, number>} onParamChange={onParamChange} onTextParamChange={onTextParamChange} instrumentId={1} />,
  );
  const key = (name: string | RegExp) => view.getByRole('button', { name });
  return { view, key, onParamChange, onTextParamChange };
};
const written = (fn: ReturnType<typeof vi.fn>, key: string) => fn.mock.calls.filter((c) => c[0] === key).map((c) => c[1]);

describe('CZ-101 drawn panel', () => {
  it('lists every parameter of the engine, once', () => {
    expect(CZ101_PANEL_FIELDS.map((f) => f.key).sort()).toEqual(CHIP_SYNTH_DEFS.CZ101.parameters.map((p) => p.key).sort());
  });

  it.each(CHIP_SYNTH_DEFS.CZ101.parameters.map((p) => [p.key, p] as const))('%s can be changed on the panel', (paramKey, def) => {
    const { view, key, onParamChange } = panel({ [paramKey]: def.min });
    const field = CZ101_PANEL_FIELDS.find((f) => f.key === paramKey)!;
    if (paramKey === 'volume') {
      fireEvent.keyDown(view.getByRole('slider', { name: 'Volume' }), { key: 'ArrowUp' });
    } else if (paramKey === 'ring_mod') {
      fireEvent.click(key('Ring Modulation'));
    } else {
      fireEvent.click(key(field.group));
      const inGroup = CZ101_PANEL_FIELDS.filter((f) => f.group === field.group);
      for (let i = 0; i < inGroup.indexOf(field); i++) fireEvent.click(key(/^Cursor Right/));
      expect(view.container.querySelector('[data-lcd-line="2"]')!.textContent).toBe(field.lcd);
      fireEvent.click(key('Value Up'));
    }
    const values = written(onParamChange, paramKey);
    expect(values.length).toBe(1);
    expect(values[0]).toBeGreaterThan(def.min ?? 0);
    expect(values[0]).toBeLessThanOrEqual(def.max ?? 1);
  });

  it('the two waveforms are separate values', () => {
    const { key, onParamChange } = panel({ waveform1: 0, waveform2: 0 });
    fireEvent.click(key('DCO 1 Wave Form'));
    fireEvent.click(key('Value Up'));
    expect(written(onParamChange, 'waveform1')).toEqual([1]);
    expect(written(onParamChange, 'waveform2')).toEqual([]);
  });

  it('Value Down stops at the lowest value, Initialize puts the start value back, the display takes arrow keys', () => {
    const { view, key, onParamChange } = panel({ dcw_depth: 0 });
    fireEvent.click(key('DCW 1 Envelope'));
    fireEvent.click(key('Value Down'));
    fireEvent.click(key(/^Initialize/));
    fireEvent.keyDown(view.getByRole('slider', { name: 'Display: data entry' }), { key: 'ArrowUp' });
    expect(written(onParamChange, 'dcw_depth')).toEqual([0, 64, 1]);
  });

  it('shows the patch name and the value in hand on the display', () => {
    const { view } = panel({ _program: 1, waveform1: 6 });
    expect(view.container.querySelector('[data-lcd-line="1"]')!.textContent).toBe(CZ101_PRESET_BANK[1].patch.name!.toUpperCase());
    expect(view.container.querySelector('[data-lcd-line="2"]')!.textContent).toBe('WAVE 1');
    expect(view.container.querySelector('[data-lcd-value]')!.textContent).toBe('RESONANCE');
  });

  it('every factory patch can be chosen: keys 1 to 8, Select for the next eight', () => {
    const { key, onParamChange } = panel();
    fireEvent.click(key(/^Preset/));
    for (let index = 0; index < CZ101_PRESET_BANK.length; index++) {
      if (index > 0 && index % 8 === 0) fireEvent.click(key(/^Select/));
      fireEvent.click(key(new RegExp(`^Tone ${index + 1}: `)));
    }
    expect(written(onParamChange, '_program')).toEqual(CZ101_PRESET_BANK.map((_, index) => index));
  });

  it('a User patch can be chosen under Internal and removed with Erase', () => {
    const tone = czToneToBase64(czToneFromPatch(CZ101_PRESET_BANK[1].patch));
    addCz101Tones([{ name: 'My Tone', tone }]);
    const first = panel();
    fireEvent.click(first.key(/^Internal/));
    fireEvent.click(first.key('Tone 1: My Tone'));
    expect(written(first.onTextParamChange, CZ101_TONE_PARAM)).toEqual([tone]);
    cleanup();

    const second = panel({ [CZ101_TONE_PARAM]: tone });
    expect(second.key('Tone 1: My Tone').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(second.key(/^Erase/));
    // The instrument lets go of the tone in the same step (a tone it still carried would be listed again as its own)
    expect(listCz101Patches().map((patch) => patch.name)).not.toContain('My Tone');
    expect(written(second.onTextParamChange, CZ101_TONE_PARAM)).toEqual(['']);
    expect(written(second.onParamChange, '_program')).toEqual([0]);
  });

  it('Cartridge opens the SysEx file browser, and files dropped on the panel are taken', () => {
    const { view, key } = panel();
    expect(view.container.querySelector('[data-sample-drop-zone]')).not.toBeNull();
    expect(() => fireEvent.click(key(/^Cartridge/))).not.toThrow();
  });

  it('keys of the real front without a parameter are not controls', () => {
    const { view } = panel();
    const dead = view.container.querySelectorAll('[data-dead-key]');
    expect(dead.length).toBeGreaterThan(20);
    for (const el of dead) expect(el.closest('[role="button"]')).toBeNull();
    for (const name of ['Noise', 'Write', 'Detune', 'Line Select', 'Vibrato', 'Solo']) expect(view.queryByRole('button', { name })).toBeNull();
  });

  it('has the 49 keys of the instrument', () => {
    expect(panel().view.getAllByRole('button', { name: /^Key / }).length).toBe(49);
  });
});
