/**
 * useGridPattern - Hook to sync grid sequencer state with TrackerCell[]
 *
 * Provides a bidirectional mapping between the grid view's step-based format
 * and the tracker's TrackerCell format.
 */

import { useState, useCallback, useMemo } from 'react';
import { useTrackerStore } from '../stores/useTrackerStore';
import type { TrackerCell } from '@typedefs/tracker';
import { keyNoteValue, noteValueToPitch } from '@/lib/tracker/noteValue';
import { cellHasTd3Flag, td3FlagToggle, TD3_FLAG_KEYS, TD3_FLAG_TIE, type Td3FlagKey } from '@engine/td3Step';

// Note names for the grid (one octave)
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export interface GridStep {
  noteIndex: number | null;  // 0-11 (C to B), null = rest
  octaveShift: number;       // -1, 0, or 1 (relative to base octave like db303)
  accent: boolean;           // Louder note, filter opens more
  slide: boolean;            // Glide pitch from previous note (no envelope retrigger)
  tie: boolean;              // Note sustains from previous step (previous row carries TD-3 command 5; this row's own note is not played)
  mute: boolean;             // TT-303: Silent step (data preserved)
  hammer: boolean;           // TT-303: Legato without pitch glide
  velocity: number;          // 0-127 (MIDI velocity)
}

export interface GridPattern {
  steps: GridStep[];
  baseOctave: number;
  length: number;
}

const EMPTY_STEP: GridStep = {
  noteIndex: null,
  octaveShift: 0,
  accent: false,
  slide: false,
  tie: false,
  mute: false,
  hammer: false,
  velocity: 100, // Default velocity
};

/**
 * Parse tracker note (numeric XM format) to grid format
 */
function parseTrackerNote(xmNote: number, baseOctave: number): { noteIndex: number; octaveShift: number } | null {
  // Skip empty (0) and note-off (97)
  if (!xmNote || xmNote === 0 || xmNote === 97) {
    return null;
  }

  // From the stored value, never a note-name string: "C-3" has a dash that reads as a minus sign.
  const p = noteValueToPitch(xmNote);
  if (p === null) return null;
  const noteIndex = (((p - 1) % 12) + 12) % 12;
  const octave = Math.floor((p - 1) / 12);

  const octaveShift = octave - baseOctave;

  // Clamp to valid range
  if (octaveShift < -1 || octaveShift > 1) {
    // Out of grid range - still return but clamped
    return { noteIndex, octaveShift: Math.max(-1, Math.min(1, octaveShift)) };
  }

  return { noteIndex, octaveShift };
}

/**
 * Convert grid step to tracker note (numeric XM format)
 */
function gridStepToTrackerNote(step: GridStep, baseOctave: number): number {
  if (step.noteIndex === null) {
    return 0; // Empty cell
  }

  return keyNoteValue(NOTE_NAMES[step.noteIndex], baseOctave + step.octaveShift);
}

/**
 * Convert TrackerCell[] to GridPattern
 */
export function trackerCellsToGrid(cells: TrackerCell[], baseOctave: number, maxSteps: number): GridPattern {
  const steps: GridStep[] = [];

  for (let i = 0; i < maxSteps; i++) {
    const cell = cells[i];

    if (!cell) {
      steps.push({ ...EMPTY_STEP });
      continue;
    }

    const parsed = parseTrackerNote(cell.note, baseOctave);

    steps.push({
      noteIndex: parsed?.noteIndex ?? null,
      octaveShift: parsed?.octaveShift ?? 0,
      accent: cellHasTd3Flag(cell, 1),
      slide: cellHasTd3Flag(cell, 2),
      tie: i > 0 && cellHasTd3Flag(cells[i - 1], TD3_FLAG_TIE),
      mute: cellHasTd3Flag(cell, 3),    // TT-303 mute flag
      hammer: cellHasTd3Flag(cell, 4),  // TT-303 hammer flag
      velocity: cell.volume ?? 100, // Convert volume (0-64) to velocity (0-127) - or use as-is if already MIDI velocity
    });
  }

  return {
    steps,
    baseOctave,
    length: maxSteps,
  };
}

/**
 * Convert GridPattern to TrackerCell[]
 * 
 * DB303 BEHAVIOR: A REST (empty step) immediately releases the note.
 * We insert note-off (97) on REST steps that follow gated notes.
 */
export function gridToTrackerCells(pattern: GridPattern, instrumentId: number = 1): TrackerCell[] {
  let lastGatedStepIndex = -1;
  
  return pattern.steps.map((step, index) => {
    const hasNote = step.noteIndex !== null;
    let note = gridStepToTrackerNote(step, pattern.baseOctave);
    
    // DB303 behavior: REST after a gated note releases immediately
    if (!hasNote && !step.tie && lastGatedStepIndex >= 0) {
      note = 97; // Note-off
    }
    
    // Track gated steps for note-off insertion
    if (hasNote) {
      lastGatedStepIndex = index;
    }
    
    // Convert velocity to XM volume (0-127 -> 0x10-0x50)
    const volumeValue = hasNote ? Math.round((step.velocity / 127) * 64) : 0;
    const volume = hasNote ? 0x10 + volumeValue : 0;

    // Each command in its own column (accent flag1, slide flag2, mute flag3, hammer flag4), tie
    // (5) in the first free one. A row holds 5 when the NEXT step is tied (TD3PatternLoader convention).
    const flags: Partial<Record<Td3FlagKey, number>> = {};
    const commands = [step.accent && 1, step.slide && 2, step.mute && 3, step.hammer && 4, pattern.steps[index + 1]?.tie && TD3_FLAG_TIE];
    commands.forEach((c, i) => {
      if (!c) return;
      const key = TD3_FLAG_KEYS[i] !== undefined && flags[TD3_FLAG_KEYS[i]] === undefined ? TD3_FLAG_KEYS[i] : TD3_FLAG_KEYS.find((k) => flags[k] === undefined);
      if (key) flags[key] = c;
    });
    const { flag1, flag2, flag3, flag4 } = flags;

    return {
      note,
      instrument: hasNote ? instrumentId : 0, // Use instrumentId for notes, 0 for empty/note-off cells
      volume,
      effTyp: 0,
      eff: 0,
      effTyp2: 0,
      eff2: 0,
      flag1,
      flag2,
      flag3,
      flag4,
    };
  });
}

export type GridPatternApi = ReturnType<typeof useGridPattern>;

/**
 * The keys of a step that holds a note, the same in both views of the grid: A accent, S slide, T tie, M mute,
 * H hammer, O octave (0, +1, -1), V velocity back to 100, + and - velocity by 10. True when `key` was one of them.
 */
export function gridStepKey(
  key: string, stepIndex: number, step: GridStep | undefined,
  grid: Pick<GridPatternApi, 'toggleAccent' | 'toggleSlide' | 'toggleTie' | 'toggleMute' | 'toggleHammer' | 'setOctaveShift' | 'setVelocity'>,
): boolean {
  const octave = step?.octaveShift ?? 0;
  const velocity = step?.velocity ?? 100;
  switch (key.toLowerCase()) {
    case 'a': grid.toggleAccent(stepIndex); return true;
    case 's': grid.toggleSlide(stepIndex); return true;
    case 't': grid.toggleTie(stepIndex); return true;
    case 'm': grid.toggleMute(stepIndex); return true;
    case 'h': grid.toggleHammer(stepIndex); return true;
    case 'o': grid.setOctaveShift(stepIndex, octave === 0 ? 1 : octave === 1 ? -1 : 0); return true;
    case 'v': grid.setVelocity(stepIndex, 100); return true;
    case '+': case '=': grid.setVelocity(stepIndex, Math.min(127, velocity + 10)); return true;
    case '-': case '_': grid.setVelocity(stepIndex, Math.max(1, velocity - 10)); return true;
    default: return false;
  }
}

/**
 * Hook to manage grid pattern state
 */
export function useGridPattern(channelIndex: number) {
  const patterns = useTrackerStore((s) => s.patterns);
  const currentPatternIndex = useTrackerStore((s) => s.currentPatternIndex);
  const setCell = useTrackerStore((s) => s.setCell);
  const resizePattern = useTrackerStore((s) => s.resizePattern);
  const resizeAllPatterns = useTrackerStore((s) => s.resizeAllPatterns);
  const [baseOctave, setBaseOctave] = useState(3);

  const currentPattern = patterns[currentPatternIndex];
  const channel = currentPattern?.channels[channelIndex];
  const cells = channel?.rows || [];

  // Get maxSteps from actual pattern length
  const maxSteps = currentPattern?.length || 16;

  // Update pattern length when maxSteps changes
  const setMaxSteps = useCallback(
    (newLength: number) => {
      resizePattern(currentPatternIndex, newLength);
    },
    [currentPatternIndex, resizePattern]
  );

  // Convert cells to grid format
  const gridPattern = useMemo(() => {
    return trackerCellsToGrid(cells, baseOctave, maxSteps);
  }, [cells, baseOctave, maxSteps]);

  // Set note at step
  const setNote = useCallback(
    (stepIndex: number, noteIndex: number | null, octaveShift: number = 0) => {
      if (stepIndex < 0 || stepIndex >= maxSteps) return;

      const note =
        noteIndex !== null
          ? gridStepToTrackerNote({ noteIndex, octaveShift, accent: false, slide: false, tie: false, mute: false, hammer: false, velocity: 100 }, baseOctave)
          : 0; // 0 = empty cell

      // When setting a note, ensure instrument is set if currently 0 (no instrument)
      const currentCell = cells[stepIndex];
      const currentInstrument = currentCell?.instrument || 0;

      // If note is being set (not cleared) and current instrument is 0, use channel default or 1
      if (note !== 0 && currentInstrument === 0) {
        const instrument = channel?.instrumentId ?? 1;
        setCell(channelIndex, stepIndex, { note, instrument });
      } else {
        setCell(channelIndex, stepIndex, { note });
      }
    },
    [channelIndex, setCell, baseOctave, maxSteps, cells, channel]
  );

  // Toggle accent at step
  const toggleAccent = useCallback(
    (stepIndex: number) => {
      if (stepIndex < 0 || stepIndex >= cells.length) return;
      setCell(channelIndex, stepIndex, td3FlagToggle(cells[stepIndex], 1, 'flag1'));
    },
    [channelIndex, cells, setCell]
  );

  // Toggle slide at step
  const toggleSlide = useCallback(
    (stepIndex: number) => {
      if (stepIndex < 0 || stepIndex >= cells.length) return;
      setCell(channelIndex, stepIndex, td3FlagToggle(cells[stepIndex], 2, 'flag2'));
    },
    [channelIndex, cells, setCell]
  );

  // Tie at step i = the previous row carries command 5 (the held note runs into step i). Step 0 has no previous row.
  const toggleTie = useCallback(
    (stepIndex: number) => {
      if (stepIndex < 1 || stepIndex >= cells.length) return;
      const prev = cells[stepIndex - 1];
      const free = TD3_FLAG_KEYS.find((k) => !prev?.[k]) ?? 'flag4';
      setCell(channelIndex, stepIndex - 1, td3FlagToggle(prev, TD3_FLAG_TIE, free));
    },
    [channelIndex, cells, setCell]
  );

  // Toggle octave shift at step
  const setOctaveShift = useCallback(
    (stepIndex: number, shift: number) => {
      if (stepIndex < 0 || stepIndex >= cells.length) return;

      const cell = cells[stepIndex];
      if (!cell?.note) return;

      const parsed = parseTrackerNote(cell.note, baseOctave);
      if (!parsed) return;

      // Calculate new note with shifted octave
      const newNote = gridStepToTrackerNote(
        { noteIndex: parsed.noteIndex, octaveShift: shift, accent: false, slide: false, tie: false, mute: false, hammer: false, velocity: 100 },
        baseOctave
      );

      setCell(channelIndex, stepIndex, { note: newNote });
    },
    [channelIndex, cells, setCell, baseOctave]
  );

  // Clear step
  const clearStep = useCallback(
    (stepIndex: number) => {
      if (stepIndex < 0 || stepIndex >= maxSteps) return;
      setCell(channelIndex, stepIndex, { note: 0, flag1: 0, flag2: 0, flag3: 0, flag4: 0 }); // 0 = empty cell
    },
    [channelIndex, setCell, maxSteps]
  );

  // Clear all steps
  const clearAll = useCallback(() => {
    for (let i = 0; i < maxSteps; i++) {
      setCell(channelIndex, i, { note: 0, flag1: 0, flag2: 0, flag3: 0, flag4: 0 }); // 0 = empty cell
    }
  }, [channelIndex, setCell, maxSteps]);

  // Set velocity at step
  const setVelocity = useCallback(
    (stepIndex: number, velocity: number) => {
      if (stepIndex < 0 || stepIndex >= cells.length) return;
      const clampedVelocity = Math.max(0, Math.min(127, velocity));
      setCell(channelIndex, stepIndex, { volume: clampedVelocity });
    },
    [channelIndex, cells, setCell]
  );

  // Toggle mute at step (TT-303 extension: silent step, data preserved)
  const toggleMute = useCallback(
    (stepIndex: number) => {
      if (stepIndex < 0 || stepIndex >= cells.length) return;
      setCell(channelIndex, stepIndex, td3FlagToggle(cells[stepIndex], 3, 'flag3'));
    },
    [channelIndex, cells, setCell]
  );

  // Toggle hammer at step (TT-303 extension: legato without pitch glide)
  const toggleHammer = useCallback(
    (stepIndex: number) => {
      if (stepIndex < 0 || stepIndex >= cells.length) return;
      setCell(channelIndex, stepIndex, td3FlagToggle(cells[stepIndex], 4, 'flag4'));
    },
    [channelIndex, cells, setCell]
  );

  return {
    gridPattern,
    baseOctave,
    setBaseOctave,
    maxSteps,
    setMaxSteps,
    resizeAllPatterns,
    setNote,
    toggleAccent,
    toggleSlide,
    toggleTie,
    toggleMute,
    toggleHammer,
    setOctaveShift,
    setVelocity,
    clearStep,
    clearAll,
  };
}
