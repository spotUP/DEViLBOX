/**
 * useSoundFontZones - the zones of a FluidSynth instrument's preset, read from its SoundFont file with the
 * instrument's zone edits applied. Null while the file is read; an error text when it cannot be read.
 */
import { useEffect, useMemo, useState } from 'react';
import type { FluidSynthConfig } from '@/engine/fluidsynth/FluidSynthSynth';
import { zoneFontId, zoneSourceFont } from '@/engine/fluidsynth/zoneEdits';
import { parseSf2, sf2Zones, withSf2ZoneEdits, type Sf2, type Sf2Zone } from '@/lib/soundfont/sf2Zones';

export interface SoundFontZones {
  /** The file with the edits in: what the synth plays. */
  sf: Sf2 | null;
  zones: Sf2Zone[];
  error: string | null;
}

export function useSoundFontZones(config: FluidSynthConfig): SoundFontZones {
  const bank = config.bank ?? 0, program = config.program ?? 0;
  const fontId = zoneFontId(config);
  // The General MIDI choice falls back to the built-in font per preset, so the preset is part of the key
  const sourceKey = `${fontId}:${bank}:${program}`;
  const [read, setRead] = useState<{ key: string; sf: Sf2 | null; error: string | null } | null>(null);

  useEffect(() => {
    let live = true;
    void zoneSourceFont(config)
      .then((bytes) => {
        if (!bytes) throw new Error('The SoundFont file is not on this computer');
        return parseSf2(bytes);
      })
      .then((sf) => { if (live) setRead({ key: sourceKey, sf, error: null }); })
      .catch((err: unknown) => { if (live) setRead({ key: sourceKey, sf: null, error: err instanceof Error ? err.message : String(err) }); });
    return () => { live = false; };
    // config is read once per source key; its other fields do not change the file
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  const source = read?.key === sourceKey ? read : null;
  const edits = config.zoneEdits;
  return useMemo(() => {
    if (!source?.sf) return { sf: null, zones: [], error: source?.error ?? null };
    try {
      const sf = edits ? withSf2ZoneEdits(source.sf, edits) : source.sf;
      return { sf, zones: sf2Zones(sf, bank, program), error: null };
    } catch (err) {
      return { sf: null, zones: [], error: err instanceof Error ? err.message : String(err) };
    }
  }, [source, edits, bank, program]);
}
