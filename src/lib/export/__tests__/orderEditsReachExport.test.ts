/**
 * An edited song order was lost without a word: the exporters patched the cells of the loaded module and left its order
 * list as it was. Each format of ORDER_TABLES is saved and opened again with a position swapped, removed and repeated.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';
import { SmSong } from '@/lib/import/formats/soundMasterGrid';
import { ORDER_TABLES, orderTableId, unpackIxs, writeOrder } from '../orderTables';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { Pattern } from '@/types/tracker';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() ?? null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});
/** The Hippel TFMX grid needs the pitches of the decoder, which the app walks in a worker: here the real decoder runs in node, for tfmx7v only. */
const decoder = vi.hoisted(() => ({ on: false }));
vi.mock('@/lib/import/formats/hippelPlayedPitch', async (orig) => {
  const real = await orig<typeof import('@/lib/import/formats/hippelPlayedPitch')>();
  return { ...real, hippelPlayedPitch: async (bytes: Uint8Array, walker?: undefined, subsong = 0) => {
    if (!decoder.on) return real.hippelPlayedPitch(bytes, walker, subsong);
    const { loadTfmxWalkModule } = await import('@/engine/__tests__/helpers/tfmxWalkHost');
    const host = await loadTfmxWalkModule();
    return real.hippelPlayedPitch(bytes, async (b, s, t) => host.walk(b, s, t).records, subsong);
  } };
});
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

const S = 'public/data/songs/';
const SONGS: Record<string, string> = {
  synthesis: `${S}synthesis/space sound.syn`,
  inStereo1: `${S}instereo!/fantasi8.is`,
  inStereo2: `${S}instereo!-2.0/spaceflight.is20`,
  sonicArranger: `${S}sonic-arranger/almighty.sa`,
  soundMon: `${S}bp-soundmon-2/nicktune1.bp`,
  futureComposer: `${S}future-composer-1.4/anthrox.fc`,
  pumaTracker: `${S}pumatracker/liquid kids - lv1a.puma`,
  kris: `${S}chiptracker/chuck rock - chuckrock.mod`,
  soundControl: `${S}soundcontrol/north sea inferno ongame1.sc`,
  zoundMonitor: `${S}zoundmonitor/sonjavanveen.sng`,
  hivelyAHX: `${S}ahx/amanda.ahx`,
  hivelyHVL: `${S}hivelytracker/hexplosion.hvl`,
  oktalyzer: `${S}oktalyzer/les granges brulees.okta`,
  med_mmd0: `${S}octamed-mmd0/universal monsters - title.mmd0`,
  med_mmd1: `${S}octamed-mmd1/funky nightmare.mmd1`,
  tomyTracker: `${S}tomy-tracker/irrepressible intro.sg`,
  ems: `${S}ems/je taime.ems`,
  multiMediaSound: `${S}multimedia-sound/bottle popper.mms`,
  artOfNoise: `${S}art-of-noise/inside.blipp.aon`,
  pt41: `${S}mod/libpt4-pt4x_40.mod`,
  mmdc: `${S}octamed-mmdc/captain planet and the planeteers - title.mmdc`,
  monotone: 'src/lib/import/__tests__/fixtures/monotone/PRELUDE.MON',
  dss: `${S}digital-sound-studio/doxtro3.dss`,
  davidHanney: `${S}david-hanney/tearaway_thomas.dh`,
  digitalSonixChrome: `${S}digital-sonix-and-chrome/dragon'sbreath ingame 1.dsc`,
  glueMon: `${S}gluemon/memphis.glue`,
  majortom: `${S}major-tom/pseudofever.arp`,
  synTracker: `${S}syntracker/autumn melodies.synmod`,
  tronic: `${S}tronic/crystal.dp`,
  actionamics: `${S}actionamics/dynablaster.ast`,
  digitalMugician: `${S}digital-mugician/believe.dmu`,
  digitalMugicianII: `${S}digital-mugician-2/cockwise.mug`,
  psa: `${S}professional-sound-artists/the punisher - title.psa`,
  sonicArrangerSas: `${S}speedy-a1-system/digital voyage.sas`,
  tme: `${S}the-musical-enlightenment/64_conversion.tme`,
  markII: `${S}mark-ii/astarrsonix.mk2`,
  peterVerswyvelenPacker: `${S}peter-verswyvelen/zarathrusta title.pvp`,
  hippelCoSo: `${S}hippel-coso/prehistoric_tale.hipc`,
  jochenHippelST: `${S}hippel-st/astaroth.sog`,
  preTracker: `${S}pretracker/the little things.prt`,
  tfmMusicMaker: `${S}tfm-music-maker/rainstorm.tfe`,
  jxs: `${S}jaytrax/popcorn.jxs`,
  deltaMusic1: `${S}delta-music/crusaders1.dm`,
  deltaMusic2: `${S}delta-music-2/asperity megademo 3.dm2`,
  sidMon2: `${S}sidmon-2/bruno_time.sid2`,
  soundMaster: `${S}sound-master/rackney'sisland_4.sm`,
  dynamicSynthesizer: `${S}dynamic-synthesizer/dns.ptc`,
  earAche: `${S}earache/skythebest.ea`,
  pierreAdane: `${S}pierre-adane-packer/Pierre-Eric Loriaux/Pang/pang - ingame 13.pap`,
  fashionTracker: `${S}fashion-tracker/ivory tover ii.ex`,
  speedySystem: `${S}speedy-system/pauker rap 2.ss`,
  thomasHermann: `${S}thomas-hermann/Thomas Hermann/thm.nightdawn`,
  synthPack: `${S}synth-pack/centerbase soft.osp`,
  aProSys: `${S}aprosys/Petter A. Urkedal/therainoutside.aps`,
  mcmd: `${S}mcmd/- unknown/endless piracy crack intro.mcmd`,
  tfmx: `${S}tfmx/mdat.turrican bonus`,
  sunTronic: `${S}suntronic/analgestic2.src`,
  ixalance: `${S}ixs/cave.ixs`,
  cpsycle: `${S}psycle/8bit05.psy`,
  tfmx7v: `${S}hippel-7v/ghostbattle_gameover.hip7`,
  proTrekkr: `${S}protrekkr/primitive.ptk`,
};
/** Formats of the second round: every song of the folder has its order read as the importer shows it. */
const SECOND_ROUND = Object.keys(SONGS).slice(Object.keys(SONGS).indexOf('mmdc')).filter((id) => ORDER_TABLES[id]); // proTrekkr writes its order in its wasm
/** The bytes a table reads: iXalance packs its body. */
const moduleOf = async (id: string, b: Uint8Array) => (id === 'ixalance' ? (await unpackIxs(b)).module : b);
/** The song fills the room its list has: a longer order is refused with the limit. */
const FULL = new Set(['psa', 'dynamicSynthesizer', 'pierreAdane', 'fashionTracker', 'tfmx', 'sunTronic', 'tfmx7v']);
/** The last pattern holds the end of the song and has to stay the last position. */
const ENDS = new Set(['mcmd']);
/** The player finds the song by the pointer of its first position. */
const FIRST = new Set(['speedySystem']);
/** The end of the list cannot move: an edit keeps the number of positions. */
const SAME_LENGTH = new Set(['sunTronic']);
/** Their cells depend on the positions before (a carried instrument, a row grid fitted to the song): the position records are compared. */
const BY_RECORD = new Set(['futureComposer', 'tfmx', 'sunTronic', 'tfmx7v']);
/** Their importers list only the instruments the positions play. */
const LISTS_PLAYED = new Set(['sonicArrangerSas', 'peterVerswyvelenPacker', 'tfmMusicMaker', 'proTrekkr']);
/** Its player steps through the positions two at a time. */
const PAIRED = new Set(['peterVerswyvelenPacker']);

const cells = (patterns: readonly Pattern[], order: readonly number[]) => order.map((p) => patterns[p].channels.map((c) =>
  c.rows.map((r) => `${r.note ?? 0}.${r.instrument ?? 0}.${r.volume ?? 0}.${r.effTyp ?? 0}.${r.eff ?? 0}`).join(' ')));
/** FCParser runs the replayer's macros in playing order, so its effect cells depend on the positions before: notes only. */
const notes = (patterns: readonly Pattern[], order: readonly number[]) => order.map((p) => patterns[p].channels.map((c) => c.rows.map((r) => r.note ?? 0).join(' ')));
const records = (b: Uint8Array, id: string) => {
  const t = ORDER_TABLES[id](b)!;
  return t.loaded.map((_, i) => [...b.subarray(t.at + i * t.stride, t.at + (i + 1) * t.stride)].join());
};
const sounds = (s: { instruments: readonly { sample?: { audioBuffer?: ArrayBuffer } }[] }) =>
  s.instruments.map((i) => i.sample?.audioBuffer?.byteLength ?? 0);

describe('an edited song order is in the saved file', { timeout: 120_000 }, () => {
  for (const [id, file] of Object.entries(SONGS)) it(id, async () => {
    decoder.on = id === 'tfmx7v';
    await importSong(file);
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const { patterns, patternOrder } = useTrackerStore.getState();
    const loaded = [...patternOrder];
    const save = async () => {
      const out = (await exportNativeSong(null, {}))!;
      const bytes = new Uint8Array(out.data);
      return { bytes, warnings: (out.warnings ?? []).join(), song: await parseModuleToSong(new File([bytes], file.split('/').pop()!), 0) };
    };
    const plain = await save();
    // ProTrekkr's own saver packs the song again: other bytes, the same grid and order (protrekkrExportRoundTrip.test.ts).
    if (id === 'proTrekkr') expect(plain.song.songPositions).toEqual(loaded);
    else expect(Buffer.compare(plain.bytes, readFileSync(file)), 'the unedited song saves as the file').toBe(0);

    const edits: Record<string, number[]> = { repeated: [...loaded, loaded[0]] };
    if (loaded.length > 1) Object.assign(edits, {
      swapped: [loaded[1], loaded[0], ...loaded.slice(2)],
      'without the first': loaded.slice(1),
      'only the first': loaded.slice(0, 1),
    });
    if (id === 'soundMaster') {
      // Position 1 sets the volume for its run of patterns: the run stays together, or starts with its first pattern.
      useTrackerStore.getState().setPatternOrder(edits.swapped);
      expect((await save()).warnings).toMatch(/song order.*sets the volume for several patterns/);
      const { steps } = new SmSong(new Uint8Array(readFileSync(file)));
      const run = steps.filter((s) => s.position === steps[0].position).length;
      Object.assign(edits, { swapped: [...loaded.slice(run), ...loaded.slice(0, run)], 'without the first': loaded.slice(run) });
    }
    if (ENDS.has(id)) {
      const end = loaded[loaded.length - 1], body = loaded.slice(0, -1);
      useTrackerStore.getState().setPatternOrder(edits.repeated);
      expect((await save()).warnings).toMatch(/song order.*has to stay the last position/);
      Object.assign(edits, { repeated: [...body, body[0], end], swapped: [body[1], body[0], ...body.slice(2), end], 'only the first': [body[0], end] });
      // Its end pattern lies behind the list: a much shorter list would move other bytes there.
      useTrackerStore.getState().setPatternOrder(edits['only the first']);
      expect((await save()).warnings).toMatch(/song order.*moves other data/);
      delete edits['only the first'];
    }
    if (FIRST.has(id)) {
      useTrackerStore.getState().setPatternOrder(edits.swapped);
      expect((await save()).warnings).toMatch(/song order.*finds the song by the first position/);
      Object.assign(edits, { swapped: [loaded[0], loaded[2], loaded[1], ...loaded.slice(3)], 'without the first': [loaded[0], ...loaded.slice(2)] });
    }
    if (SAME_LENGTH.has(id)) {
      useTrackerStore.getState().setPatternOrder(edits['without the first']);
      expect((await save()).warnings).toMatch(/song order.*cannot move/);
      Object.assign(edits, { 'first twice': [loaded[0], ...loaded.slice(0, -1)] });
      delete edits['without the first'];
      delete edits['only the first'];
    }
    if (PAIRED.has(id)) {
      useTrackerStore.getState().setPatternOrder(edits.repeated);
      expect((await save()).warnings).toMatch(/song order.*even number/);
      Object.assign(edits, { repeated: [...loaded, ...loaded.slice(0, 2)], 'without the first': loaded.slice(2), 'only the first': loaded.slice(0, 2) });
    }
    if (FULL.has(id)) {
      useTrackerStore.getState().setPatternOrder(edits.repeated);
      const { warnings, bytes } = await save();
      expect(warnings).toMatch(/song order.*at most \d+ positions/);
      expect(Buffer.compare(bytes, plain.bytes)).toBe(0);
      delete edits.repeated;
    }
    for (const [name, order] of Object.entries(edits)) {
      useTrackerStore.getState().setPatternOrder(order);
      const { bytes, song, warnings } = await save();
      expect(warnings, name).not.toMatch(/song order/);
      const played = id === 'futureComposer' ? notes : cells;
      if (!BY_RECORD.has(id) || played === notes) expect(played(song.patterns, song.songPositions), name).toEqual(played(patterns, order));
      if (BY_RECORD.has(id)) {
        const was = records(plain.bytes, id);
        expect(records(bytes, id), `${name}: the sequence records`).toEqual(order.map((p) => was[p]));
      }
      // FCParser lists the macro instruments a song plays, so a shorter FutureComposer song may list fewer behind the same ones.
      const listed = id === 'futureComposer' ? song.instruments.length : plain.song.instruments.length;
      if (LISTS_PLAYED.has(id)) expect(sounds(plain.song), `${name}: the samples`).toEqual(expect.arrayContaining(sounds(song)));
      else expect(sounds(song), `${name}: the samples`).toEqual(sounds(plain.song).slice(0, listed));
    }
    useTrackerStore.getState().setPatternOrder(loaded);
    expect(Buffer.compare((await save()).bytes, plain.bytes), 'an order set back is the file again').toBe(0);
  });

  for (const id of SECOND_ROUND) it(`${id}: the order read from the file is the order shown, for every song of the folder`, async () => {
    decoder.on = id === 'tfmx7v';
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const file = SONGS[id], dir = file.slice(0, file.lastIndexOf('/') + 1), ext = file.slice(file.lastIndexOf('.'));
    const wrong: string[] = [];
    let read = 0, jumps = 0;
    for (const name of readdirSync(dir).filter((f) => (id === 'tfmx' ? f.startsWith('mdat.') : f.endsWith(ext) && !f.startsWith('smp.')))) { // smp.* holds only the samples
      const bytes = readFileSync(dir + name);
      // A file our importer does not know goes to UADE, which has no audio context here: no grid, no order to compare.
      const song = await parseModuleToSong(new File([bytes], name), 0).catch((e: Error) => { if (/AudioContext/.test(e.message)) return null; throw e; });
      if (!song || song.gridUnmatchedReason) continue; // shown without a grid, so there is no order to edit
      read++;
      const layout = orderTableId(song.uadePatternLayout?.formatId ?? song.uadeVariableLayout?.formatId, song);
      const listed = ORDER_TABLES[layout]?.(await moduleOf(id, new Uint8Array(bytes)))?.loaded;
      if (id === 'tfmx' && !listed) { jumps++; continue; } // a song with a jump has no table and gets the general warning
      if (listed?.join() !== song.songPositions.join()) wrong.push(`${name} [${layout}]: ${listed?.join() ?? 'no table'} is not ${song.songPositions.join()}`.slice(0, 260));
    }
    expect(wrong).toEqual([]);
    expect(read - jumps).toBeGreaterThan(0);
  });

  // An edit of only the order: nothing in the grid, no instrument, no sample.
  it.each(['preTracker', 'jxs', 'ixalance', 'cpsycle', 'proTrekkr'])('%s: the next Play loads the module with the edited order', async (id) => {
    await importSong(SONGS[id]);
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { editedModuleForPlay } = await import('@/engine/replayer/editedModuleForPlay');
    const desc = playingDescriptor(liveTrackerSong())!;
    expect(desc, 'the song has an engine of its own').toBeTruthy();
    expect(await editedModuleForPlay(liveTrackerSong(), desc), 'as loaded: no edited module').toBeNull();
    const { patternOrder } = useTrackerStore.getState();
    useTrackerStore.getState().setPatternOrder([...patternOrder, patternOrder[0]]);
    const played = await editedModuleForPlay(liveTrackerSong(), desc);
    const saved = new Uint8Array((await exportNativeSong(null, {}))!.data);
    expect(played && Buffer.compare(new Uint8Array(played), saved)).toBe(0);
    expect(Buffer.compare(saved, readFileSync(SONGS[id]))).not.toBe(0);
  });

  it('chuckrock.mod seeks to the time asked for', async () => {
    await importSong(SONGS.kris);
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { songPositionAtMs } = await import('@/lib/tracker/timeToPosition');
    const song = liveTrackerSong();
    const at = songPositionAtMs(song, 30_000);
    expect(at.songPos * 1000 + at.pattPos, `order ${song.songPositions.join()} of ${song.patterns.length} patterns, speed ${song.initialSpeed}`).toBeGreaterThan(0);
  });

  it('refuses an order the file has no room for and names the limit', () => {
    const b = new Uint8Array(readFileSync(SONGS.ems));
    const loaded = ORDER_TABLES.ems(b)!;
    const song = { patterns: Array(loaded.patterns).fill({}), songPositions: Array(129).fill(0) } as unknown as TrackerSong;
    const { bytes, refused } = writeOrder(b, b, 'ems', song);
    expect(bytes).toBe(b);
    expect(refused).toMatch(/at most 128 positions, the order has 129/);
  });

  it('refuses a pattern the file does not have', () => {
    const b = new Uint8Array(readFileSync(SONGS.synthesis));
    const n = ORDER_TABLES.synthesis(b)!.patterns;
    const song = { patterns: Array(n + 1).fill({}), songPositions: [0, n] } as unknown as TrackerSong;
    expect(writeOrder(b, b, 'synthesis', song).refused).toMatch(new RegExp(`no pattern ${n}`));
  });

  for (const id of SECOND_ROUND.slice(SECOND_ROUND.indexOf('preTracker'))) it(`${id}: refuses one position more than the format holds`, async () => {
    const b = await moduleOf(id, new Uint8Array(readFileSync(SONGS[id])));
    const { most, patterns, loaded } = ORDER_TABLES[id](b)!;
    const song = { patterns: Array(patterns).fill({}), songPositions: Array(most + 1).fill(loaded[0]) } as unknown as TrackerSong;
    const { bytes, refused } = writeOrder(b, b, id, song);
    expect(bytes).toBe(b);
    expect(refused).toMatch(new RegExp(`at most ${most} positions, the order has ${most + 1}`));
  });

  it.each([
    ['deltaMusic2', 'delta-music-2/anthrox_intro.dm2', /voices' lists have different lengths/],
    ['jxs', 'jaytrax/dreamer.jxs', /starts or ends inside a position/],
  ])('refuses an order whose positions cannot move whole: %s', (id, file, why) => {
    const b = new Uint8Array(readFileSync(S + file));
    const { patterns, loaded } = ORDER_TABLES[id](b)!;
    const song = { patterns: Array(patterns).fill({}), songPositions: [...loaded, loaded[0]] } as unknown as TrackerSong;
    const { bytes, refused } = writeOrder(b, b, id, song);
    expect(bytes).toBe(b);
    expect(refused).toMatch(why);
  });

  it.each([
    ['no order writer', 'sidmon-1', true],
    ['voices with lists of their own', 'richard-joseph', true],
    ['voices with lists of their own', 'jeroen-tel', true],
    ['one event stream per track', 'mdx', true],
    ['an exporter that writes the order itself', 'jamcracker', false],
  ])('says that the edited order is not in the file: %s', async (_name, folder, warned) => {
    const file = `${S}${folder}/${readdirSync(S + folder).filter((f) => /\.(?!ins$)/.test(f) && !/^(\.|SMP)/.test(f))[0]}`;
    await importSong(file);
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const warnings = async () => ((await exportNativeSong(null, {}))!.warnings ?? []).join();
    expect(await warnings()).not.toMatch(/song order/);
    const order = useTrackerStore.getState().patternOrder;
    useTrackerStore.getState().setPatternOrder([...order, order[0]]);
    if (warned) expect(await warnings()).toMatch(/edited song order is not in the file/);
    else expect(await warnings()).not.toMatch(/song order/);
  });

  it.each(['inStereo2', 'sonicArranger'])('%s holds no more positions than its player can step through', (id) => {
    expect(ORDER_TABLES[id](new Uint8Array(readFileSync(SONGS[id])))!.most).toBeLessThanOrEqual(32767);
  });
});

/** The formats of ORDER_EXPORTING_LAYOUTS that write the order in their own exporter, not through ORDER_TABLES. */
const OWN_WRITERS: Record<string, string> = {
  faceTheMusic: `${S}face-the-music/staticoscillations.ftm`,
  gameMusicCreator: `${S}game-music-creator/knights_of_sky.gmc`,
  soundfx: `${S}soundfx/operation_stealth.sfx`,
  quadraComposer: `${S}quadra-composer/synth_corn.emod`,
  jamCracker: `${S}jamcracker/freehand-spreadtro.jam`,
  tcbTracker: `${S}tcb-tracker/m-demo3 3.tcb`,
  ims: `${S}images-music-system/redoctober-sub-docking.ims`,
  amosMusicBank: 'public/templates/amosMusicBank.abk',
};

/** One order edit the format can hold (the refusals are tested above). */
function oneEdit(id: string, loaded: number[]): number[] {
  if (SAME_LENGTH.has(id)) return [loaded[0], ...loaded.slice(0, -1)];
  if (FULL.has(id)) return loaded.slice(1);
  if (ENDS.has(id)) return [...loaded.slice(0, -1), loaded[0], loaded[loaded.length - 1]];
  return [...loaded, ...loaded.slice(0, PAIRED.has(id) ? 2 : 1)];
}

async function openAs(name: string, bytes: Uint8Array): Promise<void> {
  const { openSong } = await import('@/lib/song/openSong');
  const opened = await openSong({ kind: 'file', file: new File([bytes as BlobPart], name) }, { origin: 'drop', askForChoices: false, start: false });
  expect(opened.ok, `${name} opens`).toBe(true);
}

/** importSong plus the name the app opened the file under: a project needs it to read its module again. */
async function openPath(file: string): Promise<void> {
  await importSong(file);
  const { useFormatStore } = await import('@/stores/useFormatStore');
  useFormatStore.getState().setSourceFileName(file.split('/').pop()!);
}

/** A song with several editable subsongs is kept as saved, without its cell layout (ledger SUBSONG-PROJECT-REOPEN-NO-EXPORT). */
const NO_REOPEN = new Set(['jochenHippelST']);

/** Save the song as a project, open another song (every store and module variable is replaced), open the project. */
async function saveAndReopen(): Promise<void> {
  const { songDbxBytes } = await import('@/lib/export/exporters');
  const { bytes } = songDbxBytes();
  await openPath(SONGS.monotone);
  await openAs('saved.dbx', bytes);
}

describe('an order edit survives undo, redo, project save and reopen', { timeout: 60_000 }, () => {
  it.each(Object.entries({ ...SONGS, ...OWN_WRITERS }))('%s', async (id, file) => {
    decoder.on = id === 'tfmx7v';
    await openPath(file);
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { useHistoryStore } = await import('@/stores/useHistoryStore');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const store = () => useTrackerStore.getState();
    const save = async () => {
      const out = (await exportNativeSong(null, {}))!;
      expect((out.warnings ?? []).join()).not.toMatch(/song order/);
      return Buffer.from(out.data);
    };
    const same = (a: Buffer, b: Buffer, what: string) => expect(a.equals(b), `${what} (${a.length} and ${b.length} bytes, first difference at ${a.findIndex((v, i) => v !== b[i])})`).toBe(true);
    const loaded = [...store().patternOrder], order = oneEdit(id, loaded);
    const plain = await save();

    store().setPatternOrder(order);
    const edited = await save();
    expect(Buffer.compare(edited, plain), 'the edit is in the file').not.toBe(0);
    expect(useHistoryStore.getState().undoStack, 'one undo step').toHaveLength(1);

    store().undoEdit();
    expect(store().patternOrder, 'undo').toEqual(loaded);
    same(await save(), plain, 'undo: the unedited file');
    store().redoEdit();
    expect(store().patternOrder, 'redo').toEqual(order);
    same(await save(), edited, 'redo: the edited file');

    if (NO_REOPEN.has(id)) return;
    await saveAndReopen();
    expect(store().patternOrder, 'reopened').toEqual(order);
    same(await save(), edited, 'reopened: the edited file');
    store().setPatternOrder(loaded);
    same(await save(), plain, 'a second edit after the reopen: the order set back');
  });

  it('a reopened project still says that the edited order is not in the file', async () => {
    const folder = `${S}sidmon-1/`;
    await openPath(folder + readdirSync(folder).filter((f) => !f.startsWith('.'))[0]);
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const { patternOrder, setPatternOrder } = useTrackerStore.getState();
    setPatternOrder([...patternOrder, patternOrder[0]]);
    await saveAndReopen();
    expect(((await exportNativeSong(null, {}))!.warnings ?? []).join()).toMatch(/edited song order is not in the file/);
  });
});
