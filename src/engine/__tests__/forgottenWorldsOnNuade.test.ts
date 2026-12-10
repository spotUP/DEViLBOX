/**
 * FW-NUADE-DEFAULT: Forgotten Worlds plays on nuade by default (owner 2026-12-10, verdictRules.OWNER_PREFERS_NUADE).
 * UADE's ForgottenWorlds_Game player renders "forgotten worlds intro.fw" silent (uade-3.05 doc/BUGS 2005-10-29);
 * nuade plays it from the first second. A replace row, so the owner rule must win over the replace verdict.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NUADE_FORMATS } from '../nuade/nuadeFormats';
import { NuadeHeadless } from '../nuade/nuadeHeadless';
import { setNuadeProbe } from '../nuade/nuadeProbe';
import { ROOT } from './workletHarness';

// Same stand-in as nuadePlaysFormats: UADE's scan needs a browser (FW has its own parser, this only guards a fallback).
vi.mock('@lib/import/formats/UADEParser', () => ({ parseUADEFile: vi.fn(async () => { throw new Error('UADE scan not expected'); }) }));

const INTRO = 'public/data/songs/forgotten-worlds/forgotten worlds intro.fw';

describe('Forgotten Worlds defaults to nuade', () => {
  let headless: NuadeHeadless;
  beforeAll(async () => {
    headless = await NuadeHeadless.create();
    setNuadeProbe(async (id, bytes, name) => headless.probeWith(id, bytes, name));
  }, 60_000);

  it('the table puts the replace row on nuade by the owner decision', () => {
    const row = NUADE_FORMATS.forgottenworlds!;
    expect(row.role).toBe('replace');
    expect(row.defaultEngine).toBe('nuade');
    expect(row.ownerDecision).toMatch(/owner 2026-12-10/);
    expect(row.heldBecause).toBeUndefined();
  });

  it('a default load of intro.fw plays on Nuade and keeps the Forgotten Worlds grid', async () => {
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const { playingEngineFor } = await import('../replayer/NativeEngineRouting');
    const bytes = readFileSync(resolve(ROOT, INTRO));
    const song = await parseModuleToSong(new File([new Uint8Array(bytes)], 'forgotten worlds intro.fw'), 0);
    expect(song.nuadePlayerId).toBe('forgottenworlds');
    expect(song.uadeEditableFileData, 'UADE does not play it').toBeUndefined();
    expect(playingEngineFor(song)).toBe('Nuade');
    // The FW parser's grid (player ticks) stays: the nuade tick follow maps onto it.
    expect(song.uadePatternLayout?.formatId).toBe('forgottenWorlds');
    expect(song.patterns.some((p) => p.channels.some((c) => c.rows.some((r) => r.note > 0)))).toBe(true);
  }, 60_000);

  it('nuade renders intro.fw audible in the first 2 s (UADE is silent there)', () => {
    headless.open(new Uint8Array(readFileSync(resolve(ROOT, INTRO))), 'forgotten worlds intro.fw', 'forgottenworlds');
    expect(headless.start(0)).toBe(true);
    const { stereo } = headless.render(48000 * 2);
    let peak = 0;
    for (const s of stereo) peak = Math.max(peak, Math.abs(s));
    headless.close();
    expect(peak).toBeGreaterThan(0.05);
  });
});
