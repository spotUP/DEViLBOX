/**
 * VCOModule - Voltage Controlled Oscillator
 *
 * Core oscillator module with multiple waveforms and modulation inputs.
 */

import type { ModuleDescriptor, ModuleInstance, ModulePort } from '../../../types/modular';

/** Sound of full scale into FM swings the frequency by this many times itself. */
const FM_DEPTH = 4;
/** Makes the pulse as loud as the square of a PeriodicWave, which is scaled to its highest point. */
const PULSE_LEVEL = 0.26;

/** Turns a saw into a pulse whose width follows the knob plus the PWM cables, without its constant part. */
function createPulse(ctx: AudioContext) {
  const widthIn = ctx.createGain(); // the width runs from -1 to 1 in here, so a signal of 1 is the whole knob range
  const knob = ctx.createConstantSource();
  const limit = ctx.createWaveShaper();
  const sawIn = ctx.createGain();
  const cut = ctx.createWaveShaper();
  const constantPart = ctx.createGain();
  const output = ctx.createGain();
  widthIn.gain.value = 2;
  limit.curve = Float32Array.from({ length: 101 }, (_, i) => Math.max(-0.96, Math.min(0.96, i / 50 - 1)));
  sawIn.gain.value = 100;
  cut.curve = new Float32Array([-1, 1]);
  cut.oversample = '2x';
  constantPart.gain.value = -1;
  output.gain.value = PULSE_LEVEL;
  knob.start();
  // A rising saw from -1 to 1 as a PeriodicWave: node-web-audio-api ignores a type set after setPeriodicWave.
  // The overtones fade out (Lanczos), so the wave has no overshoot and scaling to its highest point changes nothing.
  const overtones = Float32Array.from({ length: 1024 }, (_, n) => {
    if (n === 0) return 0;
    const x = (Math.PI * n) / 1024;
    return ((n % 2 ? 2 : -2) / (Math.PI * n)) * (Math.sin(x) / x);
  });
  const saw = ctx.createPeriodicWave(new Float32Array(1024), overtones);

  widthIn.connect(limit);
  knob.connect(limit);
  limit.connect(sawIn);
  sawIn.connect(cut);
  cut.connect(output);
  limit.connect(constantPart);
  constantPart.connect(output);

  return {
    widthIn,
    saw,
    sawIn,
    output,
    setWidth: (width: number) => { knob.offset.value = 2 * width - 1; },
    dispose: () => {
      knob.stop();
      [knob, widthIn, limit, sawIn, cut, constantPart, output].forEach((node) => node.disconnect());
    },
  };
}

export const VCODescriptor: ModuleDescriptor = {
  id: 'VCO',
  name: 'VCO (Oscillator)',
  category: 'source',
  voiceMode: 'per-voice',
  color: '#3b82f6', // blue

  ports: [
    { id: 'pitch', name: 'Pitch', direction: 'input', signal: 'cv' },
    { id: 'pwm', name: 'PWM', direction: 'input', signal: 'cv' },
    { id: 'fm', name: 'FM', direction: 'input', signal: 'cv' },
    { id: 'output', name: 'Output', direction: 'output', signal: 'audio' },
  ],

  parameters: [
    { id: 'waveform', name: 'Waveform', min: 0, max: 3, default: 0 }, // 0=sine, 1=saw, 2=square, 3=triangle
    { id: 'detune', name: 'Detune', min: -100, max: 100, default: 0 },
    { id: 'octave', name: 'Octave', min: -2, max: 2, default: 0 },
    { id: 'pulseWidth', name: 'Pulse Width', min: 0, max: 1, default: 0.5 },
  ],

  create: (ctx: AudioContext): ModuleInstance => {
    const osc = ctx.createOscillator();
    const pitchCV = ctx.createConstantSource();
    const gain = ctx.createGain();

    // Initialize
    osc.type = 'sawtooth';
    osc.frequency.value = 0; // pitchCV carries the whole pitch; a param adds its own value to its cables
    pitchCV.offset.value = 440;
    pitchCV.start();
    osc.start();

    // Route: pitchCV → osc.frequency
    pitchCV.connect(osc.frequency);

    // The pitch inputs are V/Oct: a control signal of 1 is one octave, on top of the played note.
    const pitchScale = ctx.createGain();
    const fmScale = ctx.createGain();
    pitchScale.gain.value = 1200; // cents
    fmScale.gain.value = 1200;

    // Sound into FM moves the frequency itself, in a straight line and through zero, so the note keeps its pitch
    // and gains side tones. Full scale swings it by FM_DEPTH times the frequency of the oscillator.
    const fmDepth = ctx.createGain();
    fmDepth.connect(osc.frequency);

    // Output gain
    osc.connect(gain);

    const pulse = createPulse(ctx);
    let pwmCabled = false;

    const ports = new Map<string, ModulePort>([
      ['pitch', { id: 'pitch', name: 'Pitch', direction: 'input', signal: 'cv', param: osc.detune, scaleNode: pitchScale }],
      ['pwm', { id: 'pwm', name: 'PWM', direction: 'input', signal: 'cv', node: pulse.widthIn }],
      ['fm', { id: 'fm', name: 'FM', direction: 'input', signal: 'cv', param: osc.detune, scaleNode: fmScale, node: fmDepth }],
      ['output', { id: 'output', name: 'Output', direction: 'output', signal: 'audio', node: gain }],
    ]);

    let currentWaveform = 0;
    let currentDetune = 0;
    let currentOctave = 0;
    let currentPulseWidth = 0.5;
    let noteFrequency = 440; // of the played note, before the octave shift
    let currentPeriodicWave: PeriodicWave | null = null;

    /** Build and apply a PeriodicWave for PWM square wave */
    function applyPWM(pw: number): void {
      const N = 128;
      const real = new Float32Array(N);
      const imag = new Float32Array(N);
      for (let n = 1; n < N; n++) {
        imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * pw);
      }
      currentPeriodicWave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
      osc.setPeriodicWave(currentPeriodicWave);
    }

    function applyPitch(): void {
      const frequency = noteFrequency * Math.pow(2, currentOctave);
      pitchCV.offset.value = frequency;
      fmDepth.gain.value = FM_DEPTH * frequency;
    }
    applyPitch();

    function applyWaveform(): void {
      osc.disconnect();
      pulse.output.disconnect();
      pulse.setWidth(currentPulseWidth);
      if (currentWaveform === 2 && pwmCabled) {
        // A saw cut at a moving level is a pulse of a moving width; a periodic wave is fixed.
        osc.setPeriodicWave(pulse.saw);
        osc.connect(pulse.sawIn);
        pulse.output.connect(gain);
        return;
      }
      osc.connect(gain);
      if (currentWaveform === 2) {
        // Square with a fixed width via PeriodicWave
        applyPWM(currentPulseWidth);
      } else {
        const types: OscillatorType[] = ['sine', 'sawtooth', 'square', 'triangle'];
        osc.type = types[currentWaveform] || 'sawtooth';
      }
    }

    return {
      descriptorId: 'VCO',
      ports,

      setParam: (paramId: string, value: number) => {
        switch (paramId) {
          case 'waveform':
            currentWaveform = Math.floor(value);
            applyWaveform();
            break;
          case 'cabled:pwm':
            pwmCabled = value > 0;
            applyWaveform();
            break;
          case 'detune':
            currentDetune = value;
            osc.detune.value = value;
            break;
          case 'octave':
            currentOctave = Math.floor(value);
            applyPitch();
            break;
          case 'pulseWidth': {
            currentPulseWidth = Math.max(0.01, Math.min(0.99, value));
            // Only apply PWM when waveform is square (index 2)
            if (currentWaveform === 2 && pwmCabled) pulse.setWidth(currentPulseWidth);
            else if (currentWaveform === 2) applyPWM(currentPulseWidth);
            break;
          }
          case 'frequency':
            // Direct frequency set (used during noteOn)
            noteFrequency = value;
            applyPitch();
            break;
        }
      },

      getParam: (paramId: string) => {
        switch (paramId) {
          case 'waveform':
            return currentWaveform;
          case 'detune':
            return currentDetune;
          case 'octave':
            return currentOctave;
          case 'pulseWidth':
            return currentPulseWidth;
          default:
            return 0;
        }
      },

      dispose: () => {
        osc.stop();
        osc.disconnect();
        pitchCV.stop();
        pitchCV.disconnect();
        pitchScale.disconnect();
        fmScale.disconnect();
        fmDepth.disconnect();
        pulse.dispose();
        gain.disconnect();
      },
    };
  },
};
