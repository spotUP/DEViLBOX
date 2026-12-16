import { describe, it, expect, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import {
  compileSid303, sid303Names, sid303LegatoCommand, DEFAULT_SID303, SID303_ORIGINAL_GATETIMER, type Sid303Config,
} from '../sid303';

/** Hash of compileSid303 + sid303Names over a config matrix, taken from the compiler before the original toggle existed (81c3d13246),
 *  re-taken when the 8580 (model 1) envelope became the exponential 303 decay (sid303EnvOffset8580); the toggle-off output is unchanged. */
const BEFORE_TOGGLE = '0678879a4e9e2925e06ba7412c80bc08678cce4e385c2b6c45d25c9dc4cd453a';
const outputHash = (extra: Partial<Sid303Config>) => {
  const cfgs = [DEFAULT_SID303, { ...DEFAULT_SID303, waveform: 'square' as const, gateLength: 0.4, cutoff: 0.3 }, { ...DEFAULT_SID303, gateLength: 0, slideTime: 1, accent: 1 }]
    .map((c) => ({ ...c, ...extra }));
  const out = cfgs.flatMap((c) => [0, 1, 2].map((v) => [compileSid303(c, 1, 1 << v), compileSid303(c, 0, 1 << v, 60), sid303Names(c, v)]));
  return createHash('sha256').update(JSON.stringify(out)).digest('hex');
};

describe('SID 303 original gate and slide', () => {
  it('toggle off compiles byte for byte as before the toggle', () => {
    expect(outputHash({})).toBe(BEFORE_TOGGLE);
  });

  it('toggle on: every voice holds the gate in the wave table; the name carries the flag', () => {
    const patch = compileSid303({ ...DEFAULT_SID303, gateLength: 0.2, original: true }, 1);
    for (const v of patch.voices) expect(v.wave.left).toEqual([0x21, 0xff]);
    expect(sid303Names({ ...DEFAULT_SID303, original: true }, 2)[1].slice(-1)).toBe('A'); // 8 | voice 2
    expect(SID303_ORIGINAL_GATETIMER & 0xc0).toBe(0x80); // gate-off on, hard restart off
  });

  describe('empty instrument column slides', () => {
    const names = (original: boolean) => sid303Names({ ...DEFAULT_SID303, original }, 0);
    const setInstruments = (original: boolean) => {
      const data = Array.from({ length: 64 }, () => ({ name: '', speedPtr: 0 }));
      names(original).forEach((name, i) => { data[4 + i] = { name, speedPtr: i === 0 ? 7 : 0 }; });
      useGTUltraStore.setState({ instrumentData: data as unknown as ReturnType<typeof useGTUltraStore.getState>['instrumentData'] });
    };
    // rows: 0 = C-3 with instrument 05 (the set's accent), 1 = empty, 2 = D-3 with no instrument
    const pattern = () => ({ length: 4, data: new Uint8Array([0x84, 5, 0, 0, 0xbd, 0, 0, 0, 0x86, 0, 0, 0, 0xbd, 0, 0, 0]) });
    beforeEach(() => setInstruments(true));

    it('writes command 3 with the set speed pointer', () => {
      expect(sid303LegatoCommand(pattern(), 2)).toEqual({ command: 3, data: 7 });
    });
    it('leaves rows alone that have an instrument, a command or no note, and sets with the toggle off', () => {
      const p = pattern();
      expect(sid303LegatoCommand(p, 0)).toBeUndefined();
      expect(sid303LegatoCommand(p, 1)).toBeUndefined();
      p.data[2 * 4 + 2] = 0x0a;
      expect(sid303LegatoCommand(p, 2)).toBeUndefined();
      setInstruments(false);
      expect(sid303LegatoCommand(pattern(), 2)).toBeUndefined();
    });
  });
});
