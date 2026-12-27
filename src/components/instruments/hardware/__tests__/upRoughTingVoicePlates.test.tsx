/** The voice section of the desktop view: drawn plates that hold every control of the voice table once, change the one config, and fit the widths the desk is drawn at. */
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { TING_VOICE_EFFECTS, TING_VOICE_PARAMS } from '@engine/upRoughTing/upRoughTingVoice';
import { TING_DESKTOP_FROM, UpRoughTingDesktop, type UpRoughTingDesktopProps } from '../up-rough-ting/UpRoughTingDesktop';
import { UpRoughTingVoicePlates, tingVoiceLayout } from '../up-rough-ting/UpRoughTingVoicePlates';

const SOUNDS = [1, 2].map((number) => ({ number, name: `sound ${number}`, rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) }));
const START: UpRoughTingConfig = { pad: { 0: { sound: 1 } }, sounds: SOUNDS };
const voice: UpRoughTingDesktopProps['voice'] = {
  preset: 0, slot: 1, playing: false, microphone: false, shaking: false, level: 0.5, handle: 0,
  onPreset: vi.fn(), onSlot: vi.fn(), onPlay: vi.fn(), onMicrophone: vi.fn(), onShake: vi.fn(), onLevel: vi.fn(), onHandle: vi.fn(),
};
const display: UpRoughTingDesktopProps['display'] = { lines: ['one'], readout: '1', readoutKind: 'Sound', page: 0, pages: 1, groupLevels: [1, 1, 1, 1], groupSounding: [false, false, false, false], loaded: true, noSoundYet: false };

let config: UpRoughTingConfig = {};
/** `config` is what the last change made: set it to the start before a render. */
const Desk: React.FC<{ start?: UpRoughTingConfig }> = ({ start = START }) => {
  const [now, setNow] = useState(start);
  return <UpRoughTingDesktop config={now} change={(edit) => { config = edit(config); setNow(config); }} pad={0} onChoosePad={() => {}} sounding={[0, 0, 0, 0]} onTapPads={() => {}} onPad={() => {}} onNote={() => {}} onKeys={() => {}}
    onSoundList={() => {}} onLoad={() => {}} display={display} playing={false} recording={false} voice={voice} />;
};
const Plates: React.FC<{ width: number; start?: UpRoughTingConfig }> = ({ width, start = START }) => {
  const [now, setNow] = useState(start);
  return <UpRoughTingVoicePlates config={now} change={(edit) => { config = edit(config); setNow(config); }} voice={voice} width={width} />;
};
const turn = (container: HTMLElement, id: string, key = 'ArrowUp'): void => { fireEvent.keyDown(container.querySelector(`[data-voice="${id}"] [role="slider"]`)!, { key }); };
const press = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })); };
/** the five controls the drawn microphone holds, by the names it gives them */
const ON_MICROPHONE: Record<string, [role: string, name: RegExp]> = {
  preset: ['button', /^Voice Preset:/], slot: ['button', /^Voice Sample:/], level: ['slider', /^Voice Level$/], handle: ['slider', /^Handle$/], shake: ['button', /^Shake$/],
};

afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); });

describe('Up Rough Ting voice section in the desktop view', () => {
  it('has each of the 26 controls of the voice table once, and no form parts of the app', () => {
    config = START;
    const { container } = render(<Desk />);
    expect(TING_VOICE_PARAMS.length).toBe(26);
    const count = (key: string): number => (ON_MICROPHONE[key] ? screen.getAllByRole(ON_MICROPHONE[key][0], { name: ON_MICROPHONE[key][1] }).length : container.querySelectorAll(`[data-voice="${key}"]`).length);
    expect(TING_VOICE_PARAMS.filter((p) => count(p.key) !== 1).map((p) => p.key)).toEqual([]);
    // the keys of the microphone that are no table row
    expect(screen.getAllByRole('button', { name: 'Microphone' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Play Voice Sample' })).toHaveLength(1);
    // drawn, in the case of the desk: no select, input or app button, and the old editor is not mounted
    const plates = container.querySelector('[data-voice-plates]')!;
    expect(plates.querySelectorAll('select, input, button, [data-voice-editor]')).toHaveLength(0);
    expect(container.querySelector('[data-voice-editor]')).toBeNull();
    // every effect can be added, each mover has target, parameter and depth
    expect(screen.getAllByRole('button', { name: /^Add effect / })).toHaveLength(TING_VOICE_EFFECTS.length - 1);
    for (const mover of ['handle', 'shake', 'lfo']) for (const part of ['target', 'parameter', 'depth']) expect(container.querySelectorAll(`[data-voice="${mover}.${part}"] [role="slider"]`)).toHaveLength(1);
  });

  it('a change reaches the config: values, slots, the chain and what the handle moves', () => {
    config = START;
    const { container } = render(<Desk />);
    turn(container, 'inputGain', 'End');
    turn(container, 'inputSend', 'End');
    expect(config.voice?.values).toMatchObject({ inputGain: 255, inputSend: 255 });
    press('LFO Shape Sawtooth');
    turn(container, 'lfoPhase', 'End');
    expect(config.voice?.values).toMatchObject({ lfoShape: 2, lfoPhase: 10000 });
    // the sound knob stores the number of the sound, the last of the list here
    turn(container, 'sound3', 'End');
    turn(container, 'playMode3', 'End');
    turn(container, 'duck3', 'End');
    press('Loop of Slot 3');
    expect(config.voice?.values).toMatchObject({ sound3: 2, playMode3: 2, duck3: 10000, loop3: 1 });
    // the sound in a slot brought the Sample row it is heard through
    expect(config.voice?.rows?.map((r) => r.effect)).toEqual([10]);
    press('Remove row 1');

    press('Add effect Delay');
    press('Add effect Reverb');
    expect(config.voice?.rows?.map((r) => r.effect)).toEqual([8, 6]);
    expect(container.querySelectorAll('[data-voice-row="0"] [role="slider"]')).toHaveLength(2 + 8);
    turn(container, '0.echo', 'End');
    expect(config.voice?.rows?.[0].values).toMatchObject({ 5: 10000 });
    turn(container, '1.bus', 'End');
    expect(config.voice?.rows?.[1].bus).toBe(2);
    press('Move row 2 up');
    expect(config.voice?.rows?.map((r) => r.effect)).toEqual([6, 8]);
    // Up on the first row is there and moves nothing
    press('Move row 1 up');
    expect(config.voice?.rows?.map((r) => r.effect)).toEqual([6, 8]);

    // handle: Nothing, LFO, row 1, row 2
    turn(container, 'handle.target', 'End');
    turn(container, 'handle.parameter', 'End');
    turn(container, 'handle.depth', 'End');
    expect(config.voice?.handle).toMatchObject({ row: 1, param: 7 });
    expect(config.voice?.handle?.depth).toBeGreaterThan(0);
    press('Remove row 1');
    expect(config.voice?.rows?.map((r) => r.effect)).toEqual([8]);
    turn(container, '0.effect', 'Home');
    expect(config.voice?.rows?.map((r) => r.effect)).toEqual([1]);
  });

  it('fits the desk at a 1150 pixel window, at the narrowest the desk is drawn, and wide', () => {
    const narrowest = TING_DESKTOP_FROM - 40;
    for (const width of [narrowest, 1150, 1500]) {
      const L = tingVoiceLayout(width);
      // room for three knobs and a key per sample, three knobs per mover, the longest effect name on a key, two-line print under a chain knob
      expect(L.slot).toBeGreaterThanOrEqual(160);
      expect(L.mover).toBeGreaterThanOrEqual(170);
      expect(L.add - 5).toBeGreaterThanOrEqual(84);
      expect(L.param).toBeGreaterThanOrEqual(60);
      config = { ...START, voice: { rows: [{ effect: 8 }] } };
      const { container } = render(<Plates width={width} start={config} />);
      const widths = [...container.querySelectorAll('[data-voice-plates] svg[role="group"]')].map((svg) => Number(svg.getAttribute('width')));
      // the microphone drawing (250 wide, in its well) and the three plates
      expect(widths).toEqual([250, L.right, L.right, L.inner]);
      expect(262 + 8 + L.right).toBeLessThanOrEqual(L.inner);
      // the last knob of the longest effect stays left of the row's keys
      expect(300 + L.param * 8).toBeLessThanOrEqual(L.inner - 172 - 8);
      cleanup();
    }
  });
});
