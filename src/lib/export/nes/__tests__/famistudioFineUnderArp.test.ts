import { describe, expect, it } from 'vitest';
import { arpFrom } from '../famistudioSong';

describe('FamiStudio export: E5xx on a no-note row under a running instrument arp', () => {
  it('arpFrom rotates a looping arp to its phase and holds the last step of a one-shot arp', () => {
    expect(arpFrom({ vals: [0, 4, 7, 12], loop: 0 }, 1)).toEqual({ vals: [4, 7, 12, 0], loop: 0 });
    expect(arpFrom({ vals: [0, 4, 7, 12], loop: 0 }, 6)).toEqual({ vals: [7, 12, 0, 4], loop: 0 });
    expect(arpFrom({ vals: [12, 0, 4, 7], loop: 1 }, 1)).toEqual({ vals: [0, 4, 7], loop: 0 });
    expect(arpFrom({ vals: [12, 0, 4, 7], loop: 1 }, 5)).toEqual({ vals: [4, 7, 0], loop: 0 });
    expect(arpFrom({ vals: [12, 7, 0], loop: -1 }, 1)).toEqual({ vals: [7, 0], loop: -1 });
    expect(arpFrom({ vals: [12, 7, 0], loop: -1 }, 9)).toEqual({ vals: [0], loop: -1 });
  });
  // The envelope rebuilt on the E5 row is checked in ../../__tests__/famistudioSong.test.ts.
});
