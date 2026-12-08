/**
 * Neo Geo drum-kit rom-check song (not game music): one note-map kit (kick, snare, hat sliced from one sample, as the
 * beat slicer builds it) on ADPCM-B. furtool plays one sample per instrument, so run.ts splits the kit with
 * expandNeoGeoDrumKits; the rom-check scores each ADPCM start's sample against Furnace's (sample column).
 */
import { readFileSync } from 'node:fs';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import { NEO, NeoGeoSongBuilder, INS_ADPCM_B, readWavPcm16, trimWithFade, resample } from '@/lib/export/neogeo/neoGeoCompose';
import { buildFurnaceDrumKit } from '@/stores/instrument/furnaceDrumKit';
import type { FurnaceConfig } from '@/types/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

const RATE = 18500, OPNB = 14;

export default function neoGeoKit(repoRoot: string): NeoGeoSongBuilder {
  const s = new NeoGeoSongBuilder('Neo Geo kit check', 6, 32);
  const pack = `${repoRoot}/public/data/samples/packs/drumnibus`;
  const parts = ['kicks/BD_Romkick1.wav', 'snares/SD_808A1200.wav', 'hihats/CH_Digidap.wav'].map((f) => {
    const w = readWavPcm16(readFileSync(`${pack}/${f}`));
    return resample(trimWithFade(w.data, w.rate, 0.15, 20), w.rate, RATE, 0.9);
  });
  const data = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  const slices: BeatSlice[] = [];
  parts.reduce((at, p, i) => { data.set(p, at); slices.push({ id: `s${i}`, startFrame: at, endFrame: at + p.length, startTime: 0, endTime: 0, confidence: 1 }); return at + p.length; }, 0);
  const pcm = { name: 'kit loop', data, rate: RATE };
  const KIT = s.addInstrument('Kit', { ...DEFAULT_FURNACE, chipType: OPNB, divInsType: INS_ADPCM_B, operators: [], macros: [], opMacros: [], userSample: pcm } as FurnaceConfig);
  s.instruments[s.instruments.length - 1] = buildFurnaceDrumKit(s.instruments[s.instruments.length - 1], slices, KIT, pcm);
  // kit keys MIDI 36 / 37 / 38 = C-2 / C#2 / D-2: kick, snare, hat
  const beat = ['C-2', 'D-2', 'C#2', 'D-2', 'C-2', 'C-2', 'C#2', 'D-2'];
  const p0 = s.pattern();
  beat.forEach((n, i) => p0.put(NEO.B, i * 4, { note: n, ...(i ? {} : { ins: KIT }) }));
  p0.put(NEO.B, 31, { fx: [[0x0b, 0]] });
  s.order.push(0);
  return s;
}
