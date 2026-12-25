/**
 * Effect columns a channel shows = the columns the original editor stores, read from the importer's rows
 * (fillEffectColumnsFromData at song load), capped by the format's registry `ui.effectColumns`.
 * Before 2026-12-10 every channel without an imported count drew 2, so one-command formats showed an empty column.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern } from '@/types';
import { fillEffectColumnsFromData } from '../cellEffectSlots';
import { formatEffectColumns } from '@lib/formats/songCapabilities';
import { parseOktalyzerFile } from '../OktalyzerParser';
import { parseSTMFile } from '../STMParser';
import { parseMDLFile } from '../MDLParser';
import { parseDigiBoosterProFile } from '../DigiBoosterProParser';
import { parseMODFile } from '../MODParser';

const SONGS = join(__dirname, '../../../../../public/data/songs');
const buf = (rel: string): ArrayBuffer => { const b = readFileSync(join(SONGS, rel)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

// [format, song, parse, effect columns of the original editor]
const TABLE: Array<[string, string, (rel: string) => Promise<TrackerSong | null> | TrackerSong | null, number]> = [
  ['Oktalyzer (note, sample, one command)', 'oktalyzer/les granges brulees.okta', (r) => parseOktalyzerFile(buf(r), r), 1],
  ['Scream Tracker 2 STM (one command)', 'scream-tracker-2/slideshow i.stm', (r) => parseSTMFile(buf(r), r), 1],
  ['ProTracker-family MOD (one command)', 'startrekker-am/shortsong1.mod', (r) => parseMODFile(buf(r), r), 1],
  ['DigiTrakker MDL (two effect columns)', 'digi-trakker/rohadtjo.mdl', (r) => parseMDLFile(buf(r), r), 2],
  ['DigiBooster Pro DBM (two effect columns)', 'digibooster-pro/invisibility.dbm', (r) => parseDigiBoosterProFile(new Uint8Array(buf(r)), r), 2],
];

const shownCols = (patterns: readonly Pattern[]): number[] => patterns[0].channels.map((ch) => formatEffectColumns(ch.channelMeta?.effectCols, null));

describe('effect column count per format', () => {
  it.each(TABLE)('%s', async (_name, rel, parse, expected) => {
    const song = await parse(rel);
    expect(song).toBeTruthy();
    fillEffectColumnsFromData(song!.patterns);
    expect(Math.max(...shownCols(song!.patterns))).toBe(expected);
    // every pattern of a channel carries the same count
    for (const p of song!.patterns) p.channels.forEach((ch, i) => expect(ch.channelMeta?.effectCols).toBe(song!.patterns[0].channels[i].channelMeta?.effectCols));
  });

  it('keeps an importer-set count and gives an effect-free channel one column', () => {
    const cell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const ch = (meta?: { importedFromMOD: boolean; effectCols?: number }) => ({ id: 'c', name: 'c', rows: [cell], muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null, channelMeta: meta });
    const patterns = [{ id: 'p', name: 'p', length: 1, channels: [ch(), ch({ importedFromMOD: false, effectCols: 4 })] }] as unknown as Pattern[];
    fillEffectColumnsFromData(patterns);
    expect(patterns[0].channels.map((c) => c.channelMeta?.effectCols)).toEqual([1, 4]);
  });

  it('gives a channel whose importer counted per pattern the largest count in every pattern', () => {
    const cell = { note: 0, instrument: 0, volume: 0, effTyp: 1, eff: 1, effTyp2: 0, eff2: 0 };
    const pattern = (effectCols?: number) => ({ id: 'p', name: 'p', length: 1, channels: [{ id: 'c', name: 'c', rows: [cell], channelMeta: effectCols === undefined ? undefined : { importedFromMOD: false, effectCols } }] });
    const patterns = [pattern(2), pattern(4), pattern(), pattern(3)] as unknown as Pattern[];
    fillEffectColumnsFromData(patterns);
    expect(patterns.map((p) => p.channels[0].channelMeta?.effectCols)).toEqual([4, 4, 4, 4]);
  });
});
