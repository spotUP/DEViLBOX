/**
 * GT Ultra tutorial bound to the live app: snapshot from the stores, Show Me actions.
 * Text and checks are in gtUltraTutorial.ts.
 */
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { createGoatTrackerAdapter } from '@/lib/gtultra/gtDesignerAdapter';
import { gtUltraPlay, gtUltraStop } from '@/engine/gtultra/gtUltraTransport';
import { GT_FIRSTNOTE } from '@/components/gtultra/gtuAdapter';
import { bindTutorial } from '../tutorial';
import {
  GT_ULTRA_TUTORIAL, GT_TUTORIAL_BASS, firstPatternOf,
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

const bass = () => createGoatTrackerAdapter(GT_TUTORIAL_BASS);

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
  },
});
