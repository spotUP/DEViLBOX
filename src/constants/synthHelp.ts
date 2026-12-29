/**
 * Synth Help - Detailed documentation for each synth type
 * Provides tutorials, parameter explanations, and usage tips
 */

import type { SynthType } from '@typedefs/instrument';

export interface SynthHelp {
  overview: string;
  keyParameters: { name: string; description: string }[];
  tips: string[];
  trackerUsage?: string;
}

export const SYNTH_HELP: Partial<Record<SynthType, SynthHelp>> = {
  TB303: {
    overview: `The TB-303 is the legendary acid bass synthesizer. It creates squelchy, resonant bass lines
by sweeping a low-pass filter with high resonance. The filter envelope "envelope mod" (Env Mod) determines
how much the filter opens on each note, while resonance adds that characteristic "acid" squelch.`,
    keyParameters: [
      { name: 'Cutoff', description: 'Base filter frequency. Lower = darker, higher = brighter.' },
      { name: 'Resonance', description: 'Filter emphasis at cutoff. High values create the classic acid squelch.' },
      { name: 'Env Mod', description: 'How much the envelope opens the filter. The key to acid sound.' },
      { name: 'Decay', description: 'How quickly the filter closes after note attack.' },
      { name: 'Accent', description: 'Velocity sensitivity - accented notes are louder and brighter.' },
      { name: 'Slide', description: 'Portamento time - creates the classic 303 slide between notes.' },
    ],
    tips: [
      'Start with high resonance (70-90%) and medium env mod (50-70%) for classic acid.',
      'Use short decay (100-300ms) for plucky bass, longer (500ms+) for smoother lines.',
      'The 303 is monophonic - use single notes, not chords.',
      'Accent certain notes in your pattern for rhythmic variation.',
      'Enable slide between notes for smooth glides - essential for acid.',
    ],
    trackerUsage: 'Use note slides (3xx) and volume commands for accent variation.',
  },

  MonoSynth: {
    overview: `A classic monophonic synthesizer with a single oscillator, filter, and ADSR envelopes.
Perfect for bass lines and lead melodies. The portamento (glide) lets notes slide smoothly into each other.`,
    keyParameters: [
      { name: 'Waveform', description: 'Oscillator shape: Saw (bright), Square (hollow), Triangle (soft), Sine (pure).' },
      { name: 'Filter Frequency', description: 'Cutoff frequency of the low-pass filter.' },
      { name: 'Filter Q', description: 'Resonance/emphasis at the cutoff frequency.' },
      { name: 'Portamento', description: 'Time to glide between notes. 0 = instant.' },
      { name: 'ADSR', description: 'Attack, Decay, Sustain, Release - shapes the amplitude over time.' },
    ],
    tips: [
      'Saw waves are great for bass and cutting leads.',
      'Square waves work well for hollow bass and chiptune-style sounds.',
      'Use portamento for smooth legato lines.',
      'Keep attack short (0-20ms) for punchy bass.',
    ],
    trackerUsage: 'Use portamento effect (3xx) for glides between notes.',
  },

  Synth: {
    overview: `A basic polyphonic synthesizer that can play multiple notes simultaneously.
Simple but versatile, great for chords and pads.`,
    keyParameters: [
      { name: 'Waveform', description: 'Base oscillator shape - determines the raw tone character.' },
      { name: 'Detune', description: 'Slight pitch offset in cents for thickness.' },
      { name: 'ADSR', description: 'Envelope controlling volume shape of each note.' },
    ],
    tips: [
      'Use longer attack and release for smooth pads.',
      'Add slight detune (5-15 cents) for a fuller sound.',
      'Works well layered with other synths.',
    ],
  },

  DuoSynth: {
    overview: `Two oscillators with independent settings that can be mixed together.
Creates rich, harmonically complex sounds through the interplay of two voices.`,
    keyParameters: [
      { name: 'Voice 0/1 Frequency', description: 'Pitch multiplier for each oscillator (1 = unison).' },
      { name: 'Harmonicity', description: 'Frequency ratio between voices. Integer values = consonant, fractional = dissonant.' },
      { name: 'Vibrato Rate/Depth', description: 'LFO modulating pitch for expressive wobble.' },
    ],
    tips: [
      'Set harmonicity to 0.5 for sub-octave thickness.',
      'Use harmonicity of 2 for octave doubling.',
      'Slight vibrato adds life to sustained notes.',
      'Great for detuned leads and wide pads.',
    ],
  },

  FMSynth: {
    overview: `Frequency Modulation synthesis creates complex harmonic tones by using one oscillator (modulator)
to modulate another (carrier). Famous for electric pianos, bells, and metallic sounds.`,
    keyParameters: [
      { name: 'Harmonicity', description: 'Frequency ratio between modulator and carrier. Integer = harmonic, fractional = inharmonic/bell-like.' },
      { name: 'Modulation Index', description: 'Amount of FM - higher values = more harmonics/brightness.' },
      { name: 'Modulator Envelope', description: 'Controls how modulation changes over time.' },
    ],
    tips: [
      'Low modulation index (1-3) for subtle warmth.',
      'High modulation index (5+) for metallic/bell tones.',
      'Harmonicity of 1 = basic FM, 2-4 = harmonic overtones, non-integer = bells.',
      'Fast modulator decay creates plucky "DX7" sounds.',
      'Try harmonicity 3.5 or 7 for classic bell tones.',
    ],
    trackerUsage: 'Modulation index can be automated with effect commands for evolving timbres.',
  },

  ToneAM: {
    overview: `Amplitude Modulation synthesis creates tremolo and ring modulation effects.
One oscillator modulates the volume of another, creating characteristic sidebands.`,
    keyParameters: [
      { name: 'Harmonicity', description: 'Frequency ratio of modulator. Affects sideband frequencies.' },
      { name: 'Modulator Envelope', description: 'Shape of the AM intensity over time.' },
    ],
    tips: [
      'Low harmonicity (0.5-2) for subtle tremolo.',
      'Higher harmonicity for more obvious ring mod character.',
      'Works great for atmospheric and sci-fi sounds.',
    ],
  },

  PluckSynth: {
    overview: `Karplus-Strong synthesis simulates plucked strings by feeding filtered noise through a delay line.
Creates realistic plucked string sounds without samples.`,
    keyParameters: [
      { name: 'Attack Time', description: 'Initial "pluck" noise burst duration.' },
      { name: 'Damping', description: 'How quickly high frequencies decay - more damping = duller tone.' },
      { name: 'Resonance', description: 'Sustain and brightness of the string.' },
    ],
    tips: [
      'Short attack + high damping = nylon guitar.',
      'Longer attack + low damping = steel strings.',
      'Great for harps, pizzicato, and ethnic strings.',
      'Lower notes naturally sustain longer (like real strings).',
    ],
  },

  MembraneSynth: {
    overview: `Simulates drum membranes like kick drums and toms. Uses a pitched oscillator with
rapid pitch decay to create the characteristic "thump" of drum heads.`,
    keyParameters: [
      { name: 'Pitch Decay', description: 'How fast the pitch drops. Fast = punchy kick, slow = tom.' },
      { name: 'Octaves', description: 'Range of pitch sweep from high to low.' },
      { name: 'Sustain', description: 'How long the drum resonates after hit.' },
    ],
    tips: [
      'Fast pitch decay + high octaves = punchy 808-style kick.',
      'Slower decay + lower octaves = boomy floor tom.',
      'Add distortion for aggressive electronic kicks.',
      'Trigger at different pitches for tom fills.',
    ],
  },

  MetalSynth: {
    overview: `Creates metallic percussion sounds like hi-hats, cymbals, and bells.
Uses multiple harmonically-related oscillators to create complex inharmonic spectra.`,
    keyParameters: [
      { name: 'Frequency', description: 'Base pitch of the metallic sound.' },
      { name: 'Harmonicity', description: 'Spacing of harmonics - affects the metallic character.' },
      { name: 'Modulators', description: 'Number of oscillators contributing to the sound.' },
      { name: 'Resonance', description: 'Ring/sustain of the metal.' },
    ],
    tips: [
      'Higher frequency = higher pitched cymbals.',
      'More modulators = more complex/realistic metal.',
      'Short envelope = hi-hat, long = crash cymbal.',
      'Lower resonance = duller, muted hits.',
    ],
  },

  NoiseSynth: {
    overview: `Filtered noise generator perfect for snares, hi-hats, and sound effects.
The filter shapes the noise character while the envelope controls its duration.`,
    keyParameters: [
      { name: 'Noise Type', description: 'White (full spectrum), Pink (darker), Brown (very dark).' },
      { name: 'Filter Frequency', description: 'Cutoff - higher = brighter noise.' },
      { name: 'ADSR', description: 'Shape of the noise burst.' },
    ],
    tips: [
      'Fast attack/decay = snare crack or hi-hat.',
      'Longer envelope = crash or riser.',
      'Use bandpass filter for telephone/radio effect.',
      'Pink noise is less harsh for most uses.',
    ],
  },

  Wavetable: {
    overview: `Wavetable synthesis scans through different waveforms, creating evolving timbres.
Modern EDM staple for basslines, leads, and pads.`,
    keyParameters: [
      { name: 'Wavetable', description: 'The set of waveforms to scan through.' },
      { name: 'Position', description: 'Current position in the wavetable (can be modulated).' },
      { name: 'Morph', description: 'Speed/amount of automatic wavetable scanning.' },
      { name: 'Unison', description: 'Multiple detuned voices for width.' },
    ],
    tips: [
      'Automate wavetable position for evolving sounds.',
      'High unison + detune = massive EDM leads.',
      'Try different wavetables for different characters.',
      'Combine with filter movement for extra motion.',
    ],
    trackerUsage: 'Use effect commands to automate wavetable position over time.',
  },

  Sampler: {
    overview: `Plays audio samples pitched across the keyboard. The sample is mapped to a base note
and transposed chromatically. Perfect for realistic instruments and one-shots.`,
    keyParameters: [
      { name: 'Sample', description: 'The loaded audio file.' },
      { name: 'Base Note', description: 'The note at which the sample plays at original pitch (usually C4).' },
      { name: 'Loop', description: 'Enable looping for sustained notes.' },
      { name: 'ADSR', description: 'Volume envelope applied to the sample.' },
    ],
    tips: [
      'Set base note to match the original pitch of your sample.',
      'Enable loop for sustaining instruments like pads.',
      'Short samples work well for drums and percussion.',
      'Long attack smooths the sample start.',
    ],
    trackerUsage: 'Use note commands to trigger, volume column for velocity, offset (9xx) to start playback mid-sample.',
  },

  Player: {
    overview: `Simple one-shot sample player. Plays the full sample from start to end without pitch transposition.
Ideal for loops, vocal samples, and sound effects.`,
    keyParameters: [
      { name: 'Sample', description: 'The loaded audio file.' },
      { name: 'Playback Rate', description: 'Speed multiplier (1 = normal, 2 = double speed).' },
      { name: 'Loop', description: 'Loop the sample continuously.' },
    ],
    tips: [
      'Use for drum loops that should stay at original tempo.',
      'Adjust playback rate to match your song tempo.',
      'Great for vocal phrases and FX.',
    ],
  },

  GranularSynth: {
    overview: `Granular synthesis breaks a sample into tiny "grains" and reassembles them.
Creates textures, pads, and time-stretching effects impossible with normal sampling.`,
    keyParameters: [
      { name: 'Grain Size', description: 'Duration of each grain in ms. Small = glitchy, large = smoother.' },
      { name: 'Overlap', description: 'How much grains overlap. More = smoother, less = stuttery.' },
      { name: 'Scan Position', description: 'Where in the sample grains are taken from.' },
      { name: 'Scan Speed', description: 'How fast position moves through the sample.' },
      { name: 'Density', description: 'Number of simultaneous grains.' },
      { name: 'Random Pitch', description: 'Pitch variation between grains for texture.' },
    ],
    tips: [
      'Small grains (10-30ms) for glitchy textures.',
      'Large grains (100-200ms) for smooth time-stretching.',
      'Random pitch creates shimmer and width.',
      'Automate scan position for evolving pads.',
      'Try freezing on interesting moments in the sample.',
    ],
    trackerUsage: 'Automate scan position with effect commands for texture sweeps.',
  },

  SuperSaw: {
    overview: `Multiple detuned sawtooth waves layered together for massive, wide leads.
The signature sound of trance and EDM. Think "big room" and "hands in the air."`,
    keyParameters: [
      { name: 'Voice Count', description: 'Number of saw waves (more = bigger, heavier CPU).' },
      { name: 'Detune', description: 'Pitch spread between voices. More = wider/thicker.' },
      { name: 'Spread', description: 'Stereo width of the voices.' },
    ],
    tips: [
      '5-7 voices is usually enough for big sounds.',
      'Moderate detune (10-30 cents) for classic trance.',
      'High detune (40-60 cents) for modern EDM.',
      'Works great with filter sweeps and sidechain.',
      'Layer with a clean sub bass for low-end foundation.',
    ],
  },

  PolySynth: {
    overview: `True polyphonic synthesizer with multiple independent voices. Each note gets its own voice,
allowing rich chords and pads with proper note management.`,
    keyParameters: [
      { name: 'Voice Count', description: 'Maximum simultaneous notes (more = bigger, heavier CPU).' },
      { name: 'Voice Type', description: 'The synthesis type for each voice.' },
      { name: 'Portamento', description: 'Glide time between notes.' },
    ],
    tips: [
      '4-8 voices is good for most chord work.',
      'Use longer release for pad sounds.',
      'Experiment with different voice types.',
      'Great for lush string-like chords.',
    ],
  },

  Organ: {
    overview: `Hammond-style tonewheel organ with drawbar controls. Each drawbar adds a harmonic partial
at a specific interval, allowing you to sculpt the tone like a real organ.`,
    keyParameters: [
      { name: 'Drawbars', description: '9 harmonic levels: 16\', 5⅓\', 8\', 4\', 2⅔\', 2\', 1⅗\', 1⅓\', 1\'' },
      { name: 'Percussion', description: 'Adds attack transient (2nd or 3rd harmonic).' },
      { name: 'Vibrato/Chorus', description: 'Classic organ modulation effects.' },
    ],
    tips: [
      '888000000 (first three up) = classic jazz/soul organ.',
      '888888888 (all up) = full, powerful gospel sound.',
      '800000008 = hollow, spooky organ.',
      'Add percussion for attack definition.',
      'Pairs well with Leslie speaker simulation.',
    ],
  },

  DrumMachine: {
    overview: `Analog drum synthesizer in the style of TR-808 and TR-909. Each drum type uses dedicated
synthesis algorithms optimized for that sound. Select 808 or 909 mode for different characters.`,
    keyParameters: [
      { name: 'Machine Type', description: '808 = warm/boomy, 909 = punchy/bright.' },
      { name: 'Drum Type', description: 'Kick, Snare, Hi-hat, Clap, Tom, Cymbal, etc.' },
      { name: 'Pitch', description: 'Tune the drum up or down.' },
      { name: 'Decay', description: 'How long the sound rings out.' },
    ],
    tips: [
      '808 kick: long decay, low pitch for trap/hip-hop.',
      '909 kick: shorter decay for house/techno.',
      'Layer kick with 808 sub for maximum impact.',
      'Hi-hats: trigger at different pitches for variety.',
    ],
    trackerUsage: 'Different notes trigger different drums: C=kick, D=snare, F#=hi-hat, etc.',
  },

  ChipSynth: {
    overview: `8-bit video game console synthesizer with authentic lo-fi character. Features classic
pulse/triangle waves, bit crushing, and built-in arpeggiator for authentic chiptune.`,
    keyParameters: [
      { name: 'Channel', description: 'Pulse 1, Pulse 2, Triangle, or Noise (like NES channels).' },
      { name: 'Duty Cycle', description: 'For pulse waves: 12.5%, 25%, 50% - affects tone color.' },
      { name: 'Bit Depth', description: 'Resolution - lower = crunchier/more lo-fi.' },
      { name: 'Arpeggio', description: 'Built-in arpeggiator for classic chip arpeggios.' },
    ],
    tips: [
      'Pulse 50% = square wave, classic lead sound.',
      'Pulse 12.5% = thin, nasal tone for accents.',
      'Triangle = smooth bass, no harmonics.',
      'Enable arpeggio for rapid note sequences.',
      'Use the arpeggio editor for custom patterns.',
      '4-bit depth is very crunchy, 8-bit is cleaner.',
    ],
    trackerUsage: 'Arpeggio effect (0xy) for tracker-style arpeggios. Duty cycle can be automated.',
  },

  PWMSynth: {
    overview: `Pulse Width Modulation synthesis varies the duty cycle of a pulse wave over time,
creating movement and richness. Classic analog synth technique for warm, animated tones.`,
    keyParameters: [
      { name: 'Modulation Rate', description: 'How fast the pulse width changes.' },
      { name: 'Modulation Depth', description: 'How much the pulse width varies.' },
      { name: 'Base Width', description: 'Starting pulse width (50% = square).' },
    ],
    tips: [
      'Slow modulation (1-2 Hz) for subtle movement.',
      'Fast modulation for more aggressive wobble.',
      'Great for pads and warm analog leads.',
      'Stack with filter for extra animation.',
    ],
  },

  StringMachine: {
    overview: `Vintage polyphonic string synthesizer in the style of Solina/ARP String Ensemble.
Creates lush, choir-like string pads through ensemble detuning and chorus.`,
    keyParameters: [
      { name: 'Ensemble', description: 'Chorus/ensemble depth for width and shimmer.' },
      { name: 'Attack', description: 'Fade-in time for swell effects.' },
      { name: 'Release', description: 'Fade-out tail after release.' },
    ],
    tips: [
      'Long attack for swelling string pads.',
      'Layer with other synths for full arrangements.',
      'Classic sound for disco and synthwave.',
      'Works beautifully with reverb and delay.',
    ],
  },

  FormantSynth: {
    overview: `Vowel synthesis creates vocal-like sounds by emphasizing formant frequencies.
Can morph between vowels (A, E, I, O, U) for talk-box and vocal pad effects.`,
    keyParameters: [
      { name: 'Vowel', description: 'Current vowel formant (A, E, I, O, U).' },
      { name: 'Morph', description: 'Blend between vowels over time.' },
      { name: 'Octave', description: 'Pitch register of the voice.' },
    ],
    tips: [
      'Automate vowel changes for "talking" effects.',
      'Layer multiple instances for choir sounds.',
      'Great for robotic and vocoder-like tones.',
      'Combine with vibrato for more realistic voice.',
    ],
    trackerUsage: 'Automate vowel parameter with effect commands for talk-box sequences.',
  },

  Furnace: {
    overview: `4-operator FM synthesizer compatible with Furnace Tracker instruments (.fui files).
Emulates classic FM chips like YM2612 (Sega Genesis) and OPN series.`,
    keyParameters: [
      { name: 'Algorithm', description: 'How the 4 operators are connected (8 algorithms).' },
      { name: 'Operator Levels', description: 'Output level of each operator.' },
      { name: 'Ratios', description: 'Frequency multiplier for each operator.' },
      { name: 'Feedback', description: 'Self-modulation amount for operator 1.' },
    ],
    tips: [
      'Import .fui files directly for authentic Genesis sounds.',
      'Algorithm 7 (all carriers) = organ-like.',
      'Algorithm 4 = classic electric piano setup.',
      'High feedback = aggressive, distorted tones.',
      'Many Genesis game sounds available online as .fui files.',
    ],
    trackerUsage: 'Full FM parameter control via tracker macros in Furnace format.',
  },

  ChiptuneModule: {
    overview: `Module file player for classic tracker formats (MOD, XM, IT, S3M).
Plays back existing tracker music with sample-accurate accuracy using libopenmpt.`,
    keyParameters: [
      { name: 'Module File', description: 'The loaded module file.' },
      { name: 'Pattern', description: 'Current pattern in the module.' },
      { name: 'Tempo/Speed', description: 'Playback speed settings.' },
    ],
    tips: [
      'Load MOD/XM/IT/S3M files to play classic tracker music.',
      'Great for importing existing chiptune compositions.',
      'Respects all original tracker effects.',
    ],
  },

  DubSiren: {
    overview: `A classic dub sound system siren generator. It uses a single oscillator
modulated by an LFO to create rising and falling alert tones, processed through
delay and reverb for that signature "space" echo effect.`,
    keyParameters: [
      { name: 'Oscillator Type', description: 'Waveform shape: Sine (smooth), Square (harsh), Sawtooth (bright), Triangle (warm).' },
      { name: 'Frequency', description: 'Base pitch of the siren.' },
      { name: 'LFO Rate', description: 'Speed of the pitch modulation.' },
      { name: 'LFO Depth', description: 'Amount of pitch variation - higher values create wider sweeps.' },
      { name: 'Delay Time', description: 'Echo spacing - essential for the dub character.' },
      { name: 'Delay Feedback', description: 'Number of echo repeats - high values create infinite trails.' },
    ],
    tips: [
      'Use high LFO depth and medium rate for classic rising/falling alerts.',
      'Square LFO with high depth creates a trilling "police" siren effect.',
      'High delay feedback (70%+) creates the signature dub "wash" sound.',
      'Modulate the frequency manually while the siren is playing for extra expression.',
      'Use the filter to thin out the sound for more "lo-fi" sound system vibes.',
    ],
    trackerUsage: 'Trigger notes to start the siren. Use pitch bend or vibrato commands for extra modulation.',
  },

  SpaceLaser: {
    overview: `A specialized FM-based synthesizer designed for classic "pew pew" laser sounds.
It combines a fast exponential pitch sweep with Frequency Modulation to create metallic, 
zapping textures common in classic reggae dubs and vintage anime sci-fi effects.`,
    keyParameters: [
      { name: 'Start/End Freq', description: 'The range of the pitch sweep. Lasers typically start high and end low.' },
      { name: 'Sweep Time', description: 'The duration of the "zap". Shorter = sharper, longer = sci-fi blast.' },
      { name: 'FM Index', description: 'Amount of frequency modulation - higher creates more metallic "grit".' },
      { name: 'FM Ratio', description: 'Harmonic relationship of the modulator - higher values create more complex textures.' },
      { name: 'Noise Amount', description: 'Adds "dust" or "grit" to the laser blast, like vintage arcade sound chips.' },
    ],
    tips: [
      'Exponential sweeps sound more "natural" for lasers than linear ones.',
      'High FM Ratio + High FM Index creates that distinctive anime "beam" sound.',
      'Add a small amount of Noise for a lo-fi vintage arcade character.',
      'Use the Bandpass filter to focus the energy of the zap.',
      'Medium delay (300ms) with high feedback is the classic reggae "Space Laser" sound.',
    ],
    trackerUsage: 'Each note trigger starts a new laser sweep. Higher notes start at higher frequencies.',
  },

  V2: {
    overview: `The legendary demoscene synth engine by Farbrausch (kb/fr), 
compiled to WASM for high-performance demoscene-grade audio.
V2 is a multi-voice subtractive synth with multiple oscillators, 
advanced routing, and a unique character that defined the sound of 
countless 4k and 64k intros from the 2000s.`,
    keyParameters: [
      { name: 'Osc 1 Transpose', description: 'Coarse tuning for the primary oscillator.' },
      { name: 'Osc 1 Detune', description: 'Fine tuning for thick, detuned sounds.' },
      { name: 'VCF Cutoff', description: 'Resonant filter frequency control.' },
      { name: 'VCF Resonance', description: 'Emphasizes the cutoff frequency for squelchy or piercing sounds.' },
      { name: 'Amp Envelope', description: 'Attack, Decay, Sustain, and Release controls for the volume.' },
    ],
    tips: [
      'The V2 sound is known for its "plastic" but powerful trance leads.',
      'Stack detuned sawtooth oscillators for that classic demoscene supersaw.',
      'Use fast decay on the filter envelope for punchy basslines.',
      'V2 was designed to fit in 4kb - its efficiency is unmatched.',
      'Try the "V2 Trance Lead" preset for an instant fr-08 vibe.',
    ],
    trackerUsage: 'Standard note triggering. Use MIDI CCs or the Special tab for real-time parameter modulation.',
  },

  Synare: {
    overview: `The Synare 3 is a classic analog electronic percussion synthesizer from the 1970s.
It is famous for the "disco tom" sound—a resonant, descending pitch sweep—and is a staple of
classic Dub and Reggae percussion. It combines dual square/pulse oscillators with a noise generator
and a highly resonant 24dB low-pass filter.`,
    keyParameters: [
      { name: 'Tune', description: 'Base frequency of the oscillators.' },
      { name: 'Pitch Sweep', description: 'Enables the signature descending "pyiuuu" sound. Range controls the drop amount, Time controls the speed.' },
      { name: 'Noise Mix', description: 'Adds white/pink noise for snare-like or gritty textures.' },
      { name: 'Filter Resonance', description: 'Emphasis at the cutoff frequency. High resonance creates the "singing" tom sound.' },
      { name: 'Decay', description: 'How long the sound lasts. Use short decay for clicks, long for deep toms.' },
    ],
    tips: [
      'For classic disco toms, use a square wave, high resonance, and a wide pitch sweep.',
      'Add a small amount of noise to make the percussion sound more like a real drum hit.',
      'Use the LFO on pitch for strange, sci-fi percussive effects.',
      'The Synare is perfect for adding "flavor" hits on top of your main drum pattern.',
    ],
    trackerUsage: 'Trigger with short notes. Use velocity to control the impact level.',
  },

  MAMEVFX: {
    overview: `Ensoniq VFX engine: MAME emulation of the ES5506 (OTTO) voice chip and the ES5510 effect chip.
It needs your own MAME ROM set. 32 wavetable voices at the VFX's own rate (15.238 MHz clock, 29762 Hz),
through the 22 effects of the VFX firmware, which runs the effect chip as on the real synth.`,
    keyParameters: [
      { name: 'Effect', description: 'One of the 22 firmware effects (reverbs, chorus, flanger, delay, phaser, rotary speaker) or Off. A new effect starts from its own defaults.' },
      { name: 'Voice Output', description: 'Where the voices go: Dry (past the effect chip), FX1 or FX2 (the two effect inputs).' },
      { name: 'Effect Settings', description: 'The 12 knobs take the names and ranges of the chosen effect, as the VFX effect pages show them.' },
      { name: 'Modulation Source', description: 'Key Gate, Keyboard and Velocity move the effect. Wheels, pedals, pressure, Timbre and Patch Select have no source in this instrument.' },
      { name: 'ROM ZIP', description: 'vfx.zip with the wave ROMs (u14, u15, u16). The effects also need the OS 2.10B files vfx210b-high.bin and vfx210b-low.bin; without them the VFX plays without effects.' },
    ],
    tips: [
      'Upload the official ensvfx.zip from your MAME ROMs collection.',
      'The engine will automatically extract the OS and wavetable ROMs.',
      'Great for early 90s digital pads and atmospheric sounds.',
    ],
  },

  MAMEDOC: {
    overview: `Ensoniq ESQ-1 / SQ-80 engine using bit-perfect MAME emulation of the ES5503 (DOC) chip.
This classic 8-bit wavetable engine is famous for its gritty, warm digital character and 
analog-style modulation.`,
    keyParameters: [
      { name: 'Clock', description: 'Emulation speed. Standard is 16MHz.' },
      { name: 'ROM ZIP', description: 'Requires standard MAME esq1.zip archive.' },
    ],
    tips: [
      'Upload the official esq1.zip from your MAME ROMs collection.',
      'Includes the original factory waveforms and OS.',
      'Perfect for vintage synthwave bass and crystalline bells.',
    ],
  },

  MAMERSA: {
    overview: `Roland Structured Adaptive (SA) synthesis engine from the MKS-20 and RD-1000.
Famous for the iconic "SA Piano" and "EP" sounds that defined 80s pop and gospel.`,
    keyParameters: [
      { name: 'Clock', description: 'Emulation speed. Standard is 20MHz.' },
      { name: 'ROM ZIP', description: 'Requires standard MAME mks20.zip archive.' },
    ],
    tips: [
      'Upload the official mks20.zip from your MAME ROMs collection.',
      'Provides bit-accurate reproduction of Roland\'s signature SA piano algorithm.',
      'Essential for that classic 80s studio piano sound.',
    ],
  },
  LemusSH101: {
    overview: `A circuit emulation of the SH-101 monophonic synthesizer from the lemus project. It plays in full without a ROM.
Its sequencer, arpeggiator, their buttons and the Random wave are a program in the CPU: load your own dump to use them.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Roland.`,
    keyParameters: [
      { name: 'Source Mixer', description: 'Levels of Pulse, Sawtooth, Sub Oscillator and Noise. All of them come from one oscillator.' },
      { name: 'Pulse Width', description: 'Set by hand, by the LFO or by the envelope (Pulse Width Source).' },
      { name: 'Filter', description: 'Frequency and Resonance, opened by the envelope, the modulator and the keyboard. At full Resonance it whistles by itself.' },
      { name: 'Envelope Trigger', description: 'Gate and Trigger restarts the envelope on every note, Gate only after a gap, LFO at the LFO rate.' },
      { name: 'Portamento Mode', description: 'On glides always, Auto only between joined notes, Off never.' },
      { name: 'Bender', description: 'The lever: how far it bends the oscillator and the filter is set by the two Bender sliders, Bender Push adds LFO vibrato.' },
      { name: 'Sequencer and Arpeggiator', description: 'Needs the CPU ROM. Load, Play, the three arpeggio buttons, Hold and Key Transpose work as on the unit. Right-click a button to keep it down. Sync to Song clocks them from the tracker.' },
    ],
    tips: [
      'Set Portamento Mode to Auto and give a row the slide flag: only that note glides into the next.',
      'The unit has no velocity: use the volume column for dynamics.',
      'The sequence you load into the unit is saved with the instrument.',
    ],
    trackerUsage: 'Monophonic: one note per row on one channel. A slide flag joins a note to the next without a gap. Pitch effects bend the oscillator. Every control has a MIDI route under lemus.<key>.',
  },
  LemusTB303: {
    overview: `A circuit emulation of the TB-303 from the lemus project, with part values fitted to recordings of real units. It plays
in full without a ROM. Its own sequencer, tempo and panel keys are a program in the CPU: load your own dump to use them.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Roland.`,
    keyParameters: [
      { name: 'Cut Off Frequency / Resonance', description: 'The filter. As on the unit, resonance alone does not make it whistle for ever.' },
      { name: 'Envelope Modulation / Decay', description: 'How far each note opens the filter, and how long it takes to close. An accented note always closes fast.' },
      { name: 'Accent', description: 'How much louder and brighter accented notes are. Accents in a row build up.' },
      { name: 'Volume', description: 'All the way down switches the unit off.' },
      { name: 'Unit', description: 'Which TB-303 plays: Factory, or one of the real units the lemus project measured. It turns the trimmers with it.' },
      { name: 'Service', description: 'The trimmers inside the unit: filter frequency, tuning, octave width, control voltage, and the reach of the Cut Off knob.' },
      { name: 'Sequencer', description: 'Needs the CPU ROM. Mode, Track, Tempo, Run and the panel keys work as on the unit. Right-click a key to keep it down. Sync to Song runs it from the tracker.' },
    ],
    tips: [
      'Use the flag columns as on the other 303s: accent, slide, mute, hammer and tie.',
      'High Resonance with a low Cut Off and Envelope Modulation past 7 is the classic range.',
      'The patterns written on the unit are saved with the instrument.',
    ],
    trackerUsage: 'Monophonic: one note per row on one channel. The accent flag accents, the slide flag glides into the next note, hammer changes pitch without a glide, tie holds. Every control has a MIDI route under lemus.<key>.',
  },
  LemusProOne: {
    overview: `A circuit emulation of the Pro-One monophonic synthesizer from the lemus project: two oscillators, a noise
source, a four-pole low-pass filter, two envelopes, an LFO, a modulation matrix with Wheel and Direct routes, a
two-sequence step recorder and an arpeggiator. The Faceplate view draws the whole panel with its wheels and 37 keys;
the Editor view shows the same controls with a plot for each section.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Sequential.`,
    keyParameters: [
      { name: 'Oscillator A / Oscillator B', description: 'Frequency, Octave and one switch per wave shape. Shapes add up; with every shape off the oscillator is silent. Sync locks Oscillator A to Oscillator B.' },
      { name: 'Mixer', description: 'Levels of Oscillator A, Oscillator B and Noise into the filter. High levels drive the filter.' },
      { name: 'Filter', description: 'Cutoff and Resonance of the low-pass filter. Envelope Amount sets how far the Filter Envelope opens it, Keyboard Amount how far the cutoff follows the note.' },
      { name: 'Filter Envelope / Amplifier Envelope', description: 'Attack, Decay, Sustain and Release for the filter sweep and for the loudness.' },
      { name: 'Modulation', description: 'Three sources (Filter Envelope, Oscillator B, LFO), each with an amount and a route: Direct is always on, Wheel passes through the Modulation wheel. Five destination switches pick the Wheel bus, the Direct bus or neither.' },
      { name: 'Glide', description: 'Slide time between notes. Auto glides only when notes overlap.' },
      { name: 'Mode', description: 'Retrigger restarts the envelopes on every key, Repeat fires them at the LFO rate, Drone holds the amplifier open.' },
      { name: 'Sequencer and Arpeggiator', description: 'Record on, pick Sequence 1 or 2 and play up to 40 notes; Record off plays the sequence at the LFO rate, transposed by the held key. The recorded sequence is saved with the instrument.' },
      { name: 'Power', description: 'Off silences the unit and restarts its circuits when switched on again.' },
    ],
    tips: [
      'The LFO Frequency knob is the clock of the sequencer, the arpeggiator and Repeat.',
      'Switch Oscillator B to Low Frequency with Keyboard off to use it as a second LFO.',
      'Sync on, then Filter Envelope routed Direct to Oscillator A Frequency, gives the classic sync sweep.',
      'The unit has no velocity: use Volume, the envelopes or the tracker volume column for dynamics.',
      'The rear jacks are drawn but not connected.',
    ],
    trackerUsage: 'Monophonic: one note per row on one channel. Overlapping notes glide when Glide Auto is on. Every knob has a MIDI route under lemus.<key>.',
  },
  LemusMs20: {
    overview: `A circuit emulation of the MS-20 monophonic synthesizer from the lemus project: two oscillators, a high pass and a low
pass filter that both oscillate on their own, two envelopes, a modulation generator, sample and hold, an external signal processor
and a patch panel with fifteen inputs.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Korg.`,
    keyParameters: [
      { name: 'VCO 1 / VCO 2', description: 'Wave Form and Scale of each oscillator, Pulse Width of VCO 1, Pitch of VCO 2. Ring on VCO 2 multiplies the two.' },
      { name: 'VCO 1 Level / VCO 2 Level', description: 'How much of each oscillator goes into the filters.' },
      { name: 'High Pass Filter / Low Pass Filter', description: 'Cutoff Frequency and Peak. A high Peak screams, and at the top the filter oscillates. Two amounts per filter: Modulation Generator and Envelope 2.' },
      { name: 'Envelope 1', description: 'Delay, Attack and Release. It moves the pitch through Frequency Modulation by Envelope 1.' },
      { name: 'Envelope 2', description: 'Hold, Attack, Decay, Sustain and Release for the loudness and the filters.' },
      { name: 'Modulation Generator', description: 'The LFO. Wave Form bends the triangle to a falling or a rising ramp, and sets the width of the rectangle.' },
      { name: 'Patch Panel', description: 'Each input takes one cable: pick the output it comes from. No Cable leaves the connection the instrument has inside.' },
      { name: 'Signal Processor', description: 'Turns a signal at its input into a pitch voltage, an envelope and a trigger.' },
      { name: 'Volume', description: 'The left end also switches the unit off.' },
      { name: 'Filter Revision', description: 'Revision 1 has the early filters, Revision 2 the later and smoother ones.' },
    ],
    tips: [
      'Pink Noise into Sample and Hold In, Modulation Generator Rectangle into its Clock In, Sample and Hold into Total External Modulation In gives random filter steps.',
      'The highest key wins, and overlapping notes do not start the envelopes again.',
      'The unit has no velocity: use Volume, the envelopes or the tracker volume column for dynamics.',
      'Both filters wide open with Peak at 10 cost several times the processor time of a normal patch.',
    ],
    trackerUsage: 'Monophonic: one note per row on one channel. Every knob, switch and patch input has a MIDI route under lemus.<key>.',
  },
};

/**
 * Get help for a specific synth type
 */
export function getSynthHelp(synthType: SynthType): SynthHelp | undefined {
  return SYNTH_HELP[synthType];
}
