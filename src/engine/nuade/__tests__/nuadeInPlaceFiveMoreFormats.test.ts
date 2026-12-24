/**
 * NUADE-IN-PLACE-OTHER-FORMATS: a note edit in a TomyTracker, FashionTracker, DSC, EarAche or Fred song goes into the
 * playing module (nw_module_replace, nuade-wasm/patches/0020) instead of opening and catching up a second song.
 *
 * Real Nuade.worklet.js and Nuade.wasm, compared sample by sample: up to the edited note the output is that of the
 * untouched song, from there on that of the edited song played from its start.
 * Cell places are those each player reads (third-party/nuade/players/<player>/).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer, stereoOutputs, type WorkletMsg, type WorkletProc } from '../../__tests__/workletHarness';

const SECOND = 375; // quanta
const BEFORE = 3 * SECOND;
const AFTER = 9 * SECOND;

/** One changed note: its offset in the file and the new byte(s). */
type Edit = [at: number, bytes: number[]];

const word = (v: number) => [v >> 8, v & 0xff];

/** Every note of the patterns in the playing order, one step up. */
function tomyTracker(v: DataView): Edit[] {
  const out: Edit[] = [];
  const patterns = new Set(Array.from({ length: v.getUint16(0x1bc) }, (_, i) => v.getUint16(0x1c0 + i * 2)));
  for (const pattern of patterns) {
    for (let at = 0x2c0 + pattern; at < 0x2c0 + pattern + 0x400; at += 4) {
      const note = v.getUint8(at + 3);
      if (note > 0 && note < 72) out.push([at + 3, [note + 2]]);
    }
  }
  return out;
}

/** The notes of the first two order entries: 64 rows of 6 ticks at 50 Hz are 7.7 s each, so a later pattern is not heard in the run. */
function fashionTracker(v: DataView): Edit[] {
  let i = 0;
  while (v.getUint16(i) !== 0x2379) i += 2;
  const link = v.getUint32(i - 4);
  let patterns = 0, order = 0;
  for (i = 0; i < 0x1000; i += 2) {
    if (v.getUint32(i) === 0xc0fc0400) patterns = v.getUint32(i + 6) - link;
    if (v.getUint32(i) === 0x0c790400) order = v.getUint32(i + 0xc) - link;
  }
  const out: Edit[] = [];
  for (const pattern of new Set([v.getUint8(order), v.getUint8(order + 1)])) {
    for (let at = patterns + pattern * 0x400; at < patterns + (pattern + 1) * 0x400; at += 4) {
      const period = v.getUint16(at);
      if (period > 140 && period < 1000) out.push([at, word(period - 20)]);
    }
  }
  return out;
}

/** A DSC cell is the number of a sound; the sound holds the pitch. */
function dsc(v: DataView): Edit[] {
  const sounds = v.getUint8(2), lines = 12 + v.getUint8(3) * 6;
  const out: Edit[] = [];
  for (let at = lines; at < lines + v.getUint32(8) * 4; at++) {
    const sound = v.getUint8(at);
    if (sound < sounds) out.push([at, [(sound + 1) % sounds]]);
  }
  return out;
}

function earAche(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let at = 4 + v.getUint32(4); at < 4 + v.getUint32(8); at += 2) {
    const note = v.getUint8(at);
    if (note > 0 && note < 60) out.push([at, [note + 1]]);
  }
  return out;
}

/** Fred Editor with its replayer in front: the module header is found as convert_fred_final does. */
function fred(v: DataView): Edit[] {
  const init = v.getInt16(2) + 2;
  let header = 0, base = 0;
  for (let i = init; i < init + 120; i += 2) {
    if (!header && v.getUint16(i) === 0x123a && v.getUint16(i + 4) === 0xb001) header = i + 1 + v.getUint16(i + 2);
    if (!base && v.getUint16(i) === 0x47fa && v.getUint16(i + 4) === 0xd7fa) base = i + 2 + v.getInt16(i + 2);
  }
  const instruments = v.getInt32(header + 14) + base, tracks = v.getInt32(header + 18) + base;
  const out: Edit[] = [];
  for (let at = tracks; at < instruments;) {
    const code = v.getUint8(at);
    if (code > 0 && code < 0x47) out.push([at, [code + 1]]);
    at += code === 0x81 ? 4 : code === 0x82 || code === 0x83 ? 2 : 1;
  }
  return out;
}

const SONGS: [player: string, file: string, notes: (v: DataView) => Edit[]][] = [
  ['tomytracker', 'tomy-tracker/inconvenient intro.sg', tomyTracker],
  ['tomytracker', 'tomy-tracker/irrepressible intro.sg', tomyTracker],
  ['fashiontracker', 'fashion-tracker/ivory tover ii.ex', fashionTracker],
  ['dsc', "digital-sonix-and-chrome/David Hanlon/dragon'sbreath title.dsc", dsc],
  ['earache', 'earache/bladerunner.ea', earAche],
  ['earache', 'earache/skythebest.ea', earAche],
  ['fred_np', 'fredmon/bomb jack.fred', fred],
  ['fred_np', 'fredmon/fireworks ii.fred', fred],
  ['fred_np', 'fredmon/fuzzball-title.fred', fred],
  ['fred_np', 'fredmon/rebels.fred', fred],
];

interface Nw {
  _nw_position(): number;
  _nw_player_id(): number;
  _nw_loop_open(...a: number[]): number;
  _nw_module_replace(ptr: number, len: number): number;
  _malloc(n: number): number;
  _free(p: number): void;
  HEAPU8: Uint8Array;
  UTF8ToString(p: number): string;
}

describe('a note edit goes into the playing module', () => {
  let rig: { proc: WorkletProc; send: (m: unknown) => Promise<void>; posted: WorkletMsg[] };
  let nw: Nw;
  let opens = 0;
  beforeAll(async () => {
    loadSharedWorkletScripts();
    rig = await startWorklet('nuade', 'Nuade');
    nw = (rig.proc as unknown as { module: Nw }).module;
    const open = nw._nw_loop_open;
    nw._nw_loop_open = (...a) => { opens++; return open(...a); };
  }, 60_000);

  const play = (quanta: number) => {
    const heard: Float32Array[] = [];
    const at: number[] = [];
    for (let q = 0; q < quanta; q++) {
      const out = stereoOutputs(9);
      rig.proc.process([], out);
      heard.push(Float32Array.of(...out[0]![0]!, ...out[0]![1]!));
      at.push(nw._nw_position());
    }
    return { heard, at };
  };
  const start = async (bytes: ArrayBuffer, player: string, file: string): Promise<void> => {
    await rig.send({ type: 'loadModule', bytes: bytes.slice(0), playerId: player, fileName: file.split('/').pop(), companions: [] });
    await rig.send({ type: 'play' });
    rig.posted.length = 0;
    opens = 0;
  };
  const differ = (a: Float32Array[], b: Float32Array[]) => a.findIndex((q, i) => q.some((s, k) => s !== b[i]![k]));
  const replace = (bytes: Uint8Array): number => {
    const ptr = nw._malloc(bytes.length);
    nw.HEAPU8.set(bytes, ptr);
    const done = nw._nw_module_replace(ptr, bytes.length);
    nw._free(ptr);
    return done;
  };

  describe.each(SONGS)('%s: %s', (player, file, notes) => {
    const song = () => songBuffer(`public/data/songs/${file}`);
    let plain: ReturnType<typeof play>;
    beforeAll(async () => {
      await start(song(), player, file);
      expect(nw.UTF8ToString(nw._nw_player_id())).toBe(player);
      plain = play(BEFORE + AFTER);
      expect(plain.heard.some((q) => q.some((s) => s !== 0)), 'the song sounds').toBe(true);
    }, 60_000);

    it('plays the changed note, and every sample before it as in the untouched song', async () => {
      const all = notes(new DataView(song()));
      expect(all.length).toBeGreaterThan(0);
      // A note that is first played between 0.2 s after the edit and 1 s before the end of the run.
      let wanted: ReturnType<typeof play> | undefined;
      let edited: ArrayBuffer = song();
      let first = -1;
      const tries = Math.min(all.length, 150);
      for (let n = 0; n < tries && !wanted; n++) {
        const [at, bytes] = all[Math.floor((n * all.length) / tries)]!;
        edited = song();
        new Uint8Array(edited).set(bytes, at);
        await start(edited, player, file);
        const run = play(BEFORE + AFTER);
        first = differ(run.heard, plain.heard);
        if (first > BEFORE + SECOND / 5 && first < BEFORE + AFTER - SECOND) wanted = run;
      }
      expect(wanted, 'a note ahead of the playhead').toBeDefined();

      await start(song(), player, file);
      play(BEFORE);
      await rig.send({ type: 'swapModule', bytes: edited.slice(0) });
      const got = play(AFTER);
      expect(opens, 'no second song was opened').toBe(0);
      expect(rig.posted.filter((m) => m.type === 'swapDone')).toHaveLength(1);
      expect(rig.posted.filter((m) => m.type === 'error')).toEqual([]);
      expect(got.at).toEqual(plain.at.slice(BEFORE));
      expect(differ(got.heard, plain.heard.slice(BEFORE)), 'the first changed quantum').toBe(first - BEFORE);
      expect(differ(got.heard, wanted!.heard.slice(BEFORE)), 'the edited song plays').toBe(-1);
    }, 120_000);

    it('cannot be heard when the same bytes are written again and again', async () => {
      await start(song(), player, file);
      const same = new Uint8Array(song());
      const heard: Float32Array[] = [];
      for (let q = 0; q < BEFORE + AFTER; q += 7) {
        expect(replace(same)).toBe(1);
        heard.push(...play(7).heard);
      }
      expect(differ(heard.slice(0, plain.heard.length), plain.heard)).toBe(-1);
    }, 60_000);

    it('refuses a module of another size or format, and plays on', async () => {
      await start(song(), player, file);
      play(BEFORE);
      const bytes = new Uint8Array(song());
      const longer = new Uint8Array(bytes.length + 4);
      longer.set(bytes);
      expect(replace(longer), 'another size').toBe(0);
      expect(replace(bytes.slice(0, -4)), 'another size').toBe(0);
      expect(replace(new Uint8Array(bytes.length)), 'another format').toBe(0);
      expect(differ(play(AFTER).heard, plain.heard.slice(BEFORE))).toBe(-1);
    }, 60_000);
  });
});
