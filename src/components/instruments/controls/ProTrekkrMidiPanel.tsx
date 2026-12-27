/**
 * ProTrekkrMidiPanel - the MIDI side of the original ProTrekkr song data (hitchhikr/protrekkr a0b3a7c1):
 * the instrument editor's "Midi Prg" (Midiprg[instrument], -1 = no MIDI, else program 0..127; replay.cpp sends
 * bank select CC0 = program / 128 and program change = program & 127) and each track's MIDI channel
 * (Chan_Midi_Prg[track], 0..15, the low nibble of every MIDI status byte the track sends).
 * Edits go to the format store (protrekkrFieldEdits.ts); Export writes them into the .ptk.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { panelCols } from '../shared/panelGrid';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { ParamSection, PARAM_LABEL as LABEL } from '@components/instruments/shared';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { PROTREKKR_MAX_TRACKS } from '@/engine/protrekkr/ProTrekkrEngine';
import { protrekkrFieldValue, readProTrekkrFileFields, setProTrekkrField } from '@/engine/protrekkr/protrekkrFieldEdits';

const PROGRAM = 'midi.program';
const CHANNEL = 'midi.track_program';
const CHANNEL_OPTIONS = Array.from({ length: 16 }, (_, c) => ({ value: String(c), label: `Channel ${c + 1}` }));

export interface ProTrekkrMidiPanelProps {
  /** ProTrekkr instrument slot (instrument id - 1). */
  slot: number;
}

export const ProTrekkrMidiPanel: React.FC<ProTrekkrMidiPanelProps> = ({ slot }) => {
  const file = useFormatStore((s) => s.protrekkrFileData);
  const edits = useFormatStore((s) => s.protrekkrFieldEdits);
  const tracks = useTrackerStore((s) => Math.min(s.patterns[0]?.channels.length ?? PROTREKKR_MAX_TRACKS, PROTREKKR_MAX_TRACKS));
  const [programs, setPrograms] = useState<number[]>([]);
  const [channels, setChannels] = useState<number[]>([]);

  useEffect(() => {
    if (!file) return;
    let live = true;
    void (async () => {
      const p = await readProTrekkrFileFields(file, PROGRAM, 128);
      const c = await readProTrekkrFileFields(file, CHANNEL, PROTREKKR_MAX_TRACKS);
      if (live) { setPrograms(p); setChannels(c); }
    })().catch((err) => console.warn('[ProTrekkrMidiPanel] could not read the MIDI map:', err));
    return () => { live = false; };
  }, [file]);

  // Knob callbacks read the slot from a ref (docs/CONTROL_PATTERNS.md).
  const slotRef = useRef(slot);
  useEffect(() => { slotRef.current = slot; }, [slot]);
  const onProgram = useCallback((v: number) => setProTrekkrField(PROGRAM, slotRef.current, Math.round(v)), []);

  if (!file) return null;
  return (
    <ParamSection title="MIDI">
      <div className="flex flex-wrap items-start gap-4">
        <Knob
          label="MIDI Program"
          value={protrekkrFieldValue(edits, programs, PROGRAM, slot)}
          min={-1}
          max={127}
          step={1}
          defaultValue={-1}
          size="sm"
          onChange={onProgram}
          formatValue={(v) => (Math.round(v) < 0 ? 'Off' : String(Math.round(v)))}
          title="MIDI program this instrument selects on its track's MIDI channel; Off sends no MIDI"
        />
        <div className="grid gap-x-4 gap-y-1" style={panelCols(4, 8, 1)}>
          {Array.from({ length: tracks }, (_, t) => (
            <label key={t} className="flex items-center gap-2">
              <span className={LABEL}>Track {t + 1}</span>
              <CustomSelect
                value={String(protrekkrFieldValue(edits, channels, CHANNEL, t))}
                onChange={(v) => setProTrekkrField(CHANNEL, t, Number(v))}
                options={CHANNEL_OPTIONS}
                title={`MIDI channel track ${t + 1} sends on`}
                className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs"
              />
            </label>
          ))}
        </div>
      </div>
    </ParamSection>
  );
};
