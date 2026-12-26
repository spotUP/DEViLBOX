// src/hooks/dialogs/useExportDialog.ts
/**
 * useExportDialog — Logic hook for ExportDialog.
 *
 * Both dialogs call this hook and keep only their renderer-specific markup.
 * All store subscriptions, local state, effects, and handlers live here.
 */

import { furnaceModuleExportAvailable } from '@/lib/export/FurnaceModuleExporter';
import { furnaceAyScrambleExportAvailable, ayScrambleTempoWarning, type AyScrambleTarget } from '@/lib/export/FurnaceExporter';
import { validExportOptions } from '@/lib/export/validExportOptions';
import { gbRomExportAvailable } from '@/lib/export/gb/gbExport';
import { mdRomExportAvailable } from '@/lib/export/md/mdExport';
import { dosComExportAvailable } from '@/lib/export/dos/dosRadExport';
import { msxRomExportAvailable } from '@/lib/export/msx/msxRadExport';
import { smsRomExportAvailable } from '@/lib/export/sms/smsExport';
import { pceRomExportAvailable } from '@/lib/export/pce/pceExport';
import { validateGtExportOptions, GT_DEFAULT_LOAD_ADDRESS, GT_DEFAULT_ZERO_PAGE, type GtExportFormat } from '@/lib/export/c64/gtExportOptions';
import { c64PrgExportAvailable, c64PrgFromGoatTrackerAvailable, c64PrgFromSidAvailable } from '@/lib/export/c64/c64Export';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { nesRomExportAvailable } from '@/lib/export/nes/nesExport';
import { QUADTONE_PLATFORM } from '@lib/export/zx/zxQuadToneData';
import { zxPt3TapAvailable } from '@lib/export/zx/zxPt3Export';
import { atariStPrgAvailable } from '@lib/export/atari/sndhPrg';
import { quartetPrgAvailable, quartetPsgPrgAvailable } from '@lib/export/atari/quartetPrg';
import { specialFxStPrgAvailable } from '@lib/export/atari/specialFxStPrg';
import { FURNACE_SNES_CHIP_ID } from '@/lib/export/tad/tadSongWriter';
import { useState, useEffect, useCallback, useRef } from 'react';
import { lowOctaveExportRefusal } from '@/lib/tracker/noteValue';
import {
  useTrackerStore,
  useInstrumentStore,
  useProjectStore,
  useTransportStore,
  useAutomationStore,
  useAudioStore,
  notify,
  useFormatStore,
} from '@stores';
import { useUIStore } from '@stores/useUIStore';
import { getToneEngine } from '@engine/ToneEngine';
import {
  exportSong,
  exportSFX,
  exportInstrument,
  importSong,
  importSFX,
  importInstrument,
  detectFileFormat,
  type ExportOptions,
} from '@lib/export/exporters';
import { NanoExporter } from '@lib/export/NanoExporter';
import { saveFurFileWasm, saveFurTextWasm, saveDmfFileWasm, loadFurFileWasm } from '@lib/import/wasm/FurnaceFileOps';

// ── Types ───────────────────────────────────────────────────────────────────────

export type ExportMode = 'nsfCart' | 'patternBundle' | 'song' | 'sfx' | 'instrument' | 'audio' | 'midi' | 'xm' | 'mod' | 'it' | 's3m' | 'chip' | 'nano' | 'native' | 'fur' | 'furText' | 'dmf' | 'furAy' | 'zxTap' | 'zxBeeperTap' | 'zxQuadToneTap' | 'vectrexCart' | 'nesRom' | 'gbRom' | 'mdRom' | 'dosCom' | 'msxRom' | 'smsRom' | 'ggRom' | 'pceRom' | 'c64Prg' | 'gtPlayer' | 'atariStPrg' | 'snesRom' | 'nsfe' | 'tad' | 'adf' | 'hyb';
export type DialogMode = 'export' | 'import';

export type { ExportOptions };

// ── Constants (exported separately, not in hook return) ─────────────────────────

export interface ExportModeOption {
  value: ExportMode;
  label: string;
}

export const EXPORT_MODE_OPTIONS: ExportModeOption[] = [
  { value: 'song', label: 'Song (.dbx)' },
  { value: 'sfx', label: 'SFX (.sfx.json)' },
  { value: 'instrument', label: 'Instrument (.dbi)' },
  { value: 'patternBundle', label: 'Pattern library bundle (.dbpat)' },
  { value: 'audio', label: 'Audio (.wav)' },
  { value: 'midi', label: 'MIDI (.mid)' },
  { value: 'xm', label: 'XM Module (.xm)' },
  { value: 'mod', label: 'MOD Module (.mod)' },
  { value: 'hyb', label: 'Amiga Hybrid (.hyb)' },
  { value: 'it', label: 'IT Module (.it)' },
  { value: 's3m', label: 'S3M Module (.s3m)' },
  { value: 'chip', label: 'Chip (.vgm/.nsf/...)' },
  { value: 'nano', label: 'Nano Binary (.dbn)' },
  { value: 'native', label: 'Native Format (with edits)' },
];

export const FORMAT_EXTENSIONS: Record<ExportMode, string> = {
  song: '.dbx',
  sfx: '.sfx.json',
  instrument: '.dbi',
  patternBundle: '.dbpat',
  audio: '.wav',
  midi: '.mid',
  xm: '.xm',
  mod: '.mod',
  hyb: '.hyb',
  it: '.it',
  s3m: '.s3m',
  chip: '.vgm',
  nano: '.dbn',
  native: '',
  fur: '.fur',
  furText: '.txt',
  dmf: '.dmf',
  furAy: '.fur',
  zxTap: '.tap',
  zxBeeperTap: '.tap',
  zxQuadToneTap: '.tap',
  vectrexCart: '.bin',
  nesRom: '.nes',
  nsfCart: '.nes',
  gbRom: '.gb',
  mdRom: '.bin',
  dosCom: '.com',
  msxRom: '.rom',
  smsRom: '.sms',
  pceRom: '.pce',
  c64Prg: '.prg',
  gtPlayer: '.prg',
  atariStPrg: '.prg',
  ggRom: '.gg',
  snesRom: '.sfc',
  adf: '.adf',
  nsfe: '.nsfe',
  tad: '.zip',
};

export const CHIP_FORMAT_DESCRIPTIONS: Record<string, string> = {
  vgm: 'Video Game Music — multi-chip, custom loop support',
  gym: 'Genesis YM2612 — Sega Genesis/Mega Drive audio',
  nsf: 'NES Sound Format — Nintendo 8-bit audio',
  gbs: 'Game Boy Sound — original Game Boy audio',
  spc: 'SPC700 — Super Nintendo audio processor',
  zsm: 'ZSM — Commander X16 audio',
  sap: 'SAP — Atari 8-bit POKEY audio',
  tiuna: 'TIAUna — Atari 2600 TIA audio',
};

export const CHIP_FORMATS = [
  { id: 'vgm', label: 'VGM', loop: 'custom' as const, ext: '.vgm' },
  { id: 'gym', label: 'GYM', loop: 'none' as const, ext: '.gym' },
  { id: 'nsf', label: 'NSF', loop: 'auto' as const, ext: '.nsf' },
  { id: 'gbs', label: 'GBS', loop: 'auto' as const, ext: '.gbs' },
  { id: 'spc', label: 'SPC', loop: 'none' as const, ext: '.spc' },
  { id: 'zsm', label: 'ZSM', loop: 'none' as const, ext: '.zsm' },
];

// ── Hook ────────────────────────────────────────────────────────────────────────

interface UseExportDialogOptions {
  isOpen: boolean;
}

export function useExportDialog({ isOpen }: UseExportDialogOptions) {
  // ── Store: useTrackerStore ──────────────────────────────────────────────────
  const patterns = useTrackerStore((s) => s.patterns);
  const currentPatternIndex = useTrackerStore((s) => s.currentPatternIndex);
  const importPattern = useTrackerStore((s) => s.importPattern);
  const setCurrentPattern = useTrackerStore((s) => s.setCurrentPattern);
  const loadPatterns = useTrackerStore((s) => s.loadPatterns);

  // ── Store: useInstrumentStore ───────────────────────────────────────────────
  const instruments = useInstrumentStore((s) => s.instruments);
  const currentInstrumentId = useInstrumentStore((s) => s.currentInstrumentId);
  const addInstrument = useInstrumentStore((s) => s.addInstrument);
  const setCurrentInstrument = useInstrumentStore((s) => s.setCurrentInstrument);
  const loadInstruments = useInstrumentStore((s) => s.loadInstruments);

  // ── Store: useProjectStore ──────────────────────────────────────────────────
  const metadata = useProjectStore((s) => s.metadata);
  const setMetadata = useProjectStore((s) => s.setMetadata);

  // ── Store: useTransportStore ────────────────────────────────────────────────
  const bpm = useTransportStore((s) => s.bpm);
  const setBPM = useTransportStore((s) => s.setBPM);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const stop = useTransportStore((s) => s.stop);

  // ── Store: useAutomationStore ───────────────────────────────────────────────
  const curves = useAutomationStore((s) => s.curves);
  const loadCurves = useAutomationStore((s) => s.loadCurves);

  // ── Store: useAudioStore ────────────────────────────────────────────────────
  const masterEffects = useAudioStore((s) => s.masterEffects);
  const setMasterEffects = useAudioStore((s) => s.setMasterEffects);

  // ── Store: useUIStore ───────────────────────────────────────────────────────
  const modalData = useUIStore((s) => s.modalData);

  // ── Store: useFormatStore ───────────────────────────────────────────────────
  const editorMode = useFormatStore((s) => s.editorMode);
  const originalModuleData = useFormatStore((s) => s.originalModuleData);
  const furnaceNative = useFormatStore((s) => s.furnaceNative);
  const uadeEditableFileData = useFormatStore((s) => s.uadeEditableFileData);
  const uadeEditableFileName = useFormatStore((s) => s.uadeEditableFileName);

  // ── Local state ─────────────────────────────────────────────────────────────
  const [dialogMode, setDialogMode] = useState<DialogMode>('export');
  const [exportMode, setExportMode] = useState<ExportMode>('song');
  const [options, setOptions] = useState<ExportOptions>({
    includeAutomation: true,
    prettify: true,
  });
  const [sfxName, setSfxName] = useState('MySound');
  const [selectedPatternIndex, setSelectedPatternIndex] = useState(currentPatternIndex);
  const [selectedInstrumentId, setSelectedInstrumentId] = useState(currentInstrumentId || 0);
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);

  // ── Effects ─────────────────────────────────────────────────────────────────

  // Auto-select audio scope when opened with audioScope hint
  useEffect(() => {
    if (isOpen && modalData?.audioScope) {
      setExportMode('audio');
    }
  }, [isOpen, modalData]);

  // The one export call of the native export router in this dialog (the Export button). Whether the
  // Native option is offered is asked separately (nativeExportAvailableForLiveSong below): the router's
  // exporter table (not a list of editor modes kept here, which missed SunTronic mule.src and Ben
  // Daglish) knows which exporter a song takes. Loaded when asked: it pulls in every exporter. The song is the one the stores hold (null): the replayer's copy is only
  // rebuilt when playback starts, so an edit made since the last play was missing.
  const runNativeExport = useCallback(async () => {
    const { exportNativeFile } = await import('@lib/export/moduleExportService');
    return exportNativeFile();
  }, []);

  const [nativeAvailable, setNativeAvailable] = useState(false);
  const nativeDefaultPicked = useRef(false);
  useEffect(() => { if (!isOpen) nativeDefaultPicked.current = false; }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    // The router answers from its own exporter table without serializing the song; the real export runs
    // only when the Export button asks (runNativeExport).
    import('@lib/export/moduleExportService')
      .then((m) => m.nativeExportAvailableForLiveSong())
      .catch(() => false)
      .then((available) => {
        if (!current) return;
        setNativeAvailable(available);
        // Native is the default when the song has one (owner 2026-12-15); picked once per open, so a later
        // probe (song edited under the open dialog) never overrides the user's own choice.
        if (available && !nativeDefaultPicked.current && !modalData?.audioScope && !modalData?.saveAs) {
          nativeDefaultPicked.current = true;
          setExportMode((m) => (m === 'song' ? 'native' : m));
        }
      });
    return () => { current = false; };
  }, [isOpen, patterns, editorMode, uadeEditableFileData, modalData]);

  /** Amiga Hybrid songs only: samples at twice their rate. */
  const [doubleSampleRate, setDoubleSampleRate] = useState(false);
  const [nativeLabel, setNativeLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    import('@lib/export/moduleExportService')
      .then((m) => m.nativeExporterLabelForLiveSong())
      .catch(() => null)
      .then((label) => { if (current) setNativeLabel(label); });
    return () => { current = false; };
  }, [isOpen, patterns, editorMode, uadeEditableFileData]);

  const [adfAvailable, setAdfAvailable] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    setAdfAvailable(false);
    import('@lib/export/amiga/adfExport')
      .then((m) => m.adfAvailableForLiveSong())
      .catch(() => false)
      .then((available) => { if (current) setAdfAvailable(available); });
    return () => { current = false; };
  }, [isOpen, editorMode, uadeEditableFileData]); // not the patterns: an edit does not change the format

  // ── Shared handler: export song ─────────────────────────────────────────────

  const handleExportSong = useCallback((onClose: () => void) => {
    exportSong(options);
    onClose();
  }, [options]);

  // ── Shared handler: export SFX ──────────────────────────────────────────────

  const handleExportSFX = useCallback((onClose: () => void) => {
    const pattern = patterns[selectedPatternIndex];
    const instrument = instruments.find((i) => i.id === selectedInstrumentId);
    if (!pattern || !instrument) {
      notify.warning('Please select a valid pattern and instrument');
      return;
    }
    exportSFX(sfxName, instrument, pattern, bpm, options);
    onClose();
  }, [patterns, instruments, selectedPatternIndex, selectedInstrumentId, sfxName, bpm, options]);

  // ── Shared handler: export instrument ───────────────────────────────────────

  const handleExportInstrument = useCallback((onClose: () => void) => {
    const instrument = instruments.find((i) => i.id === selectedInstrumentId);
    if (!instrument) {
      notify.warning('Please select a valid instrument');
      return;
    }
    exportInstrument(instrument, options);
    onClose();
  }, [instruments, selectedInstrumentId, options]);

  const furnaceModuleAvailable = furnaceModuleExportAvailable(instruments);

  // ── Shared handler: export fur ──────────────────────────────────────────────

  const handleExportFur = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    // A song composed in the app on Neo Geo voices is written by the module writer;
    // any other Furnace song is the imported module the WASM engine holds.
    let furBuffer: ArrayBuffer | Uint8Array;
    if (furnaceModuleAvailable) {
      const { exportFurnaceModuleFile } = await import('@lib/export/moduleExportService');
      const result = exportFurnaceModuleFile();
      furBuffer = result.bytes;
      result.warnings.forEach((w) => notify.warning(w));
    } else {
      furBuffer = await saveFurFileWasm();
    }
    const blob = new Blob([furBuffer as BlobPart], { type: 'application/octet-stream' });
    const filename = `${metadata.name || 'song'}.fur`;
    downloadFn(blob, filename);
    notify.success(`Furnace file "${filename}" exported successfully! (${furBuffer.byteLength} bytes)`);
    onClose();
  }, [metadata, furnaceModuleAvailable]);

  const handleExportFurText = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    // A song composed in the app is written to a module first so the WASM engine holds it.
    if (furnaceModuleAvailable) {
      const { exportFurnaceModuleFile } = await import('@lib/export/moduleExportService');
      const result = exportFurnaceModuleFile();
      result.warnings.forEach((w) => notify.warning(w));
      await loadFurFileWasm(new Uint8Array(result.bytes).buffer);
    }
    const text = await saveFurTextWasm();
    const filename = `${metadata.name || 'song'}.txt`;
    downloadFn(new Blob([text], { type: 'text/plain' }), filename);
    notify.success(`Furnace text "${filename}" exported successfully! (${text.length} characters)`);
    onClose();
  }, [metadata, furnaceModuleAvailable]);

  const handleExportDmf = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    // Same route as the text export: a composed song goes through its .fur first.
    if (furnaceModuleAvailable) {
      const { exportFurnaceModuleFile } = await import('@lib/export/moduleExportService');
      const result = exportFurnaceModuleFile();
      result.warnings.forEach((w) => notify.warning(w));
      await loadFurFileWasm(new Uint8Array(result.bytes).buffer);
    }
    const { bytes, warnings } = await saveDmfFileWasm();
    warnings.forEach((w) => notify.warning(w));
    const filename = `${metadata.name || 'song'}.dmf`;
    downloadFn(new Blob([bytes], { type: 'application/octet-stream' }), filename);
    notify.success(`DefleMask file "${filename}" exported successfully! (${bytes.byteLength} bytes)`);
    onClose();
  }, [metadata, furnaceModuleAvailable]);

  const furnaceAyAvailable: Record<AyScrambleTarget, boolean> = {
    arcade: furnaceAyScrambleExportAvailable(instruments, 'arcade'),
    vectrex: furnaceAyScrambleExportAvailable(instruments, 'vectrex'),
    zx128: furnaceAyScrambleExportAvailable(instruments, 'zx128'),
    zxbeeper: furnaceAyScrambleExportAvailable(instruments, 'zxbeeper'),
  };
  const [ayTarget, setAyTarget] = useState<AyScrambleTarget>('arcade');
  const furnaceAyTempoWarning = ayScrambleTempoWarning(bpm, ayTarget);

  const handleExportFurAy = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    const { exportFurnaceAyScrambleFile } = await import('@lib/export/moduleExportService');
    const result = exportFurnaceAyScrambleFile(ayTarget);
    result.warnings.forEach((w) => notify.warning(w));
    const blob = new Blob([result.bytes as BlobPart], { type: 'application/octet-stream' });
    const filename = `${metadata.name || 'song'}.fur`;
    downloadFn(blob, filename);
    notify.success(`Furnace file "${filename}" exported successfully! (${result.bytes.byteLength} bytes)`);
    onClose();
  }, [metadata, ayTarget]);

  const zxPt3Available = zxPt3TapAvailable(useFormatStore((s) => s.zxtuneFileData));
  const [zxTapBusy, setZxTapBusy] = useState(false);

  const handleExportZxTap = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    setZxTapBusy(true);
    try {
      if (zxPt3Available) {
        // A .pt3 song: the module itself on the PT3 player, no recording.
        const { exportZxPt3Tap } = await import('@lib/export/zx/zxPt3Export');
        const r = await exportZxPt3Tap(metadata.name || 'song');
        r.warnings.forEach((w) => notify.warning(w));
        downloadFn(new Blob([r.tap as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.tap`);
        notify.success(`ZX Spectrum 128 tape exported (PT3 song data ${r.moduleBytes} bytes, ${r.tap.byteLength} bytes).`);
        onClose();
        return;
      }
      // Any other AY song: its song data on our own Furnace player (never a register recording).
      const { exportZxFurnaceAyTap } = await import('@lib/export/zx/zxPt3Export');
      const r = await exportZxFurnaceAyTap(metadata.name || 'song', metadata.author && metadata.author !== 'Unknown' ? metadata.author : '');
      r.warnings.forEach((w) => notify.warning(w));
      if ((useFormatStore.getState().furnaceSubsongs?.length ?? 0) > 1) notify.warning('The tape holds one song: only the current subsong is on the tape.');
      downloadFn(new Blob([r.tap as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.tap`);
      notify.success(`ZX Spectrum 128 tape exported (song data ${r.moduleBytes} bytes, ${Math.round(r.seconds)} s, ${r.tap.byteLength} bytes).`);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'ZX Spectrum tape export failed.');
    } finally {
      setZxTapBusy(false);
    }
  }, [metadata, zxPt3Available]);

  const [vectrexCartBusy, setVectrexCartBusy] = useState(false);

  const handleExportVectrexCart = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    setVectrexCartBusy(true);
    try {
      const { exportVectrexAyCartridge } = await import('@lib/export/vectrex/vectrexAyExport');
      const title = metadata.name || 'song';
      const r = await exportVectrexAyCartridge(title, metadata.author && metadata.author !== 'Unknown' ? metadata.author : '');
      r.warnings.forEach((w) => notify.warning(w));
      downloadFn(new Blob([r.bin as BlobPart], { type: 'application/octet-stream' }), `${title}.bin`);
      notify.success(`Vectrex cartridge exported (PT3 song data ${r.moduleBytes} bytes, ${Math.round(r.seconds)} s, ${r.bin.byteLength} bytes).`);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Vectrex cartridge export failed.');
    } finally {
      setVectrexCartBusy(false);
    }
  }, [metadata]);

  // NES targets: the FamiStudio engine as a cartridge or FDS disk ('nesRom'), and as an NSFe.
  const nesRomAvailable = nesRomExportAvailable(furnaceNative?.chipIds, furnaceNative?.chipFlags);
  const [nesRomBusy, setNesRomBusy] = useState(false);

  const exportNes = useCallback(async (
    format: 'nes' | 'nsfe',
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    setNesRomBusy(true);
    try {
      const author = metadata.author && metadata.author !== 'Unknown' ? metadata.author : undefined;
      const r = await (await import('@lib/export/nes/nesRecord')).exportNesFamistudioRom(metadata.name || 'song', author, format);
      const label = format === 'nsfe' ? 'NSFe' : 'NES ROM';
      downloadFn(new Blob([r.rom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.${r.ext}`);
      notify.success(`${label} exported (${r.rom.byteLength} bytes).`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'NES export failed.');
    } finally {
      setNesRomBusy(false);
    }
  }, [metadata]);
  const handleExportNesRom = useCallback((d: (blob: Blob, filename: string) => void, c: () => void) => exportNes('nes', d, c), [exportNes]);
  // The loaded .nsf / .nsfe as it is, with its own 6502 driver, on an NES cartridge. Grid edits are not part of it.
  const nsfFileData = useFormatStore((s) => s.nsfFileData);
  const [nsfCartBusy, setNsfCartBusy] = useState(false);
  const handleExportNsfCart = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    if (!nsfFileData) return;
    setNsfCartBusy(true);
    try {
      const r = await (await import('@lib/export/nes/nsfCartridge')).exportNsfCartridge(new Uint8Array(nsfFileData), metadata.name || 'song');
      downloadFn(new Blob([r.rom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.nes`);
      notify.success(`NES cartridge exported (${r.songs} ${r.songs === 1 ? 'song' : 'songs'}, ${r.pal ? 'PAL' : 'NTSC'}).`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'NES cartridge export failed.');
    } finally {
      setNsfCartBusy(false);
    }
  }, [nsfFileData, metadata.name]);
  // Game Boy cartridge (hUGEDriver player ROM).
  const gbRomAvailable = gbRomExportAvailable(furnaceNative?.chipIds);
  const [gbRomBusy, setGbRomBusy] = useState(false);
  const handleExportGbRom = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setGbRomBusy(true);
    try {
      const r = await (await import('@lib/export/gb/gbExport')).exportGbRom();
      downloadFn(new Blob([r.rom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.gb`);
      notify.success(`Game Boy ROM exported (${r.rom.byteLength} bytes).`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Game Boy export failed.');
    } finally {
      setGbRomBusy(false);
    }
  }, [metadata]);
  // Mega Drive ROM (MDSDRV player).
  const mdRomAvailable = mdRomExportAvailable(furnaceNative?.chipIds);
  const [mdRomBusy, setMdRomBusy] = useState(false);
  const handleExportMdRom = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setMdRomBusy(true);
    try {
      const r = await (await import('@lib/export/md/mdExport')).exportMdRom();
      downloadFn(new Blob([r.rom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.bin`);
      notify.success(`Mega Drive ROM exported (${r.rom.byteLength} bytes).`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Mega Drive export failed.');
    } finally {
      setMdRomBusy(false);
    }
  }, [metadata]);
  // MS-DOS AdLib program (Reality's RADPlayer + the .rad tune, or an AdPlug replayer + the Adlib Tracker II, HSC, LDS, D00, CMF, LAA, EDL, ROL, IMF, SCI, KSM, XAD, AdLib S3M or small tracker song).
  const dosComAvailable = dosComExportAvailable(useFormatStore((s) => s.radFileData), useFormatStore((s) => s.adplugFileData), useFormatStore((s) => s.adplugFileName), useFormatStore((s) => s.libopenmptFileData));
  const dosComExt = useFormatStore((s) => s.radFileData) ? '.com' : '.exe';
  const [dosComBusy, setDosComBusy] = useState(false);
  const handleExportDosCom = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setDosComBusy(true);
    try {
      const { data: com, ext, warning } = await (await import('@lib/export/dos/dosRadExport')).exportDosCom({ title: metadata.name || 'song', author: metadata.author || '' });
      // DOS 8.3 name: the program must start from a plain DOS prompt.
      const base = (metadata.name || 'song').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'SONG';
      downloadFn(new Blob([com as BlobPart], { type: 'application/octet-stream' }), `${base}.${ext}`);
      notify.success(`MS-DOS program exported (${com.byteLength} bytes).`);
      if (warning) notify.warning(warning);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'MS-DOS export failed.');
    } finally {
      setDosComBusy(false);
    }
  }, [metadata]);
  // MSX2 + Moonsound cartridge ROM (Reality's RADPlayer in Z80 C + the .rad tune).
  const msxRomAvailable = msxRomExportAvailable(useFormatStore((s) => s.radFileData));
  const [msxRomBusy, setMsxRomBusy] = useState(false);
  const handleExportMsxRom = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setMsxRomBusy(true);
    try {
      const rom = await (await import('@lib/export/msx/msxRadExport')).exportMsxRom({ title: metadata.name || 'song', author: metadata.author || '' });
      downloadFn(new Blob([rom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.rom`);
      notify.success(`MSX cartridge ROM exported (${rom.byteLength} bytes).`);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'MSX export failed.');
    } finally {
      setMsxRomBusy(false);
    }
  }, [metadata]);
  // Master System / Game Gear ROM (Banjo player).
  const smsRomAvailable = smsRomExportAvailable(furnaceNative?.chipIds);
  const [smsRomBusy, setSmsRomBusy] = useState(false);
  const handleExportSmsRom = useCallback(async (gameGear: boolean, downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    const label = gameGear ? 'Game Gear' : 'Master System';
    setSmsRomBusy(true);
    try {
      const r = await (await import('@lib/export/sms/smsExport')).exportSmsRom(gameGear);
      downloadFn(new Blob([r.rom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}${gameGear ? '.gg' : '.sms'}`);
      notify.success(`${label} ROM exported (${r.rom.byteLength} bytes).`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : `${label} export failed.`);
    } finally {
      setSmsRomBusy(false);
    }
  }, [metadata]);
  // PC Engine HuCard (HuSIC driver).
  const pceRomAvailable = pceRomExportAvailable(furnaceNative?.chipIds);
  const [pceRomBusy, setPceRomBusy] = useState(false);
  const handleExportPceRom = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setPceRomBusy(true);
    try {
      const r = await (await import('@lib/export/pce/pceExport')).exportPceRom();
      downloadFn(new Blob([r.rom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.pce`);
      notify.success(`PC Engine ROM exported (${r.rom.byteLength} bytes).`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'PC Engine export failed.');
    } finally {
      setPceRomBusy(false);
    }
  }, [metadata]);
  // Commodore 64 program (GoatTracker 2 playroutine).
  const gtSidCount = useGTUltraStore((s) => s.sidCount);
  const c64PrgFromGt = c64PrgFromGoatTrackerAvailable(editorMode, gtSidCount);
  const c64PrgFromSid = c64PrgFromSidAvailable(useFormatStore((s) => s.c64SidFileData));
  const c64PrgAvailable = c64PrgFromGt || c64PrgFromSid || c64PrgExportAvailable(furnaceNative?.chipIds);
  const [c64PrgBusy, setC64PrgBusy] = useState(false);
  const handleExportC64Prg = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setC64PrgBusy(true);
    try {
      const c64 = await import('@lib/export/c64/c64Export');
      const r = await (c64PrgFromGt ? c64.exportC64PrgFromGoatTracker() : c64PrgFromSid ? c64.exportC64PrgFromSid() : c64.exportC64Prg());
      downloadFn(new Blob([r.prg as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.prg`);
      notify.success(`Commodore 64 program exported (${r.prg.byteLength} bytes).`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Commodore 64 export failed.');
    } finally {
      setC64PrgBusy(false);
    }
  }, [metadata, c64PrgFromGt, c64PrgFromSid]);
  // GoatTracker Ultra player builds (.prg / .sid / .bin) from the engine, at a chosen load address and zero page.
  const gtEngine = useGTUltraStore((s) => s.engine);
  const gtPlayerAvailable = editorMode === 'goattracker' && !!gtEngine;
  const [gtPlayerFormat, setGtPlayerFormat] = useState<GtExportFormat>('sid');
  const [gtLoadAddressText, setGtLoadAddressText] = useState(GT_DEFAULT_LOAD_ADDRESS.toString(16).toUpperCase());
  const [gtZeroPageText, setGtZeroPageText] = useState(GT_DEFAULT_ZERO_PAGE.toString(16).toUpperCase());
  const [gtPlayerBusy, setGtPlayerBusy] = useState(false);
  const handleExportGtPlayer = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    if (!gtEngine) return;
    const opts = { loadAddress: parseInt(gtLoadAddressText, 16), zeroPage: parseInt(gtZeroPageText, 16) };
    const err = validateGtExportOptions(opts);
    if (err) { notify.error(err); return; }
    setGtPlayerBusy(true);
    try {
      const { enginePlayerFile } = await import('@lib/export/c64/c64Export');
      const data = await enginePlayerFile(gtEngine, gtPlayerFormat, opts);
      const mime = gtPlayerFormat === 'sid' ? 'audio/prs.sid' : 'application/octet-stream';
      downloadFn(new Blob([data as BlobPart], { type: mime }), `${metadata.name || 'song'}.${gtPlayerFormat}`);
      notify.success(`GoatTracker .${gtPlayerFormat} exported (${data.byteLength} bytes).`);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'GoatTracker export failed.');
    } finally {
      setGtPlayerBusy(false);
    }
  }, [gtEngine, gtLoadAddressText, gtZeroPageText, gtPlayerFormat, metadata]);
  // Atari ST program: the SNDH file's own 68000 driver (no edits: SNDH is a read-only scope).
  // Quartet ST: the original Atari Quartet player with the edited .4v and its sample bank.
  // Quartet PSG: the edited .sqt, which is its own original 68000 driver.
  const sndhLoaded = atariStPrgAvailable(useFormatStore((s) => s.sndhFileData));
  const quartetStLoaded = quartetPrgAvailable(useFormatStore((s) => s.uadeEditableFileName), useFormatStore((s) => s.uadeCompanionFiles));
  const quartetPsgLoaded = quartetPsgPrgAvailable(useFormatStore((s) => s.uadeEditableFileName));
  // Special FX ST: the .doda module's own ripped 68000 replay, relocated when it carries fixed game addresses.
  const specialFxStLoaded = specialFxStPrgAvailable(useFormatStore((s) => s.uadeEditableFileName));
  const atariStPrgOk = sndhLoaded || quartetStLoaded || quartetPsgLoaded || specialFxStLoaded;
  const [atariStPrgBusy, setAtariStPrgBusy] = useState(false);
  const handleExportAtariStPrg = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setAtariStPrgBusy(true);
    try {
      if (!sndhLoaded && quartetStLoaded) {
        const { exportQuartetStPrg } = await import('@lib/export/atari/quartetPrg');
        const q = await exportQuartetStPrg();
        downloadFn(new Blob([q.prg as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.prg`);
        notify.success(`Atari ST program exported (original Quartet player, 200 Hz, ${q.prg.byteLength} bytes).`);
        onClose();
        return;
      }
      if (!sndhLoaded && quartetPsgLoaded) {
        const { exportQuartetPsgPrg } = await import('@lib/export/atari/quartetPsgPrg');
        const q = await exportQuartetPsgPrg();
        downloadFn(new Blob([q.prg as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.prg`);
        notify.success(`Atari ST program exported (original Quartet PSG driver, 50 Hz, ${q.prg.byteLength} bytes).`);
        onClose();
        return;
      }
      if (!sndhLoaded && specialFxStLoaded) {
        const { exportSpecialFxStPrg } = await import('@lib/export/atari/specialFxStPrg');
        const q = await exportSpecialFxStPrg();
        downloadFn(new Blob([q.prg as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.prg`);
        notify.success(`Atari ST program exported (original Special FX ST replay, 50 Hz, ${q.prg.byteLength} bytes).`);
        onClose();
        return;
      }
      const { exportAtariStPrg } = await import('@lib/export/atari/sndhPrg');
      const r = await exportAtariStPrg();
      downloadFn(new Blob([r.prg as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.prg`);
      notify.success(`Atari ST program exported (subtune ${r.subtune}, ${r.info.rateHz} Hz, ${r.prg.byteLength} bytes).`);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Atari ST export failed.');
    } finally {
      setAtariStPrgBusy(false);
    }
  }, [metadata, sndhLoaded, quartetStLoaded, quartetPsgLoaded, specialFxStLoaded]);
  const [snesRomBusy, setSnesRomBusy] = useState(false);
  const handleExportSnesRom = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    setSnesRomBusy(true);
    try {
      const r = await (await import('@lib/export/moduleExportService')).exportTadProjectFile();
      if (!r.ok || !r.playerRom) throw new Error(r.warnings.find((w) => w.includes('not built')) ?? 'The TAD compiler rejected the project; no SNES ROM was built.');
      downloadFn(new Blob([r.playerRom as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.sfc`);
      notify.success(`SNES ROM exported (${r.playerRom.byteLength} bytes). It plays the first song on boot.`);
      r.warnings.forEach((w) => notify.warning(w));
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'SNES ROM export failed.');
    } finally {
      setSnesRomBusy(false);
    }
  }, [metadata]);
  const handleExportNsfe = useCallback((d: (blob: Blob, filename: string) => void, c: () => void) => exportNes('nsfe', d, c), [exportNes]);

  const [zxBeeperReport, setZxBeeperReport] = useState<{ warnings: string[]; seconds: number } | null>(null);

  // Preview: build the tape when the tile is selected so the dialog can list what is dropped.
  useEffect(() => {
    if (exportMode !== 'zxBeeperTap') return;
    let live = true;
    import('@lib/export/moduleExportService')
      .then((m) => m.exportZxBeeperTapFile())
      .then((r) => { if (live) setZxBeeperReport({ warnings: r.warnings, seconds: r.seconds }); })
      .catch((e) => { if (live) setZxBeeperReport({ warnings: [e instanceof Error ? e.message : 'The song cannot be exported.'], seconds: 0 }); });
    return () => { live = false; };
  }, [exportMode]);

  const handleExportZxBeeperTap = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    try {
      const { exportZxBeeperTapFile } = await import('@lib/export/moduleExportService');
      const r = await exportZxBeeperTapFile(metadata.name || 'song', metadata.author && metadata.author !== 'Unknown' ? metadata.author : '');
      downloadFn(new Blob([r.tap as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.tap`);
      notify.success(`ZX Spectrum beeper tape exported (${r.rows} rows, ${Math.round(r.seconds)} s, ${r.tap.byteLength} bytes).`);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'ZX Spectrum beeper tape export failed.');
    }
  }, [metadata]);

  const quadToneAvailable = (furnaceNative?.chipIds ?? []).includes(QUADTONE_PLATFORM);
  const [zxQuadToneBusy, setZxQuadToneBusy] = useState(false);
  const [zxQuadToneReport, setZxQuadToneReport] = useState<{ warnings: string[]; seconds: number } | null>(null);

  const handleExportZxQuadToneTap = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    setZxQuadToneBusy(true);
    try {
      const { exportZxQuadToneTapFile } = await import('@lib/export/moduleExportService');
      const r = await exportZxQuadToneTapFile(metadata.name || 'song', metadata.author && metadata.author !== 'Unknown' ? metadata.author : '');
      setZxQuadToneReport({ warnings: r.warnings, seconds: r.seconds });
      downloadFn(new Blob([r.tap as BlobPart], { type: 'application/octet-stream' }), `${metadata.name || 'song'}.tap`);
      notify.success(`ZX Spectrum QuadTone tape exported (${r.records} records, ${Math.round(r.seconds)} s, ${r.tap.byteLength} bytes).`);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'ZX Spectrum QuadTone tape export failed.');
    } finally {
      setZxQuadToneBusy(false);
    }
  }, [metadata]);

  const tadAvailable = (furnaceNative?.chipIds ?? []).includes(FURNACE_SNES_CHIP_ID);

  // The one valid-option set for the loaded song (validExportOptions.ts): the dialog shows only these.
  const validModes = validExportOptions({
    maxChannels: Math.max(0, ...patterns.map((p) => p.channels.length)),
    instrumentCount: instruments.length,
    synthTypes: instruments.map((i) => i.synthType),
    nativeAvailable, adfAvailable,
    isFurnaceEditor: editorMode === 'furnace',
    furnaceModuleAvailable, furnaceAyAvailable,
    gbRom: gbRomAvailable, mdRom: mdRomAvailable, dosCom: dosComAvailable, msxRom: msxRomAvailable, pceRom: pceRomAvailable, c64Prg: c64PrgAvailable,
    smsRom: smsRomAvailable, nesRom: nesRomAvailable, quadTone: quadToneAvailable, tad: tadAvailable, zxPt3: zxPt3Available,
    atariStPrg: atariStPrgOk, gtPlayer: gtPlayerAvailable, nsfCart: !!nsfFileData,
  });
  // A song swap can invalidate the selected mode: fall back to the always-valid one.
  useEffect(() => {
    if (!validModes.has(exportMode)) setExportMode('song');
  }, [validModes, exportMode]);
  const [tadReport, setTadReport] = useState<{ warnings: string[]; ram: string; rows: { id: string; label: string; bytes: number }[] } | null>(null);

  const handleExportTad = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    const { exportTadProjectFile } = await import('@lib/export/moduleExportService');
    const result = await exportTadProjectFile();
    const ram = result.ram ? `Common ${result.ram.common} bytes; ${result.ram.songs.map((s) => `${s.name} ${s.bytes} bytes`).join('; ')}` : 'not measured';
    const { tadAudioRamBudget, tadAudioRamWarning } = await import('@lib/export/tad/tadAudioRam');
    const budget = result.audioRam ? tadAudioRamBudget(result.audioRam) : null;
    setTadReport({ warnings: result.warnings, ram, rows: budget?.rows ?? [] });
    const over = budget && tadAudioRamWarning(budget);
    if (over) notify.warning(over);
    downloadFn(new Blob([result.zip as BlobPart], { type: 'application/zip' }), `${metadata.name || 'song'}-tad.zip`);
    // One toast, not one per warning: the full list is in the zip's README.txt (and the dialog on failure).
    if (result.warnings.length) notify.warning(`${result.warnings.length} export warnings (dropped macros/effects). Full list in README.txt in the zip.`);
    if (result.ok) { notify.success(`Terrific Audio Driver project exported (${result.songs.length} songs, ${result.soundEffects.length} sound effects).`); onClose(); }
    else notify.error('The TAD compiler rejected the project. The zip holds the project and compiler log only.');
  }, [metadata]);

  // ── Shared handler: export nano ─────────────────────────────────────────────

  const handleExportNano = useCallback((
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    const refusal = lowOctaveExportRefusal(patterns, 'Nano');
    if (refusal) throw new Error(refusal);
    const sequence = patterns.map((_: unknown, idx: number) => idx);
    const nanoData = NanoExporter.export(instruments, patterns, sequence, bpm, 6);
    const blob = new Blob([new Uint8Array(nanoData)], { type: 'application/octet-stream' });
    const filename = `${metadata.name || 'song'}.dbn`;
    downloadFn(blob, filename);
    notify.success(`Nano binary exported! (${nanoData.length} bytes)`);
    onClose();
  }, [patterns, instruments, bpm, metadata]);

  // ── Shared handler: export native ───────────────────────────────────────────

  const handleExportNative = useCallback(async (
    downloadFn: (blob: Blob, filename: string) => void,
    onClose: () => void,
  ) => {
    // All native-export dispatch lives in the shared router (single source of truth
    // for the Export dialog, the MCP export_native tool, and the FT2 toolbar Save).
    // This consumer keeps only UI concerns: blob download + toasts.
    // The song from the stores (null): the replayer's copy is only rebuilt when
    // playback starts, so an edit made since the last play was missing.
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const hasSong = useTrackerStore.getState().patterns.length > 0;
    let result = await runNativeExport();
    if (doubleSampleRate && result?.filename.endsWith('.hyb')) result = await (await import('@lib/export/AmigaHybridExporter')).doubleHybridSamples(result);

    if (!result) {
      // Name the file: the song's format tag (sc68, Special FX ... load as 'MOD') does not say which format was refused.
      const { useFormatStore } = await import('@stores/useFormatStore');
      const source = useFormatStore.getState().sourceFileName;
      notify.error(hasSong ? `No native exporter for this format${source ? ` (${source})` : ''}: nothing was exported` : 'No song loaded');
      onClose();
      return;
    }

    const blobType = 'application/octet-stream';
    downloadFn(new Blob([result.data as unknown as Uint8Array<ArrayBuffer>], { type: blobType }), result.filename);
    result.companions?.forEach((c) => {
      downloadFn(new Blob([c.data as unknown as Uint8Array<ArrayBuffer>], { type: blobType }), c.name);
    });

    if (result.warnings.length > 0) {
      notify.warning(`Exported with warnings: ${result.warnings.join('; ')}`);
    } else {
      notify.success(`Native format exported: ${result.filename}`);
    }
    onClose();
  }, [runNativeExport, doubleSampleRate]);

  // ── Shared handler: Amiga Hybrid song ───────────────────────────────────────

  const handleExportHybrid = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    const { exportHybridFile } = await import('@lib/export/moduleExportService');
    let r = await exportHybridFile();
    if (doubleSampleRate) r = await (await import('@lib/export/AmigaHybridExporter')).doubleHybridSamples(r);
    downloadFn(new Blob([r.data as unknown as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }), r.filename);
    notify.success(`Amiga Hybrid song exported: ${r.filename}`);
    for (const w of r.warnings) notify.warning(w);
    onClose();
  }, [doubleSampleRate]);

  // ── Shared handler: Amiga disk ──────────────────────────────────────────────

  const handleExportAdf = useCallback(async (downloadFn: (blob: Blob, filename: string) => void, onClose: () => void) => {
    try {
      const { exportLiveSongAdf } = await import('@lib/export/amiga/adfExport');
      const r = await exportLiveSongAdf();
      if (!r) { notify.error('No native exporter available for this format'); return; }
      downloadFn(new Blob([r.data as unknown as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }), r.filename);
      notify.success(`Amiga disk exported (${r.machine}, ${r.data.byteLength} bytes).`);
      for (const w of r.warnings) notify.warning(w);
      onClose();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Amiga disk export failed.');
    }
  }, []);

  // ── Shared handler: import file ─────────────────────────────────────────────

  const handleImportFile = useCallback(async (file: File, onClose: () => void) => {
    // CRITICAL: Stop playback before loading new song to prevent audio glitches
    if (isPlaying) {
      stop();
      const engine = getToneEngine();
      engine.releaseAll();
    }

    try {
      const format = await detectFileFormat(file);

      switch (format) {
        case 'song': {
          const data = await importSong(file);
          if (data) {
            // One parser, one apply for every saved song (this restored its
            // own subset of the project by hand).
            const [{ openSavedSong }, { reopenSavedSong }] = await Promise.all([
              import('@/lib/song/openSong'),
              import('@/lib/song/savedSong'),
            ]);
            // A saved song file is a DEViLBOX project: no source-format instrument lock.
            await openSavedSong({ name: data.metadata.name, source: 'project', song: async () => {
              const song = await reopenSavedSong(data);
              return { ...song, engine: { ...song.engine, projectDocument: true } };
            } });
            notify.success(`Song "${data.metadata.name}" imported!`);
          }
          break;
        }

        case 'sfx': {
          const data = await importSFX(file);
          if (data) {
            // id 0: never the saved id (it would replace the instrument there and skip the slot
            // limit). Refused = warned by addInstrument, and the pattern is not imported either.
            const id = addInstrument({ ...data.instrument, id: 0 });
            if (id === undefined) break;
            const savedId = data.instrument.id;
            const patternIndex = importPattern({
              ...data.pattern,
              channels: data.pattern.channels.map((ch) => ({
                ...ch,
                rows: ch.rows.map((cell) => (cell.instrument === savedId ? { ...cell, instrument: id } : cell)),
              })),
            });
            setCurrentPattern(patternIndex);
            setCurrentInstrument(id);
            notify.success(`SFX "${data.name}" imported!`);
          }
          break;
        }

        case 'instrument': {
          const data = await importInstrument(file);
          if (data) {
            // id 0: never the saved id; addInstrument takes a free slot or warns and refuses.
            const id = addInstrument({ ...data.instrument, id: 0 });
            if (id === undefined) break;
            setCurrentInstrument(id);
            notify.success(`Instrument "${data.instrument.name}" imported!`);
          }
          break;
        }

        default:
          notify.error('Unknown or invalid file format');
      }

      onClose();
    } catch (error) {
      console.error('Import failed:', error);
      notify.error('Import failed: ' + (error as Error).message);
    }
  }, [isPlaying, stop, setMetadata, setBPM, loadPatterns, loadInstruments,
      loadCurves, setMasterEffects, importPattern, addInstrument, setCurrentPattern, setCurrentInstrument]);

  // ── Return ──────────────────────────────────────────────────────────────────

  return {
    // Store bindings
    patterns,
    currentPatternIndex,
    instruments,
    currentInstrumentId,
    metadata,
    bpm,
    isPlaying,
    stop,
    curves,
    masterEffects,
    modalData,
    editorMode,
    originalModuleData,
    uadeEditableFileData,
    uadeEditableFileName,

    // Store setters (used by import handler internally, but also needed by dialog panels)
    setMetadata,
    setBPM,
    loadPatterns,
    loadInstruments,
    loadCurves,
    setMasterEffects,
    importPattern,
    addInstrument,
    setCurrentPattern,
    setCurrentInstrument,

    // Shared state
    dialogMode, setDialogMode,
    exportMode, setExportMode,
    options, setOptions,
    sfxName, setSfxName,
    selectedPatternIndex, setSelectedPatternIndex,
    selectedInstrumentId, setSelectedInstrumentId,
    isRendering, setIsRendering,
    renderProgress, setRenderProgress,

    // Shared handlers
    handleExportSong,
    handleExportSFX,
    handleExportInstrument,
    handleExportFur,
    handleExportFurText,
    handleExportDmf,
    furnaceModuleAvailable,
    handleExportFurAy,
    handleExportZxTap,
    zxTapBusy,
    handleExportVectrexCart,
    vectrexCartBusy,
    handleExportNesRom,
    handleExportGbRom,
    gbRomAvailable,
    gbRomBusy,
    handleExportMdRom,
    mdRomAvailable,
    mdRomBusy,
    handleExportDosCom,
    dosComAvailable,
    dosComExt,
    dosComBusy,
    handleExportMsxRom,
    msxRomAvailable,
    msxRomBusy,
    handleExportSmsRom,
    smsRomAvailable,
    smsRomBusy,
    handleExportPceRom,
    pceRomAvailable,
    pceRomBusy,
    handleExportC64Prg,
    c64PrgAvailable,
    c64PrgBusy,
    handleExportGtPlayer, gtPlayerBusy, gtPlayerFormat, setGtPlayerFormat,
    gtLoadAddressText, setGtLoadAddressText, gtZeroPageText, setGtZeroPageText,
    handleExportAtariStPrg,
    atariStPrgBusy,
    handleExportNsfe,
    nesRomAvailable,
    nesRomBusy,
    handleExportNsfCart,
    nsfCartBusy,
    handleExportZxBeeperTap,
    handleExportZxQuadToneTap,
    quadToneAvailable,
    zxQuadToneBusy,
    zxQuadToneReport,
    zxBeeperReport,
    handleExportTad,
    handleExportSnesRom,
    snesRomBusy,
    tadAvailable,
    tadReport,
    furnaceAyAvailable,
    furnaceAyTempoWarning,
    ayTarget, setAyTarget,
    handleExportNano,
    handleExportNative,
    handleExportHybrid,
    handleExportAdf,
    nativeAvailable,
    nativeLabel,
    doubleSampleRate, setDoubleSampleRate,
    adfAvailable,
    validModes,
    zxPt3Available,
    handleImportFile,
  };
}
