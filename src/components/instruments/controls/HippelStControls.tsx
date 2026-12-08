/**
 * HippelStControls - editor for a Jochen Hippel ST instrument.
 *
 * An ST instrument is a volume sequence plus the sound sequence it names, in the same
 * layout as Hippel CoSo, so the CoSo editor edits it. The instrument's `hippelSt` config
 * holds the edits; until the first edit the values are read from the playback image
 * (the loaded song, else the standalone template). Edits go through `onChange` (the
 * instrument store), which pushes them to HippelStSynth.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { InstrumentConfig, HippelCoSoConfig } from '@/types/instrument';
import { DEFAULT_HIPPEL_COSO } from '@/types/instrument/defaults';
import { HippelCoSoControls } from './HippelCoSoControls';
import { keyboardImage, hippelStInstrumentIndex } from '@/engine/hippelst/HippelStSynth';
import { readHstInstrument, type HippelStInstrumentConfig } from '@/lib/import/formats/JochenHippelSTInstrument';

export interface HippelStControlsProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

export const HippelStControls: React.FC<HippelStControlsProps> = ({ instrument, onChange }) => {
  const [fromImage, setFromImage] = useState<HippelStInstrumentConfig | null>(null);
  const [missing, setMissing] = useState(false);
  const edited = instrument.hippelSt;
  const index = hippelStInstrumentIndex(instrument);

  useEffect(() => {
    if (edited) return;
    let live = true;
    void keyboardImage().then((image) => {
      if (!live) return;
      const cfg = image ? readHstInstrument(image, index) : null;
      setFromImage(cfg);
      setMissing(!cfg);
    });
    return () => { live = false; };
  }, [edited, index]);

  const current = edited ?? fromImage;
  const configRef = useRef(current);
  useEffect(() => { configRef.current = current; }, [current]);

  const handleChange = useCallback((updates: Partial<HippelCoSoConfig>) => {
    const cfg = configRef.current;
    if (!cfg) return;
    const next: HippelStInstrumentConfig = {
      fseq: updates.fseq ?? cfg.fseq,
      vseq: updates.vseq ?? cfg.vseq,
      volSpeed: updates.volSpeed ?? cfg.volSpeed,
      vibSpeed: updates.vibSpeed ?? cfg.vibSpeed,
      vibDepth: updates.vibDepth ?? cfg.vibDepth,
      vibDelay: updates.vibDelay ?? cfg.vibDelay,
    };
    onChange({ hippelSt: next });
  }, [onChange]);

  if (!current) {
    return (
      <div className="p-3 text-[10px] font-mono text-text-muted">
        {missing ? `No volume sequence ${index} in the Hippel ST module.` : 'Reading the Hippel ST instrument...'}
      </div>
    );
  }

  return (
    <HippelCoSoControls
      config={{ ...DEFAULT_HIPPEL_COSO, ...current }}
      onChange={handleChange}
      instrumentId={instrument.id}
    />
  );
};
