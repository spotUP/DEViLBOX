/**
 * Every song format opens with the keyboard where its own samples play. The lower key row used to open at one fixed
 * octave per format family, so many formats played their samples an octave or more too low or too high.
 * One real song per directory of public/data/songs goes through openSong. The table holds the octave measured from
 * that song's sampled notes; a directory in neither table fails, so a new format cannot slip through.
 */
import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const engine = vi.hoisted(() => ({ amigaPeriodSong: undefined as boolean | undefined }));
vi.mock('@/engine/ToneEngine', () => {
  Object.assign(engine, {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
// Node has no audio device: any node or parameter an engine touches while it is prepared is inert.
vi.mock('@/utils/audio-context', async (original) => {
  const inert = (): unknown => new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? undefined : k === 'sampleRate' ? 44100 : k === Symbol.toPrimitive ? () => 0 : inert()),
    apply: () => inert(), set: () => true,
  });
  return { ...await original<Record<string, unknown>>(), getDevilboxAudioContext: () => inert() };
});

import { openSong } from '@/lib/song/openSong';
import { liveSongFormat } from '@/lib/song/liveSong';
import { useEditorStore } from '@/stores/useEditorStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { keyboardPeriod } from '@/engine/keyboardPeriod';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import { noteToMidi } from '@/lib/xmConversions';
import { noteToPeriod, songUsesAmigaPeriods } from '@/lib/amiga/periodNotes';
import { detectFormat, FORMAT_REGISTRY } from '@/lib/import/FormatRegistry';

const PUBLIC = resolve(__dirname, '../../../../public');
const ROOT = join(PUBLIC, 'data/songs');

/** song below public/data/songs | octave the editor opens at */
const MEASURED = `
actionamics/dynablaster.ast | 2
activision-pro/gettysburg.avp | 2
ad-lib/ADL/Frank Klepacki/dune ii - 00.adl | 4
advanced-music-format/avoid.amf | 5
ahx/aces_high.ahx | 3
amc/krymini jingle 1.amc | 2
amigaklang/JosSs-Cream.mod | 2
anders-oland/hot.primemover_01 | 3
AProSys/Petter A. Urkedal/cliffs.aps | 2
art-and-magic/agony-level1.aam | 3
art-of-noise/action_section.aon | 3
ashley-hogg/ash.nobby the aardvark | 2
ay-amadeus/aztec theme.amad | 4
ay-emul/spring.emul | 4
beathoven-synthesizer/beathoven_smallest.bss | 2
behringer-td-3/Acid Pattern 1.seq | 4
ben-daglish/motorhead-titleandingame.bd | 2
ben-daglish-sid/terramex.bds | 2
bp-soundmon-2/aquarivs.bp | 2
bp-soundmon-3/antidust.bp3 | 2
bugmon/BOOM | 3
cheesecutter/abaddon-trouble.ct | 4
chiptracker/chuck rock - chuckrock.mod | 2
chuck-biscuits/chiptracker.cba | 2
composer-667/speed fighter.667 | 5
composer-669/fonetag.669 | 5
composer-670-cdfm/amnesia_credits.c67 | 3
core-design/dynamite dux.core | 1
custommade/battle squadron hiscore.cm | 1
dave-lowe/- unknown/californiagames2.dl | 2
david-hanney/tearaway thomas unused.dh | 2
david-whittaker/apb.dw | 2
delta-music/crusaders1.dm | 3
delta-music-2/anthrox_intro.dm2 | 2
desire/batmanreturns.dsr | 2
devilbox/303-Demo.dbx | 4
digi-trakker/mayday.mdl | 3
digibooster-pro/invisibility.dbm | 2
digital-mugician/believe.dmu | 2
digital-mugician-2/cockwise.mug | 2
digital-sonix-and-chrome/David Hanlon/dragon'sbreath dbfx.dsc | 0
digital-sound-studio/doxtro3.dss | 3
digital-symphony/binary reality.dss | 2
digital-tracker-dtm/sonic subspace.dtm | 5
digital-tracker-mod/essai_18.mod | 2
dirk-bialluch/tpu.timelock ingame | 3
disorder-tracker-2/hyper geckoo.plm | 4
dynamic-synthesizer/dns.ptc | 2
earache/bladerunner.ea | 1
ems/ballade.song.ems | 2
euphony/Mondschein/Mondschein.eup | 3
face-the-music/rock.ftm | 2
farandole-composer/dark dreams.far | 4
fashion-tracker/ivory tover ii.ex | 2
follin-player-ii/follin_smallest.tf | 2
forgotten-worlds/forgotten worlds intro.fw | 3
fred-gray/blacklamp.gray | 1
fredmon/bomb jack.fred | 3
furnace/a2600/Balmeranda.fur | 4
future-composer-1.3/adept.smod | 3
future-composer-1.4/anthrox.fc | 1
future-composer-bsi/newtek.bsi | 2
future-player/hybris.fp | 2
game-music-creator/barbarian 2 title.gmc | 2
gbs/airforce delta.gbs | 4
general-digimusic/breakin's chipsong.gdm | 3
gluemon/gnu-song.glue | 0
goat-tracker-ultra/Jammer/$3LastNight_Jammer.sng | 4
graoumf-tracker-2/gimmekuh.gt2 | 4
gym/level1.gym | 4
hes/impossamole.hes | 4
hippel-7v/ghostbattle_gameover.hip7 | 3
hippel-coso/prehistoric_tale.hipc | 2
hippel-st/astaroth.sog | 4
hippel-st-coso/ghostbattle titletune.soc | 3
his-masters-noise/the funny farm.mod | 2
hivelytracker/hexplosion.hvl | 3
howie-davies/blazing thunder.hd | 2
iff-smus/- unknown/42/42.smus | 3
images-music-system/chip5.ims | 2
impulse-tracker/absm chain mod.it | 4
instereo!-2.0/spaceflight.is20 | 2
it/absm chain mod.it | 4
ixs/andes.ixs | 5
jam/analogue vibes.jam | 3
jamcracker/analogue_vibes.jam | 3
janko-mrsic-flogel/spacestation.jmf | 2
jason-brooke/feud pal.jb | 2
jason-page/jpn.fire and ice-1 | 2
jason-page-old/paradroid90 long patched.jpo | 3
jaytrax/doodmars - death.jxs | 3
jeroen-tel/insects_in_space.jt | 2
jesper-olsen/georg glaxo/JO.GeorgGlaxo title | 3
ken-silverman-kdm/flysong.kdm | 3
klystrack/Ocean Loader III.kt | 4
kris-hatlelid/fiendish freddys - songs.kh | 2
kss/gradius 2.kss | 4
leggless-music-editor/the punisher gameover.lme | 3
mad-tracker-2/finde somewhere to hide.mt2 | 5
major-tom/pseudofever.arp | 2
maniacs-of-noise/gyroscope.mon | 1
mark-cooksey/grand_national-title.mc | 2
mark-cooksey-old/mco.overlander | 2
mark-ii/astarrsonix.mk2 | 2
maximum-effect/MAX.DinosaurDetective gamedat | 2
maxtrax/antmusic.mxtx | 2
mcmd/- unknown/endless piracy crack intro.mcmd | 1
mdx/1943kaia.mdx | 4
michel-winogradoff/MIDI.Bumpy'sArcadeFantasy | 1
midi/303-pattern_3.mid | 4
midi-loriciel/MIDI.Entity L0 | 1
mike-davies/strider.md | 2
mod/a sleep so deep.mod | 2
multi-tracker/anonymous in 4ce.mtm | 4
multimedia-sound/bottle popper.mms | 3
music-assembler/baseheads.ma | 3
music-maker-4v/easystyleofmsx.mm4 | 2
musicline-editor/drax.ml | 2
musicmaker-v8/house2.mm8 | 3
nintendo-sound-format/4neria/eve burst error - every day.nsf | 4
noisetrekker/d.m.turner remix.ntk | 3
noisetrekker-2/money.ntk | 3
nsf/dr mario.nsf | 4
nsfe/a nightmare on elm street.nsfe | 4
octalyser/follow me to hell.mod | 2
octamed-mmdc/Ratt/captain planet and the planeteers - 1.mmdc | 2
organya/obj0640-1.org | 4
paul-shields/airball-gameover.ps | 2
peter-verswyvelen/Uncle Tom/zarathrusta title.pvp | 2
pierre-adane-packer/Ivanhoe_ivanhoe - bonus.pap | 2
pmd/obj0176-1.pmd | 4
pretracker/the little things.prt | 3
professional-sound-artists/test module.psa | 2
protracker-iff/rew_vibr.ptm | 2
protrekkr/devenirunpoulet.ptk | 4
protrekkr-2/aulral.ptk | 4
psm/Epic Pinball - Song 0 - Title.psm | 6
psycle/8bit05.psy | 4
pumatracker/liquid kids - lv1a.puma | 2
quadra-composer/poison.emod | 2
quartet/qpa.DemoMusic | 2
quartet-st/- unknown/Acid1.4v | 2
real-tracker/odyssey.rtm | 4
richard-joseph/Richard Joseph/aquatic games.sng | 2
rob-hubbard/budokan.rh | 2
ron-klaren/astra 2.rk | 2
s3m/andante.s3m | 4
s98/ys2x105.s98 | 4
sap/amaurote.sap | 4
sawteeth/TEST-all-effects-okolaNUKE.st | 5
sc68/aprentice title.sc68 | 2
scott-johnston/sjs.awesome | 2
scream-tracker-2/slideshow i.stm | 4
screamtracker-stmik/futurebrain.stx | 4
sean-connolly/surf ninjas.scn | 2
sean-conran/count duckula.scr | 2
sid/abaddon-starfish-test.sid | 4
sid-factory-2/Driver 11 Test - Filter.sf2 | 4
sid-wizard/bronkosaurus.swm | 4
sidmon-1/anarchy.sid1 | 3
sidmon-2/bruno_time.sid2 | 5
silmarils/bostonbombclub.mok | 2
sndh/2spaces/dinoride.snd | 4
sonic-arranger/almighty.sa | 2
sonix/games/Spot - The Computer Game!/smus.wait2 | 2
sonix-music-driver/Alan_McKean_&_Mark_Riley/A-10_Tank_Killer/snx.A-10_Tank_Killer_Losing.zip | 2
sonix-scores2/Blood....smus | 3
sonix-smus/ACE II/ACE II.smus | 2
sound-images/- unknown/warinthegulf.tw | 2
sound-master/rackney'sisland 4.sm | 3
sound-master-ii-v1/futureshock-level 3.smpro | 3
sound-master-ii-v3/doofus 3.sm3 | 2
sound-programming-language/boulderdash.spl | 2
soundcontrol/north sea inferno ongame1.sc | 2
soundfactory/goldrunner.psf | 2
soundfx/batdance.sfx | 2
soundtracker-pro-ii/noname.stp | 3
spc/01 - main theme.spc | 4
special-fx/- unknown/striker ingame.jd | 2
special-fx-st/- unknown/batmanthemovie.doda | 3
speedy-a1-system/digital voyage.sas | 2
speedy-system/pauker rap 2.ss | 2
startrekker-am/amsyntdemo.mod | 3
startrekker-flt8/gidion graveland.mod | 2
steve-barrett/street fighter.sb | 2
steve-turner/offroad.jpo | 3
studio-pixel---piyopiyo/obj0176-1.pmd | 4
suntronic/Lightforce | 2
sunvox/last blow.sunvox | 4
symphonie/pas 2 jade.symmod | 4
synth-dream/sdr.monsterbusiness 1 | 2
synth-pack/centerbase soft.osp | 2
synthesis/space sound.syn | 0
tcb-tracker/cannonfodder.tcb | 2
tfm-music-maker/rainstorm.tfe | 4
tfmx/mdat.hbtitle | 3
the-musical-enlightenment/64 conversion.tme | 2
thomas-hermann/Thomas Hermann/thm.blueangel69 | 2
tomy-tracker/inconvenient intro.sg | 2
tunefish/tunefish-noremorse.xrns | 4
ultra-tracker/nightmare on acid.s3m | 4
unic-tracker/african dreams.unic | 2
v2/gamma projection.v2m | 4
velvet-studio/kernel.ams | 5
vgm/sparkster - continue.vgz | 4
wally-beben/wicked.wb | 3
wavesabre/wavesabre-globalgroove.xrns | 4
xm/Organic - Lez Rok.xm | 5
ym/drooling.ym | 4
zoundmonitor/AJ/AJSong/AJSong | 3
`.trim().split('\n').map((l) => l.split(' | ')).map(([song, octave]) => ({ song, octave: Number(octave) }));

/** Directories whose songs cannot be opened in node, with the reason. */
const UNMEASURED: Record<string, string> = {
  '8 Voices': 'its editor WASM module loads only in a browser',
  'ace-tracker': 'not playable yet',
  'appetizer': 'the corpus file is not a supported song',
  'audio-sculpture': 'needs a running audio engine (AudioWorklet) to open',
  'ay-strc': 'its player WASM module loads over fetch; strcGridMatchesAylet.test.ts checks its pitch',
  'berotracker': 'its editor WASM module loads only in a browser',
  'darius-zendeh': 'needs a running audio engine (AudioWorklet) to open',
  'dave-lowe-new': 'needs a running audio engine (AudioWorklet) to open',
  'deflemask': 'needs the Furnace WASM module, which loads only in a browser',
  'delitracker-custom': 'needs a running audio engine (AudioWorklet) to open',
  'digibooster': 'needs a running audio engine (AudioWorklet) to open',
  'famitracker': 'needs the Furnace WASM module, which loads only in a browser',
  'fm-tracker': 'opens through the libopenmpt worklet, which needs a browser',
  'hippel': 'needs a running audio engine (AudioWorklet) to open',
  'infogrames': 'the corpus holds no song beside companion files',
  'instereo!': 'needs a running audio engine (AudioWorklet) to open',
  'karl-morton': 'no player for this .mus',
  'medley': 'needs a running audio engine (AudioWorklet) to open',
  'nerdtracker-2': 'needs the Furnace WASM module, which loads only in a browser',
  'noiserunner': 'needs a running audio engine (AudioWorklet) to open',
  'octamed-mmd0': 'opens through the libopenmpt worklet, which needs a browser',
  'octamed-mmd1': 'opens through the libopenmpt worklet, which needs a browser',
  'octamed-mmd3': 'opens through the libopenmpt worklet, which needs a browser',
  'oktalyzer': 'opens through the libopenmpt worklet, which needs a browser',
  'packed-etc': 'needs a running audio engine (AudioWorklet) to open',
  'paul-robotham': 'the corpus file is not a supported song',
  'paul-summers': 'needs a running audio engine (AudioWorklet) to open',
  'piston-collage': 'its WASM loader needs a browser',
  'piston-collage-protected': 'its WASM loader needs a browser',
  'pokeynoise': 'needs a running audio engine (AudioWorklet) to open',
  'pollytracker': 'needs a running audio engine (AudioWorklet) to open',
  'pt3': 'its editor WASM module loads only in a browser',
  'quartet-psg': 'needs a running audio engine (AudioWorklet) to open',
  'riff-raff': 'the corpus file is not a supported song',
  'rob-hubbard-st': 'needs a running audio engine (AudioWorklet) to open',
  'scumm': 'needs a running audio engine (AudioWorklet) to open',
  'stonetracker': 'the corpus file is not a supported song',
  'syntracker': 'needs a running audio engine (AudioWorklet) to open',
  't0ast': 'its editor WASM module loads only in a browser',
  'tronic': 'needs a running audio engine (AudioWorklet) to open',
  'tsm': 'needs a running audio engine (AudioWorklet) to open',
  'voodoo': 'needs a running audio engine (AudioWorklet) to open',
  'voodoo-supreme': 'needs a running audio engine (AudioWorklet) to open',
};

/** Registry formats whose file names match none of the measured songs: no song of theirs is checked here. */
const REGISTRY_UNMEASURED = new Set(`
adpcmMono alcatrazPacker amosMusicBank andrewParton ansiMusic axs ayStructured beRoTracker bladePacker buz
asap-native cinemaware cinter4 digi digitalSymphony dmf dsm dtl dtm easyTrax emsv6 famitracker fmTracker fmp goatTracker
iceTracker imagoOrpheus inStereo1 inStereoAmbiguous infogrames itp j2b janneSalmijarvi karlMorton kimChristensen
kris laxity magneticFieldsPacker martinWalker med medley mo3 monotone moshPacker musicMaker ned nickPellingPacker
novoTradePacker nru nst ntsp okt onEscapee paulRobotham paulSummers paulTonge piece piyoPiyo pt3 pt36 pxtone qsf
richardJoseph riffRaff robHubbardST scumm stk stoneTracker suntronic t0ast thePlayer40 timeTracker titanicsPacker
tronic uade_abk uade_agi uade_ah uade_arp uade_bfc uade_bsi uade_bvs uade_cba uade_cd uade_chip uade_cus uade_cust
uade_custom uade_dlw uade_dz uade_fc_bsi uade_fp2 uade_fredmon uade_fw uade_hip uade_hn uade_ins uade_lion uade_mg
uade_mkiio uade_mok uade_mso uade_mtp2 uade_mxt uade_mxtx uade_nt uade_ntsp uade_pn uade_psum uade_rhst uade_rkl
uade_sa_old uade_sa_p uade_sc2 uade_sil uade_sog uade_st uade_sun uade_synmod uade_tfhd1_5 uade_tfhd7v uade_tfhdpro
uade_tfmx1_5 uade_tfmx7v uade_tfmxpro uade_thn uade_thx uade_tomy uade_tw uade_vss uax ufo ult wow xmf zxtune
voices8 td3 snevenTracker gsf atariSequence
`.trim().split(/\s+/));

/** Samplers whose key and cell pitch still differ, each with its open cause. */
const PITCH_OPEN = new Set([
  'digibooster-pro', // notes named above the period range
  'face-the-music', // notes named above the period range
  'tcb-tracker', // notes named above the period range
  'protracker-iff', // notes named above the period range
  'maxtrax', // notes named above the period range
  'soundcontrol', // notes named above the period range
  'mcmd', // instrument 1 only, named above the period range
  'digital-tracker-dtm', // instrument 14, above the period table
]);

const bytesOf = (path: string): ArrayBuffer => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const realFetch = globalThis.fetch;
vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
  if (String(url).startsWith('data:')) return realFetch(url, init);
  const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/^file:\/\//, '').replace(/^.*\/public\//, '/').split('?')[0];
  const file = join(PUBLIC, path);
  return existsSync(file) && statSync(file).isFile() ? new Response(readFileSync(file)) : new Response('', { status: 404 });
});

const COMPANION = /^songplay$|^(smp|smpl|ins|set)\.|\.(info|md|txt|ins|dum|fmb|pmb|kwv|nt|bin|set|src|n)$/i;
function companionsOf(path: string): Map<string, ArrayBuffer> {
  const stem = basename(path).replace(/^[a-z0-9]+\./i, '').replace(/\.[^.]+$/, '');
  return new Map(readdirSync(dirname(path), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name !== basename(path) && COMPANION.test(e.name) && (e.name.includes(stem) || /\.(set|kwv)$|^songplay$/i.test(e.name)))
    .map((e) => [e.name, bytesOf(join(dirname(path), e.name))]));
}

const noteName = (n: number): string => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][(n - 1) % 12] + Math.floor((n - 1) / 12);

/** Samplers whose key sounds half a semitone or more off the same note played by a pattern cell. */
function pitchFaults(format: string): string[] {
  const cells = new Map<number, { note: number; period?: number }[]>();
  for (const pattern of useTrackerStore.getState().patterns) for (const channel of pattern.channels) {
    let last = channel.instrumentId ?? 0;
    for (const cell of channel.rows) {
      if (cell.instrument > 0) last = cell.instrument;
      if (cell.note > 0 && cell.note < 97) cells.set(last, [...(cells.get(last) ?? []), cell]);
    }
  }
  const faults: string[] = [];
  for (const inst of useInstrumentStore.getState().instruments) {
    const played = cells.get(inst.id);
    if (!played || inst.synthType !== 'Sampler' || !inst.sample) continue;
    const { note, period } = [...played].sort((a, b) => a.note - b.note)[played.length >> 1];
    const mod = inst.metadata?.modPlayback;
    const rate = inst.sample.sampleRate || 8363;
    const detune = inst.sample.detune ?? 0;
    const tablePeriod = keyboardPeriod(mod, noteName(note), engine.amigaPeriodSong ?? true, undefined, detune);
    // ToneEngine swaps the key's period for the finetuned one of the same note.
    const keyPeriod = tablePeriod && mod?.finetune ? noteToPeriod(note, mod.finetune) : tablePeriod;
    const key = mod?.usePeriodPlayback && keyPeriod
      ? (mod.periodMultiplier ?? 3546895) / keyPeriod
      : rate * 2 ** ((noteToMidi(note) - noteToMidi(inst.sample.baseNote ?? 'C4')) / 12);
    // A MOD cell holds the untuned table period; its player retunes it by the sample's finetune.
    const cellPeriod = mod?.finetune && period === noteToPeriod(note) ? noteToPeriod(note, mod.finetune) : period;
    const cell = rate * samplePlaybackRate(inst, note, cellPeriod, format);
    if (Math.abs(12 * Math.log2(key / cell)) >= 0.5) faults.push(`${inst.id} ${noteName(note)}: key ${Math.round(key)} Hz, cell ${Math.round(cell)} Hz`);
  }
  return faults;
}

describe('the keyboard opens where the song plays its samples', () => {
  it('every song directory is measured or listed with a reason', () => {
    const dirs = readdirSync(ROOT, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    // git holds AProSys and PT3 in capitals; a case-blind disk may show them in lower case.
    const listed = new Set([...MEASURED.map(({ song }) => song.split('/')[0]), ...Object.keys(UNMEASURED)].map((d) => d.toLowerCase()));
    expect(dirs.filter((d) => !listed.has(d.toLowerCase()))).toEqual([]);
    expect(dirs.length).toBeGreaterThan(200);
  });

  it('every registry format is measured or listed', () => {
    const covered = new Set(MEASURED.map(({ song }) => detectFormat(basename(song))?.key));
    expect(FORMAT_REGISTRY.map((f) => f.key).filter((k) => !covered.has(k)).sort()).toEqual([...REGISTRY_UNMEASURED].sort());
  });

  // A song or directory that is only on one machine is not in the repository's corpus.
  it.each(MEASURED.filter(({ song }) => existsSync(join(ROOT, song))))('$song opens at octave $octave', async ({ song, octave }) => {
    const path = join(ROOT, song);
    const companions = companionsOf(path);
    const opened = await openSong({ kind: 'bytes', name: basename(path), bytes: bytesOf(path), ...(companions.size ? { companions } : {}) }, { origin: 'mcp' });
    expect(opened.ok).toBe(true);
    const format = liveSongFormat();
    expect(useEditorStore.getState().currentOctave).toBe(octave);
    expect(engine.amigaPeriodSong).toBe(songUsesAmigaPeriods(format));
    if (!PITCH_OPEN.has(song.split('/')[0])) expect(pitchFaults(format)).toEqual([]);
  }, 150000);
});
