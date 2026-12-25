/**
 * AmigaHybridSampleControls.tsx - the sample of an Amiga Hybrid instrument: its waveform, and a sound file in its place.
 * The sample lives in the bytes of the song file (src/lib/song/amigaHybridSongEdits.ts).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { hybridMixRate, type AmigaHybridConfig } from '@/engine/amigahybrid/amigaHybridParams';
import { getAmigaHybridWasm, readHybridSample, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import { loadHybridSample } from '@/lib/song/amigaHybridSongEdits';
import { Button } from '@components/ui/Button';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { notify } from '@stores/useNotificationStore';
import { hybridSamplePlot } from '../curves/amigaHybridCurves';
import { HybridPlotRow } from './AmigaHybridSongControls';

/** All channels mixed to one, as signed 8 bit samples. */
function toHybridSample(sound: Pick<AudioBuffer, 'length' | 'numberOfChannels' | 'getChannelData'>): Int8Array {
  const channels = Array.from({ length: sound.numberOfChannels }, (_, c) => sound.getChannelData(c));
  return Int8Array.from({ length: sound.length }, (_, i) =>
    Math.max(-128, Math.min(127, Math.round((channels.reduce((sum, ch) => sum + ch[i], 0) / channels.length) * 128))));
}

/** The panel gets no instrument number: the open instrument, or the one that has this patch. 0: none. */
export const useHybridInstrumentId = (config: AmigaHybridConfig): number => useInstrumentStore((s) => {
  const own = s.instruments.filter((i) => i.amigaHybrid?.patch === config.patch);
  return (own.find((i) => i.id === s.currentInstrumentId) ?? own[0])?.id ?? 0;
});

export const AmigaHybridSampleControls: React.FC<{ config: AmigaHybridConfig; color: string }> = ({ config, color }) => {
  const file = useFormatStore((s) => s.amigaHybridFileData);
  const instrument = useHybridInstrumentId(config);
  const [wasm, setWasm] = useState<{ m: AmigaHybridWasmModule } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let mounted = true;
    getAmigaHybridWasm().then((m) => { if (mounted) setWasm({ m }); }, (err: unknown) => console.error('[AmigaHybridSampleControls]', err));
    return () => { mounted = false; };
  }, []);
  const plot = useMemo(
    () => (wasm && file && instrument ? hybridSamplePlot(readHybridSample(wasm.m, new Uint8Array(file), instrument), color) : null),
    [wasm, file, instrument, color],
  );
  if (!plot) return null;

  const load = async (picked: File): Promise<void> => {
    try {
      // More than the player's mix rate would never be heard at the base note.
      const rate = Math.round(hybridMixRate(config.period));
      const sound = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await picked.arrayBuffer());
      await loadHybridSample(instrument, toHybridSample(sound), rate);
    } catch (err) {
      console.error('[AmigaHybridSampleControls] the sample was not loaded:', err);
      notify.error(`${picked.name} could not be read as a sound file`);
    }
  };

  return (
    <>
      <HybridPlotRow plots={[plot]} />
      <Button variant="default" size="sm" icon={<FolderOpen size={12} />} onClick={() => input.current?.click()}>Load Sample</Button>
      <input
        ref={input}
        type="file"
        accept="audio/*"
        aria-label="Sample file"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = ''; // the same file can be picked again
          if (picked) void load(picked);
        }}
      />
    </>
  );
};
