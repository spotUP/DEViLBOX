/**
 * Fully editable = export to the native format, load it again, it sounds the same.
 *
 * ONE table-driven round trip through the product's own doors:
 *   import  : importTrackerModule (the app's open-file path, fills the stores)
 *   edit    : useTrackerStore.setCell (what a keystroke in the grid calls)
 *   export  : exportNativeSong(null) (the Export dialog / MCP export_native router, song read live from the stores)
 *   reload  : parseModuleToSong (the app's parse path) on the exported bytes
 * Per format x corpus song:
 *   unedited : exported bytes == the original file; the reloaded grid == the loaded grid
 *   edited   : one note cell edited -> the reloaded grid shows the edit and nothing else moved
 * The render stage (a format's own replayer, original vs reloaded, equal; edited differs only
 * around the edit) is in the `renderers` table; a format without a rig there is reported as
 * 'no rig' by the sentinel test, never silently passed.
 * Status per format is recorded in src/lib/import/gridProvenance.ts (EXPORT_ROUND_TRIP).
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { noteValueToPitch } from '@/lib/tracker/noteValue';
import { createHash } from 'node:crypto';
import { isSunTronicV13Format } from '@/lib/import/formats/SunTronicV13';
import { openUade, PaulaSession, PAULA_CHUNK, type PaulaWrite } from './gridOracle';
import { addUadeCompanion, type UadeWasm } from '@/engine/uade/uadeWasmInstance';
import { EXPORT_ROUND_TRIP } from '@/lib/import/gridProvenance';
import { pickDscNote } from './helpers/pickDscNote';
import { loadTfmxWalkModule, type TfmxWalkHost } from './helpers/tfmxWalkHost';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { expectedCompanionNames, resolveCompanions } from '@/lib/import/companionResolver';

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
  // The store's edit hook asks the live replayer to mirror the cell; there is no audio context here.
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer };
});
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
// The browser loads T0astEdit.js from BASE_URL; here from public/t0ast (its .wasm through the fetch stub below).
vi.mock('@engine/t0ast/t0astEditWasm', async (orig) => {
  const { join: j } = await import('node:path');
  const real = await orig<typeof import('@engine/t0ast/t0astEditWasm')>();
  let mod: Promise<import('@engine/t0ast/t0astEditWasm').T0astEditModule> | null = null;
  const create = () => (mod ??= import('../../../public/t0ast/T0astEdit.js').then((m) => m.default({ locateFile: (f: string) => j(process.cwd(), 'public/t0ast', f) })));
  // t0astGrid calls t0astEditModule inside its own module, past this mock, so it gets `create` passed in.
  return { ...real, t0astEditModule: () => create(), t0astGrid: (b: Uint8Array, c?: Parameters<typeof real.t0astGrid>[1]) => real.t0astGrid(b, c ?? create) };
});

// The browser loads AmfEdit.js from BASE_URL; here from public/amf (its .wasm through the fetch stub below).
vi.mock('@/lib/export/AMFExporter', async (orig) => {
  const { join: j } = await import('node:path');
  const real = await orig<typeof import('@/lib/export/AMFExporter')>();
  const create = () => import('../../../public/amf/AmfEdit.js').then((m) => m.default({ locateFile: (f: string) => j(process.cwd(), 'public/amf', f) }));
  return { ...real, exportAMF: (s: Parameters<typeof real.exportAMF>[0], b: string) => real.exportAMF(s, b, create) };
});

// The browser loads PsmEdit.js from BASE_URL; here from public/psm (its .wasm through the fetch stub below).
vi.mock('@/lib/export/PSMExporter', async (orig) => {
  const { join: j } = await import('node:path');
  const real = await orig<typeof import('@/lib/export/PSMExporter')>();
  const create = () => import('../../../public/psm/PsmEdit.js').then((m) => m.default({ locateFile: (f: string) => j(process.cwd(), 'public/psm', f) }));
  return { ...real, exportPSM: (s: Parameters<typeof real.exportPSM>[0], b: string) => real.exportPSM(s, b, create) };
});

const ROOT = process.cwd();
const SONGS = join(ROOT, 'public/data/songs');

let tree: string[] | null = null;
/** Every file under public/data/songs (relative path), listed once. */
function allSongFiles(): string[] {
  if (tree) return tree;
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(p.slice(SONGS.length + 1));
    }
  };
  walk(SONGS);
  return (tree = out.sort());
}

/** Corpus of one format: every file with one of the extensions (optionally in one folder), one per distinct content. */
function corpus(exts: string[], inDir?: string): string[] {
  const seen = new Set<string>();
  return allSongFiles().filter((rel) => {
    if (inDir && !rel.startsWith(`${inDir}/`)) return false;
    if (!exts.some((x) => rel.toLowerCase().endsWith(x))) return false;
    const h = createHash('sha1').update(readFileSync(join(SONGS, rel))).digest('hex');
    if (seen.has(h)) return false;
    seen.add(h);
    return true;
  });
}

/** The emscripten bundles the grid walks of these parsers fetch (public/<dir>/<name>.js + .wasm). */
const WASM_BUNDLES: Array<[string, string]> = [['davidwhittaker', 'DavidWhittaker'], ['bd', 'Bd'], ['tfmx', 'TFMX'], ['t0ast', 'T0astEdit'], ['eupmini', 'EupminiEdit'], ['amf', 'AmfEdit'], ['psm', 'PsmEdit']];

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.self ??= globalThis;
  (g.self as Record<string, unknown>).location ??= { href: 'file:///bd/Bd.js' };
  g.WorkerGlobalScope ??= class {};
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  vi.stubGlobal('fetch', async (url: string) => {
    for (const [dir, name] of WASM_BUNDLES) {
      const m = new RegExp(`${dir}/(${name}\\.(?:js|wasm))$`).exec(String(url));
      if (m) return new Response(readFileSync(join(ROOT, 'public', dir, m[1])), { status: 200 });
    }
    throw new Error(`unexpected fetch in test: ${url}`);
  });
});

/**
 * The first row of a run loads the whole app graph (song import, tracker store, export router,
 * parser) through vite's transform: measured 16 s on an idle machine and up to 94 s beside busy
 * emulators, all of it inside the first row's 120 s timeout. Do that import once here, under its
 * own timeout, so a row's timeout bounds the row's own work (about 1.5 s for a fred song).
 */
beforeAll(async () => {
  await Promise.all([
    import('@/lib/song/songBranches'),
    import('@/stores/useTrackerStore'),
    import('@/lib/export/nativeExportRouter'),
    import('@/lib/import/parseModuleToSong'),
  ]);
}, 300000);

/** Every distinct SunTronic V1.3 module of both corpus folders (the walk test's corpus). */
function sunTronicCorpus(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of ['suntronic']) {
    if (!existsSync(join(SONGS, dir))) continue;
    for (const e of readdirSync(join(SONGS, dir), { withFileTypes: true })) {
      if (!e.isFile()) continue;
      const bytes = new Uint8Array(readFileSync(join(SONGS, dir, e.name)));
      if (!isSunTronicV13Format(bytes)) continue;
      const h = createHash('sha1').update(bytes).digest('hex');
      if (seen.has(h)) continue;
      seen.add(h);
      out.push(`${dir}/${e.name}`);
    }
  }
  return out;
}


/** gridProvenance key -> its corpus. */
const FORMATS: FormatRow[] = [
  { key: 'jochenHippel7V', rig: 'tfmx', files: corpus(['.hip7', '.hip']) },
  { key: 'davidWhittaker', rig: 'paula', files: corpus(['.dw']) },
  { key: 'robHubbard', rig: 'paula', files: corpus(['.rh']) },
  // a sample map (BD_FX.sampleMap) picks the sample by note range: an edited note may cross into another sample's range
  { key: 'benDaglish', rig: 'paula', files: corpus(['.bd']), noteSelectsSample: true },
  { key: 'jochenHippelST', rig: 'paula', sampleEvery: 2, uadeName: () => 'song.hst', files: corpus(['.hst', '.sog']) },
  { key: 'suntronic', rig: 'paula', sampleEvery: 24, files: sunTronicCorpus() },
  { key: 'activisionPro', rig: 'paula', files: corpus(['.avp']) },
  { key: 'fred', rig: 'paula', files: corpus(['.fred']) },
  { key: 'actionamics', rig: 'paula', files: corpus(['.ast', '.act']) },
  { key: 'soundMaster', rig: 'paula', files: corpus(['.sm']) },
  { key: 'digitalSonixChrome', rig: 'paula', sampleEvery: 4, files: corpus(['.dsc']), pick: pickDscNote, noteSelectsSample: true },
  // The remaining EXPORT_ROUND_TRIP 'pass' rows. Pins: the extension alone would also match another format's files (.sng, .ems v6, .ex).
  { key: 'davidHanney', rig: 'paula', files: corpus(['.dh']) },
  { key: 'ems', rig: 'paula', files: ['ems/je taime.ems'] },
  { key: 'emsv6', rig: 'paula', files: ['ems/ballade.song.ems'] },
  { key: 'fashionTracker', rig: 'paula', files: corpus(['.ex'], 'fashion-tracker') },
  { key: 'mcmd', rig: 'paula', files: corpus(['.mcmd']) },
  { key: 'richardJoseph', rig: 'paula', files: ['richard-joseph/cannon fodder (intro).sng'] },
  { key: 'wallyBeben', rig: 'paula', files: ['wally-beben/wicked.wb'] },
  // Six grid tracks share the four Paula voices: the replayer gives each note the voice with the greatest age
  // (dns_replayer.c allocate_voice), so an edit in track 1 is heard on whichever voice that note got.
  // smp.ptc is dns.ptc's sample companion, not a song: the render hands it to UADE through COMPANIONS.
  { key: 'dynamicSynthesizer', rig: 'paula', files: ['dynamic-synthesizer/dns.ptc'], voicesAllocated: true },
  { key: 'riffRaff', rig: 'paula', files: corpus(['.riff']) },
  { key: 'timFollin', rig: 'paula', files: corpus(['.tf']) },
  { key: 'howieDavies', rig: 'paula', files: corpus(['.hd']) },
  { key: 'soundProgrammingLanguage', rig: 'paula', files: corpus(['.spl']) },
  { key: 'sidmon1', rig: 'paula', files: [...corpus(['.sid1']), ...corpus(['.sid'], 'sidmon-1')] },
  // G16 rows added for the remaining Amiga formats (thoughts/spot/2026-11-15-amiga-editability.md): one pinned corpus song each.
  { key: 'fc', rig: 'paula', files: ['future-composer-1.4/starglide1.fc'] },
  { key: 'deltaMusic1', rig: 'paula', files: ['delta-music/triplex1.dm'] },
  { key: 'deltaMusic2', rig: 'paula', files: ['delta-music-2/asperity megademo 3.dm2'] },
  { key: 'jamcracker', rig: 'paula', files: ['jamcracker/freehand-spreadtro.jam'] },
  { key: 'futurePlayer', rig: 'paula', files: ['future-player/imploder drums.fp'] },
  { key: 'sidmon2', rig: 'paula', files: ['sidmon-2/ice7-intro.sid2'] },
  { key: 'soundmon', rig: 'paula', files: ['bp-soundmon-2/nicktune1.bp'] },
  { key: 'digitalSoundStudio', rig: 'paula', files: ['digital-sound-studio/zrimay.dss'] },
  { key: 'faceTheMusic', rig: 'paula', files: ['face-the-music/rock.ftm'] },
  { key: 'hippelCoso', rig: 'paula', files: ['hippel-coso/wings of death (level 3).hipc'] },
  // Hively's edit authority is its native track pool (the exporter writes it, the grid is its projection): an edit
  // goes through the view's write path, never setCell (liveEditHeard G5). The grid note is the typed native note.
  { key: 'hvl', rig: 'paula', files: ['hivelytracker/waiting for a message.hvl'], edit: async (at) => {
    const { editHivelyGridNote } = await import('@/components/hively/hivelyEdit');
    editHivelyGridNote(at.p, at.ch, at.r, at.note);
  } },
  { key: 'inStereo2', rig: 'paula', files: ['instereo!-2.0/spaceflight.is20'] },
  { key: 'artOfNoise', rig: 'paula', files: ['art-of-noise/inside.blipp.aon'] },
  { key: 'maxTrax', rig: 'paula', files: ['maxtrax/antmusic.mxtx'], voicesAllocated: true },
  { key: 'musicAssembler', rig: 'paula', files: ['music-assembler/thanatos.ma'] },
  // Its first song position plays pattern 19; pattern 0 starts at position 3, about 19 s in, past the render window.
  { key: 'okt', rig: 'paula', files: ['oktalyzer/les granges brulees.okta'], pick: (s) => Promise.resolve(pickNote(s, s.songPositions[0])) },
  // The parser repeats an RLE group's note on each of its rows: a note equal to the row above is inside a multi-row group, the case that
  // splits the group on export (and grows the pattern data, so the header's sample offsets move).
  { key: 'pumaTracker', rig: 'paula', files: ['pumatracker/liquid kids - lv1a.puma'], pick: (s) => {
    const ch = s.patterns[s.songPositions[0]].channels;
    for (let c = 0; c < ch.length; c++) {
      for (let r = 1; r < ch[c].rows.length; r++) {
        const n = ch[c].rows[r].note;
        if (n > 0 && n < 95 && n === ch[c].rows[r - 1].note) return Promise.resolve({ p: s.songPositions[0], ch: c, r, note: n + (n > 48 ? -2 : 2) });
      }
    }
    return Promise.resolve(null);
  } },
  { key: 'quadraComposer', rig: 'paula', files: ['quadra-composer/poison.emod'] },
  { key: 'soundControl', rig: 'paula', files: ['soundcontrol/north sea inferno ongame1.sc'] },
  { key: 'sonicArranger', rig: 'paula', files: ['sonic-arranger/mega end.sa'] },
  { key: 'synthDream', rig: 'paula', files: ['synth-dream/sdr.monsterbusiness 1'] },
  { key: 'tonyWilliams', rig: 'paula', files: ['sound-images/future basketball main.tw'] },
  { key: 'beathoven', rig: 'paula', files: ['beathoven-synthesizer/tristar cracktro.bss'] },
  { key: 'synthesis', rig: 'paula', files: ['synthesis/space sound.syn'] },
  // TCB notes are octaves 1-3 only (note bytes 0x10-0x3B); the picked note is 16, the file's lowest octave, so the default move down (14) has no
  // note byte and writes an empty note: move it up two semitones instead.
  { key: 'tcbTracker', rig: 'paula', files: ['tcb-tracker/m-demo3 3.tcb'], pick: (s) => {
    const e = pickNote(s);
    if (e) e.note = s.patterns[e.p].channels[e.ch].rows[e.r].note + 2;
    return Promise.resolve(e);
  } },
  { key: 'musicMaker4V', rig: 'paula', files: ['music-maker-4v/easystyleofmsx.mm4'] },
  { key: 'musicMaker8V', rig: 'paula', files: ['musicmaker-v8/house2.mm8'] },
  { key: 'musicMaker', rig: 'paula', files: ['musicmaker-v8/old/- unknown/moveback.sdata'] },
  { key: 'tfmMusicMaker', rig: 'paula', files: ['tfm-music-maker/rainstorm.tfe'] },
  { key: 'tfmx', rig: 'paula', files: ['tfmx/mdat.hbtitle'] },
  { key: 'daveLowe', rig: 'paula', files: ['dave-lowe/incredibleshrinkingsphere.dl'] },
  { key: 'soundPlayer', rig: 'paula', files: ['scott-johnston/sjs.tune6'] },
  { key: 'customMade', rig: 'paula', files: ['custommade/cm.viking_child'] },
  { key: 'markCooksey', rig: 'paula', files: ['mark-cooksey/mighty bombjack.mc'] },
  { key: 'scumm', rig: 'paula', files: ['scumm/zaktitle.scumm'] },
  { key: 'tme', rig: 'paula', files: ['the-musical-enlightenment/64_conversion.tme'] },
  { key: 'seanConnolly', rig: 'paula', files: ['sean-connolly/surf ninjas.scn'] },
  // The grid opens on the first tune that sounds: tune 2 (the first is silent).
  { key: 'desire', rig: 'paula', subsong: 2, files: ['desire/batmanreturns.dsr'] },
  { key: 'psa', rig: 'paula', files: ['professional-sound-artists/the punisher - title.psa'] },
  { key: 'tomyTracker', rig: 'paula', files: ['tomy-tracker/irrepressible intro.sg'], pick: (s) => Promise.resolve(pickNote(s, s.songPositions[0])) },
  { key: 'gluemon', rig: 'paula', files: ['gluemon/memphis.glue', 'gluemon/gnu-song.glue'], pick: (s) => Promise.resolve(pickNote(s, s.songPositions[0])) },
  { key: 'thomasHermann', rig: 'paula', files: ['thomas-hermann/Thomas Hermann/thm.nightdawn'] },
  { key: 'paulRobotham', rig: 'paula', files: ['paul-robotham/dawnpatrol-sad.dat'] },
  { key: 'markII', rig: 'paula', files: ['mark-ii/astarrsonix.mk2'] },
  { key: 'mikeDavies', rig: 'paula', files: ['mike-davies/strider.md'] },
  { key: 'ashleyHogg', rig: 'paula', files: ['ashley-hogg/ash.nobby the aardvark'] },
  { key: 'pmd', rig: 'paula', files: ['pmd/ah01.m'] },
  { key: 'jasonPage', rig: 'paula', files: ['jason-page/jpn.virocop-14'] },
  // PC and chip-tracker formats: UADE refuses their files, so only bytes and grid are held (EXPECTED_NO_RIG).
  { key: '669', rig: 'paula', files: ['composer-669/speed fighter.669'] },
  { key: 'amf', rig: 'paula', files: ['advanced-music-format/avoid.amf'] },
  { key: 'cheesecutter', rig: 'paula', held: 'no exporter in the registry', files: ['cheesecutter/abaddon-trouble.ct'] },
  { key: 'composer667', rig: 'paula', files: ['composer-667/speed fighter.667'] },
  { key: 'digi', rig: 'paula', files: ['digibooster/the day after.digi'] },
  { key: 'dtm', rig: 'paula', files: ['digital-tracker-dtm/sonic subspace.dtm'] },
  { key: 'far', rig: 'paula', held: 'no exporter in the registry', files: ['farandole-composer/dark dreams.far'] },
  { key: 'fur', rig: 'paula', files: ['furnace/misc/nails_PV1000.fur'] },
  { key: 'gdm', rig: 'paula', held: 'no exporter in the registry', files: ['general-digimusic/tilbury fair (remix).gdm'] },
  { key: 'inStereoAmbiguous', rig: 'paula', files: ['instereo!/fantasi8.is'] },
  { key: 'it', rig: 'paula', files: ['impulse-tracker/absm chain mod.it'] },
  { key: 'jxs', rig: 'paula', files: ['jaytrax/dreamer.jxs'] },
  { key: 'kdm', rig: 'paula', files: ['ken-silverman-kdm/kdmsong.kdm'] },
  { key: 'mdl', rig: 'paula', held: 'no exporter in the registry', files: ['digi-trakker/rohadtjo.mdl'] },
  { key: 'med', rig: 'paula', files: ['octamed-mmd0/universal monsters - title.mmd0'] },
  { key: 'mod', rig: 'paula', files: ['mod/break the box.mod'] },
  { key: 'mtm', rig: 'paula', held: 'no exporter in the registry', files: ['multi-tracker/anonymous in 4ce.mtm'] },
  { key: 'organya', rig: 'paula', files: ['organya/obj0640-1.org'] },
  { key: 'piyoPiyo', rig: 'paula', files: ['studio-pixel---piyopiyo/obj0176-1.pmd'] },
  { key: 'plm', rig: 'paula', held: 'no exporter in the registry', files: ['disorder-tracker-2/hyper geckoo.plm'] },
  { key: 'psm', rig: 'paula', files: ['psm/Epic Pinball - Song 0 - Title.psm'] },
  { key: 'ptm', rig: 'paula', files: ['protracker-iff/rew_vibr.ptm'] },
  { key: 'rtm', rig: 'paula', held: 'no exporter in the registry', files: ['real-tracker/odyssey.rtm'] },
  { key: 's3m', rig: 'paula', files: ['s3m/andante.s3m'] },
  { key: 'sidFactory2', rig: 'paula', held: 'no exporter in the registry', files: ['sid-factory-2/Driver 11 Test - Filter.sf2'] },
  { key: 'stm', rig: 'paula', held: 'no exporter in the registry', files: ['scream-tracker-2/slideshow i.stm'] },
  { key: 'stp', rig: 'paula', files: ['soundtracker-pro-ii/noname.stp'] },
  { key: 'stx', rig: 'paula', held: 'no exporter in the registry', files: ['screamtracker-stmik/futurebrain.stx'] },
  { key: 'ult', rig: 'paula', held: 'no exporter in the registry', files: ['ultra-tracker/seasons.ult'] },
  { key: 'unic', rig: 'paula', files: ['unic-tracker/african dreams.unic'], pick: (s) => Promise.resolve(pickNote(s, s.songPositions[0])) },
  { key: 'xm', rig: 'paula', files: ['xm/flo boarding - level 1.xm'] },
  { key: 't0ast', rig: 'paula', files: ['t0ast/BeRo - popcorn.t0ast'] },
  { key: 'eupmini', rig: 'paula', files: ['euphony/Mondschein/Mondschein.eup'] },
];

type Cell = { note: number; instrument: number; volume: number; effTyp: number; eff: number; effTyp2: number; eff2: number };
type GridSong = { songPositions: number[]; patterns: Array<{ channels: Array<{ rows: Cell[] }> }> };

const sig = (c: Cell) => `${c.note}/${c.instrument}/${c.volume}/${c.effTyp}.${c.eff}/${c.effTyp2}.${c.eff2}`;

/** Every cell that differs between two grids, as 'p:ch:r want got'. */
function gridDiff(a: GridSong, b: GridSong): string[] {
  const out: string[] = [];
  if (a.songPositions.join() !== b.songPositions.join()) out.push('songPositions differ');
  if (a.patterns.length !== b.patterns.length) out.push(`patterns ${a.patterns.length} vs ${b.patterns.length}`);
  a.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const g = b.patterns[p]?.channels[c]?.rows[r];
    if (!g || sig(cell) !== sig(g)) out.push(`${p}:${c}:${r} ${sig(cell)} -> ${g ? sig(g) : 'missing'}`);
  })));
  return out;
}

const snapshot = (s: GridSong): GridSong => JSON.parse(JSON.stringify({
  songPositions: s.songPositions,
  patterns: s.patterns.map((p) => ({ channels: p.channels.map((c) => ({ rows: c.rows.map((r) => ({
    note: r.note, instrument: r.instrument, volume: r.volume, effTyp: r.effTyp, eff: r.eff, effTyp2: r.effTyp2, eff2: r.eff2 })) })) })),
}));

/** 'equal', or where and how the two byte strings first differ. */
function firstByteDiff(a: Uint8Array, b: Uint8Array): string {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return `first diff at ${i} (exported ${a[i]} vs original ${b[i]}), sizes ${a.length}/${b.length}`;
  return a.length === b.length ? 'equal' : `sizes ${a.length}/${b.length}`;
}

/** The app's own companion list (KDM waves.kwv), read from the song's directory; the reload of the export opens with the same ones. */
let companions: Map<string, ArrayBuffer> | undefined;
function companionsOf(rel: string): Map<string, ArrayBuffer> | undefined {
  // MusicMaker: the folder says whether the instruments are packed (.ip) or not (.i).
  const names = rel.endsWith('.sdata') ? resolveCompanions(basename(rel), { siblings: readdirSync(join(SONGS, dirname(rel))) }).companions : expectedCompanionNames(basename(rel));
  const found = names.map((n) => [n, join(SONGS, dirname(rel), n)] as const).filter(([, p]) => existsSync(p));
  return found.length ? new Map(found.map(([n, p]) => [n, new Uint8Array(readFileSync(p)).buffer as ArrayBuffer])) : undefined;
}

async function loadThroughApp(rel: string): Promise<{ bytes: Uint8Array; name: string }> {
  const bytes = new Uint8Array(readFileSync(join(SONGS, rel)));
  const name = basename(rel);
  companions = companionsOf(rel);
  const file = new File([bytes.slice().buffer as ArrayBuffer], name);
  const { importTrackerModule } = await import('@/lib/song/songBranches');
  await importTrackerModule({
    metadata: { title: name, type: 'MOD', channels: -1, patterns: -1, orders: -1, instruments: -1, samples: -1, duration: 0 },
    arrayBuffer: await file.arrayBuffer(), file,
  } as never, { useLibopenmpt: true, companionFiles: companions } as never);
  return { bytes, name };
}

async function exportThroughRouter(): Promise<Uint8Array | null> {
  const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
  if (process.env.G16_DEBUG) {
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const ls = liveTrackerSong();
    console.log('[song]', ls.format, ls.uadePatternLayout?.formatId, ls.uadeVariableLayout?.formatId, (ls.uadeEditableFileData as ArrayBuffer | undefined)?.byteLength, 'patterns', ls.patterns.length, 'notes', ls.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((c) => c.note > 0).length, 'unmatched', (ls as unknown as { gridUnmatchedReason?: string }).gridUnmatchedReason);
  }
  const res = await exportNativeSong(null, {});
  if (process.env.G16_DEBUG && res) console.log('[router]', res.filename, res.data.length, JSON.stringify(res.warnings.slice(0, 2)));
  return res ? res.data : null;
}

/** Whether this song is in this run. */
const sampled = (fmt: FormatRow, rel: string): boolean =>
  !fmt.sampleEvery || !!process.env.G16_FULL || fmt.files.indexOf(rel) % fmt.sampleEvery === 0 || `${fmt.key}|${basename(rel)}` in KNOWN;

const originals = new Map<string, Trace | null>();
/** Files UADE's own player does not take (it refuses them): no render stage for these. Any other refusal is a failure. */
const NO_RIG = new Set<string>();
// richard-joseph/cannon fodder (intro).sng: UADE refuses it (no Richard Joseph player match), so only bytes and grid are held; no audio verdict.
// face-the-music/rock.ftm, hivelytracker/waiting for a message.hvl, synth-dream/sdr.monsterbusiness 1, tfm-music-maker/rainstorm.tfe,
// digital-tracker-dtm/sonic subspace.dtm: UADE refuses it; the edited-stage now reaches the render since the dtm export is routed.
// tfmx/mdat.hbtitle: UADE refuses each of them as loaded here (measured in the hook run of the G16 batch), so only bytes and grid are held; no audio verdict.
const EXPECTED_NO_RIG: string[] = [
  'face-the-music/rock.ftm', 'fredmon/fuzzball-title.fred', 'hivelytracker/waiting for a message.hvl',
  'richard-joseph/cannon fodder (intro).sng', 'synth-dream/sdr.monsterbusiness 1', 'tfm-music-maker/rainstorm.tfe', 'tfmx/mdat.hbtitle',
  'composer-669/speed fighter.669', 'psm/Epic Pinball - Song 0 - Title.psm', 'advanced-music-format/avoid.amf', 'jaytrax/dreamer.jxs', 'ken-silverman-kdm/kdmsong.kdm', 'pmd/ah01.m',
  'digital-tracker-dtm/sonic subspace.dtm', 'organya/obj0640-1.org', 'studio-pixel---piyopiyo/obj0176-1.pmd', 't0ast/BeRo - popcorn.t0ast',
  'euphony/Mondschein/Mondschein.eup',
  // Byte-exact since the layout-patch export; UADE refuses both, so only bytes and grid are held.
  'composer-667/speed fighter.667', 'soundtracker-pro-ii/noname.stp', 'protracker-iff/rew_vibr.ptm',
  // Byte-exact since export saves the loaded soundlib module (unedited: its bytes); UADE refuses all three.
  'xm/flo boarding - level 1.xm', 'impulse-tracker/absm chain mod.it', 's3m/andante.s3m',
  // UADE does not take the old MusicMaker save as loaded here. Its sound is held tick by tick on the player itself by musicMakerTickExactNuade.test.ts.
  'musicmaker-v8/old/- unknown/moveback.sdata',
];
/**
 * Files UADE takes but plays as noise, so its stream says nothing about the song: the .sog is the
 * Hippel ST SOURCE the editor packs for the player (the Compress step of jochenHippelSTGridMatchesPlayer),
 * not a module the 68k player reads. Their sound is held by that test's packed form; here only bytes and grid.
 */
const NO_RIG_BY_DESIGN = new Set(['hippel-st/astaroth.sog', 'hippel-st/demo music10.sog', 'digibooster/the day after.digi', 'musicmaker-v8/house2.mm8']);
// musicmaker-v8/house2.mm8: 8 voices mixed in software, two on each Paula channel, so a grid column is not a Paula voice here. The sound of an edit is held
// voice by voice on the player itself, all 8 of them, by musicMakerTickExactNuade.test.ts.
// digibooster/the day after.digi: an 8-channel DigiBooster module; UADE has 4 Paula voices and plays it as a stub stream (6 distinct periods in 8 s, none of them the
// edited cell's period 339 on voice 0), so its render cannot hear a note edit. The file edit is held by the byte diff (one period byte at the cell's offset) and the grid reload.
/** The loaded file's own render, once per file. */
async function originalTrace(rig: RigName, rel: string, bytes: Uint8Array, name: string, subsong?: number): Promise<Trace | null> {
  if (NO_RIG_BY_DESIGN.has(rel)) return null;
  if (!originals.has(rel)) {
    const t = await traceOf(rig, bytes, name, subsong);
    originals.set(rel, t);
    if (!t) NO_RIG.add(rel);
  }
  return originals.get(rel)!;
}

async function reload(bytes: Uint8Array, name: string): Promise<GridSong> {
  const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
  return (await parseModuleToSong(new File([bytes.slice().buffer as ArrayBuffer], name), undefined, undefined, undefined, companions)) as unknown as GridSong;
}

interface Edit { p: number; ch: number; r: number; note: number }

/**
 * The first note cell without a command beside it (a plain note), else the first note; moved two
 * semitones: up from the low half of the range, down from the high half.
 */
function pickNote(song: GridSong, heard = 0): Edit | null {
  let first: Edit | null = null;
  let plain: Edit | null = null;
  let seen = 0;
  for (let p = 0; p < song.patterns.length; p++) {
    const chs = song.patterns[p].channels;
    for (let ch = 0; ch < chs.length; ch++) {
      chs[ch].rows.forEach((c, r) => {
        if (!(c.note > 0 && c.note < 95)) return;
        const e = { p, ch, r, note: c.note + (c.note > 48 ? -2 : 2) };
        first ??= e;
        // Only among the first few notes of the first pattern: a plain note deep in the song is not heard in the render window.
        if (p === heard && ++seen <= 8) plain ??= !c.effTyp && !c.eff && !c.effTyp2 && !c.eff2 && !c.volume ? e : null;
      });
    }
  }
  return plain ?? first;
}

interface FormatRow {
  key: string;
  files: string[];
  /** The name UADE is told (its eagleplayers pick a module by prefix or extension). */
  uadeName?: (name: string) => string;
  /** UADE's number of the tune the grid opens on, when that is not the module's first. */
  subsong?: number;
  /**
   * Run one song in this many (plus every KNOWN defect's song); G16_FULL=1 runs every song. Set only
   * where the corpus is large (SunTronic 193 songs, about 4 minutes of import, export and 68k rendering).
   */
  sampleEvery?: number;
  /**
   * The format is out of this run, with the reason: its owner's uncommitted work is rewriting what the
   * round trip runs through, so a result now would be about that tree. Listed by the last test; remove
   * the line when the work lands (the round trip passed 6 of 6 before it).
   */
  held?: string;
  /** The replayer that renders it. */
  rig: RigName;
  /** A note edit also changes the sample the voice plays (the instrument IS the note's record). */
  noteSelectsSample?: boolean;
  /**
   * The replayer picks the Paula voice for each note itself (MaxTrax: MIDI channels, voices allocated per note), so
   * a grid column is not a voice and the edited note may sound on any of them. "Heard" and "only pitch" apply, and
   * every period that differs must have moved by the edited interval.
   */
  voicesAllocated?: boolean;
  /** The edit this format can express; the default moves the first note two semitones. */
  pick?: (song: GridSong, bytes: Uint8Array) => Promise<Edit | null>;
  /** The format's own edit write path; the default is the tracker store's setCell. */
  edit?: (at: Edit) => Promise<void>;
}

// ---- The sound: each format's own replayer, as the chip's input stream -------------------------------

/** One thing a voice's chip was told: pitch writes are `period`, everything else `other`. */
interface Ev { kind: 'period' | 'pointer' | 'other' | 'edge'; text: string; t: number }
/** Per voice, in order. */
/** `end`: the chunk the player reported the song over (a short one ends a little earlier or later each load). */
type Trace = Ev[][] & { end?: number };
type RigName = 'paula' | 'tfmx';

const PAULA_SECONDS = Number(process.env.G16_SECONDS ?? 8);
/** Chunks (UADE, 10 ms, from the emulated frame of each write) or ticks (TFMX) two loads of one module may differ by. Measured: 0 fails the edited Ben Daglish case by one chunk, 1 passes all rows. */
const TIME_JITTER = 1;
const TFMX_TICKS = 3000;
const stats = { renders: 0, events: 0 };
let tfmx: TfmxWalkHost | null = null;

/**
 * UADE running the module's own 68k replayer: every Paula register write per voice with the
 * 10 ms chunk it happened in (the exact input of the chip, so equal streams are equal sound).
 */
/** Module name -> its sample companion (corpus path); the player asks UADE for it by the companion's own name. */
const COMPANIONS: Record<string, string> = { 'sjs.tune6': 'scott-johnston/smp.tune6', 'jpn.virocop-14': 'jason-page/smp.virocop-14', 'thm.nightdawn': 'thomas-hermann/Thomas Hermann/smp.nightdawn', 'dns.ptc': 'dynamic-synthesizer/smp.ptc', 'dawnpatrol-sad.dat': 'paul-robotham/mdtest.ssd' };
/** A sample file several songs share, under the name the player asks for (companionResolver.ts registers it the same way). */
const COMPANION_AS: Record<string, string> = { 'dawnpatrol-sad.dat': 'dawnpatrol-sad.SSD' };

async function paulaTrace(bytes: Uint8Array, name: string, subsong?: number): Promise<Trace | null> {
  // A fresh UADE per render: one that has played other songs carries their state into the next.
  const uade = await openUade();
  const companion = COMPANIONS[name];
  if (companion) addUadeCompanion(uade as unknown as UadeWasm, COMPANION_AS[name] ?? basename(companion), new Uint8Array(readFileSync(join(SONGS, companion))).buffer, 'G16');
  let session: PaulaSession;
  try { session = new PaulaSession(uade, bytes, name, { subsong }); } catch (e) {
    if (/UADE refused/.test(String(e))) return null;
    throw e;
  }
  const per: Trace = Object.assign([[], [], [], []] as Ev[][], { end: Infinity });
  // Stop short of the window's end: a write two loads of one module drift by a few chunks over the window.
  const last = PAULA_SECONDS * 100 - 50;
  const add = (writes: PaulaWrite[]) => {
    for (const w of writes) {
      if (w.voice >= 4) continue;
      // Emulated time of the write, not the drain chunk: the core runs ahead in bursts, so a drain chunk can be several late.
      const chunk = Math.floor((w.frame ?? 0) / PAULA_CHUNK);
      // Writes in the last chunks (an 'edge') are kept apart: a shift of a chunk moves one across the window's end.
      per[w.voice].push({ kind: chunk > last - TIME_JITTER - 1 ? 'edge' : w.reg === 3 ? 'period' : w.reg < 2 ? 'pointer' : 'other', text: `${w.reg}:${w.value}`, t: chunk });
    }
  };
  add(session.drain());
  for (let chunk = 1; chunk <= PAULA_SECONDS * 100; chunk++) {
    const writes = session.step();
    if (!writes) { per.end = chunk; break; }
    add(writes);
  }
  session.close();
  stats.renders++;
  stats.events += per.reduce((n, v) => n + v.length, 0);
  return per;
}

/** The TFMX decoder (Jochen Hippel .hip / .hip7): every note the sequencer starts, per voice, with its tick. */
async function tfmxTrace(bytes: Uint8Array): Promise<Trace> {
  tfmx ??= await loadTfmxWalkModule();
  const { records, voices } = tfmx.walk(bytes, 0, TFMX_TICKS);
  const per: Trace = Array.from({ length: voices }, () => []);
  for (const r of records) {
    if (r[1] !== 2) continue;
    per[r[2]].push({ kind: 'period', text: `p${r[5]}`, t: r[0] }, { kind: 'other', text: `v${r[9]}`, t: r[0] });
  }
  stats.renders++;
  stats.events += per.reduce((n, v) => n + v.length, 0);
  return per;
}

const traceOf = (rig: RigName, bytes: Uint8Array, name: string, subsong?: number): Promise<Trace | null> => (rig === 'paula' ? paulaTrace(bytes, name, subsong) : tfmxTrace(bytes));

/** Period writes that differ by anything but the edited interval ("voice v: a -> b"): empty when only the edited notes moved. */
function periodsNotMovedBy(a: Trace, b: Trace, semitones: number): string[] {
  const out: string[] = [];
  const periods = (t: Trace, v: number) => (t[v] ?? []).filter((e) => e.kind === 'period').map((e) => Number(e.text.split(':')[1]));
  for (let v = 0; v < a.length; v++) {
    const x = periods(a, v), y = periods(b, v);
    if (x.length !== y.length) out.push(`voice ${v}: ${x.length} period writes -> ${y.length}`);
    // Half a semitone: period tables round to whole numbers.
    x.forEach((p, i) => { if (y[i] !== undefined && y[i] !== p && Math.abs(12 * Math.log2(p / y[i]) - semitones) > 0.5) out.push(`voice ${v}: ${p} -> ${y[i]}`); });
  }
  return out;
}

/** The first place two traces differ, or 'equal'. */
/** `pointers: false` leaves out the sample address writes (a module that grew or shrank moves its samples). */
function traceDiff(a: Trace, b: Trace, only?: (v: number) => boolean, pointers = true): string {
  for (let v = 0; v < Math.max(a.length, b.length); v++) {
    if (only && !only(v)) continue;
    const over = Math.min(a.end ?? Infinity, b.end ?? Infinity) - TIME_JITTER - 1;
    const keep = (e: Ev) => e.kind !== 'edge' && e.t <= over && (pointers || e.kind !== 'pointer');
    const x = (a[v] ?? []).filter(keep), y = (b[v] ?? []).filter(keep);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      // The same module loaded twice in UADE can run one 10 ms chunk apart (vblank jitter): within CHUNK_JITTER is the same moment.
      if (x[i]?.text !== y[i]?.text || Math.abs((x[i]?.t ?? 0) - (y[i]?.t ?? 0)) > TIME_JITTER) return `voice ${v} event ${i}: ${x[i] ? `${x[i].t}:${x[i].text}` : 'none'} vs ${y[i] ? `${y[i].t}:${y[i].text}` : 'none'}`;
    }
  }
  return 'equal';
}

/** A voice's events with the pitch writes taken out: what a note edit must not change. */
const withoutPitch = (t: Trace): Trace => Object.assign(t.map((v) => v.filter((e) => e.kind === 'other')), { end: t.end });

/**
 * Defects the round trip shows today, each tied to its plan unit
 * (thoughts/shared/plans/2026-10-07-grid-from-replayer-walk.md). The row is held to FAIL: when the
 * fix lands the test says so and the row must be removed (a defect never goes quiet).
 * Key: format key, or `<format key>|<file name>`; value per stage.
 */
const KNOWN: Record<string, Partial<Record<'unedited' | 'edited', string>>> = {
  'suntronic|smooth': { edited: 'G16-sunSmooth: no note to edit' },
  fur: { unedited: 'the fixture (nails_PV1000.fur) is not a Neo Geo song: furNoWriter has no module writer for it and, with no original bytes reachable here, the router returns null', edited: 'the fixture (nails_PV1000.fur) is not a Neo Geo song: furNoWriter has no module writer for it and, with no original bytes reachable here, the router returns null' },
};

/** Run `body`; for a known defect it must still fail (a fixed one is reported so its row is removed). */
async function holding(key: string, file: string, stage: 'unedited' | 'edited', body: () => Promise<void>): Promise<void> {
  const why = KNOWN[`${key}|${basename(file)}`]?.[stage] ?? KNOWN[key]?.[stage];
  if (!why) return body();
  let failed = false;
  try { await body(); } catch { failed = true; }
  expect(failed, `known defect fixed, remove it from KNOWN: ${why}`).toBe(true);
}

for (const fmt of FORMATS.filter((f) => !f.held)) {
  describe(`native export round trip: ${fmt.key}`, { timeout: 120000 }, () => {
    for (const rel of fmt.files.filter((f) => sampled(fmt, f))) {
      it(`${rel}: unedited export is the original file and reloads as the same grid`, () => holding(fmt.key, rel, 'unedited', async () => {
        const { bytes, name } = await loadThroughApp(rel);
        const { useTrackerStore } = await import('@/stores/useTrackerStore');
        const loaded = snapshot({ songPositions: useTrackerStore.getState().patternOrder, patterns: useTrackerStore.getState().patterns as never });
        const out = await exportThroughRouter();
        expect(out, 'the router exported').not.toBeNull();
        expect(firstByteDiff(out!, bytes), 'exported bytes equal the original').toBe('equal');
        const back = await reload(out!, name);
        const diff = gridDiff(loaded, back);
        expect(diff.length, diff.slice(0, 6).join(' ; ')).toBe(0);
        // The sound: the format's own replayer, original against the exported file.
        const was = await originalTrace(fmt.rig, rel, bytes, fmt.uadeName?.(name) ?? name, fmt.subsong);
        if (!was) return;
        expect(was.some((v) => v.length > 0), 'the replayer ran and wrote to the chip (sentinel)').toBe(true);
        expect(traceDiff(was, (await traceOf(fmt.rig, out!, fmt.uadeName?.(name) ?? name, fmt.subsong))!), 'rendered stream equal').toBe('equal');
      }));

      it(`${rel}: one edited note exports, reloads as that edit and nothing else moved`, (ctx) => holding(fmt.key, rel, 'edited', async () => {
        const { bytes, name } = await loadThroughApp(rel);
        const { useTrackerStore } = await import('@/stores/useTrackerStore');
        const st = useTrackerStore.getState();
        const before = snapshot({ songPositions: st.patternOrder, patterns: st.patterns as never });
        const at = await (fmt.pick ?? ((s: GridSong) => Promise.resolve(pickNote(s))))(before, bytes);
        if (!at && fmt.pick) ctx.skip('no cell this format can express a note edit on');
        expect(at, 'the grid has a note to edit').not.toBeNull();
        const old = before.patterns[at!.p].channels[at!.ch].rows[at!.r];
        const note = at!.note;
        // In pitch (the octave below C-0 is stored -12..-1, so stored values skip 0)
        const delta = noteValueToPitch(note)! - noteValueToPitch(old.note)!;
        st.setCurrentPattern(at!.p);
        if (fmt.edit) await fmt.edit(at!); else st.setCell(at!.ch, at!.r, { note });
        const out = await exportThroughRouter();
        expect(out).not.toBeNull();
        expect(Buffer.compare(Buffer.from(out!), Buffer.from(bytes)), 'the edit changed the file').not.toBe(0);
        const back = await reload(out!, name);
        const want = snapshot(before);
        want.patterns[at!.p].channels[at!.ch].rows[at!.r].note = note;
        // A track the song reuses (on other steps, other voices with their own transposes, a repeated
        // sub-pattern) shows the edit wherever it plays: one set of bytes. An echo is a cell that moved
        // by the same interval and kept every other field.
        const echo = (d: string) => {
          const m = /^(\d+):(\d+):(\d+) (-?\d+)\/(.*) -> (-?\d+)\/(.*)$/.exec(d);
          const from = m ? noteValueToPitch(+m[4]) : null, to = m ? noteValueToPitch(+m[6]) : null;
          // A cell at the end of the note range (1 or 96) is a pitch the grid clamps: its echo moves by an unknown interval.
          const clamped = !!m && (+m[4] === 1 || +m[4] === 96);
          return !!m && m[5] === m[7] && from !== null && to !== null && (to - from === delta || (clamped && Math.sign(to - from) === Math.sign(delta)));
        };
        // The edited cell itself is checked by its note below: a format whose instrument IS the note's record
        // (Digital Sonix & Chrome) answers an edited pitch with the record that plays it.
        const stray = gridDiff(want, back).filter((d) => !echo(d) && !d.startsWith(`${at!.p}:${at!.ch}:${at!.r} `));
        expect(stray.length, stray.slice(0, 6).join(' ; ')).toBe(0);
        expect(back.patterns[at!.p].channels[at!.ch].rows[at!.r].note, 'the edited cell shows the edit').toBe(note);

        // The sound: the edit is heard, only on the voices whose cells changed, and it is a change of pitch.
        const touched = new Set<number>([at!.ch]);
        const changed = gridDiff(before, back);
        for (const d of changed) touched.add(+d.split(':')[1]);
        // A shared track moves a voice whose grid cell sits at the end of the note range (the grid clamps
        // a pitch it cannot name, so the echo is real but not shown): that voice may change too.
        for (const row of [at!, ...changed.map((d) => { const [p, , r] = d.split(' ')[0].split(':').map(Number); return { p, r }; })]) {
          before.patterns[row.p]?.channels.forEach((c, v) => { const n = c.rows[row.r]?.note; if (n === 1 || n === 96) touched.add(v); });
        }
        const was = await originalTrace(fmt.rig, rel, bytes, fmt.uadeName?.(name) ?? name, fmt.subsong);
        if (!was) return;
        const now = (await traceOf(fmt.rig, out!, fmt.uadeName?.(name) ?? name, fmt.subsong))!;
        if (process.env.G16_DEBUG) {
          const dif: number[] = [];
          for (let i = 0; i < Math.min(out!.length, bytes.length); i++) if (out![i] !== bytes[i]) dif.push(i);
          console.log('[edit]', rel, JSON.stringify(at), 'old', JSON.stringify(old), 'bytes differing', dif.length, dif.slice(0, 6).map((i) => `${i}:${bytes[i]}->${out![i]}`).join(' '), 'sizes', out!.length, bytes.length);
        }
        expect(traceDiff(was, now), 'the edit is heard').not.toBe('equal');
        if (!fmt.voicesAllocated) expect(traceDiff(was, now, (v) => !touched.has(v), out!.length === bytes.length), `voices without a changed cell (${[...touched].join(',')} changed) play as before`).toBe('equal');
        else expect(periodsNotMovedBy(was, now, delta), 'on the allocated voices only the edited note moved').toEqual([]);
        if (!fmt.noteSelectsSample) expect(traceDiff(withoutPitch(was), withoutPitch(now)), 'only pitch changed').toBe('equal');
      }));
    }
  });
}

// Instrument and effect edits (not only notes): a few note cells of the first position get another instrument and an effect; the
// reload shows them. SA stores them only on a track line no other cell shows, so it needs at least one of the candidates to land;
// Puma stores every one. A cell elsewhere may change only as an echo of an edited cell (a shared track).
const INSTR_EFFECT: Array<{ key: string; rel: string; effTyp: number; eff: number; all: boolean; effectOnly?: boolean; swap?: Record<number, number> }> = [
  { key: 'sonicArranger', rel: 'sonic-arranger/mega end.sa', effTyp: 0x10, eff: 30, all: false },
  { key: 'pumaTracker', rel: 'pumatracker/liquid kids - lv1a.puma', effTyp: 0x0C, eff: 20, all: true },
  // Waves (1, 5-8) and samples (2-4) reach different notes and the editor refuses one the new instrument lacks: swap within a kind.
  { key: 'deltaMusic1', rel: 'delta-music/triplex1.dm', effTyp: 0x03, eff: 12, all: true, swap: { 1: 5, 2: 3, 3: 4, 4: 2, 5: 6, 6: 7, 7: 8, 8: 1 } },
  { key: 'deltaMusic2', rel: 'delta-music-2/asperity megademo 3.dm2', effTyp: 0x03, eff: 12, all: true },
  { key: 'synthesis', rel: 'synthesis/space sound.syn', effTyp: 0x03, eff: 12, all: true, effectOnly: true },
  { key: 'inStereo2', rel: 'instereo!-2.0/spaceflight.is20', effTyp: 0x03, eff: 12, all: true, effectOnly: true },
];
describe('native export round trip: instrument and effect edits', { timeout: 120000 }, () => {
  for (const f of INSTR_EFFECT) {
    it(`${f.key}: an edited instrument and effect export and reload as the edit`, async () => {
      const { name } = await loadThroughApp(f.rel);
      const { useTrackerStore } = await import('@/stores/useTrackerStore');
      const st = useTrackerStore.getState();
      const before = snapshot({ songPositions: st.patternOrder, patterns: st.patterns as never });
      const p = before.songPositions[0];
      const picks: Array<{ ch: number; r: number; instrument: number }> = [];
      before.patterns[p].channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
        if (picks.length < 6 && cell.note > 0 && cell.note < 96 && cell.instrument > 0 && !cell.effTyp && !cell.eff && !cell.effTyp2 && !cell.volume && (ch > 0 || r > 0)) picks.push({ ch, r, instrument: f.effectOnly ? cell.instrument : f.swap?.[cell.instrument] ?? (cell.instrument === 1 ? 2 : 1) });
      }));
      expect(picks.length, 'candidate cells').toBeGreaterThan(0);
      st.setCurrentPattern(p);
      for (const k of picks) st.setCell(k.ch, k.r, { instrument: k.instrument, effTyp: f.effTyp, eff: f.eff });
      const out = await exportThroughRouter();
      expect(out).not.toBeNull();
      const back = await reload(out!, name);
      const want = snapshot(before);
      const landed = picks.filter((k) => {
        const g = back.patterns[p].channels[k.ch].rows[k.r];
        return g.instrument === k.instrument && g.effTyp === f.effTyp && g.eff === f.eff;
      });
      for (const k of picks) Object.assign(want.patterns[p].channels[k.ch].rows[k.r], { instrument: k.instrument, effTyp: f.effTyp, eff: f.eff });
      const edited = new Set(picks.map((k) => `${p}:${k.ch}:${k.r} `));
      const stray = gridDiff(want, back).filter((d) => ![...edited].some((e) => d.startsWith(e) && landed.length < picks.length) && !(/\/(\d+)\.(\d+)\//.test(d) && d.includes(`${f.effTyp}.${f.eff}/`)));
      expect(f.all ? landed.length : Math.min(landed.length, 1), `landed ${landed.length} of ${picks.length}`).toBe(f.all ? picks.length : 1);
      expect(stray.slice(0, 6).join(' ; ')).toBe('');
    });
  }
});

describe('native export round trip: the render stage ran', () => {
  it('names every file the replayer rig does not take (nothing is skipped quietly)', () => {
    expect(stats.renders, 'the replayers rendered (sentinel)').toBeGreaterThan(0);
    expect(FORMATS.filter((f) => f.held && !f.held.startsWith('no exporter')).map((f) => f.key), 'formats held out of the run').toEqual([]);
    expect([...NO_RIG].sort()).toEqual([...EXPECTED_NO_RIG].sort());
  });
});

describe('native export round trip: the status recorded in gridProvenance', () => {
  it('says fail exactly for the formats with a known defect, and covers every format of the table', () => {
    for (const fmt of FORMATS) {
      const known = Object.keys(KNOWN).some((k) => k === fmt.key || k.startsWith(`${fmt.key}|`));
      expect(EXPORT_ROUND_TRIP[fmt.key], fmt.key).toBe(fmt.held ? 'n/a' : known ? 'fail' : 'pass');
    }
    expect(Object.keys(EXPORT_ROUND_TRIP).sort()).toEqual(FORMATS.map((f) => f.key).sort());
  });
});
