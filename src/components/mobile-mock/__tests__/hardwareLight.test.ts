import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { lchToHex } from '@stores/instrumentCategoryColors';
import { lightRig, POOL_PEAK } from '../hardwareLight';
import { measureRoom, roomEllipse } from '../roomLight';

const hex = (rgb: number[]): string => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const luminance = (color: string): number => contrastRatio(color, '#000000') * 0.05 - 0.05;
/** The brightest the casing gets: the lightest paint base under the peak of the lamp's pool. */
const litCasing = (washRgb: string): string => hex(washRgb.split(' ').map((v, i) => [0x13, 0x13, 0x18][i] * (1 - POOL_PEAK) + Number(v) * POOL_PEAK));

// Every 10 degrees of hue at the lightness the resolver may hand over, dark blue included, plus neutral.
const SOURCES: (string | null)[] = [null, '#808080', '#1b2a8f', ...Array.from({ length: 36 }, (_, i) => lchToHex(0.7, 0.1, i * 10) ?? '#808080')];

describe('hardware light rig', () => {
  it('keeps print and values readable on the brightest lit casing for every light colour', () => {
    for (const source of SOURCES) {
      const rig = lightRig(source);
      const casing = litCasing(rig['--hwl-wash-rgb']);
      expect(contrastRatio(rig['--hwl-ink'], casing), `ink, light ${source}`).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(rig['--hwl-ink-dim'], casing), `values, light ${source}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives a dark colour as much light as a bright one', () => {
    const lums = SOURCES.map((source) => luminance(lightRig(source)['--hwl-key']));
    expect(Math.min(...lums)).toBeGreaterThan(0.4);
  });

  it('treats a grey as the neutral night', () => {
    expect(lightRig('#808080')).toEqual(lightRig(null));
  });
});

describe('one room, one lamp', () => {
  const place = (el: HTMLElement, left: number, top: number, width: number, height: number): HTMLElement => {
    el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });
    return el;
  };
  const read = (el: HTMLElement): string[] => ['--hwl-w', '--hwl-h', '--hwl-ox', '--hwl-oy'].map((p) => el.style.getPropertyValue(p));

  it('gives every lit surface the same room and its own place in it', () => {
    const room = place(document.createElement('div'), 10, 20, 1170, 800);
    const near = place(document.createElement('div'), 10, 20, 390, 300);
    const far = place(document.createElement('div'), 790, 420, 390, 300);
    near.className = 'db303-top';
    far.className = 'hwl-rack';
    room.append(near, far);
    measureRoom(room);
    expect(read(near)).toEqual(['1170px', '800px', '0px', '0px']);
    expect(read(far)).toEqual(['1170px', '800px', '780px', '400px']);
  });

  it('places the pool by the room, and by the surface itself until the room is measured', () => {
    const pool = roomEllipse(0.9, 1.3, 0.1, 0, 'red,blue');
    expect(pool).toContain('calc(var(--hwl-w,100%)*0.1 - var(--hwl-ox,0px))');
    expect(pool).toContain('calc(var(--hwl-h,100%)*1.3)');
  });
});
