/** The main effects plate of the Up Rough Ting desktop view: many effects on at once, All Off, the Send trap said in words, every knob there once. */
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { tingEffectOn, tingValue, withOnlyTingEffect, withTingEffect } from '@engine/upRoughTing/upRoughTingKit';
import { UpRoughTingDesktop, type UpRoughTingDesktopProps } from '../up-rough-ting/UpRoughTingDesktop';

const KNOBS = ['delayTime', 'delayFeedback', 'reverbSize', 'reverbColour', 'distortionDrive', 'distortionColour', 'chorusRate', 'chorusFeedback', 'filterCutoff', 'filterResonance', 'compressorDrive', 'compressorSpeed', 'phaserRate', 'phaserFeedback'];
const voice: UpRoughTingDesktopProps['voice'] = {
  preset: 0, slot: 1, playing: false, microphone: false, shaking: false, level: 0.5, handle: 0,
  onPreset: () => {}, onSlot: () => {}, onPlay: () => {}, onMicrophone: () => {}, onShake: () => {}, onLevel: () => {}, onHandle: () => {},
};
const display: UpRoughTingDesktopProps['display'] = { lines: ['one'], readout: '1', readoutKind: 'Sound', page: 0, pages: 1, groupLevels: [1, 1, 1, 1], groupSounding: [false, false, false, false], loaded: true, noSoundYet: false };

let config: UpRoughTingConfig = {};
const Desk: React.FC<{ start?: UpRoughTingConfig }> = ({ start = {} }) => {
  const [now, setNow] = useState(start);
  useEffect(() => { config = now; });
  return <UpRoughTingDesktop config={now} change={(edit) => setNow(edit)} pad={0} onChoosePad={() => {}} sounding={[0, 0, 0, 0]} onTapPads={() => {}} onPad={() => {}} onNote={() => {}} onKeys={() => {}}
    onSoundList={() => {}} onLoad={() => {}} display={display} playing={false} recording={false} voice={voice} />;
};
const plate = () => screen.getByRole('group', { name: 'Main effects' });
const key = (name: string) => within(plate()).getByRole('button', { name });
const on = (name: string) => key(name).getAttribute('aria-pressed') === 'true';
const sliders = (root: Element, row: string) => [...root.querySelectorAll(`[data-row="${row}"] [role="slider"], [data-row="${row}"][role="slider"]`)];

afterEach(cleanup);

describe('Up Rough Ting main effects plate', () => {
  it('keeps the helpers of the contract: one bit per effect, an old config plays the one that `effect` names', () => {
    expect(tingEffectOn({ master: { 0: { effect: 4 } } }, 4)).toBe(true);
    const two = withTingEffect({ master: { 0: { effect: 4 } } }, 1, true);
    expect([tingEffectOn(two, 1), tingEffectOn(two, 4), tingValue(two, 'master', 0, 'effects')]).toEqual([true, true, 0b1001]);
    expect(tingValue(withOnlyTingEffect(two, 7), 'master', 0, 'effects')).toBe(1 << 6);
    expect(withTingEffect(two, 8, true)).toBe(two);
  });

  it('has two effects on at once, and switching one off keeps the other', () => {
    render(<Desk />);
    fireEvent.click(key('Main effect Distortion'));
    fireEvent.click(key('Main effect Delay'));
    expect([on('Main effect Distortion'), on('Main effect Delay'), on('Main effect Reverb')]).toEqual([true, true, false]);
    expect(tingValue(config, 'master', 0, 'effects')).toBe(0b101);
    fireEvent.click(key('Main effect Distortion'));
    expect([on('Main effect Distortion'), on('Main effect Delay')]).toEqual([false, true]);
  });

  it('switches the whole chain off with All Off', () => {
    render(<Desk start={{ master: { 0: { effects: 0b1111111 } } }} />);
    expect(on('All main effects off')).toBe(false);
    fireEvent.click(key('All main effects off'));
    expect(tingValue(config, 'master', 0, 'effects')).toBe(0);
    expect(on('All main effects off')).toBe(true);
  });

  it('says in words when an effect is on and every Send is at 0, and its Send knobs are the ones of the banks', () => {
    const { container } = render(<Desk />);
    const notice = () => container.querySelector('[data-send-notice]');
    expect(notice()).toBeNull();
    fireEvent.click(key('Main effect Chorus'));
    expect(notice()?.textContent).toMatch(/every Send is at 0/);
    const sends = sliders(plate(), 'group.effectSend');
    expect(sends).toHaveLength(4);
    fireEvent.keyDown(sends[2], { key: 'ArrowUp' });
    const sent = tingValue(config, 'group', 2, 'effectSend');
    expect(sent).toBeGreaterThan(0);
    expect(notice()).toBeNull();
    // the same value in the plate and in the plate of bank C
    const all = sliders(container, 'group.effectSend').map((el) => el.getAttribute('aria-valuenow'));
    expect(all.filter((v) => v === sends[2].getAttribute('aria-valuenow') && v !== all[0])).toHaveLength(2);
  });

  it('has all 14 knobs once, in the order of the chain, usable while the effect is off, and the drawing follows them', () => {
    const { container } = render(<Desk />);
    for (const k of KNOBS) expect(sliders(container, `master.${k}`), k).toHaveLength(1);
    expect([...plate().querySelectorAll('[data-effect-drawing]')].map((el) => el.getAttribute('data-effect-drawing'))).toEqual(['3', '6', '5', '7', '4', '1', '2']);
    for (const [kind, k] of [[1, 'delayTime'], [1, 'delayFeedback'], [2, 'reverbSize'], [2, 'reverbColour'], [3, 'distortionDrive'], [3, 'distortionColour'], [4, 'chorusRate'], [4, 'chorusFeedback'],
      [5, 'filterCutoff'], [5, 'filterResonance'], [6, 'compressorDrive'], [6, 'compressorSpeed'], [7, 'phaserRate'], [7, 'phaserFeedback']] as const) {
      const drawn = () => plate().querySelector(`[data-effect-drawing="${kind}"]`)!.innerHTML;
      const before = drawn();
      fireEvent.keyDown(sliders(container, `master.${k}`)[0], { key: 'End' });
      expect(tingValue(config, 'master', 0, k), k).toBe(255);
      expect(drawn(), k).not.toBe(before);
    }
    expect(tingValue(config, 'master', 0, 'effects')).toBe(0);
  });
});
