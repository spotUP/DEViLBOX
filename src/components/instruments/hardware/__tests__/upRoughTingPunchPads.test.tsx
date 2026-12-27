/** The punch pads of the Up Rough Ting desktop view: a held pad sends rising pressure, letting go and leaving send 0, right-click keeps it on, the two empty keys send nothing. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { UP_ROUGH_TING_PUNCHES, type UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { UpRoughTingDesktop, type UpRoughTingDesktopProps } from '../up-rough-ting/UpRoughTingDesktop';

const CONFIG: UpRoughTingConfig = {};
const voice: UpRoughTingDesktopProps['voice'] = {
  preset: 0, slot: 1, playing: false, microphone: false, shaking: false, level: 0.5, handle: 0,
  onPreset: () => {}, onSlot: () => {}, onPlay: () => {}, onMicrophone: () => {}, onShake: () => {}, onLevel: () => {}, onHandle: () => {},
};
const display: UpRoughTingDesktopProps['display'] = { lines: ['one'], readout: '1', readoutKind: 'Sound', page: 0, pages: 1, groupLevels: [1, 1, 1, 1], groupSounding: [false, false, false, false], loaded: true, noSoundYet: false };
const punch = vi.fn<(punch: number, pressure: number) => void>();
const desk = () => render(<UpRoughTingDesktop config={CONFIG} change={() => {}} pad={0} onChoosePad={() => {}} sounding={[0, 0, 0, 0]} onTapPads={() => {}} onPad={() => {}} onNote={() => {}} onKeys={() => {}}
  onSoundList={() => {}} onLoad={() => {}} display={display} playing={false} recording={false} voice={voice} onPunch={punch} />);
const key = (name: string): HTMLElement => screen.getByRole('button', { name: new RegExp(`^${name}: hold`) });
const sent = (): [number, number][] => punch.mock.calls.map(([p, v]) => [p, v]);
const wait = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms); }); };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); punch.mockClear(); });

describe('Up Rough Ting punch pads', () => {
  it('a held pad sends 64 at once, rising to 255 in 1.5 s, each value once, and 0 when let go', () => {
    desk();
    fireEvent.pointerDown(key('Pitch Fall'));
    expect(sent()).toEqual([[1, 64]]);
    expect(key('Pitch Fall').getAttribute('aria-pressed')).toBe('true');
    wait(750);
    const half = sent().at(-1)![1];
    expect(half).toBeGreaterThan(140);
    expect(half).toBeLessThan(180);
    wait(1000);
    expect(sent().at(-1)).toEqual([1, 255]);
    const rising = sent().map(([, v]) => v);
    expect(rising).toEqual([...new Set(rising)].sort((a, b) => a - b));
    // about 30 a second, and nothing more once it is full
    expect(rising.length).toBeGreaterThan(35);
    expect(rising.length).toBeLessThan(50);
    wait(500);
    expect(sent().at(-1)).toEqual([1, 255]);
    expect(sent()).toHaveLength(rising.length);
    fireEvent.pointerUp(key('Pitch Fall'));
    expect(sent().at(-1)).toEqual([1, 0]);
    expect(key('Pitch Fall').getAttribute('aria-pressed')).toBe('false');
    wait(500);
    expect(sent().at(-1)).toEqual([1, 0]);
  });

  it('the keyboard holds a pad, a lost pointer and a lost window let it go', () => {
    desk();
    fireEvent.keyDown(key('Stutter'), { key: 'Enter' });
    fireEvent.keyUp(key('Stutter'), { key: 'Enter' });
    expect(sent()).toEqual([[0, 64], [0, 0]]);
    fireEvent.pointerDown(key('Low Pass'));
    fireEvent.pointerCancel(key('Low Pass'));
    expect(sent().slice(2)).toEqual([[3, 64], [3, 0]]);
    fireEvent.pointerDown(key('High Pass'));
    fireEvent.blur(window);
    expect(sent().slice(4)).toEqual([[4, 64], [4, 0]]);
  });

  it('a pen sends its own pressure instead of the time held', () => {
    desk();
    fireEvent.pointerDown(key('Tape Slow'), { pointerType: 'pen', pressure: 0.2 });
    fireEvent.pointerMove(key('Tape Slow'), { pointerType: 'pen', pressure: 0.8 });
    wait(400);
    expect(sent()).toEqual([[7, 64], [7, 51], [7, 204]]);
  });

  it('right-click keeps a pad on until the next right-click', () => {
    desk();
    const pad = key('Beat Repeat');
    // a right-click as the browser sends it: down, menu, up
    fireEvent.pointerDown(pad, { button: 2 }); fireEvent.contextMenu(pad); fireEvent.pointerUp(pad, { button: 2 });
    wait(200);
    expect(sent().some(([, v]) => v === 0)).toBe(false);
    expect(pad.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerDown(pad); fireEvent.pointerUp(pad);
    fireEvent.blur(window);
    expect(sent().some(([, v]) => v === 0)).toBe(false);
    fireEvent.pointerDown(pad, { button: 2 }); fireEvent.contextMenu(pad); fireEvent.pointerUp(pad, { button: 2 });
    expect(sent().at(-1)).toEqual([6, 0]);
    expect(pad.getAttribute('aria-pressed')).toBe('false');
  });

  it('leaving the view lets every pad go, held or kept', () => {
    const { unmount } = desk();
    fireEvent.pointerDown(key('Stutter'));
    fireEvent.contextMenu(key('Octave Shift'));
    punch.mockClear();
    unmount();
    expect(sent().sort()).toEqual([[0, 0], [9, 0]]);
    wait(500);
    expect(sent()).toHaveLength(2);
  });

  it('has ten punches; the keys 0 and Enter are empty, are no buttons and send nothing', () => {
    const { container } = desk();
    expect(UP_ROUGH_TING_PUNCHES).toHaveLength(10);
    expect(container.querySelectorAll('[data-punch]')).toHaveLength(10);
    const empty = [...container.querySelectorAll('[data-punch-empty]')];
    expect(empty).toHaveLength(2);
    for (const el of empty) {
      expect(el.getAttribute('role')).toBeNull();
      expect(el.querySelector('[role="button"]')).toBeNull();
      fireEvent.pointerDown(el); fireEvent.contextMenu(el); fireEvent.keyDown(el, { key: 'Enter' }); fireEvent.pointerUp(el);
    }
    wait(200);
    expect(sent()).toEqual([]);
    // no key of the plate carries the "no sound yet" ring
    expect(container.querySelectorAll('[data-punch] [data-ring]')).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Punch effects' }).querySelectorAll('[data-ring]')).toHaveLength(0);
  });
});
