import React, { useState, useEffect, useRef } from 'react';
import { useProjectStore, useTransportStore, useFormatStore, notify } from '@stores';
import { nativeAy8930, nativeAyClock, nativeAyYm2149, nativePokeyNtsc } from '../furnace/ayClock';
import { FurnaceChipType } from '../../engine/chips/FurnaceChipEngine';
import {
  ChipRecordingSession,
  exportChipMusic,
  formatsForChipTypes,
  getAvailableFormats,
  getLogStatistics,
  parseRegisterLog,
  FORMAT_INFO,
  type ChipExportFormat,
  type RegisterWrite,
} from './ChipExporter';
import type { VGMDataBlock } from './VGMExporter';
import { captureChipTypesOf } from './dispatchRegCapture';
import { platformName } from '../../engine/furnace-dispatch/samplePosition';
import { Button } from '@components/ui/Button';
import { AlertTriangle, Check, Repeat, Repeat1 } from 'lucide-react';

const QUICK_PRESETS: ReadonlyArray<{ fmt: ChipExportFormat; label: string }> = [
  { fmt: 'vgm', label: 'Universal (VGM)' },
  { fmt: 'gym', label: 'Genesis (GYM)' },
  { fmt: 'nsf', label: 'NES (NSF)' },
  { fmt: 'gbs', label: 'Game Boy (GBS)' },
];

const ALL_FORMATS: readonly ChipExportFormat[] = ['vgm', 'gym', 'nsf', 'gbs', 'spc', 'zsm', 'sap', 'tiuna', 's98', 'sndh', 'ym', 'psg', 'taym'];

export interface ChipExportPanelProps {
  handlerRef: React.MutableRefObject<(() => Promise<false | void>) | null>;
  isRendering: boolean;
  setIsRendering: (v: boolean) => void;
  renderProgress: number;
  setRenderProgress: (v: number) => void;
  onClose: () => void;
  onFormatChange?: (extension: string) => void;
}

export const ChipExportPanel: React.FC<ChipExportPanelProps> = ({
  handlerRef,
  isRendering,
  setIsRendering,
  renderProgress,
  setRenderProgress,
  onClose,
  onFormatChange,
}) => {
  const { metadata } = useProjectStore();
  const { bpm, loopStartRow, currentRow, setLoopStartRow } = useTransportStore();

  const [chipFormat, setChipFormat] = useState<ChipExportFormat>('vgm');
  const [chipRecordingSession] = useState(() => new ChipRecordingSession());
  const [isChipRecording, setIsChipRecording] = useState(false);
  const [chipRecordingTime, setChipRecordingTime] = useState(0);
  const [chipLogData, setChipLogData] = useState<Uint8Array | null>(null);
  const [chipRomBlocks, setChipRomBlocks] = useState<VGMDataBlock[]>([]);
  const [chipWrites, setChipWrites] = useState<RegisterWrite[]>([]);
  const [availableChipFormats, setAvailableChipFormats] = useState<ChipExportFormat[]>([]);
  const [chipTitle, setChipTitle] = useState('');
  const [chipAuthor, setChipAuthor] = useState('');
  const [chipLoopPoint, setChipLoopPoint] = useState(0);

  // Formats offered: from the capture once there is one, else from the native song's chip list; null = not known until a capture.
  const furnaceNative = useFormatStore((s) => s.furnaceNative);
  const shownFormats = chipWrites.length > 0 ? availableChipFormats
    : furnaceNative ? formatsForChipTypes(captureChipTypesOf(furnaceNative.chipIds)) : null;
  const usedChipNames = chipWrites.length > 0 ? getLogStatistics(chipWrites).usedChips.map((c) => c.name)
    : (furnaceNative?.chipIds ?? []).map(platformName);

  useEffect(() => {
    if (shownFormats && shownFormats.length > 0 && !shownFormats.includes(chipFormat)) setChipFormat(shownFormats[0]);
  }, [shownFormats, chipFormat]);

  const chipRecordingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Record started the playback itself, so Stop ends it. */
  const startedPlaybackRef = useRef(false);

  // Sync chipLoopPoint with global loopStartRow on mount
  useEffect(() => {
    if (loopStartRow > 0) {
      setChipLoopPoint(loopStartRow);
    }
  }, [loopStartRow]);

  // Notify parent of format changes
  useEffect(() => {
    onFormatChange?.(FORMAT_INFO[chipFormat].extension);
  }, [chipFormat, onFormatChange]);

  // Cleanup chip recording timer on unmount
  useEffect(() => {
    return () => {
      if (chipRecordingTimerRef.current) {
        clearInterval(chipRecordingTimerRef.current);
      }
    };
  }, []);

  const startChipRecording = () => {
    chipRecordingSession.startRecording();
    // A song that was loaded but never played has no chips yet; Record plays it
    // so the capture does not depend on a manual Play.
    if (!useTransportStore.getState().isPlaying) {
      startedPlaybackRef.current = true;
      void useTransportStore.getState().play();
    }
    setIsChipRecording(true);
    setChipRecordingTime(0);
    setChipLogData(null);
    setChipWrites([]);
    setAvailableChipFormats([]);

    // Start timer
    chipRecordingTimerRef.current = setInterval(() => {
      setChipRecordingTime((t) => t + 100);
    }, 100);
  };

  const stopChipRecording = async () => {
    if (chipRecordingTimerRef.current) {
      clearInterval(chipRecordingTimerRef.current);
      chipRecordingTimerRef.current = null;
    }

    const logData = await chipRecordingSession.stopRecording();
    if (startedPlaybackRef.current) {
      startedPlaybackRef.current = false;
      useTransportStore.getState().stop();
    }
    setIsChipRecording(false);
    setChipLogData(logData);
    setChipRomBlocks(chipRecordingSession.getRomBlocks());

    if (logData.length > 0) {
      const writes = parseRegisterLog(logData);
      setChipWrites(writes);
      const formats = getAvailableFormats(writes);
      setAvailableChipFormats(formats);
      if (formats.length > 0 && !formats.includes(chipFormat)) {
        setChipFormat(formats[0]);
      }
    }
  };

  const formatTime = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    const tenths = Math.floor((ms % 1000) / 100);
    return `${minutes}:${secs.toString().padStart(2, '0')}.${tenths}`;
  };

  // Register export handler
  handlerRef.current = async () => {
    // Validate chip export
    if (!chipLogData || chipLogData.length === 0) {
      notify.error('No recording data. Press Record first.');
      return false;
    }

    if (chipWrites.length === 0) {
      notify.error('No register writes captured. Make sure Furnace chips are playing.');
      return false;
    }

    if (!availableChipFormats.includes(chipFormat)) {
      const usedChips = getLogStatistics(chipWrites).usedChips
        .map(c => c.name)
        .join(', ');
      notify.error(`${FORMAT_INFO[chipFormat].name} format is not compatible with chips used: ${usedChips}. Try VGM for universal compatibility.`);
      return false;
    }

    // Show progress
    setIsRendering(true);
    setRenderProgress(0);

    try {
      // Calculate loop point in samples from row number
      const rowsPerBeat = 4;
      const beatsPerSecond = bpm / 60;
      const secondsPerRow = 1 / (beatsPerSecond * rowsPerBeat);
      const loopPointSamples = chipLoopPoint > 0
        ? Math.floor(chipLoopPoint * secondsPerRow * 44100)
        : undefined;

      setRenderProgress(50);

      // Register writes were captured at the song's own AY clock; the header must say so.
      const native = useFormatStore.getState().furnaceNative;
      const ayClock = nativeAyClock(native);
      const ayClock2 = nativeAyClock(native, 1); // TurboSound second AY: its own system entry's clock
      const ntsc = nativePokeyNtsc(native);
      const ay8930 = nativeAy8930(native);
      const chipResult = await exportChipMusic(chipLogData, {
        format: chipFormat,
        // An empty field means the prefilled (placeholder) song name
        title: chipTitle.trim() || metadata.name || 'Untitled',
        author: chipAuthor || metadata.author || 'Unknown',
        loopPoint: loopPointSamples,
        vgm: { dataBlocks: chipRomBlocks, ayClock, ay8930Clock: ay8930?.clock, ay8930HalfClock: ay8930?.halfClock },
        s98: { ayClock, ayClock2 },
        sndh: { ayClock },
        ym: { ayClock },
        psg: { ayClock },
        taym: { ayClock, ym2149: nativeAyYm2149(native), ayClock2, ym2149Chip2: nativeAyYm2149(native, 1) },
        ...(ntsc === undefined ? {} : { sap: { ntsc, tickHz: native?.subsongs[native.activeSubsong]?.hz } }),
      });

      setRenderProgress(100);

      // Download the file
      const url = URL.createObjectURL(chipResult.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = chipResult.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      notify.success(`${FORMAT_INFO[chipFormat].name} file exported successfully!`);
      onClose();
    } catch (error) {
      notify.error(`Export failed: ${(error as Error).message}`);
    } finally {
      setIsRendering(false);
      setRenderProgress(0);
    }
  };

  return (
    <div className="bg-dark-bgSecondary border border-dark-border rounded-lg p-4 mb-4">
      <h3 className="text-sm font-mono font-bold text-accent-primary mb-3">
        Chip Music Export
      </h3>
      <div className="space-y-4">
        {/* Recording controls */}
        <div className="bg-dark-bg border border-dark-border rounded-lg p-3">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-mono text-text-muted">RECORDING</span>
            <span className="text-lg font-mono text-accent-primary font-bold">
              {formatTime(chipRecordingTime)}
            </span>
          </div>
          <div className="flex gap-2">
            {!isChipRecording ? (
              <Button variant="danger" onClick={startChipRecording} className="flex-1 justify-center gap-2">
                <span className="w-3 h-3 rounded-full bg-current" />
                Record
              </Button>
            ) : (
              <Button variant="default" onClick={stopChipRecording} className="flex-1 justify-center gap-2">
                <span className="w-3 h-3 bg-current" />
                Stop
              </Button>
            )}
          </div>
          <p className="text-xs font-mono text-text-muted mt-2">
            {isChipRecording
              ? 'Recording... the song is playing; press Stop when it has finished'
              : chipWrites.length > 0
              ? `Captured ${chipWrites.length.toLocaleString()} register writes`
              : 'Press Record to play the song and capture its chip output'}
          </p>
        </div>

        {/* Chip statistics */}
        {chipWrites.length > 0 && (
          <div className="bg-dark-bg border border-dark-border rounded-lg p-3">
            <h4 className="text-xs font-mono text-text-muted mb-2">CAPTURED DATA</h4>
            {(() => {
              const stats = getLogStatistics(chipWrites);
              return (
                <div className="space-y-1 text-sm font-mono">
                  <div>Duration: <span className="text-accent-primary">{stats.duration.toFixed(1)}s</span></div>
                  <div>Writes: <span className="text-accent-primary">{stats.totalWrites.toLocaleString()}</span></div>
                  <div className="pt-1 border-t border-dark-border mt-2">
                    <span className="text-text-muted">Chips used:</span>
                    {stats.usedChips.map((chip) => (
                      <div key={chip.type} className="ml-2 text-xs">
                        {chip.name}: <span className="text-accent-secondary">{chip.writes.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* Quick presets */}
        {chipWrites.length > 0 && (
          <div className="bg-dark-bg border border-dark-border rounded-lg p-3">
            <div className="text-xs font-mono text-text-muted mb-2">QUICK PRESETS</div>
            <div className="grid grid-cols-2 gap-2">
              {QUICK_PRESETS.filter(({ fmt }) => availableChipFormats.includes(fmt)).map(({ fmt, label }) => (
                <Button
                  key={fmt}
                  variant="ghost"
                  size="sm"
                  onClick={() => setChipFormat(fmt)}
                  className="justify-start font-mono text-xs border border-dark-border hover:border-accent-primary"
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Format selection */}
        <div>
          <label className="block text-xs font-mono text-text-muted mb-2">
            EXPORT FORMAT
          </label>
          {shownFormats === null ? (
            <p className="text-xs font-mono text-text-muted">Record the song to see which chip formats fit its chips.</p>
          ) : shownFormats.length === 0 ? (
            <p className="text-xs font-mono text-accent-warning">
              This song uses {usedChipNames.join(', ') || 'no recorded chip'}; no chip format covers them.
            </p>
          ) : (
          <div className="grid grid-cols-2 gap-2">
            {ALL_FORMATS.filter((fmt) => shownFormats.includes(fmt)).map((fmt) => {
              const info = FORMAT_INFO[fmt];

              // Loop support indicators
              const loopSupport = {
                vgm: { supported: true, type: 'custom' },
                gym: { supported: false, type: 'none' },
                nsf: { supported: true, type: 'auto' },
                gbs: { supported: true, type: 'auto' },
                spc: { supported: false, type: 'none' },
                zsm: { supported: false, type: 'none' },
                sap: { supported: false, type: 'none' },
                tiuna: { supported: false, type: 'none' },
                s98: { supported: true, type: 'custom' },
                sndh: { supported: false, type: 'none' },
                ym: { supported: false, type: 'none' },
                psg: { supported: false, type: 'none' },
                taym: { supported: false, type: 'none' },
              }[fmt] ?? { supported: false, type: 'none' };

              return (
                <Button
                  key={fmt}
                  variant={chipFormat === fmt ? 'primary' : 'default'}
                  onClick={() => setChipFormat(fmt)}
                  className="h-auto flex-col items-stretch gap-0 p-3 text-left"
                >
                  <span className="flex items-center justify-between font-mono text-sm">
                    {info.name}
                    {loopSupport.type === 'custom' && (
                      <span title="Custom loop point supported"><Repeat1 size={12} className="opacity-70" /></span>
                    )}
                    {loopSupport.type === 'auto' && (
                      <span title="Loops entire song automatically"><Repeat size={12} className="opacity-70" /></span>
                    )}
                  </span>
                  <span className="text-xs opacity-70">.{info.extension}</span>
                </Button>
              );
            })}
          </div>
          )}

          {/* Loop point warning/info */}
          {chipLoopPoint > 0 && (
            <div className="mt-2 text-xs">
              {(() => {
                const loopType = {
                  vgm: 'custom',
                  nsf: 'auto',
                  gbs: 'auto',
                  gym: 'none',
                  spc: 'none',
                  zsm: 'none',
                  sap: 'none',
                  tiuna: 'none',
                  s98: 'custom',
                  sndh: 'none',
                  ym: 'none',
                  psg: 'none',
                  taym: 'none',
                }[chipFormat] ?? 'none';

                if (loopType === 'custom') {
                  return (
                    <div className="flex items-center gap-1 text-accent-success">
                      <Check size={12} /> Loop point at row {chipLoopPoint} will be used
                    </div>
                  );
                } else if (loopType === 'auto') {
                  return (
                    <div className="flex items-center gap-1 text-accent-warning">
                      <AlertTriangle size={12} /> {chipFormat.toUpperCase()} loops entire song (custom loop points not supported)
                    </div>
                  );
                } else {
                  return (
                    <div className="flex items-center gap-1 text-accent-warning">
                      <AlertTriangle size={12} /> {chipFormat.toUpperCase()} format does not support loop points
                    </div>
                  );
                }
              })()}
            </div>
          )}

          {/* TurboSound: single-AY formats hold the first chip only; TAYM, VGM and S98 carry both */}
          {(chipFormat === 'psg' || chipFormat === 'ym' || chipFormat === 'sndh')
            && chipWrites.some((w) => w.chipType === FurnaceChipType.AY && w.port >> 9) && (
            <div className="mt-2 flex items-center gap-1 text-xs text-accent-warning">
              <AlertTriangle size={12} /> {chipFormat.toUpperCase()} holds one AY chip: only the first of the two TurboSound chips is exported (TAYM, VGM and S98 keep both)
            </div>
          )}
        </div>

        {/* Metadata */}
        <div className="space-y-2">
          <div>
            <label className="block text-xs font-mono text-text-muted mb-1">
              Title
            </label>
            <input
              type="text"
              value={chipTitle}
              onChange={(e) => setChipTitle(e.target.value)}
              placeholder={metadata.name || 'Untitled'}
              className="input w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-mono text-text-muted mb-1">
              Author
            </label>
            <input
              type="text"
              value={chipAuthor}
              onChange={(e) => setChipAuthor(e.target.value)}
              placeholder={metadata.author || 'Unknown'}
              className="input w-full"
            />
          </div>
        </div>

        {/* Loop Point */}
        <div className="bg-dark-bg border border-dark-border rounded-lg p-3">
          <label className="block text-xs font-mono text-text-muted mb-2">
            LOOP POINT (Row)
          </label>
          <div className="flex gap-2">
            <input
              type="number"
              value={chipLoopPoint}
              onChange={(e) => setChipLoopPoint(Math.max(0, Number(e.target.value)))}
              min={0}
              className="input flex-1 font-mono"
              placeholder="0"
            />
            <Button
              variant="default"
              size="sm"
              onClick={() => {
                setChipLoopPoint(currentRow);
                setLoopStartRow(currentRow);
              }}
              className="font-mono text-xs"
              title="Set loop point to current row"
            >
              From Cursor
            </Button>
          </div>
          <p className="text-xs font-mono text-text-muted mt-2">
            {chipLoopPoint > 0
              ? `Music will loop back to row ${chipLoopPoint}`
              : 'Set to 0 for no loop (one-shot playback)'}
          </p>
        </div>

        {/* Export progress */}
        {isRendering && (
          <div className="bg-dark-bg border border-dark-border rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono text-text-muted">
                Exporting {FORMAT_INFO[chipFormat].name}...
              </span>
              <span className="text-xs font-mono text-accent-primary">
                {renderProgress}%
              </span>
            </div>
            <div className="h-2 bg-dark-border rounded-full overflow-hidden">
              <div
                className="h-full bg-accent-primary transition-all duration-300"
                style={{ width: `${renderProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* Format description */}
        <div className="text-xs font-mono text-text-muted bg-dark-bg border border-dark-border rounded-lg p-3">
          {FORMAT_INFO[chipFormat].description}
        </div>
      </div>
    </div>
  );
};
