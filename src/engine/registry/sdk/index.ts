/**
 * SDK synth lazy-loader registrations
 *
 * Each category is loaded as a separate chunk on first use.
 * The lazy loader calls `import('./category')` which imports the module,
 * runs its top-level code (importing synth classes + calling SynthRegistry.register),
 * and the synths become available.
 */

import { SynthRegistry } from '../SynthRegistry';

// ── MAME chip synths (29 synths) ─────────────────────────────────────────────
SynthRegistry.registerLazy(
  [
    'MAMEASC', 'MAMEAstrocade', 'MAMEC352', 'MAMEES5503',
    'MAMEICS2115', 'MAMEK054539', 'MAMEMEA8000', 'MAMERF5C400',
    'MAMESN76477', 'MAMESNKWave', 'MAMESP0250', 'MAMETMS36XX',
    'MAMETMS5220', 'MAMETR707', 'MAMEUPD931', 'MAMEUPD933',
    'MAMEVotrax', 'MAMEYMF271', 'MAMEYMOPQ', 'MAMEVASynth',
    'MAMEMSM5232', 'MAMETIA',
    // Standalone WASM engines (CMI + 8 PCM/sampler chips)
    'MAMECMI', 'MAMEFZPCM', 'MAMEPS1SPU', 'MAMEMultiPCM',
    'MAMEZSG2', 'MAMEKS0164', 'MAMESWP00', 'MAMESWP20', 'MAMERolandGP',
    'MAMES14001A', 'MAMEVLM5030', 'MAMEHC55516',
  ],
  () => import('./mame').then(() => {}),
);

// ── Buzzmachine generators (13 synths) ───────────────────────────────────────
SynthRegistry.registerLazy(
  [
    'BuzzDTMF', 'BuzzFreqBomb', 'BuzzKick', 'BuzzKickXP', 'BuzzNoise',
    'BuzzTrilok', 'Buzz4FM2F', 'BuzzDynamite6', 'BuzzM3', 'BuzzM4',
    'Buzz3o3', 'Buzz3o3DF', 'Buzzmachine',
  ],
  () => import('./buzzmachines').then(() => {}),
);

// ── VSTBridge synths ─────────────────────────────────────────────────────────
SynthRegistry.registerLazy(
  [
    'Vital', 'Odin2', 'Surge', 'TonewheelOrgan',
    'Melodica', 'Monique', 'Helm', 'Sorcer', 'OBXf', 'Open303',
  ],
  () => import('./vstbridge').then(() => {}),
);

// ── WAM synths ───────────────────────────────────────────────────────────────
SynthRegistry.registerLazy(
  ['WAM', 'WAMOBXd', 'WAMSynth101', 'WAMTinySynth', 'WAMFaustFlute'],
  () => import('./wam').then(() => {}),
);

// ── HarmonicSynth (additive/spectral) ────────────────────────────────────
SynthRegistry.registerLazy(
  ['HarmonicSynth'],
  () => import('./harmonicsynth').then(() => {}),
);

// ── Up Rough softsynth ───────────────────────────────────────────────────
SynthRegistry.registerLazy(
  ['UpRoughSoftsynth'],
  () => import('./uprough-softsynth').then(() => {}),
);

// ── Misc synths (speech, JUCE WASM, special, dub-derived) ────────────────────
SynthRegistry.registerLazy(
  [
    'DubSiren', 'SpaceLaser', 'V2', 'V2Speech', 'Sam', 'Narrator', 'DECtalk', 'Synare',
    'CZ101', 'CEM3394', 'SCSP',
    'MAMEVFX', 'VFX', 'D50', 'MAMEDOC', 'MAMERSA', 'MAMESWP30',
    'DrumKit', 'Wavetable', 'ChiptuneModule',
    // Dub-derived standalone synths (extracted from DubBus)
    'OscBass', 'CrushBass', 'SonarPing', 'RadioRiser', 'SubSwell',
  ],
  () => import('./misc').then(() => {}),
);

// ── ModularSynth (modular synthesis with patch editor) ───────────────────────
SynthRegistry.registerLazy(
  ['ModularSynth'],
  () => import('./modularsynth').then(() => {}),
);

// ── Demoscene synths (WaveSabre, Oidos, Tunefish) ──────────────────────────
SynthRegistry.registerLazy(
  ['WaveSabreSynth', 'OidosSynth', 'TunefishSynth'],
  () => import('./demoscene').then(() => {}),
);
