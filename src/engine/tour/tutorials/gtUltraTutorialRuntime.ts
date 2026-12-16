/**
 * GT Ultra tutorial bound to the live app: snapshot from the stores, Show Me actions.
 * Text and checks are in gtUltraTutorial.ts.
 */
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { createGoatTrackerAdapter } from '@/lib/gtultra/gtDesignerAdapter';
import { allocateSequence } from '@/lib/gtultra/gtTableMemory';
import { gtUltraPlay, gtUltraStop } from '@/engine/gtultra/gtUltraTransport';
import { GT_FIRSTNOTE } from '@/components/gtultra/gtuAdapter';
import { bindTutorial } from '../tutorial';
import {
  GT_ULTRA_TUTORIAL, GT_TUTORIAL_BASS, GT_TUTORIAL_LEAD, GT_TUTORIAL_SNARE, GT_TUTORIAL_CHORD,
  GT_CMD_FUNKTEMPO, GT_CMD_TEMPO, firstPatternOf, highestOrderPattern,
  type GTTutorialSnapshot,
} from './gtUltraTutorial';

function snapshot(): GTTutorialSnapshot {
  const gt = useGTUltraStore.getState();
  return {
    editorMode: useFormatStore.getState().editorMode,
    viewMode: gt.viewMode,
    recordMode: gt.recordMode,
    playing: gt.playing,
    currentInstrument: gt.currentInstrument,
    activeTable: gt.activeTable,
    instruments: gt.instrumentData,
    tables: gt.tableData,
    orders: gt.orderData,
    patterns: gt.patternData,
  };
}

/** Write notes (semitones above the lowest GoatTracker note) every 4 rows of a channel's first pattern. */
function writeNotes(channel: number, instrument: number, semitones: number[]): void {
  const gt = useGTUltraStore.getState();
  const pattern = firstPatternOf(snapshot(), channel);
  if (!gt.engine || pattern < 0) return;
  semitones.forEach((n, i) => {
    gt.engine?.setPatternCell(pattern, i * 4, 0, GT_FIRSTNOTE + n);
    gt.engine?.setPatternCell(pattern, i * 4, 1, instrument);
  });
  gt.engine.checkpointUndo();
  gt.refreshPatternData(pattern);
}

/** Write a command on row 00 of a channel's first pattern. */
function writeCommand(channel: number, command: number, data: number): void {
  const gt = useGTUltraStore.getState();
  const pattern = firstPatternOf(snapshot(), channel);
  if (!gt.engine || pattern < 0) return;
  gt.engine.setPatternCell(pattern, 0, 2, command);
  gt.engine.setPatternCell(pattern, 0, 3, data);
  gt.engine.checkpointUndo();
  gt.refreshPatternData(pattern);
}

/** Insert order entries at a position of a channel, the same engine call the order editor makes. */
function insertOrders(channel: number, position: number, values: number[]): void {
  const gt = useGTUltraStore.getState();
  if (!gt.engine) return;
  // Insert back to front so the values end up in the given order.
  for (let k = values.length - 1; k >= 0; k--) gt.engine.insertOrder(gt.currentSong, channel, position, values[k]);
  gt.engine.checkpointUndo();
  gt.refreshAllOrders();
}

/** Show the table editor (Studio view) on one table: 0 wave, 1 pulse, 2 filter, 3 speed. */
function showTable(table: number): void {
  const gt = useGTUltraStore.getState();
  gt.setViewMode('studio');
  gt.setActiveTable(table);
}

const bass = () => createGoatTrackerAdapter(GT_TUTORIAL_BASS);
/** Pulse width 800, then stop. */
const squarePulse = () => ({ left: [0x88, 0xFF], right: [0x00, 0x00] });

export const GT_ULTRA_TUTORIAL_RUNTIME = bindTutorial(GT_ULTRA_TUTORIAL, {
  snapshot,
  subscribe: (onChange) => {
    const offGT = useGTUltraStore.subscribe(onChange);
    const offFormat = useFormatStore.subscribe(onChange);
    return () => { offGT(); offFormat(); };
  },
  showMe: {
    newSong: async () => {
      const { startNewSong } = await import('@/lib/song/startNewSong');
      await startNewSong({ kind: 'format', formatId: 'goattracker' });
    },
    recordOn: () => useGTUltraStore.getState().setRecordMode(true),
    // C-4, E-4, G-4, C-5 with the template's sawtooth
    leadNotes: () => writeNotes(0, 1, [48, 52, 55, 60]),
    play: async () => { await gtUltraPlay(); },
    stop: () => { gtUltraStop(); },
    studioView: () => useGTUltraStore.getState().setViewMode('studio'),
    selectBass: () => useGTUltraStore.getState().setCurrentInstrument(GT_TUTORIAL_BASS),
    bassEnvelope: () => bass().writeInstrument({ ad: 0x08, sr: 0xA4 }),
    bassWave: () => {
      bass().writeInstrument({ firstwave: 0x41 });
      bass().writeProgram('wave', 2, () => ({ left: [0x41, 0xFF], right: [0x00, 0x00] }));
    },
    // Width 800, up 64 ticks, down 64 ticks, loop to the second row
    bassPulse: () => {
      bass().writeProgram('pulse', 4, (ptr) => ({ left: [0x88, 0x40, 0x40, 0xFF], right: [0x00, 0x20, 0xE0, ptr + 1] }));
    },
    // C-2, C-2, G-1, A#1
    bassNotes: () => {
      useGTUltraStore.getState().setViewMode('pro');
      writeNotes(1, GT_TUTORIAL_BASS, [24, 24, 19, 22]);
    },
    // The manual's snare, plucked envelope: Attack 0, Decay 9, Sustain 0, Release 0
    snare: () => {
      const drum = createGoatTrackerAdapter(GT_TUTORIAL_SNARE);
      drum.writeInstrument({ ad: 0x09, sr: 0x00 });
      drum.writeProgram('wave', 6, () => ({ left: [0x81, 0x41, 0x41, 0x80, 0x80, 0xFF], right: [0xD0, 0xAA, 0xA4, 0xD4, 0xD1, 0x00] }));
      drum.writeProgram('pulse', 2, squarePulse);
    },
    // Major chord, one tick per note, loop to the second row
    chord: () => {
      const chord = createGoatTrackerAdapter(GT_TUTORIAL_CHORD);
      chord.writeInstrument({ ad: 0x00, sr: 0xA9 });
      chord.writeProgram('wave', 6, (ptr) => ({ left: [0x41, 0x00, 0x00, 0x00, 0x00, 0xFF], right: [0x00, 0x04, 0x07, 0x0C, 0x00, ptr + 1] }));
      chord.writeProgram('pulse', 2, squarePulse);
    },
    leadVibrato: () => {
      showTable(3);
      const lead = createGoatTrackerAdapter(GT_TUTORIAL_LEAD);
      lead.writeProgram('speed', 1, () => ({ left: [0x03], right: [0x40] }));
      lead.writeInstrument({ vibdelay: 0x10 });
    },
    // Low pass, resonance F, voice 2 (the bass channel), cutoff 40, stop
    bassFilter: () => {
      bass().writeProgram('filter', 3, () => ({ left: [0x90, 0x00, 0xFF], right: [0xF2, 0x40, 0x00] }));
    },
    // A new pattern after the first one on channel 1
    newPattern: () => {
      const s = snapshot();
      insertOrders(0, 1, [highestOrderPattern(s) + 1]);
    },
    // Channel 2: transpose +0, the bass pattern, transpose +5, the bass pattern again
    transpose: () => {
      const p = firstPatternOf(snapshot(), 1);
      if (p >= 0) insertOrders(1, 0, [0xF0, p, 0xF5]);
    },
    tempo: () => {
      useGTUltraStore.getState().setViewMode('pro');
      writeCommand(0, GT_CMD_TEMPO, 0x06);
    },
    // Speed table row 09 06 in a free row, started with command E on channel 1
    funkTempo: () => {
      const s = snapshot();
      const t = bass().readTable('speed');
      const { ptr } = allocateSequence(t.left, t.right, s.instruments.map((i) => i.speedPtr), 0, 1);
      if (ptr === 0) return;
      bass().writeTableByte('speed', 'left', ptr - 1, 0x09);
      bass().writeTableByte('speed', 'right', ptr - 1, 0x06);
      writeCommand(0, GT_CMD_FUNKTEMPO, ptr);
    },
  },
});
