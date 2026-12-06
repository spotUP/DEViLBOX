/**
 * FCControls.tsx — Future Composer 1.3/1.4 instrument editor, one screen.
 *
 * Left column: wave picker + preview, vibrato, volume speed and envelope curve.
 * Right column: the step table — one row per freq-macro step (Step | Wave | Arp | Vol),
 * with the macro's loop / jump / end shown as marker rows. Cells edit the imported
 * macro bytes (fcAdapter) and the vol macro bytes, so the exporter writes them back.
 * Styling: design tokens and shared components; the step table follows SawteethControls' point table.
 *
 * When loaded via UADE (uadeChipRam present), scalar params are also written
 * directly to chip RAM so UADE picks them up on the next note trigger.
 *
 * FC vol macro byte layout (instrBase = moduleBase + volMacroPtr + instrIdx*64):
 *   byte[0] = volSpeed  (synthSpeed)
 *   byte[1] = freqMacroIdx  (not exposed — do not overwrite)
 *   byte[2] = vibSpeed
 *   byte[3] = vibDepth
 *   byte[4] = vibDelay
 *   byte[5..63] = vol macro opcodes (0..64 volume, E0 loop, E1 end, E8 sustain, EA slide)
 */

import React, { useRef, useEffect, useCallback, useState, useMemo } from 'react';
import type { FCConfig, UADEChipRamInfo } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { resolveColor, toneColor } from '@components/ui/controlColor';
import { InstrumentTableEditor, SampleBrowserPane, SectionLabel, WaveformThumbnail } from '@components/instruments/shared';
import { FC_STEP_COLUMNS, fcEditStepWave, fcStepCellChange, fcStepCells, fcStepRows, fcStepWaveAt } from '@/components/fc/fcAdapter';
import { UADEChipEditor } from '@/engine/uade/UADEChipEditor';
import { UADEEngine } from '@/engine/uade/UADEEngine';
import { encodeFCVolEnvelope, fcEntryFreqMacro } from '@/engine/uade/chipRamEncoders';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { markInstrumentEdited } from '@/lib/song/gridBaseline';
import { FCEngine } from '@/engine/fc/FCEngine';
import { fcSlotWave } from '@/engine/fc/FCSynth';
import { FutureComposerEngine } from '@/engine/futurecomposer/FutureComposerEngine';
import { fcVolSeqIndex, writeFCReplayerFreqMacro, writeFCReplayerParam } from '@/engine/futurecomposer/fcReplayerParams';

interface FCControlsProps {
  config: FCConfig;
  onChange: (updates: Partial<FCConfig>) => void;
  /** Present when this instrument was loaded via UADE's native FC parser. */
  uadeChipRam?: UADEChipRamInfo;
}

// FC waveform names (0-46). Groups: 0-3 basic, 4-46 composite.
const FC_WAVE_NAMES: Record<number, string> = {
  0: 'Sawtooth', 1: 'Square', 2: 'Triangle', 3: 'Noise',
  4: 'Sawtooth and Square', 5: 'Sawtooth and Triangle', 6: 'Square and Triangle', 7: 'Pulse 1', 8: 'Pulse 2',
  9: 'Pulse 3', 10: 'Pulse 4', 11: 'Pulse 5',
};

function waveLabel(n: number): string {
  return FC_WAVE_NAMES[n] ?? `Wave ${n}`;
}

export const FCControls: React.FC<FCControlsProps> = ({ config, onChange, uadeChipRam }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const chipEditorRef = useRef<UADEChipEditor | null>(null);
  const getEditor = useCallback(() => {
    if (!chipEditorRef.current) {
      chipEditorRef.current = new UADEChipEditor(UADEEngine.getInstance());
    }
    return chipEditorRef.current;
  }, []);

  // `also`: keys changed by the same gesture. One onChange call, because the parents merge into the render-time config.
  const upd = useCallback(<K extends keyof FCConfig>(key: K, value: FCConfig[K], also?: Partial<FCConfig>) => {
    markInstrumentEdited(); // Play rebuilds the module from the exporter instead of reloading the original file
    onChange({ [key]: value, ...also } as Partial<FCConfig>);
    // Push numeric params to the WASM engine for live playback
    if (typeof value === 'number' && FCEngine.hasInstance()) {
      FCEngine.getInstance().setInstrumentParam(0, key as string, value);
    }
  }, [onChange]);

  /**
   * Like `upd`, but also writes a single byte to chip RAM when a UADE context
   * is active. byteOffset is relative to instrBase (start of the 64-byte vol
   * macro for this instrument).
   *
   * Byte map:
   *   0 = synthSpeed
   *   2 = vibSpeed
   *   3 = vibDepth
   *   4 = vibDelay
   *
   * Note: arpTable/synthTable changes are written to a separate freq macro
   * region (sections.freqMacros + freqMacroIdx*64) via writeFreqMacroToChipRam
   * below — they are NOT part of the 64-byte vol macro. The freqMacroIdx is
   * read from vol macro byte[1] at write time so we always target the
   * instrument's actual freq macro.
   */
  const updWithChipRam = useCallback(
    (key: keyof FCConfig, value: FCConfig[keyof FCConfig], byteOffset: number, also?: Partial<FCConfig>) => {
      upd(key as Parameters<typeof upd>[0], value as Parameters<typeof upd>[1], also);
      // The song plays on the FutureComposer WASM replayer: write its vol sequence.
      if (typeof value === 'number') writeFCReplayerParam(uadeChipRam, configRef.current, key, value);
      if (uadeChipRam && typeof value === 'number' && UADEEngine.hasInstance()) {
        void getEditor().writeU8(uadeChipRam.instrBase + byteOffset, value & 0xFF).catch((err) => console.warn('FC chip RAM write failed:', err));
      }
    },
    [upd, uadeChipRam, getEditor],
  );

  /** Raw bytes into the playing FutureComposer replayer's vol sequence (offset 0..63). */
  const writeReplayerVolBytes = useCallback((offset: number, bytes: number[]) => {
    const seq = fcVolSeqIndex(uadeChipRam);
    if (seq >= 0 && FutureComposerEngine.hasInstance()) FutureComposerEngine.getInstance().setVolBytes(seq, offset, bytes);
  }, [uadeChipRam]);

  /**
   * Write the full 64-byte freq macro to chip RAM when synthTable or arpTable changes.
   * The freq macro address is sections.freqMacros + freqMacroIdx * 64,
   * where freqMacroIdx is stored in vol macro byte[1].
   */
  const writeFreqMacroToChipRam = useCallback(
    (newCfg: FCConfig) => {
      writeFCReplayerFreqMacro(uadeChipRam, newCfg);
      if (!uadeChipRam || !uadeChipRam.sections.freqMacros) return;
      if (!UADEEngine.hasInstance()) return; // UADE not active — skip chip RAM write
      void (async () => {
        try {
          const editor = getEditor();
          // Read freqMacroIdx from vol macro byte[1]
          const freqMacroIdxBytes = await editor.readBytes(uadeChipRam.instrBase + 1, 1);
          const freqMacroIdx = freqMacroIdxBytes[0];
          const freqMacroAddr = uadeChipRam.sections.freqMacros + freqMacroIdx * 64;
          void editor.writeBlock(freqMacroAddr, fcEntryFreqMacro(newCfg));
        } catch {
          // WASM not ready or module not loaded — ignore
        }
      })();
    },
    [uadeChipRam, getEditor],
  );

  /** Freq-macro edits: imported macros come back as patched bytes (freqMacros) plus decoded tables. */
  const onMacroEdit = useCallback((updates: Partial<FCConfig>) => {
    markInstrumentEdited();
    onChange(updates);
    if (updates.synthTable || updates.arpTable) writeFreqMacroToChipRam({ ...configRef.current, ...updates });
  }, [onChange, writeFreqMacroToChipRam]);

  // Effective 59-byte vol stream: stored raw bytes, else encoded from the envelope fields.
  const effectiveVolBytes = useMemo<number[]>(() => {
    if (config.volMacroData && config.volMacroData.length > 0) {
      const out = new Array(59).fill(0xE1);
      for (let i = 0; i < Math.min(59, config.volMacroData.length); i++) {
        out[i] = config.volMacroData[i] & 0xFF;
      }
      return out;
    }
    const encoded = encodeFCVolEnvelope(config);
    const out = new Array(59).fill(0xE1);
    for (let i = 0; i < Math.min(59, encoded.length); i++) out[i] = encoded[i];
    return out;
  }, [config]);

  const updateRawVolByte = useCallback(
    (index: number, newVal: number) => {
      const clamped = newVal & 0xFF;
      const current = configRef.current.volMacroData
        ? [...configRef.current.volMacroData]
        : [...effectiveVolBytes];
      // Make sure it's 59 long
      while (current.length < 59) current.push(0xE1);
      current[index] = clamped;
      markInstrumentEdited();
      onChange({ volMacroData: current });
      writeReplayerVolBytes(5 + index, [clamped]);
      if (uadeChipRam && UADEEngine.hasInstance()) {
        void getEditor().writeU8(uadeChipRam.instrBase + 5 + index, clamped)
          .catch((err) => console.warn('FC raw vol byte write failed:', err));
      }
    },
    [effectiveVolBytes, onChange, uadeChipRam, getEditor, writeReplayerVolBytes],
  );

  const rows = useMemo(() => fcStepRows(fcEntryFreqMacro(config), effectiveVolBytes), [config, effectiveVolBytes]);
  const volCurve = rows.flatMap((r) => (r.kind === 'step' && r.vol !== undefined ? [r.vol] : []));
  // The wave shown is the one the step under the table cursor plays, read from the macro the table edits.
  const [cursorRow, setCursorRow] = useState(0);
  const waveStep = fcStepWaveAt(rows, cursorRow);
  const shownWave = waveStep?.wave ?? config.waveNumber;
  const wavePCM = waveStep ? fcSlotWave(config, waveStep.wave! + 10)?.data : config.wavePCM;
  const wavePreview = wavePCM?.map((v) => ((v << 24) >> 24) + 128);
  const volSpeed = config.volMacroSpeed ?? config.synthSpeed ?? 0;

  const cells = useMemo(() => fcStepCells(rows), [rows]);
  const onCellChange = fcStepCellChange(rows, config, onMacroEdit, updateRawVolByte);

  // ── Sample browser pane ──────────────────────────────────────────────────
  // Future Composer waveforms come from a shared 47-entry table that lives
  // in chip RAM (sections.waveData). The parser doesn't expose per-waveform
  // length metadata via sections, but each FCConfig carries its active
  // wave via `waveNumber` + optional `wavePCM` (the decoded samples for
  // that single wave). Walk every FCSynth instrument in the store and
  // list one row per instrument showing its active wave.
  const [showSamplePane, setShowSamplePane] = useState(false);
  const allInstruments = useInstrumentStore((s) => s.instruments);
  const sampleRows = useMemo(() => {
    return allInstruments
      .filter((inst) => inst.synthType === 'FCSynth' && inst.fc)
      .map((inst) => {
        const c = inst.fc!;
        return {
          id: inst.id,
          instrName: inst.name || `#${inst.id}`,
          waveNumber: c.waveNumber,
          waveSize: c.wavePCM?.length ?? 0,
          isCurrent: c === config,
        };
      });
  }, [allInstruments, config]);

  // Same panel / label / knob look as the sibling editors; the accent is the highlight token (FC 1.3's blue headers).
  const accent = resolveColor(toneColor('highlight'));
  const panel = 'rounded-lg border border-accent-highlight/20 bg-accent-highlight/5 p-3';
  const fmt = (v: number) => Math.round(v).toString();

  return (
    <div className="flex flex-col h-full font-mono bg-dark-bg text-text-primary">
      <div className="flex items-center gap-2 px-2 py-1 border-b border-dark-border bg-dark-bgSecondary">
        <span className="text-[10px] font-mono text-text-secondary">Future Composer Instrument</span>
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant={showSamplePane ? 'primary' : 'ghost'} onClick={() => setShowSamplePane((v) => !v)}>
            Samples
          </Button>
          {uadeChipRam && (
            <Button size="sm" variant="default"
              onClick={() => void getEditor().exportModule(uadeChipRam.moduleBase, uadeChipRam.moduleSize, 'song.fc')}>
              Export .fc (Amiga)
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-1 min-h-0 gap-2 p-2">
        <div className="flex flex-col gap-2 w-[220px] shrink-0">
          <div className={panel}>
            <SectionLabel color={accent} label="Wave" />
            <div className="flex flex-col gap-1">
              <CustomSelect
                value={String(shownWave)}
                onChange={(v) => (waveStep ? fcEditStepWave(config, waveStep, parseInt(v), onMacroEdit) : upd('waveNumber', parseInt(v)))}
                options={Array.from({ length: 80 }, (_, i) => ({ value: String(i), label: `${i}: ${waveLabel(i)}` }))}
                className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-[10px] px-2 py-1"
              />
              {wavePreview && wavePreview.length > 0 && (
                <WaveformThumbnail data={wavePreview} maxValue={255} width={196} height={36} color={accent} style="line" />
              )}
            </div>
          </div>
          <div className={panel}>
            <SectionLabel color={accent} label="Vibrato" />
            <div className="flex justify-between">
              <Knob paramKey="fc.vibSpeed" value={config.vibSpeed} min={0} max={63} step={1}
                onChange={(v) => updWithChipRam('vibSpeed', Math.round(v), 2)}
                label="Speed" tone="highlight" size="sm" formatValue={fmt} />
              <Knob paramKey="fc.vibDepth" value={config.vibDepth} min={0} max={63} step={1}
                onChange={(v) => updWithChipRam('vibDepth', Math.round(v), 3)}
                label="Depth" tone="highlight" size="sm" formatValue={fmt} />
              <Knob paramKey="fc.vibDelay" value={config.vibDelay} min={0} max={255} step={1}
                onChange={(v) => updWithChipRam('vibDelay', Math.round(v), 4)}
                label="Delay" tone="highlight" size="sm" formatValue={fmt} />
            </div>
          </div>
          <div className={panel}>
            <SectionLabel color={accent} label="Volume Envelope" />
            <div className="flex flex-col gap-1">
              <Knob paramKey="fc.synthSpeed" value={volSpeed} min={0} max={15} step={1}
                onChange={(v) => updWithChipRam('synthSpeed', Math.round(v), 0, { volMacroSpeed: Math.round(v) })}
                label="Speed" tone="highlight" size="sm" formatValue={fmt} />
              {volCurve.length > 0 && (
                <WaveformThumbnail data={volCurve} maxValue={64} width={196} height={40} color={accent} style="bar" />
              )}
            </div>
          </div>
        </div>
        <div className={`flex flex-col shrink-0 ${panel}`}>
          <InstrumentTableEditor label="Steps" columns={FC_STEP_COLUMNS} rows={cells} onCellChange={onCellChange} onCursorRow={setCursorRow} height="fill" />
          <div className="mt-2 flex flex-col gap-0.5 text-[10px] font-mono text-text-muted">
            <span>Wave: waveform number. Arp: transpose in semitones. Vol: volume 00 to 40. Cmd: loop, jump or end (read only).</span>
            <span>The cursor row picks the waveform shown in the Wave panel.</span>
            <span>Arrow keys move. Type two hexadecimal digits (0-9, A-F) to set a value. Delete does nothing here.</span>
          </div>
        </div>
        {showSamplePane && (
          <SampleBrowserPane
            entries={sampleRows.map((s) => ({
              id: s.id,
              name: `${String(s.id).padStart(2, '0')}. ${s.instrName}`,
              isCurrent: s.isCurrent,
            }))}
            emptyMessage="No Future Composer instruments loaded."
            renderEntry={(entry) => {
              const s = sampleRows.find((r) => r.id === entry.id)!;
              return (
                <>
                  <div className={`font-mono truncate ${s.isCurrent ? 'text-accent-primary' : 'text-text-primary'}`}>
                    {String(s.id).padStart(2, '0')}. {s.instrName}
                  </div>
                  <div className="text-text-muted mt-0.5">
                    wave #{s.waveNumber}
                    {s.waveSize > 0 && <span className="ml-1">· {s.waveSize}B</span>}
                  </div>
                  <div className="mt-0.5 text-[9px]">
                    <span className={s.waveNumber < 10 ? 'text-accent-secondary' : 'text-accent-highlight'}>
                      {s.waveNumber < 10 ? 'PCM SLOT' : 'SYNTH WAVE'}
                    </span>
                    {s.isCurrent && <span className="ml-1 text-accent-primary">(this instrument)</span>}
                  </div>
                </>
              );
            }}
          />
        )}
      </div>
    </div>
  );
};
