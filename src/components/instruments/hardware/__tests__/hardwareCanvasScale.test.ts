/**
 * Odin2 on a phone was a 67 x 52 px picture: its canvas fitted a box by width AND height, and in the phone's
 * faceplate frame that box is only as high as what is in it. Dexed, Helm, OB-Xf and Surge fit the same way.
 * In the frame the canvas fits the frame's width; off it, the box as before.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hardwareCanvasScale } from '../hardwareCanvasScale';

const sized = (el: HTMLElement, width: number, height: number) => {
  Object.defineProperty(el, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: height, configurable: true });
  return el;
};

afterEach(() => { document.body.innerHTML = ''; });

describe('size of a synth\'s own drawn editor', () => {
  it('in the phone\'s faceplate frame it fits the frame\'s width, whatever height its box has', () => {
    const frame = sized(document.createElement('div'), 390, 420);
    frame.setAttribute('data-faceplate-frame', '');
    const box = sized(document.createElement('div'), 390, 52); // as high as the "Loading" line
    frame.appendChild(box);
    document.body.appendChild(frame);
    // Odin2 is 800 x 614: 67 x 52 before, 390 x 299 now
    expect(Math.floor(800 * hardwareCanvasScale(box, 800, 614))).toBe(390);
    expect(Math.floor(614 * hardwareCanvasScale(box, 800, 614))).toBe(299);
  });

  it('under the frame\'s zoom the box is narrower, and the canvas keeps the frame\'s width', () => {
    const frame = sized(document.createElement('div'), 390, 420);
    frame.setAttribute('data-faceplate-frame', '');
    const box = sized(document.createElement('div'), 260, 200); // zoom 1.5
    frame.appendChild(box);
    document.body.appendChild(frame);
    expect(hardwareCanvasScale(box, 800, 614)).toBeCloseTo(390 / 800);
  });

  it('on the desktop it fits its box by width and by height, as before', () => {
    const box = sized(document.createElement('div'), 1600, 614);
    document.body.appendChild(box);
    expect(hardwareCanvasScale(box, 800, 614)).toBe(1);
    sized(box, 400, 2000);
    expect(hardwareCanvasScale(box, 800, 614)).toBe(0.5);
  });

  it.each(['Dexed', 'Helm', 'OBXf', 'Odin2', 'Surge'])('%s uses it and no fit of its own', (name) => {
    const src = readFileSync(join(process.cwd(), 'src/components/instruments/hardware', `${name}HardwareUI.tsx`), 'utf-8');
    expect(src).toContain('const s = hardwareCanvasScale(container, ');
    expect(src).not.toMatch(/Math\.min\(cw \/ \w+, ch \/ \w+\)/);
  });
});
