/**
 * TD3SysExDecoder - Decode TD-3 SysEx pattern data
 *
 * Decodes pattern data received from the TD-3 back into usable format.
 */

import type { TD3PatternData } from '../types';
import { TD3_SYSEX } from '../types';
import { decodeTD3Record, TD3_RECORD_SIZE } from '@/lib/import/TD3PatternLoader';

/**
 * Validate SysEx message is a TD-3 pattern
 */
export function validateTD3PatternSysEx(data: Uint8Array): { valid: boolean; error?: string } {
  // Check minimum length
  if (data.length < TD3_SYSEX.HEADER.length + 5) {
    return { valid: false, error: 'Message too short' };
  }

  // Check header
  for (let i = 0; i < TD3_SYSEX.HEADER.length; i++) {
    if (data[i] !== TD3_SYSEX.HEADER[i]) {
      return { valid: false, error: 'Invalid TD-3 header' };
    }
  }

  // Check command byte
  const command = data[TD3_SYSEX.HEADER.length];
  if (command !== TD3_SYSEX.CMD_SEND_PATTERN) {
    return { valid: false, error: `Invalid command: expected ${TD3_SYSEX.CMD_SEND_PATTERN}, got ${command}` };
  }

  // Check footer
  if (data[data.length - 1] !== TD3_SYSEX.FOOTER) {
    return { valid: false, error: 'Invalid SysEx footer' };
  }

  return { valid: true };
}

/**
 * Decode a TD-3 pattern SysEx message
 */
export function decodePattern(data: Uint8Array): TD3PatternData | null {
  const validation = validateTD3PatternSysEx(data);
  if (!validation.valid) {
    console.warn('[TD3SysExDecoder]', validation.error);
    return null;
  }

  // Calculate offsets (after header + command byte)
  const baseOffset = TD3_SYSEX.HEADER.length + 1;

  // Extract group and pattern
  const group = data[baseOffset];
  const pattern = data[baseOffset + 1];

  // Two bytes 00 00, then the 110-byte record shared with the .seq file (TD3PatternLoader: layout and sources).
  if (data.length < baseOffset + 4 + TD3_RECORD_SIZE + 1) {
    console.warn('[TD3SysExDecoder] Message too short for a pattern record');
    return null;
  }
  const { steps, triplet, activeSteps } = decodeTD3Record(data, baseOffset + 4);

  return {
    group,
    pattern,
    steps,
    triplet,
    activeSteps,
  };
}

/**
 * Check if a SysEx message is a TD-3 pattern response
 */
export function isTD3PatternResponse(data: Uint8Array): boolean {
  if (data.length < TD3_SYSEX.HEADER.length + 2) {
    return false;
  }

  // Check header
  for (let i = 0; i < TD3_SYSEX.HEADER.length; i++) {
    if (data[i] !== TD3_SYSEX.HEADER[i]) {
      return false;
    }
  }

  // Check command
  return data[TD3_SYSEX.HEADER.length] === TD3_SYSEX.CMD_SEND_PATTERN;
}

/**
 * Extract pattern location from SysEx data
 */
export function extractPatternLocation(data: Uint8Array): { group: number; pattern: number } | null {
  if (!isTD3PatternResponse(data)) {
    return null;
  }

  const baseOffset = TD3_SYSEX.HEADER.length + 1;
  return {
    group: data[baseOffset],
    pattern: data[baseOffset + 1],
  };
}
