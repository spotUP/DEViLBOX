// The Speak & Spell (MAMETMS5220) had only a knob grid (ledger PANEL-SPEAK-SYNARE, owner 2026-12-26). Its drawn panel
// must carry every row of thoughts/shared/research/speak-and-spell-parameter-audit-2026-12-26.md: each key speaks
// through the engine's own text path, each chip parameter is a control that reaches onParamChange and has a MIDI route.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

const spoken: string[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    speakMAMEChipText: (_id: number, text: string) => { spoken.push(text); return Promise.resolve(); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { HardwareUIWrapper, hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { SPEAK_AND_SPELL_GROUPS, SPEAK_AND_SPELL_ROWS } from '../SpeakAndSpellHardware';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { hasRoute } from '@/midi/performance/parameterRouter';

const CONTROLS = SPEAK_AND_SPELL_GROUPS.flatMap((g) => g.controls);
const LETTERS = SPEAK_AND_SPELL_ROWS.join('').replace("'", '').split('');

const changes: Array<[string, number]> = [];
const texts: Array<[string, string]> = [];
const panel = (parameters: Record<string, number> = {}) => render(
  <HardwareUIWrapper
    synthType="MAMETMS5220" parameters={parameters} instrumentId={1}
    onParamChange={(k, v) => changes.push([k, v])} onTextParamChange={(k, v) => texts.push([k, v])}
  />,
);
const display = (c: HTMLElement) => c.querySelector('[data-display]')?.textContent;

beforeEach(() => { spoken.length = 0; changes.length = 0; texts.length = 0; });
afterEach(cleanup);

describe('Speak & Spell drawn panel', () => {
  it('is one drawn front panel, offered beside the editor', () => {
    const { container } = panel();
    expect(container.querySelector('svg[aria-label="Speak & Spell front panel"]')).toBeTruthy();
    // Drawn with the realistic parts: thirty round keys standing out of the field, moulded knobs; static paint, no filter.
    expect(container.querySelectorAll('[data-key-cap]').length).toBe(30);
    expect(container.querySelectorAll('[fill="url(#rp-knob-side)"]').length).toBe(9);
    expect(container.querySelector('filter, [filter]')).toBeNull();
    expect(hasHardwareUI('MAMETMS5220')).toBe(true);
    // The editor alone has the text field, the vowel sequence, the presets and the ROM upload.
    expect(hardwareUIIsDefault('MAMETMS5220')).toBe(false);
  });

  it('has a control for every numeric parameter of the chip, and no other', () => {
    const numeric = CHIP_SYNTH_DEFS.MAMETMS5220.parameters.filter((p) => p.type !== 'text' && p.type !== 'vowelEditor').map((p) => p.key);
    expect(numeric.length).toBe(14);
    expect(CONTROLS.map((c) => c.key).sort()).toEqual(numeric.sort());
  });

  it.each(CONTROLS)('$name reaches the chip parameter $key and has a MIDI route', (control) => {
    const view = panel();
    if (control.kind === 'knob') {
      const knob = view.getByRole('slider', { name: control.name });
      fireEvent.keyDown(knob, { key: 'End' });
      fireEvent.keyDown(knob, { key: 'Home' });
      expect(changes).toEqual([[control.key, control.max], [control.key, control.min]]);
    } else {
      fireEvent.click(view.getByRole('button', { name: control.name }));
      expect(changes).toEqual([[control.key, control.default >= 0.5 ? 0 : 1]]);
    }
    expect(hasRoute(`tms5220.${control.key}`), control.key).toBe(true);
  });

  it('has the 26 letters', () => expect(LETTERS.length).toBe(26));

  it.each(LETTERS)('letter %s says itself and shows on the display', (letter) => {
    const view = panel();
    fireEvent.pointerDown(view.getByRole('button', { name: `Letter ${letter}` }));
    expect(spoken).toEqual([letter]);
    expect(display(view.container)).toBe(letter);
  });

  it('Enter says the typed word and stores it as the Speech Text; Repeat says it again; Erase clears', () => {
    const view = panel();
    const press = (name: string) => fireEvent.pointerDown(view.getByRole('button', { name }));
    press('Letter C'); press('Letter A'); press('Apostrophe'); press('Letter T');
    expect(display(view.container)).toBe("CA'T");
    press('Enter');
    expect(texts).toEqual([['speechText', "CA'T"]]);
    press('Repeat');
    // The apostrophe is typed, not said.
    expect(spoken).toEqual(['C', 'A', 'T', "CA'T", "CA'T"]);
    press('Erase');
    expect(display(view.container)).toBe('');
  });

  it('the display holds eight characters', () => {
    const view = panel();
    for (let i = 0; i < 10; i++) fireEvent.pointerDown(view.getByRole('button', { name: 'Letter A' }));
    expect(display(view.container)).toBe('AAAAAAAA');
  });

  it('with nothing typed, Enter and Repeat say the stored Speech Text', () => {
    const first = panel();
    fireEvent.pointerDown(first.getByRole('button', { name: 'Enter' }));
    expect(spoken).toEqual(['HELLO WORLD']);
    expect(texts).toEqual([]);
    cleanup();
    const second = panel({ speechText: 'ROBOT' } as unknown as Record<string, number>);
    fireEvent.pointerDown(second.getByRole('button', { name: 'Repeat' }));
    expect(spoken).toEqual(['HELLO WORLD', 'ROBOT']);
  });
});
