/**
 * The AdPlug New Song template has no notes, so the WASM extractor returns
 * null for it. loadAdPlugFile must then open it through the TS parser
 * (editable, with its OPL instrument) instead of the read-only streaming
 * player. This pins both halves of that gate.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { detectFormatFromContent } from '@/lib/import/FormatRegistry';
import { parseAdPlugFile } from '@/lib/import/formats/AdPlugParser';

describe('AdPlug blank New Song template', () => {
  const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/templates/adplug.rad')));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

  it('routes to the TS parser', () => {
    expect(detectFormatFromContent('adplug.rad', bytes)?.nativeParser?.parseFn).toBe('parseAdPlugFile');
  });

  it('parses editable with an OPL instrument and no notes', () => {
    const song = parseAdPlugFile(buffer, 'adplug.rad');
    expect(song).toBeTruthy();
    expect(song!.instruments.length).toBeGreaterThan(0);
    expect(song!.instruments[0].synthType).toBe('OPL3');
    const notes = song!.patterns.flatMap(p => p.channels.flatMap(c => c.rows)).filter(r => r.note > 0 && r.note < 97);
    expect(notes.length).toBe(0);
  });
});
