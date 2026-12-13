/**
 * Online MIDI Loriciel loads need the SMPL.<tune> bank beside MIDI.<tune>. The client lists the
 * Modland directory (/modland/list reads modland_files), so the bank must be INDEXED. It was dropped:
 * 'MIDI-Loriciel' was not in the folder whitelist and only the MIDI. prefix is a registered song name,
 * so the live list showed the MIDI. files alone (2026-12-13).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../db/database', () => ({ default: {} }));

import { parseAllmodsLine } from './modlandAllmods';
import { companionPathsIn } from './modlandCompanions';

describe('Modland index keeps a MIDI Loriciel SMPL bank beside its song', () => {
  it('indexes both halves and flags only the bank as companion', () => {
    const lines = [
      '1\tMIDI-Loriciel/Christophe Zurfluh/MIDI.Entity L0',
      '2\tMIDI-Loriciel/Christophe Zurfluh/SMPL.Entity L0',
    ];
    const entries = lines.map((l) => parseAllmodsLine(l));
    expect(entries.map((e) => e?.filename)).toEqual(['MIDI.Entity L0', 'SMPL.Entity L0']);
    const companions = companionPathsIn(entries.map((e) => ({ format: e!.format, author: e!.author, filename: e!.filename })));
    expect([...companions]).toEqual(['pub/modules/MIDI-Loriciel/Christophe Zurfluh/SMPL.Entity L0']);
  });
});
