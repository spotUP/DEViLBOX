/**
 * TD3SysExEncoder - Encode patterns to TD-3 SysEx format
 *
 * F0 00 20 32 00 01 0A 78, group, pattern, 00 00, the 110-byte pattern record, F7.
 * The record is the one a .seq file holds: layout and sources in TD3PatternLoader.
 */

import type { TD3PatternData } from '../types';
import { TD3_SYSEX } from '../types';
import { encodeTD3Record, TD3_RECORD_SIZE } from '@/lib/import/TD3PatternLoader';

/**
 * Build a complete SysEx message for sending a pattern to TD-3
 */
export function encodePattern(data: TD3PatternData): Uint8Array {
  // Validate inputs
  const group = Math.max(0, Math.min(3, data.group));
  const pattern = Math.max(0, Math.min(15, data.pattern));

  const message = new Uint8Array(TD3_SYSEX.HEADER.length + 5 + TD3_RECORD_SIZE + 1);
  let offset = TD3_SYSEX.HEADER.length;
  message.set(TD3_SYSEX.HEADER, 0);
  message[offset++] = TD3_SYSEX.CMD_SEND_PATTERN;
  message[offset++] = group;
  message[offset++] = pattern;
  // "Always observed as 0x0000" (303patterns.com/td3-midi.html); Acid-Injector sends the same.
  message[offset++] = 0x00;
  message[offset++] = 0x00;
  encodeTD3Record(data, message, offset);
  message[offset + TD3_RECORD_SIZE] = TD3_SYSEX.FOOTER;
  return message;
}

/**
 * Build a pattern request SysEx message
 */
export function encodePatternRequest(group: number, pattern: number): Uint8Array {
  const g = Math.max(0, Math.min(3, group));
  const p = Math.max(0, Math.min(15, pattern));

  const message = new Uint8Array(TD3_SYSEX.HEADER.length + 4);

  message.set(TD3_SYSEX.HEADER, 0);
  message[TD3_SYSEX.HEADER.length] = TD3_SYSEX.CMD_REQUEST_PATTERN;
  message[TD3_SYSEX.HEADER.length + 1] = g;
  message[TD3_SYSEX.HEADER.length + 2] = p;
  message[TD3_SYSEX.HEADER.length + 3] = TD3_SYSEX.FOOTER;

  return message;
}

/**
 * Get human-readable pattern location string
 */
export function formatPatternLocation(group: number, pattern: number): string {
  const groupLetter = ['A', 'B', 'C', 'D'][group] || '?';
  const patternNum = (pattern % 8) + 1;
  const bank = pattern < 8 ? 'A' : 'B';
  return `${groupLetter}${bank}${patternNum}`;
}
