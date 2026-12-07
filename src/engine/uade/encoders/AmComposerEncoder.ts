/**
 * AmComposerEncoder.ts - AM-Composer note-stream encoder. A voice's carrier rows (AmComposerParser.ts) hold its note
 * stream one byte per row in the Rob Hubbard carrier fields (cutoff = 1, period = byte), so encoding is the Rob
 * Hubbard concatenation under its own format id.
 */
import type { TrackerCell } from '@/types';
import { registerVariableEncoder, type VariableLengthEncoder } from '../UADEPatternEncoder';
import { encodeRobHubbardPattern } from './RobHubbardEncoder';

export const amComposerEncoder: VariableLengthEncoder = {
  formatId: 'amComposer',
  encodePattern: (rows: TrackerCell[]) => encodeRobHubbardPattern(rows),
};

registerVariableEncoder(amComposerEncoder);
