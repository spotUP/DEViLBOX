/**
 * DirkBialluchEncoder.ts - Dirk Bialluch pattern-data encoder. The carrier rows (DirkBialluchParser.ts) hold the
 * pattern data one byte per row in the Rob Hubbard carrier fields (cutoff = 1, period = byte), so encoding is the
 * Rob Hubbard concatenation under its own format id.
 */
import type { TrackerCell } from '@/types';
import { registerVariableEncoder, type VariableLengthEncoder } from '../UADEPatternEncoder';
import { encodeRobHubbardPattern } from './RobHubbardEncoder';

export const dirkBialluchEncoder: VariableLengthEncoder = {
  formatId: 'dirkBialluch',
  encodePattern: (rows: TrackerCell[]) => encodeRobHubbardPattern(rows),
};

registerVariableEncoder(dirkBialluchEncoder);
