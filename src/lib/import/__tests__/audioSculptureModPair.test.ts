/**
 * An Audio Sculpture song saved as `<name>.mod` + `<name>.mod.as` (Forni/m.mod: FLT4 module, ST1.2 bank header).
 * The `.as` bank is the marker: the pair loads as Audio Sculpture, and the bank is never a song by itself
 * (owner report 2026-12-08: m.mod loaded as ProTracker, m.mod.as went to UADE alone, ret=-1).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { resolveCompanions, companionFilesIn, partnerlessFilesIn } from '../companionResolver';
import { tryRouteFormat } from '../parsers/AmigaFormatParsers';
import { getInstrumentSynthInfo } from '@constants/synthCategories';
import type { FormatEnginePreferences } from '@/stores/useSettingsStore';
import { AS_BANK_SIZE } from '@/engine/startrekker-am/stamNtBlock';
import { addUadeCompanion, type UadeWasm } from '@/engine/uade/uadeWasmInstance';
import { openUade, PAULA_CHUNK } from '@/engine/__tests__/gridOracle';

const dir = resolve(__dirname, '../../../../public/data/songs/audio-sculpture/Forni');
const ab = (f: string): ArrayBuffer => {
  const b = readFileSync(resolve(dir, f));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('Forni m.mod + m.mod.as is one Audio Sculpture song', () => {
  const listing = { siblings: ['m.mod', 'm.mod.as'] };

  it('pairs the module with its bank, and the bank is no song', () => {
    expect(resolveCompanions('m.mod', listing).companions).toContain('m.mod.as');
    expect(companionFilesIn(listing)).toContain('m.mod.as');
    expect(partnerlessFilesIn({ siblings: ['m.mod.as'] })).toContain('m.mod.as');
  });

  // The bank header says "ST1.2 ModuleINFO", so the song is labelled StarTrekker AM by content (owner decision).
  it('routes the pair to the AM loader, labelled by the bank header', async () => {
    const bank = ab('m.mod.as');
    const song = await tryRouteFormat(ab('m.mod'), 'm.mod', 'm.mod', {} as FormatEnginePreferences, 0, undefined,
      new Map([['m.mod.as', bank]]));
    expect(song?.name).toMatch(/\[StarTrekker AM\]$/);
    const am = song!.instruments.filter((i) => i.synthType === 'StartrekkerAMSynth');
    expect(am.length).toBeGreaterThan(0);
    for (const inst of am) expect(getInstrumentSynthInfo(inst).name).toBe('StarTrekker AM');
    expect((song as { uadeCompanionFiles?: Map<string, ArrayBuffer> }).uadeCompanionFiles?.has('m.mod.as')).toBe(true);
  });

  // The 4104-byte ST1.2 bank has no macro area; ASREPLAY's E (start macro) ran leftover bytes from 4000, the song went
  // silent and ended after 240 chunks. The bank UADE gets has the empty macro area, so the whole song plays at level.
  it('plays the whole song at normal level on UADE', async () => {
    const song = await tryRouteFormat(ab('m.mod'), 'm.mod', 'm.mod', {} as FormatEnginePreferences, 0, undefined,
      new Map([['m.mod.as', ab('m.mod.as')]]));
    const bank = (song as { uadeCompanionFiles?: Map<string, ArrayBuffer> }).uadeCompanionFiles!.get('m.mod.as')!;
    expect(bank.byteLength).toBe(AS_BANK_SIZE);
    const mod = await openUade() as unknown as UadeWasm & Record<string, (...a: number[]) => number>;
    addUadeCompanion(mod, 'm.mod.as', bank, 'test');
    const bytes = new Uint8Array(ab('m.mod'));
    const ptr = mod._malloc(bytes.length); mod.HEAPU8.set(bytes, ptr);
    const hint = mod._malloc(64); mod.stringToUTF8('m.mod', hint, 64);
    mod._uade_wasm_stop(); mod._uade_wasm_set_looping(0); mod._uade_wasm_set_one_subsong(1);
    expect(mod._uade_wasm_load(ptr, bytes.length, hint)).toBe(0);
    const buf = mod._malloc(PAULA_CHUNK * 4);
    let chunks = 0, sum = 0, n = 0;
    for (; chunks < 3000; chunks++) {
      if (mod._uade_wasm_render(buf, buf, PAULA_CHUNK) <= 0) break;
      for (const v of new Float32Array(mod.HEAPU8.buffer, buf, PAULA_CHUNK)) { sum += v * v; n++; }
    }
    mod._uade_wasm_stop();
    expect(chunks).toBe(3000); // 30 s and still playing (was 240)
    expect(Math.sqrt(sum / n)).toBeGreaterThan(0.05); // was 0
  }, 120000);
});
