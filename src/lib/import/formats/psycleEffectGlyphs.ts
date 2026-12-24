/**
 * Psycle commands as the vendored cpsycle player reads them (cpsycle-lib/audio/src/patternevent.h and sequencer.c
 * execute_global_commands). The grid writes them as hex (effectNotation 'furnace'). 0x79-0x7C are the note bytes of tweak
 * and MIDI rows; they sit in the second command column, with the parameter index as their value. Every number not listed
 * goes to the row's machine, which gives it its own meaning.
 */
export const PSYCLE_EFFECTS: Readonly<Record<number, { name: string; meaning: string }>> = {
  0xf0: { name: 'arpeggio', meaning: '' },
  0xf1: { name: 'gate', meaning: '' },
  0xf2: { name: 'break to line', meaning: 'line of the next order position' },
  0xf3: { name: 'jump to order', meaning: 'order position' },
  0xf8: { name: 'set panning', meaning: '' },
  0xfa: { name: 'retrigger, continued', meaning: '' },
  0xfb: { name: 'retrigger', meaning: '' },
  0xfc: { name: 'set volume', meaning: '' },
  0xfd: { name: 'note delay', meaning: '' },
  0xfe: { name: 'extended', meaning: '01-0F = lines per beat, B0 = loop start, B1-BF = loop back 1-15 times, D1-DF = the row lasts 1-15 rows, D0 = no row delay, F0-FF = fine row delay' },
  0xff: { name: 'set tempo', meaning: 'beats per minute' },
  0x79: { name: 'second column: tweak', meaning: 'parameter index; the first column holds the 16-bit value' },
  0x7a: { name: 'second column: old tweak', meaning: 'parameter index; the first column holds the 16-bit value' },
  0x7b: { name: 'second column: MIDI controller', meaning: '' },
  0x7c: { name: 'second column: tweak slide', meaning: 'parameter index; the first column holds the 16-bit value' },
};
