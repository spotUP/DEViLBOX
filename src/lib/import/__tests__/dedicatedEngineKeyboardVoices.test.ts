/**
 * A synth instrument of a dedicated-engine song is not flattened to an empty
 * Sampler: with no PCM it keeps its native keyboard voice, so the keyboard
 * sounds. (Codified after Fred Editor: the import router flattened EVERY
 * instrument to 'Sampler'; those without PCM became an EmptySampler and the
 * keyboard went silent. Same fault hit SoundMon, Digital Mugician, Future
 * Player.)
 *
 * Table-driven over real corpus songs. `silent` counts the instruments that
 * stay a PCM-less Sampler because their format has NO keyboard voice and no
 * PCM for them (whole-song-only engines, or empty slots): nothing to play,
 * nothing faked. `voices` is the count that must keep a synth voice.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { parseModuleToSong } from '../parseModuleToSong';
import { dedicatedEngineSynthType, KEYBOARD_VOICE_SYNTHS } from '../parsers/withFallback';
import { songFile } from '@/test/songPath';

// The browser loads the edit wasm of these two from BASE_URL; here it comes from public/.
const { editModule } = vi.hoisted(() => ({
  editModule: async (dir: string, stem: string) => {
    const { readFileSync: read } = await import('fs');
    const { resolve } = await import('path');
    const at = (f: string) => resolve('public', dir, f);
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => (String(url).endsWith(`${stem}.wasm`)
      ? new Response(read(at(`${stem}.wasm`)), { status: 200, headers: { 'Content-Type': 'application/wasm' } })
      : real(url, init)));
    return (await import(/* @vite-ignore */ at(`${stem}.js`))).default({ locateFile: at });
  },
}));
vi.mock('@/engine/t0ast/t0astEditWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/t0ast/t0astEditWasm')>();
  return { ...m, t0astGrid: (b: Uint8Array) => m.t0astGrid(b, () => editModule('t0ast', 'T0astEdit')) };
});
vi.mock('@/engine/berotracker/beRoTrackerEditWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/berotracker/beRoTrackerEditWasm')>();
  return { ...m, beRoTrackerGrid: (b: Uint8Array) => m.beRoTrackerGrid(b, () => editModule('berotracker', 'BeRoTrackerEdit')) };
});

const hasPcm = (i: { sample?: { audioBuffer?: ArrayBuffer; url?: string } | null }) =>
  (i.sample?.audioBuffer?.byteLength ?? 0) > 0 || !!i.sample?.url;

// file, format, instruments that keep a voice, PCM-less instruments left silent
const CORPUS: Array<[string, string, number, number]> = [
  ['bomb jack.fred', 'Fred Editor', 6, 0],
  ['fuzzball-title.fred', 'Fred Editor', 21, 3],
  ['rebels.fred', 'Fred Editor', 9, 0],
  ['antidust.bp3', 'SoundMon 3', 2, 10],
  ['flight.dmu', 'Digital Mugician', 3, 0],
  ['hybris.fp', 'Future Player', 9, 0],
  ['imploder_drums.fp', 'Future Player', 8, 0],
  ['thanatos.ma', 'Music Assembler', 7, 0],
  ['baseheads.ma', 'Music Assembler', 5, 0],
  ['doxtro3.dss', 'Digital Sound Studio (no voice)', 0, 13],
  ['dynablaster.ast', 'Actionamics (no voice)', 0, 4],
  ['space_sound.syn', 'Synthesis (no voice)', 0, 1],
  ['crusaders1.dm', 'Delta Music 1', 0, 13],
  ['house2.mm8', 'Music Maker 8V', 15, 0],
  ['easystyleofmsx.mm4', 'Music Maker 4V', 12, 0],
  ['BeRo - popcorn.t0ast', 'T0AST', 16, 0],
  ['wonderful-dream-landscapes.brt', 'BeRoTracker', 24, 0],
];

describe('dedicated-engine synth instruments keep a keyboard voice', () => {
  it.each(CORPUS)('%s (%s): %i voices, %i silent', async (name, _fmt, voices, silent) => {
    const b = readFileSync(songFile(name));
    const song = await parseModuleToSong(new File([b], name));
    const noPcm = song.instruments.filter((i) => !hasPcm(i));
    const emptySamplers = noPcm.filter((i) => i.synthType === 'Sampler');
    const kept = noPcm.filter((i) => KEYBOARD_VOICE_SYNTHS.has(i.synthType) || i.synthType === 'FredSynth');
    expect(emptySamplers.length).toBe(silent);
    expect(kept.length).toBe(voices);
  });

  const open = (name: string) => parseModuleToSong(new File([readFileSync(songFile(name))], name));

  it('T0AST: each channel names its own instrument, and the file stores no names', async () => {
    const song = await open('BeRo - popcorn.t0ast');
    expect(song.instruments.map((i) => i.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(new Set(song.instruments.map((i) => i.name))).toEqual(new Set(['']));
    for (const p of song.patterns) expect(p.channels.map((c) => c.instrumentId)).toEqual(song.instruments.map((i) => i.id));
  });

  it('BeRoTracker: the instruments keep the numbers the cells name, gaps included', async () => {
    const song = await open('wonderful-dream-landscapes.brt');
    const ids = song.instruments.map((i) => i.id);
    expect(ids).toEqual([3, 4, 5, 6, 9, ...Array.from({ length: 19 }, (_, i) => i + 14)]);
    expect(new Set(song.instruments.map((i) => i.name))).toEqual(new Set(['']));
    const named = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.instrument))));
    named.delete(0);
    // 10, 11 and 12 are named by 15 cells and are not in the file: the replayer has nothing to play for them.
    expect([...named].filter((n) => !ids.includes(n)).sort((a, b) => a - b)).toEqual([10, 11, 12]);
  });

  it('flattening rule: PCM -> Sampler, no PCM + voice -> keeps voice, no PCM + no voice -> Sampler', () => {
    const pcm = { audioBuffer: new ArrayBuffer(8) };
    // A synth the replayer has a preview voice for keeps it even when the parser rendered PCM for it.
    expect(dedicatedEngineSynthType({ synthType: 'SoundMonSynth', sample: pcm })).toBe('SoundMonSynth');
    // ... and so do the K2 replayer voices: the PCM these parsers render is one fixed-pitch loop of the waveform
    // (an octave off, a bleep, the same pitch on every key), not the instrument.
    for (const t of ['DigMugSynth', 'DeltaMusic1Synth', 'DeltaMusic2Synth', 'SonicArrangerSynth', 'InStereo1Synth', 'InStereo2Synth', 'StartrekkerAMSynth', 'DavidWhittakerSynth']) {
      expect(dedicatedEngineSynthType({ synthType: t, sample: pcm }), t).toBe(t);
    }
    // a type without a keyboard voice is still flattened when it has PCM
    expect(dedicatedEngineSynthType({ synthType: 'DssWasmSynth', sample: pcm })).toBe('Sampler');
    expect(dedicatedEngineSynthType({ synthType: 'SoundMonSynth' })).toBe('SoundMonSynth');
    expect(dedicatedEngineSynthType({ synthType: 'DigMugSynth', sample: { audioBuffer: new ArrayBuffer(0) } })).toBe('DigMugSynth');
    expect(dedicatedEngineSynthType({ synthType: 'DssWasmSynth' })).toBe('Sampler');
    expect(dedicatedEngineSynthType({ synthType: 'FredSynth' })).toBe('FredSynth');
  });
});
