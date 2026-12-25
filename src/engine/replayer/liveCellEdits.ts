/**
 * Grid cell edits reach the engine that plays the song.
 *
 * Every grid mutation in useTrackerStore (set, clear, and every bulk edit:
 * paste, cut, transpose, insert/delete row, block ops ...) hands its changed
 * cells to `sendCellEditsToEngine`. The engine is the one the registry starts
 * for the song (`WASM_ENGINES`, first descriptor whose file data the song
 * carries), so the edit goes where the sound comes from:
 *
 *   - a track-index engine (SoundMon, Digital Mugician, Sonic Arranger, Delta
 *     Music, InStereo, Synthesis) takes the replayer's own track index and
 *     row (trackIndexCellEdits), never the grid's pattern number;
 *   - a registry engine with `gridCellEdits` takes each cell through its
 *     setCell(pattern, row, channel, note, instrument, effTyp, eff, volume, effTyp2, eff2);
 *   - a `liveSwap` engine (David Whittaker) takes the whole edited module and plays on from the position it was at
 *     (engineModuleSwap.ts);
 *   - an AdPlug song with an exact grid hands AdPlug the edited file the same way (AdPlugPlayer.swapModule);
 *   - an eagleplayer song whose format re-encodes its whole module from
 *     grid edits (eaglePlayerModuleEdits: MIDI Loriciel) gets a new module;
 *   - a Fred Editor song (FredReplayer2) re-encodes its module and the
 *     replayer swaps it in where it plays (fredModuleEdits);
 *   - otherwise a song with a fixed chip-RAM layout takes it through
 *     writeCellToChipRam (UADE chip RAM, the Ron Klaren replayer, TFMX bytes).
 *
 * Before this, only setCell knew the native replayers (a list of format-store
 * keys copied from the registry); clearCell and the bulk edits wrote UADE chip
 * RAM only, so a cleared or pasted cell on a DSS or Face The Music song was
 * never heard.
 */

import type { TrackerSong } from '../TrackerReplayer';
import type { TrackerCell, Pattern } from '@/types/tracker';
import { moduleHeldIn } from '@/engine/formatFileDataFields';
import { takeRestoredEdits } from '@/lib/song/gridBaseline';
import { writableA2mVersion } from '@/lib/export/A2mExporter';
import { storedChipGrid } from '@/lib/tracker/storedChipGrid';
import { isTrackIndexEngine, applyTrackIndexEdits } from './trackIndexCellEdits';
import { hasModuleEncoder } from '../eagleplayer/eaglePlayerModuleEdits';
import { WASM_ENGINES, shouldActivate, type NativeEngineDescriptor } from './wasmEngineRegistry';

export interface LiveCellEdit {
  pattern: number;
  row: number;
  channel: number;
  cell: TrackerCell;
}

/** The setCell shape every `gridCellEdits` engine implements, in the grid's terms. */
interface GridCellEngine {
  setCell(pattern: number, row: number, channel: number, note: number, instrument: number, effTyp: number, eff: number, volume: number, effTyp2?: number, eff2?: number): void;
}

/** The registry descriptor that plays `song` (what startNativeEngines starts), or null. */
export function playingDescriptor(song: TrackerSong): NativeEngineDescriptor | null {
  return WASM_ENGINES.find((d) => shouldActivate(d, song)) ?? null;
}

/** Where a grid edit of a song goes (one per branch of sendCellEditsToEngine). */
export type LiveEditRoute =
  | 'sidwizard-module' | 'fred-module' | 'actionamics-module' | 'monotone-module' | 'kdm-module' | 'piece-module' | 'buz-module' | 't0ast-module' | 'voices8-module' | 'berotracker-module' | 'organya-module' | 'pxtone-module' | 'aon-module' | 'piyopiyo-module' | 'pt3-module' | 'jxs-module' | 'activisionPro-module' | 'protrekkr-module' | 'jamcracker-module' | 'pretracker-track'
  | 'track-index' | 'grid-cell' | 'engine-swap' | 'eagleplayer-module' | 'hippelst-module' | 'med-module' | 'adplug-module' | 'chip-ram' | 'uade-module' | 'none';

/**
 * The route `sendCellEditsToEngine` takes for `song`, decided from the song alone (no engine
 * running): the one rule the dispatch and the live-edit measurement
 * (liveEditHeard.test.ts) both read.
 */
export function liveEditRoute(song: TrackerSong): { route: LiveEditRoute; engine: string | null } {
  const desc = playingDescriptor(song);
  const engine = desc?.key ?? null;
  const at = (route: LiveEditRoute) => ({ route, engine });
  if (song.sidWizardFileData) return at('sidwizard-module');
  if (desc?.key === 'FredReplayer2') return at('fred-module');
  if (desc?.key === 'ActionamicsReplayer') return at('actionamics-module');
  if (desc?.key === 'MonotoneReplayer') return at('monotone-module');
  if (desc?.key === 'KdmReplayer') return at('kdm-module');
  if (desc?.key === 'PieceReplayer') return at('piece-module');
  if (desc?.key === 'BuzReplayer') return at('buz-module');
  if (desc?.key === 'T0astReplayer') return at('t0ast-module');
  if (desc?.key === 'Voices8Replayer') return at('voices8-module');
  if (desc?.key === 'BeRoTrackerReplayer') return at('berotracker-module');
  if (desc?.key === 'Organya') return at('organya-module');
  if (desc?.key === 'Pxtone') return at('pxtone-module');
  if (desc?.key === 'ArtOfNoise') return at('aon-module');
  if (desc?.key === 'PiyoPiyo') return at('piyopiyo-module');
  if (desc?.key === 'Aylet' && storedChipGrid(song) === 'pt3') return at('pt3-module');
  if (desc?.key === 'Aylet' && storedChipGrid(song) === 'strc') return at('engine-swap');
  if (desc?.key === 'JxsReplayer') return at('jxs-module');
  if (desc?.key === 'ActivisionProReplayer') return at('activisionPro-module');
  if (desc?.key === 'ProTrekkr') return at('protrekkr-module');
  // JamCracker keeps a UADE layout for its byte encoding, but plays in its own WASM: a chip-RAM write is not heard.
  if (desc?.key === 'JamCracker') return at('jamcracker-module');
  // PreTracker carries the .prt for UADE too, but plays in its own WASM: a chip-RAM write is not heard.
  if (desc?.key === 'PreTracker') return at('pretracker-track');
  if (desc && isTrackIndexEngine(desc.key)) return at('track-index');
  // Face The Music has no order list: an edited order is played as measures laid out in that order, so a pattern's number
  // no longer names the measure a cell write would go to.
  if (desc && moduleHeldIn(song, 'faceTheMusicFileData')
    && (song.songPositions.length !== song.patterns.length || song.songPositions.some((p, i) => p !== i))) return at('engine-swap');
  if (desc?.gridCellEdits || desc?.gridCellEditsWhen?.(song)) return at('grid-cell');
  if (desc?.liveSwap) return at('engine-swap');
  if (desc?.key === 'HippelSt') return at('hippelst-module');
  if (desc?.key === 'EaglePlayer' && song.eaglePlayerId && hasModuleEncoder(song)) return at('eagleplayer-module');
  // OctaMED MMD3 and EasyTrax play on libopenmpt, which has no live cell write: the edited module is hot-reloaded.
  // No UADE bytes beside the libopenmpt ones: libopenmpt plays it (injectUADEPlayback gives UADE nothing).
  const libopenmptOnly = !!song.libopenmptFileData && !song.uadeEditableFileData;
  if (libopenmptOnly && (song.uadePatternLayout?.formatId?.startsWith('med_') || song.uadePatternLayout?.formatId === 'etx')) return at('med-module');
  // PC formats (669, MTM, FAR, PLM, STM, STP, UNIC, NRU) keep a layout for export, but the edit reaches libopenmpt through
  // OpenMPTEditBridge.syncCellEdit (useTrackerStore.setCell); a chip-RAM write would land in whatever song UADE last held.
  if (libopenmptOnly && !desc) return at('none');
  // AdPlug songs with an exact grid (RAD, CMF, LucasArts, HSC, Visual Composer, AdLib Tracker 2 of a writable version): the edited file takes the playing one's place.
  // The others have no writer into the played file, so neither a live edit nor the next play can carry one.
  if (song.adplugFileData) return at(song.radFileData || song.uadePatternLayout || writableA2mVersion(song.adplugFileData) ? 'adplug-module' : 'none');
  if (song.uadePatternLayout) return at('chip-ram');
  // A module UADE plays whose edit only the exporter can place (G24): the exported bytes are diffed into chip RAM.
  if (song.uadeEditableFileData && !song.libopenmptFileData) return at('uade-module');
  return at('none');
}

/** Hand edited cells to the engine playing `song`. Safe no-op when nothing editable plays. */
export async function sendCellEditsToEngine(
  song: TrackerSong | null | undefined,
  edits: readonly LiveCellEdit[],
): Promise<void> {
  if (!song || edits.length === 0) return;
  const desc = playingDescriptor(song);
  const { route } = liveEditRoute(song);

  switch (route) {
    // Fred Editor: a grid cell is a line of a pattern; the edit re-encodes the module.
    case 'fred-module': {
      const { applyFredModuleEdits } = await import('../fred-replayer/fredModuleEdits');
      await applyFredModuleEdits(song, edits);
      return;
    }
    // MONOTONE: a grid cell is a word of the file; the edit rewrites the module and the replayer swaps it in.
    case 'jxs-module': {
      const { applyJxsModuleEdits } = await import('../jxs/jxsModuleEdits');
      await applyJxsModuleEdits(song, edits);
      break;
    }
    // SID-WIZARD: the edit rewrites the .swm, SID-Maker exports it again, changed bytes go to C64 RAM.
    case 'sidwizard-module': {
      const { applySidWizardModuleEdits } = await import('../sidwizard/sidWizardModuleEdits');
      await applySidWizardModuleEdits(song, edits);
      break;
    }
    case 'kdm-module': {
      const { applyKdmModuleEdits } = await import('../kdm/kdmModuleEdits');
      await applyKdmModuleEdits(song, edits);
      break;
    }
    case 'jamcracker-module': {
      const { applyJamCrackerModuleEdits } = await import('../jamcracker/jamCrackerModuleEdits');
      await applyJamCrackerModuleEdits(song, edits);
      break;
    }
    case 'piece-module': {
      const { applyPieceModuleEdits } = await import('../piece/pieceModuleEdits');
      await applyPieceModuleEdits(song, edits);
      break;
    }
    case 'voices8-module': {
      const { applyVoices8ModuleEdits } = await import('../voices8/voices8ModuleEdits');
      await applyVoices8ModuleEdits(song, edits);
      break;
    }
    case 't0ast-module': {
      const { applyT0astModuleEdits } = await import('../t0ast/t0astModuleEdits');
      await applyT0astModuleEdits(song, edits);
      break;
    }
    case 'berotracker-module': {
      const { applyBeRoTrackerModuleEdits } = await import('../berotracker/beRoTrackerModuleEdits');
      await applyBeRoTrackerModuleEdits(song, edits);
      break;
    }
    case 'buz-module': {
      const { applyBuzModuleEdits } = await import('../buz/buzModuleEdits');
      await applyBuzModuleEdits(song, edits);
      break;
    }
    case 'organya-module': {
      const { applyOrganyaModuleEdits } = await import('../organya/organyaModuleEdits');
      await applyOrganyaModuleEdits(song, edits);
      break;
    }
    case 'pxtone-module': {
      const { applyPxtoneGridEdits } = await import('../pxtone/pxtoneGridEdits');
      await applyPxtoneGridEdits(song, edits);
      break;
    }
    case 'aon-module': {
      const { applyArtOfNoiseModuleEdits } = await import('../artofnoise/artOfNoiseModuleEdits');
      await applyArtOfNoiseModuleEdits(song, edits);
      break;
    }
    case 'piyopiyo-module': {
      const { applyPiyoPiyoModuleEdits } = await import('../piyopiyo/piyoPiyoModuleEdits');
      await applyPiyoPiyoModuleEdits(song, edits);
      break;
    }
    // PT3 on aylet: a grid note is one byte of the module; the byte goes into the running Z80 memory and the song's files.
    case 'pt3-module': {
      const { applyPt3ModuleEdits } = await import('../pt3/pt3ModuleEdits');
      await applyPt3ModuleEdits(song, edits);
      return;
    }
    case 'monotone-module': {
      const { applyMonotoneModuleEdits } = await import('../monotone/monotoneModuleEdits');
      await applyMonotoneModuleEdits(song, edits);
      return;
    }
    // Actionamics: a grid cell is a row of a voice's track; the edit re-encodes the module.
    case 'actionamics-module': {
      const { applyActionamicsModuleEdits } = await import('../actionamics/actionamicsModuleEdits');
      await applyActionamicsModuleEdits(song, edits);
      return;
    }
    // Activision Pro: a grid cell is a row of a voice's event stream; the edit re-encodes the module.
    case 'activisionPro-module': {
      const { applyActivisionProModuleEdits } = await import('../activisionpro/activisionProModuleEdits');
      await applyActivisionProModuleEdits(song, edits);
      return;
    }
    // ProTrekkr: a grid cell is a 42-byte cell of the song; the bytes go to the running replayer.
    case 'protrekkr-module': {
      const { applyProTrekkrLiveEdits } = await import('../protrekkr/protrekkrLiveEdits');
      await applyProTrekkrLiveEdits(song, edits);
      return;
    }
    // PreTracker: a grid cell is 3 bytes of a track; the bytes go to the running replayer.
    case 'pretracker-track': {
      const { applyPreTrackerGridEdits } = await import('../pretracker/preTrackerGridEdits');
      applyPreTrackerGridEdits(song, edits);
      return;
    }
    // Engines with their own track pool: the replayer's index, not the grid's pattern.
    case 'track-index': {
      const Engine = desc!.staticRef ?? (desc!.dynamicResolver ? await desc!.dynamicResolver() : null);
      if (!Engine?.hasInstance()) return;
      applyTrackIndexEdits(song, desc!.key, Engine.getInstance() as never, edits);
      return;
    }
    case 'grid-cell': {
      const Engine = desc!.staticRef ?? (desc!.dynamicResolver ? await desc!.dynamicResolver() : null);
      if (!Engine) return;
      if (!Engine.hasInstance()) {
        for (const { pattern, row, channel, cell } of edits) Engine.patchModuleCell?.(pattern, row, channel, cell.note ?? 0, cell.instrument ?? 0, cell.effTyp ?? 0, cell.eff ?? 0);
        return;
      }
      const engine = Engine.getInstance() as unknown as GridCellEngine;
      for (const { pattern, row, channel, cell } of edits) {
        engine.setCell(
          pattern, row, channel,
          cell.note ?? 0, cell.instrument ?? 0,
          cell.effTyp ?? 0, cell.eff ?? 0,
          cell.volume ?? 0,
          cell.effTyp2 ?? 0, cell.eff2 ?? 0,
        );
      }
      return;
    }
    // An eagleplayer format whose grid is a reading of the module (MIDI
    // Loriciel: the player's schedule of a MIDI file) re-encodes the module.
    case 'eagleplayer-module': {
      const { applyEaglePlayerModuleEdits } = await import('../eagleplayer/eaglePlayerModuleEdits');
      await applyEaglePlayerModuleEdits(song, edits);
      return;
    }
    // Hippel ST: a grid cell is a row event of the playback image the native player runs; the engine takes the image again.
    case 'hippelst-module': {
      const { applyHippelStEdits } = await import('../hippelst/hippelStEdits');
      await applyHippelStEdits(song, edits);
      return;
    }
    // OctaMED MMD3: a grid cell is a 4-byte cell of the module; the edit patches the module and libopenmpt hot-reloads it.
    case 'med-module': {
      const { applyMedModuleEdits } = await import('../libopenmpt/medModuleEdits');
      applyMedModuleEdits(song);
      return;
    }
    // AdPlug: the file the next play would load, handed to the running player (AdPlugPlayer.swapModule).
    case 'adplug-module': {
      const [{ getAdPlugPlayer }, { adplugLoadArgs }] = await Promise.all([import('@/lib/import/AdPlugPlayer'), import('@/lib/export/CmfExporter')]);
      const player = getAdPlugPlayer();
      if (!player.playing) return;
      const args = await adplugLoadArgs(song, song.adplugFileData!);
      if (player.playing) player.swapModule(...args);
      return;
    }
    // A native worklet engine that takes the whole edited module and runs on from the position played.
    case 'engine-swap': {
      // TFMX rows are pattern ticks: an edit that changes how long a command holds its voice lays the grid out
      // again from the edited bytes (which also hands the running tune the module).
      if (desc!.key === 'TFMXModule') {
        const { editChangesTfmxTicks, editHitsSharedTfmxCommand, relayoutTfmxGrid } = await import('../tfmx/tfmxWaitRelayout');
        if (editChangesTfmxTicks(song, edits) || await editHitsSharedTfmxCommand(edits)) { await relayoutTfmxGrid(); return; }
      }
      const { applyEditedModuleToEngine } = await import('./engineModuleSwap');
      await applyEditedModuleToEngine(song, desc!);
      return;
    }
    case 'chip-ram': {
      const { writeCellToChipRam } = await import('../uade/writeCellToChipRam');
      await Promise.all(edits.map(({ pattern, row, channel, cell }) =>
        writeCellToChipRam(song, pattern, row, channel, cell)));
      if (song.uadePatternLayout?.rowTicksOf) {
        const [{ UADEEngine }, { liveTrackerSong }] = await Promise.all([import('../uade/UADEEngine'), import('@/lib/song/liveSong')]);
        if (UADEEngine.hasInstance()) UADEEngine.getInstance().rowLengthsChanged(liveTrackerSong());
      }
      return;
    }
    case 'uade-module': {
      const { applyEditedModuleToChipRam } = await import('../uade/liveModuleEdits');
      await applyEditedModuleToChipRam(song);
      return;
    }
    case 'none':
      return;
  }
}

/**
 * After a restore: send the user's edited cells (those that differ from the
 * decoded baseline) through the same path an interactive edit takes. Called
 * once the engine has loaded the module; a no-op unless a restore is pending.
 */
export async function replayRestoredEdits(song: TrackerSong): Promise<void> {
  const edits = takeRestoredEdits(song.patterns);
  if (edits.length === 0) return;
  console.log(`[restore] sending ${edits.length} edited cell(s) to the engine`);
  await sendCellEditsToEngine(song, edits);
}

function sameCell(a: TrackerCell, b: TrackerCell): boolean {
  if (a === b) return true;
  const ka = Object.keys(a) as (keyof TrackerCell)[];
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k]);
}

/**
 * The cells of `after` that differ from `before` (every cell when there is no
 * `before`). A bulk edit sends only what it changed, so an engine whose cell
 * write is lossy is never handed cells the user did not touch.
 */
export function changedCells(patternIndex: number, after: Pattern, before?: Pattern): LiveCellEdit[] {
  const edits: LiveCellEdit[] = [];
  after.channels.forEach((ch, c) => {
    const prev = before?.channels[c]?.rows;
    ch.rows.forEach((cell, r) => {
      const old = prev?.[r];
      if (!old || !sameCell(old, cell)) edits.push({ pattern: patternIndex, row: r, channel: c, cell });
    });
  });
  return edits;
}
