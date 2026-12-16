import { useFormatStore } from '@stores';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';
import type { GTUltraEngine, GtExportAddresses } from '../../../engine/gtultra/GTUltraEngine';
import type { GtExportFormat } from './gtExportOptions';
import { gtUltraTimingOf, parseGoatTrackerSng, writeGoatTrackerSng } from '../../import/formats/GoatTrackerSid';
import { liveFurnaceModule } from '../liveFurModule';
import { loadGTUltraModule } from '../../../engine/gtultra/gtUltraModule';
import { buildC64Prg } from './c64Prg';
import { furnaceToGoatTracker } from './goatSong';
import { c64Message } from './psidPrg';
import { romScrollText } from '../romScrollText';
import { withSid303Baked } from '../../gtultra/sid303';
import type { DeepSIDFileInfo } from '../../sid/composerApi';

/** One SID chip and nothing else: the GT2 playroutine drives one 6581/8580. */
export function c64PrgExportAvailable(chipIds: readonly number[] | undefined): boolean {
  const ids = chipIds ?? [];
  return ids.length === 1 && (ids[0] === FurnaceDispatchPlatform.C64_6581 || ids[0] === FurnaceDispatchPlatform.C64_8580);
}

/** A GoatTracker Ultra song open in its own editor, on one SID: its .sng goes to the packer as is. */
export function c64PrgFromGoatTrackerAvailable(editorMode: string, sidCount: number): boolean {
  return editorMode === 'goattracker' && sidCount === 1;
}

/** GTUltra's packer/relocator: a .sng in, the GoatTracker 2 playroutine plus song data at $1000 out. */
export async function packGoatTrackerSng(sng: Uint8Array): Promise<Uint8Array> {
  // gsong.c savesong writes 3 orderlists when channels 4-6 are empty (checkFor3ChannelSong); 6 means the second SID plays.
  if (parseGoatTrackerSng(sng)?.orderlists[0]?.length !== 3) throw new Error('The Commodore 64 program plays one SID; this song uses two.');
  const w = await loadGTUltraModule();
  w.cwrap('gt_init', null, ['number', 'number'])(44100, 0);
  const p = w._malloc(sng.length);
  w.heap().set(sng, p);
  const ok = w.cwrap('gt_load_sng', 'number', ['number', 'number'])(p, sng.length);
  w._free(p);
  if (!ok) throw new Error('GoatTracker refused the song.');
  const MAX = 65536, o = w._malloc(MAX);
  const n = w.cwrap('gt_export_prg', 'number', ['number', 'number'])(o, MAX);
  const player = w.heap().slice(o, o + n);
  w._free(o);
  if (!n) throw new Error('GoatTracker relocator failed (song too large for the C64?).');
  return player;
}

/** Commodore 64 program: the live song as GoatTracker 2 song data, relocated by GTUltra's packer (same path as tools/c64-rom-save.ts). */
export async function exportC64Prg(): Promise<{ prg: Uint8Array; warnings: string[] }> {
  const st = useFormatStore.getState();
  if (!c64PrgExportAvailable(st.furnaceNative?.chipIds)) throw new Error('This song is not a single-SID (Commodore 64) song.');
  const live = await liveFurnaceModule();
  const g = furnaceToGoatTracker(live.module, live.subsong);
  const player = await packGoatTrackerSng(writeGoatTrackerSng(g.song, g.settings));
  const prg = buildC64Prg(player, live.module.name, live.module.author, c64Message(live.module.name, live.module.author, romScrollText('')), { hz: g.hz, ntsc: g.settings.ntsc });
  return { prg, warnings: [...live.warnings, ...g.lossy.map((l) => `Not carried to GoatTracker: ${l}`)] };
}

/** Export warning while the song plays on the SID3 core: real hardware and the C64 player only have the SID. */
export function sid3ExportWarnings(): string[] {
  return useGTUltraStore.getState().chipEngine !== 'sid'
    ? ['This song plays on the SID3 or DevilSID core here. The exported player runs on a real SID, so filter, resonance and drive sound different.']
    : [];
}

/** The song the GoatTracker Ultra engine holds, saved by the worklet (gsong.c savesong). */
export function engineSng(engine: GTUltraEngine): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const prev = engine.callbacks.onSngData;
    const done = (fn: () => void): void => {
      clearTimeout(timer);
      engine.callbacks.onSngData = prev;
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error('The GoatTracker engine did not answer.'))), 5000);
    engine.callbacks.onSngData = (d) => done(() => (d ? resolve(new Uint8Array(d)) : reject(new Error('The GoatTracker engine could not save the song.'))));
    engine.saveSng();
  });
}

/** The GoatTracker Ultra engine's own player build of the song (relocated .prg, .sid or raw .bin) at the given addresses. */
export function enginePlayerFile(engine: GTUltraEngine, format: GtExportFormat, opts: GtExportAddresses): Promise<Uint8Array> {
  const key = format === 'prg' ? 'onPrgData' : format === 'sid' ? 'onSidData' : 'onBinData';
  // Flat SID 303 sets run their filter envelope in the editor's player only: bake the knobs into table programs for stock players
  return withSid303Baked(() => new Promise<Uint8Array>((resolve, reject) => {
    const prev = engine.callbacks[key];
    const done = (fn: () => void): void => {
      clearTimeout(timer);
      engine.callbacks[key] = prev;
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error('The GoatTracker engine did not answer.'))), 5000);
    engine.callbacks[key] = (d) => done(() => (d ? resolve(new Uint8Array(d)) : reject(new Error(`The GoatTracker engine could not build the .${format}.`))));
    if (format === 'prg') engine.exportPrg(opts); else if (format === 'sid') engine.exportSid(opts); else engine.exportBin(opts);
  }));
}

/** Commodore 64 program from a GoatTracker Ultra song: its own .sng, no conversion. Tick rate from the song's settings block. */
export async function exportC64PrgFromGoatTracker(): Promise<{ prg: Uint8Array; warnings: string[] }> {
  const gt = useGTUltraStore.getState();
  if (!gt.engine || !c64PrgFromGoatTrackerAvailable(useFormatStore.getState().editorMode, gt.sidCount)) {
    throw new Error('No single-SID GoatTracker Ultra song is open.');
  }
  const sng = await engineSng(gt.engine);
  const song = parseGoatTrackerSng(sng);
  if (!song) throw new Error('The GoatTracker engine returned an unreadable song.');
  const t = gtUltraTimingOf(sng) ?? { ntsc: false, multiplier: 1 };
  // gsong.c: multiplier 0 is the half-rate (25/30 Hz) setting.
  const hz = (t.ntsc ? 60 : 50) * (t.multiplier || 0.5);
  const prg = buildC64Prg(await packGoatTrackerSng(sng), song.name, song.author, c64Message(song.name, song.author, romScrollText('')), { hz, ntsc: t.ntsc });
  return { prg, warnings: sid3ExportWarnings() };
}

/** A PSID/RSID file is loaded (the original file, or the PSID a SID-Wizard grid edit rewrote). */
export function c64PrgFromSidAvailable(sidFile: Uint8Array | null | undefined): boolean {
  return sidFile != null;
}

/**
 * Commodore 64 program from the loaded .sid: its own embedded 6502 player at its own load address, the subtune
 * playing now. Only SID-Wizard grid edits are written back into the PSID; any other SID grid exports the original file.
 */
export async function exportC64PrgFromSid(): Promise<{ prg: Uint8Array; warnings: string[] }> {
  const f = useFormatStore.getState();
  if (!f.c64SidFileData) throw new Error('No .sid file is loaded.');
  const { psidToC64Prg } = await import('./psidPrg');
  const sub = f.sidMetadata?.currentSubsong;
  // Custom text first: buildC64Prg cuts the message at 250 characters and STIL comments can be long.
  const r = psidToC64Prg(f.c64SidFileData, sub, true, romScrollText(romScrollText(''), await sidFileInfoText(f.sidMetadata?.author, f.sidMetadata?.title, sub)));
  return { prg: r.prg, warnings: f.sidWizardFileData ? [] : ['Exported from the original .sid file; grid edits are not written into it.'] };
}

/** DeepSID / STIL lines for the scroller: released, then the subtune's STIL title, artist and comments. */
export function sidInfoText(info: DeepSIDFileInfo, subsong = 0): string {
  const stil = info.stil?.[subsong] ?? info.stil?.[0];
  return [
    info.copyright && `RELEASED ${info.copyright}`,
    stil?.title && `STIL: ${stil.title}`,
    stil?.artist && `ARTIST ${stil.artist}`,
    ...(stil?.comment ?? []),
  ].filter(Boolean).join('   ');
}

/** DeepSID file info of the loaded SID (same lookup as the SID info panel); empty offline or when HVSC has no entry. */
async function sidFileInfoText(author: string | undefined, title: string | undefined, subsong?: number): Promise<string> {
  if (!author || !title) return '';
  try {
    const { fetchComposerProfile, fetchFileInfoByPath } = await import('../../sid/composerApi');
    const { sidHvscPath } = await import('../../../hooks/useSIDInfoPanel');
    const composer = await fetchComposerProfile({ author });
    if (!composer.found) return '';
    const info = await fetchFileInfoByPath(sidHvscPath(composer.fullname, title));
    return info ? sidInfoText(info, subsong) : '';
  } catch {
    return ''; // fail-soft: the export never needs the network
  }
}
