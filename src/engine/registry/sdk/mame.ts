/**
 * MAME hardware-accurate chip synth registrations (lazy-loaded)
 *
 * This entire module is loaded lazily via `import('./mame')` — all top-level
 * imports are deferred until first use of any MAME synth.
 */

import * as Tone from 'tone';
import { SynthRegistry } from '../SynthRegistry';
import { getNormalizedVolume } from '../../factories/volumeNormalization';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { resolveChipParameters } from '@constants/chipParameters';
import { ASCSynth } from '../../asc/ASCSynth';
import { AstrocadeSynth } from '../../astrocade/AstrocadeSynth';
import { C352Synth } from '../../c352/C352Synth';
import { ES5503Synth } from '../../es5503/ES5503Synth';
import { ICS2115Synth } from '../../ics2115/ICS2115Synth';
import { K054539Synth } from '../../k054539/K054539Synth';
import { MEA8000Synth } from '../../mea8000/MEA8000Synth';
import { RF5C400Synth } from '../../rf5c400/RF5C400Synth';
import { SN76477Synth } from '../../sn76477/SN76477Synth';
import { SNKWaveSynth } from '../../snkwave/SNKWaveSynth';
import { SP0250Synth } from '../../sp0250/SP0250Synth';
import { TMS36XXSynth } from '../../tms36xx/TMS36XXSynth';
import { MSM5232Synth } from '../../msm5232/MSM5232Synth';
import { TIASynth } from '../../tia/TIASynth';
import { TMS5220Synth } from '../../tms5220/TMS5220Synth';
import { TR707Synth } from '../../tr707/TR707Synth';
import { UPD931Synth } from '../../upd931/UPD931Synth';
import { UPD933Synth } from '../../upd933/UPD933Synth';
import { VotraxSynth } from '../../votrax/VotraxSynth';
import { YMF271Synth } from '../../ymf271/YMF271Synth';
import { YMOPQSynth } from '../../ymopq/YMOPQSynth';
import { VASynthSynth } from '../../vasynth/VASynthSynth';
import { CMISynth } from '../../cmi/CMISynth';
import { FZSynth } from '../../fz/FZSynth';
import { PS1SPUSynth } from '../../ps1spu/PS1SPUSynth';
import { ZSG2Synth } from '../../zsg2/ZSG2Synth';
import { KS0164Synth } from '../../ks0164/KS0164Synth';
import { SWP00Synth } from '../../swp00/SWP00Synth';
import { SWP20Synth } from '../../swp20/SWP20Synth';
import { RolandGPSynth } from '../../rolandgp/RolandGPSynth';
import { S14001ASynth } from '../../s14001a/S14001ASynth';
import { VLM5030Synth } from '../../vlm5030/VLM5030Synth';
import { HC55516Synth } from '../../hc55516/HC55516Synth';

// The speech chips (Votrax, MEA8000, SP0250, TMS5220, S14001A, VLM5030, HC55516) share one level with the other speech
// synths, measured in speechVoicesShareALevel.test.ts. VLM5030 stays 1.6 dB under it (its peaks
// reach full scale there), HC55516 1.5 dB (chipStartingSound.test.ts).
const VOLUME_OFFSETS: Record<string, number> = {
  MAMEASC: 11, MAMEAstrocade: 18, MAMEC352: 17,
  MAMEES5503: 13.87, // 62 dB calibrated with the Volume knob at 1/255 of its range, minus those 48.13 dB
  MAMEICS2115: 35, MAMEK054539: 22, MAMEMEA8000: 12, MAMERF5C400: 21,
  MAMESN76477: 5, MAMESNKWave: 8, MAMESP0250: 16, MAMETMS36XX: 6,
  MAMEMSM5232: 22,
  MAMETIA: 16, // measured in chipPresetsDiffer.test.ts: one key at C-4 reaches 0.43, as the SN76477 and TMS36XX do; 4 left it at 0.11
  MAMETMS5220: 5, // 37 put it 26 dB over full scale
  MAMETR707: 22, MAMEUPD931: 23, MAMEUPD933: 28,
  MAMEVotrax: 11, MAMEYMF271: 15, MAMEYMOPQ: 19, MAMEVASynth: 11,
  MAMECMI: 0,       // TBD — needs calibration once WASM is compiled
  MAMEFZPCM: 0,     // TBD
  MAMEPS1SPU: 21,   // measured in ps1spuRealEngine.test.ts: C-4 at -21.8 dB RMS, the other chips near -0.5 with their offsets
  MAMEZSG2: 0,      // TBD
  MAMEKS0164: 0,    // TBD
  MAMESWP00: 0,     // TBD
  MAMESWP20: 0,     // TBD
  MAMERolandGP: 19,  // measured in rolandGpRealEngine.test.ts with the local ROM: the starting sound, against the other chips
  MAMES14001A: 0,
  MAMEVLM5030: 19,
  MAMEHC55516: 10,
};

/**
 * Bring a freshly created chip to the state the UI claims it is in.
 *
 * Sends EVERY declared parameter, defaults included — not just the stored
 * keys. A sparse stored set (the normal case: only what the user has touched)
 * used to leave the rest at the C++ constructor's values while the editor
 * displayed the declared defaults, so a fresh instrument played with settings
 * no control reflected until a preset was picked.
 */
export function applyChipParameters(synth: { setParam: (key: string, value: number) => void; loadPreset?: (index: number) => void; applyStoredParameters?: (params: Record<string, unknown> | undefined) => void }, config: InstrumentConfig): void {
  const params = config.parameters;
  const sendAll = (values: Record<string, number>): void => {
    for (const [key, value] of Object.entries(values)) synth.setParam(key, value);
  };
  // Declared defaults, then the chip preset (_program), then what the instrument stores. Defaults sent after the
  // preset overwrote every register it had set, so a saved program played as the default sound.
  sendAll(resolveChipParameters(config.synthType, undefined));
  if (typeof params?._program === 'number' && typeof synth.loadPreset === 'function') {
    synth.loadPreset(params._program);
  }
  // Data a chip instrument carries itself (the CZ-101's own patch): after the preset, before the knobs
  synth.applyStoredParameters?.(params);
  sendAll(Object.fromEntries(Object.entries(resolveChipParameters(config.synthType, params)).filter(([key]) => typeof params?.[key] === 'number')));
}

// Constructor lookup — maps class name to actual class
const SYNTH_CLASSES: Record<string, new () => any> = {
  ASCSynth, AstrocadeSynth, C352Synth, ES5503Synth, ICS2115Synth,
  K054539Synth, MEA8000Synth, RF5C400Synth, SN76477Synth, SNKWaveSynth,
  SP0250Synth, TMS36XXSynth, TMS5220Synth, TR707Synth, UPD931Synth,
  MSM5232Synth, TIASynth,
  UPD933Synth, VotraxSynth, YMF271Synth, YMOPQSynth, VASynthSynth, CMISynth,
  FZSynth, PS1SPUSynth, ZSG2Synth, KS0164Synth,
  SWP00Synth, SWP20Synth, RolandGPSynth,
  S14001ASynth, VLM5030Synth, HC55516Synth,
};

interface MAMEChipDef {
  id: string;
  name: string;
  className: string;
}

const MAME_CHIPS: MAMEChipDef[] = [
  { id: 'MAMEASC', name: 'Apple Sound Chip', className: 'ASCSynth' },
  { id: 'MAMEAstrocade', name: 'Bally Astrocade', className: 'AstrocadeSynth' },
  { id: 'MAMEC352', name: 'Namco C352', className: 'C352Synth' },
  { id: 'MAMEES5503', name: 'Ensoniq ES5503 DOC', className: 'ES5503Synth' },
  { id: 'MAMEICS2115', name: 'ICS WaveFront', className: 'ICS2115Synth' },
  { id: 'MAMEK054539', name: 'Konami 054539', className: 'K054539Synth' },
  { id: 'MAMEMEA8000', name: 'Philips MEA8000', className: 'MEA8000Synth' },
  { id: 'MAMERF5C400', name: 'Ricoh RF5C400', className: 'RF5C400Synth' },
  { id: 'MAMESN76477', name: 'TI SN76477', className: 'SN76477Synth' },
  { id: 'MAMESNKWave', name: 'SNK Wavetable', className: 'SNKWaveSynth' },
  { id: 'MAMESP0250', name: 'GI SP0250', className: 'SP0250Synth' },
  { id: 'MAMETMS36XX', name: 'TI TMS36XX', className: 'TMS36XXSynth' },
  { id: 'MAMEMSM5232', name: 'OKI MSM5232', className: 'MSM5232Synth' },
  { id: 'MAMETIA', name: 'Atari TIA', className: 'TIASynth' },
  { id: 'MAMETMS5220', name: 'TI TMS5220', className: 'TMS5220Synth' },
  { id: 'MAMETR707', name: 'Roland TR-707', className: 'TR707Synth' },
  { id: 'MAMEUPD931', name: 'NEC uPD931', className: 'UPD931Synth' },
  { id: 'MAMEUPD933', name: 'NEC uPD933', className: 'UPD933Synth' },
  { id: 'MAMEVotrax', name: 'Votrax SC-01', className: 'VotraxSynth' },
  { id: 'MAMEYMF271', name: 'Yamaha OPX (YMF271)', className: 'YMF271Synth' },
  { id: 'MAMEYMOPQ', name: 'Yamaha OPQ (YM3806)', className: 'YMOPQSynth' },
  { id: 'MAMEVASynth', name: 'Virtual Analog', className: 'VASynthSynth' },
  { id: 'MAMECMI', name: 'Fairlight CMI IIx', className: 'CMISynth' },
  { id: 'MAMEFZPCM', name: 'Casio FZ PCM', className: 'FZSynth' },
  { id: 'MAMEPS1SPU', name: 'PlayStation SPU', className: 'PS1SPUSynth' },
  { id: 'MAMEZSG2', name: 'ZOOM ZSG-2', className: 'ZSG2Synth' },
  { id: 'MAMEKS0164', name: 'Samsung KS0164', className: 'KS0164Synth' },
  { id: 'MAMESWP00', name: 'Yamaha SWP00', className: 'SWP00Synth' },
  { id: 'MAMESWP20', name: 'Yamaha SWP20', className: 'SWP20Synth' },
  { id: 'MAMERolandGP', name: 'Roland GP TC6116', className: 'RolandGPSynth' },
  { id: 'MAMES14001A', name: 'SSi TSI S14001A', className: 'S14001ASynth' },
  { id: 'MAMEVLM5030', name: 'Sanyo VLM5030', className: 'VLM5030Synth' },
  { id: 'MAMEHC55516', name: 'Harris HC55516', className: 'HC55516Synth' },
];

for (const chip of MAME_CHIPS) {
  SynthRegistry.register({
    id: chip.id,
    name: chip.name,
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: VOLUME_OFFSETS[chip.id] ?? 0,
    controlsComponent: 'ChipSynthControls',
    create: (config) => {
      const SynthClass = SYNTH_CLASSES[chip.className];
      const synth = new SynthClass();
      synth.output.gain.value = Tone.dbToGain(getNormalizedVolume(chip.id, config.volume));
      applyChipParameters(synth, config);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => {
      (synth as unknown as MAMEBaseSynth).releaseNote(note, time);
      return true;
    },
  });
}
