/**
 * Pink Trombone AudioWorklet — self-contained vocal tract synthesizer.
 * Bundled from pink-trombone-mod (MIT license, Neil Thapen / chdh).
 * Supports 8 polyphonic voices with per-voice parameter control.
 */

import { TimedEventQueue } from '../shared/timedEventQueue.js';

// ── Utils ──────────────────────────────────────────────────────────────────
function clamp(x, min, max) {
  return x < min ? min : x > max ? max : x;
}

function moveTowards(current, target, amountUp, amountDown) {
  return current < target
    ? Math.min(current + amountUp, target)
    : Math.max(current - amountDown, target);
}

function createBiquadIirFilter(b0, b1, b2, a0, a1, a2) {
  const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0;
  const na1 = a1 / a0, na2 = a2 / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = nb0 * x + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

function createBandPassFilter(f0, q, sampleRate) {
  const w0 = 2 * Math.PI * f0 / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  return createBiquadIirFilter(alpha, 0, -alpha, 1 + alpha, -2 * Math.cos(w0), 1 - alpha);
}

function createBufferedWhiteNoiseSource(bufferSize) {
  const buf = new Float64Array(bufferSize);
  for (let i = 0; i < bufferSize; i++) buf[i] = 2 * Math.random() - 1;
  let idx = 0;
  return () => { if (idx >= bufferSize) idx = 0; return buf[idx++]; };
}

function createFilteredNoiseSource(f0, q, sampleRate, bufferSize) {
  const wn = createBufferedWhiteNoiseSource(bufferSize);
  const filter = createBandPassFilter(f0, q, sampleRate);
  return () => filter(wn());
}

// ── NoiseGenerator (Simplex) ───────────────────────────────────────────────
const _grad3 = [
  [1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],
  [1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],
  [0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]
];
const _p = [
  151,160,137,91,90,15,131,13,201,95,96,53,194,233,7,225,140,36,
  103,30,69,142,8,99,37,240,21,10,23,190,6,148,247,120,234,75,0,
  26,197,62,94,252,219,203,117,35,11,32,57,177,33,88,237,149,56,
  87,174,20,125,136,171,168,68,175,74,165,71,134,139,48,27,166,77,
  146,158,231,83,111,229,122,60,211,133,230,220,105,92,41,55,46,245,
  40,244,102,143,54,65,25,63,161,1,216,80,73,209,76,132,187,208,89,
  18,169,200,196,135,130,116,188,159,86,164,100,109,198,173,186,3,64,
  52,217,226,250,124,123,5,202,38,147,118,126,255,82,85,212,207,206,
  59,227,47,16,58,17,182,189,28,42,223,183,170,213,119,248,152,2,44,
  154,163,70,221,153,101,155,167,43,172,9,129,22,39,253,19,98,108,
  110,79,113,224,232,178,185,112,104,218,246,97,228,251,34,242,193,
  238,210,144,12,191,179,162,241,81,51,145,235,249,14,239,107,49,192,
  214,31,181,199,106,157,184,84,204,176,115,121,50,45,127,4,150,254,138,
  236,205,93,222,114,67,29,24,72,243,141,128,195,78,66,215,61,156,180
];
const _perm = new Array(512);
const _gradP = new Array(512);

function noiseSeed(seed0) {
  let seed = seed0;
  if (seed > 0 && seed < 1) seed *= 65536;
  seed = Math.floor(seed);
  if (seed < 256) seed |= seed << 8;
  for (let i = 0; i < 256; i++) {
    const v = (i & 1) ? _p[i] ^ (seed & 255) : _p[i] ^ ((seed >> 8) & 255);
    _perm[i] = _perm[i + 256] = v;
    _gradP[i] = _gradP[i + 256] = _grad3[v % 12];
  }
}
noiseSeed(Date.now());

const _f2 = 0.5 * (Math.sqrt(3) - 1);
const _g2 = (3 - Math.sqrt(3)) / 6;

function simplex2(xin, yin) {
  const s = (xin + yin) * _f2;
  let i = Math.floor(xin + s), j = Math.floor(yin + s);
  const t = (i + j) * _g2;
  const x0 = xin - i + t, y0 = yin - j + t;
  const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
  const x1 = x0 - i1 + _g2, y1 = y0 - j1 + _g2;
  const x2 = x0 - 1 + 2 * _g2, y2 = y0 - 1 + 2 * _g2;
  i &= 255; j &= 255;
  const gi0 = _gradP[i + _perm[j]];
  const gi1 = _gradP[i + i1 + _perm[j + j1]];
  const gi2 = _gradP[i + 1 + _perm[j + 1]];
  let n0, n1, n2;
  let t0 = 0.5 - x0 * x0 - y0 * y0;
  n0 = t0 < 0 ? 0 : (t0 *= t0, t0 * t0 * (gi0[0] * x0 + gi0[1] * y0));
  let t1 = 0.5 - x1 * x1 - y1 * y1;
  n1 = t1 < 0 ? 0 : (t1 *= t1, t1 * t1 * (gi1[0] * x1 + gi1[1] * y1));
  let t2 = 0.5 - x2 * x2 - y2 * y2;
  n2 = t2 < 0 ? 0 : (t2 *= t2, t2 * t2 * (gi2[0] * x2 + gi2[1] * y2));
  return 70 * (n0 + n1 + n2);
}

function simplex1(x) { return simplex2(x * 1.2, -x * 0.7); }

// ── Glottis ────────────────────────────────────────────────────────────────
class Glottis {
  constructor(sampleRate) {
    // Speech: how much of the voice and of the breath sounds. A consonant such as S has breath and no voice.
    this.voicing = this.voicingTarget = 1;
    this.breath = this.breathTarget = 1;
    this.alwaysVoice = true;
    this.autoWobble = false;
    this.isTouched = false;
    this.targetTenseness = 0.6;
    this.targetFrequency = 140;
    this.vibratoAmount = 0.005;
    this.vibratoFrequency = 6;
    this.sampleCount = 0;
    this.intensity = 0;
    this.loudness = 1;
    this.smoothFrequency = 140;
    this.timeInWaveform = 0;
    this.newTenseness = 0.6;
    this.oldTenseness = 0.6;
    this.newFrequency = 140;
    this.oldFrequency = 140;
    this.sampleRate = sampleRate;
    this.aspirationNoiseSource = createFilteredNoiseSource(500, 0.5, sampleRate, 0x8000);
    this.setupWaveform(0);
  }
  step(lambda) {
    const time = this.sampleCount / this.sampleRate;
    if (this.timeInWaveform > this.waveformLength) {
      this.timeInWaveform -= this.waveformLength;
      this.setupWaveform(lambda);
    }
    const out1 = this.normalizedLFWaveform(this.timeInWaveform / this.waveformLength);
    const aspirationNoise = this.aspirationNoiseSource();
    const aspiration1 = this.intensity * (1 - Math.sqrt(this.targetTenseness)) * this.getNoiseModulator() * aspirationNoise;
    const aspiration2 = aspiration1 * (0.2 + 0.02 * simplex1(time * 1.99));
    this.sampleCount++;
    this.timeInWaveform += 1 / this.sampleRate;
    const fade = 1 / (0.008 * this.sampleRate);
    this.voicing = moveTowards(this.voicing, this.voicingTarget, fade, fade);
    this.breath = moveTowards(this.breath, this.breathTarget, fade * 4, fade * 4);
    return out1 * this.voicing + aspiration2 * this.breath;
  }
  getNoiseModulator() {
    const voiced = 0.1 + 0.2 * Math.max(0, Math.sin(Math.PI * 2 * this.timeInWaveform / this.waveformLength));
    return this.targetTenseness * this.intensity * voiced + (1 - this.targetTenseness * this.intensity) * 0.3;
  }
  adjustParameters(deltaTime) {
    const delta = deltaTime * this.sampleRate / 512;
    const oldTime = this.sampleCount / this.sampleRate;
    const newTime = oldTime + deltaTime;
    this.adjustIntensity(delta);
    this.calculateNewFrequency(newTime, delta);
    this.calculateNewTenseness(newTime);
  }
  calculateNewFrequency(time, delta) {
    if (this.intensity == 0) {
      this.smoothFrequency = this.targetFrequency;
    } else if (this.targetFrequency > this.smoothFrequency) {
      this.smoothFrequency = Math.min(this.smoothFrequency * (1 + 0.1 * delta), this.targetFrequency);
    } else if (this.targetFrequency < this.smoothFrequency) {
      this.smoothFrequency = Math.max(this.smoothFrequency / (1 + 0.1 * delta), this.targetFrequency);
    }
    this.oldFrequency = this.newFrequency;
    this.newFrequency = Math.max(10, this.smoothFrequency * (1 + this.calculateVibrato(time)));
  }
  calculateNewTenseness(time) {
    this.oldTenseness = this.newTenseness;
    this.newTenseness = Math.max(0, this.targetTenseness + 0.1 * simplex1(time * 0.46) + 0.05 * simplex1(time * 0.36));
    if (!this.isTouched && this.alwaysVoice) {
      this.newTenseness += (3 - this.targetTenseness) * (1 - this.intensity);
    }
  }
  adjustIntensity(delta) {
    if (this.isTouched || this.alwaysVoice) {
      this.intensity += 0.13 * delta;
    } else {
      this.intensity -= 0.05 * delta;
    }
    this.intensity = clamp(this.intensity, 0, 1);
  }
  calculateVibrato(time) {
    let vibrato = 0;
    vibrato += this.vibratoAmount * Math.sin(2 * Math.PI * time * this.vibratoFrequency);
    vibrato += 0.02 * simplex1(time * 4.07);
    vibrato += 0.04 * simplex1(time * 2.15);
    if (this.autoWobble) {
      vibrato += 0.2 * simplex1(time * 0.98);
      vibrato += 0.4 * simplex1(time * 0.5);
    }
    return vibrato;
  }
  setupWaveform(lambda) {
    const frequency = this.oldFrequency * (1 - lambda) + this.newFrequency * lambda;
    const tenseness = this.oldTenseness * (1 - lambda) + this.newTenseness * lambda;
    this.waveformLength = 1 / frequency;
    this.loudness = Math.pow(Math.max(0, tenseness), 0.25);
    const rd = clamp(3 * (1 - tenseness), 0.5, 2.7);
    const ra = -0.01 + 0.048 * rd;
    const rk = 0.224 + 0.118 * rd;
    const rg = (rk / 4) * (0.5 + 1.2 * rk) / (0.11 * rd - ra * (0.5 + 1.2 * rk));
    const ta = ra;
    const tp = 1 / (2 * rg);
    const te = tp + tp * rk;
    const epsilon = 1 / ta;
    const shift = Math.exp(-epsilon * (1 - te));
    const delta = 1 - shift;
    const rhsIntegral = ((1 / epsilon) * (shift - 1) + (1 - te) * shift) / delta;
    const totalLowerIntegral = rhsIntegral - (te - tp) / 2;
    const totalUpperIntegral = -totalLowerIntegral;
    const omega = Math.PI / tp;
    const s = Math.sin(omega * te);
    const y = -Math.PI * s * totalUpperIntegral / (tp * 2);
    const z = Math.log(y);
    const alpha = z / (tp / 2 - te);
    const e0 = -1 / (s * Math.exp(alpha * te));
    this.alpha = alpha;
    this.e0 = e0;
    this.epsilon = epsilon;
    this.shift = shift;
    this.delta = delta;
    this.te = te;
    this.omega = omega;
  }
  normalizedLFWaveform(t) {
    let output;
    if (t > this.te) {
      output = (-Math.exp(-this.epsilon * (t - this.te)) + this.shift) / this.delta;
    } else {
      output = this.e0 * Math.exp(this.alpha * t) * Math.sin(this.omega * t);
    }
    return output * this.intensity * this.loudness;
  }
}

// ── Tract ──────────────────────────────────────────────────────────────────
class Tract {
  constructor(glottis, tractSampleRate) {
    this.n = 44;
    this.bladeStart = 10;
    this.tipStart = 32;
    this.lipStart = 39;
    this.noseLength = 28;
    this.noseStart = this.n - this.noseLength + 1;
    this.glottalReflection = 0.75;
    this.lipReflection = -0.85;
    this.sampleCount = 0;
    this.time = 0;
    this.transients = [];
    this.turbulencePoints = [];
    this.glottis = glottis;
    this.tractSampleRate = tractSampleRate;
    this.fricationNoiseSource = createFilteredNoiseSource(1000, 0.5, tractSampleRate, 0x8000);
    this.diameter = new Float64Array(this.n);
    this.right = new Float64Array(this.n);
    this.left = new Float64Array(this.n);
    this.reflection = new Float64Array(this.n);
    this.newReflection = new Float64Array(this.n);
    this.junctionOutputRight = new Float64Array(this.n);
    this.junctionOutputLeft = new Float64Array(this.n + 1);
    this.maxAmplitude = new Float64Array(this.n);
    this.noseRight = new Float64Array(this.noseLength);
    this.noseLeft = new Float64Array(this.noseLength);
    this.noseJunctionOutputRight = new Float64Array(this.noseLength);
    this.noseJunctionOutputLeft = new Float64Array(this.noseLength + 1);
    this.noseReflection = new Float64Array(this.noseLength);
    this.noseDiameter = new Float64Array(this.noseLength);
    this.noseMaxAmplitude = new Float64Array(this.noseLength);
    this.newReflectionLeft = 0;
    this.newReflectionRight = 0;
    this.newReflectionNose = 0;
  }
  calculateNoseReflections() {
    const a = new Float64Array(this.noseLength);
    for (let i = 0; i < this.noseLength; i++) a[i] = Math.max(1E-6, this.noseDiameter[i] ** 2);
    for (let i = 1; i < this.noseLength; i++) this.noseReflection[i] = (a[i - 1] - a[i]) / (a[i - 1] + a[i]);
  }
  calculateNewBlockParameters() {
    this.calculateMainTractReflections();
    this.calculateNoseJunctionReflections();
  }
  calculateMainTractReflections() {
    const a = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) a[i] = this.diameter[i] ** 2;
    for (let i = 1; i < this.n; i++) {
      this.reflection[i] = this.newReflection[i];
      const sum = a[i - 1] + a[i];
      this.newReflection[i] = (Math.abs(sum) > 1E-6) ? (a[i - 1] - a[i]) / sum : 1;
    }
  }
  calculateNoseJunctionReflections() {
    this.reflectionLeft = this.newReflectionLeft;
    this.reflectionRight = this.newReflectionRight;
    this.reflectionNose = this.newReflectionNose;
    const velumA = this.noseDiameter[0] ** 2;
    const an0 = this.diameter[this.noseStart] ** 2;
    const an1 = this.diameter[this.noseStart + 1] ** 2;
    const sum = an0 + an1 + velumA;
    this.newReflectionLeft = (Math.abs(sum) > 1E-6) ? (2 * an0 - sum) / sum : 1;
    this.newReflectionRight = (Math.abs(sum) > 1E-6) ? (2 * an1 - sum) / sum : 1;
    this.newReflectionNose = (Math.abs(sum) > 1E-6) ? (2 * velumA - sum) / sum : 1;
  }
  step(glottalOutput, lambda) {
    this.processTransients();
    this.addTurbulenceNoise();
    this.junctionOutputRight[0] = this.left[0] * this.glottalReflection + glottalOutput;
    this.junctionOutputLeft[this.n] = this.right[this.n - 1] * this.lipReflection;
    for (let i = 1; i < this.n; i++) {
      const r = this.reflection[i] * (1 - lambda) + this.newReflection[i] * lambda;
      const w = r * (this.right[i - 1] + this.left[i]);
      this.junctionOutputRight[i] = this.right[i - 1] - w;
      this.junctionOutputLeft[i] = this.left[i] + w;
    }
    {
      const i = this.noseStart;
      let r = this.newReflectionLeft * (1 - lambda) + this.reflectionLeft * lambda;
      this.junctionOutputLeft[i] = r * this.right[i - 1] + (1 + r) * (this.noseLeft[0] + this.left[i]);
      r = this.newReflectionRight * (1 - lambda) + this.reflectionRight * lambda;
      this.junctionOutputRight[i] = r * this.left[i] + (1 + r) * (this.right[i - 1] + this.noseLeft[0]);
      r = this.newReflectionNose * (1 - lambda) + this.reflectionNose * lambda;
      this.noseJunctionOutputRight[0] = r * this.noseLeft[0] + (1 + r) * (this.left[i] + this.right[i - 1]);
    }
    for (let i = 0; i < this.n; i++) {
      const right = this.junctionOutputRight[i] * 0.999;
      const left = this.junctionOutputLeft[i + 1] * 0.999;
      this.right[i] = right;
      this.left[i] = left;
      const amplitude = Math.abs(right + left);
      this.maxAmplitude[i] = Math.max(this.maxAmplitude[i] *= 0.9999, amplitude);
    }
    const lipOutput = this.right[this.n - 1];
    this.noseJunctionOutputLeft[this.noseLength] = this.noseRight[this.noseLength - 1] * this.lipReflection;
    for (let i = 1; i < this.noseLength; i++) {
      const w = this.noseReflection[i] * (this.noseRight[i - 1] + this.noseLeft[i]);
      this.noseJunctionOutputRight[i] = this.noseRight[i - 1] - w;
      this.noseJunctionOutputLeft[i] = this.noseLeft[i] + w;
    }
    for (let i = 0; i < this.noseLength; i++) {
      const right = this.noseJunctionOutputRight[i];
      const left = this.noseJunctionOutputLeft[i + 1];
      this.noseRight[i] = right;
      this.noseLeft[i] = left;
      const amplitude = Math.abs(right + left);
      this.noseMaxAmplitude[i] = Math.max(this.noseMaxAmplitude[i] *= 0.9999, amplitude);
    }
    const noseOutput = this.noseRight[this.noseLength - 1];
    this.sampleCount++;
    this.time = this.sampleCount / this.tractSampleRate;
    return lipOutput + noseOutput;
  }
  processTransients() {
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const trans = this.transients[i];
      const timeAlive = this.time - trans.startTime;
      if (timeAlive > trans.lifeTime) { this.transients.splice(i, 1); continue; }
      const amplitude = trans.strength * Math.pow(2, -trans.exponent * timeAlive);
      this.right[trans.position] += amplitude / 2;
      this.left[trans.position] += amplitude / 2;
    }
  }
  addTurbulenceNoise() {
    const fricativeAttackTime = 0.02;
    for (const p of this.turbulencePoints) {
      if (p.position < 2 || p.position > this.n) continue;
      if (p.diameter <= 0) continue;
      let intensity;
      if (isNaN(p.endTime)) {
        intensity = clamp((this.time - p.startTime) / fricativeAttackTime, 0, 1);
      } else {
        intensity = clamp(1 - (this.time - p.endTime) / fricativeAttackTime, 0, 1);
      }
      if (intensity <= 0) continue;
      // The noise is a band around 1 kHz, right for SH. The hiss of S and T lies above 4 kHz: the step from one
      // sample to the next lifts it there.
      const low = this.fricationNoiseSource();
      const high = 6 * (low - p.last);
      p.last = low;
      const turbulenceNoise = 0.66 * p.gain * (low + p.bright * (high - low)) * intensity * this.glottis.getNoiseModulator();
      this.addTurbulenceNoiseAtPosition(turbulenceNoise, p.position, p.diameter);
    }
  }
  addTurbulenceNoiseAtPosition(turbulenceNoise, position, diameter) {
    const i = Math.floor(position);
    const delta = position - i;
    const thinness0 = clamp(8 * (0.7 - diameter), 0, 1);
    const openness = clamp(30 * (diameter - 0.3), 0, 1);
    const noise0 = turbulenceNoise * (1 - delta) * thinness0 * openness;
    const noise1 = turbulenceNoise * delta * thinness0 * openness;
    if (i + 1 < this.n) { this.right[i + 1] += noise0 / 2; this.left[i + 1] += noise0 / 2; }
    if (i + 2 < this.n) { this.right[i + 2] += noise1 / 2; this.left[i + 2] += noise1 / 2; }
  }
}

// ── TractShaper ────────────────────────────────────────────────────────────
const gridOffset = 1.7;

class TractShaper {
  constructor(tract) {
    this.movementSpeed = 15;
    this.velumSpeed = 1;
    this.velumOpenTarget = 0.4;
    this.velumClosedTarget = 0.01;
    this.lastObstruction = -1;
    this.tract = tract;
    this.targetDiameter = new Float64Array(tract.n);
    this.tongueIndex = 12.9;
    this.tongueDiameter = 2.43;
    this.shapeNose(true);
    tract.calculateNoseReflections();
    this.shapeNose(false);
    this.shapeMainTract();
  }
  shapeMainTract() {
    const tract = this.tract;
    for (let i = 0; i < tract.n; i++) {
      const d = this.getRestDiameter(i);
      tract.diameter[i] = d;
      this.targetDiameter[i] = d;
    }
  }
  getRestDiameter(i) {
    const tract = this.tract;
    if (i < 7) return 0.6;
    if (i < tract.bladeStart) return 1.1;
    if (i >= tract.lipStart) return 1.5;
    const t = 1.1 * Math.PI * (this.tongueIndex - i) / (tract.tipStart - tract.bladeStart);
    const fixedTongueDiameter = 2 + (this.tongueDiameter - 2) / 1.5;
    let curve = (1.5 - fixedTongueDiameter + gridOffset) * Math.cos(t);
    if (i == tract.bladeStart - 2 || i == tract.lipStart - 1) curve *= 0.8;
    if (i == tract.bladeStart || i == tract.lipStart - 2) curve *= 0.94;
    return 1.5 - curve;
  }
  adjustTractShape(deltaTime) {
    const tract = this.tract;
    const amount = deltaTime * this.movementSpeed;
    let newLastObstruction = -1;
    for (let i = 0; i < tract.n; i++) {
      const diameter = tract.diameter[i];
      const targetDiameter = this.targetDiameter[i];
      if (diameter <= 0) newLastObstruction = i;
      let slowReturn;
      if (i < tract.noseStart) slowReturn = 0.6;
      else if (i >= tract.tipStart) slowReturn = 1;
      else slowReturn = 0.6 + 0.4 * (i - tract.noseStart) / (tract.tipStart - tract.noseStart);
      tract.diameter[i] = moveTowards(diameter, targetDiameter, slowReturn * amount, 2 * amount);
    }
    if (this.lastObstruction > -1 && newLastObstruction == -1 && tract.noseDiameter[0] < 0.223) {
      this.addTransient(this.lastObstruction);
    }
    this.lastObstruction = newLastObstruction;
    tract.noseDiameter[0] = moveTowards(tract.noseDiameter[0], this.velumTarget, amount * 0.25 * this.velumSpeed, amount * 0.1 * this.velumSpeed);
  }
  addTransient(position) {
    this.tract.transients.push({
      position, startTime: this.tract.time,
      lifeTime: 0.2, strength: 0.3, exponent: 200
    });
  }
  shapeNose(velumOpen) {
    const tract = this.tract;
    this.velumTarget = velumOpen ? this.velumOpenTarget : this.velumClosedTarget;
    for (let i = 0; i < tract.noseLength; i++) {
      let diameter;
      const d = 2 * (i / tract.noseLength);
      if (i == 0) diameter = this.velumTarget;
      else if (d < 1) diameter = 0.4 + 1.6 * d;
      else diameter = 0.5 + 1.5 * (2 - d);
      diameter = Math.min(diameter, 1.9);
      tract.noseDiameter[i] = diameter;
    }
  }
}

// ── Synthesizer ────────────────────────────────────────────────────────────
const maxBlockLength = 512;

class Synthesizer {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.glottis = new Glottis(sampleRate);
    const tractSampleRate = 2 * sampleRate;
    this.tract = new Tract(this.glottis, tractSampleRate);
    this.tractShaper = new TractShaper(this.tract);
  }
  reset() { this.calculateNewBlockParameters(0); }
  synthesize(buf) {
    let p = 0;
    while (p < buf.length) {
      const blockLength = Math.min(maxBlockLength, buf.length - p);
      const blockBuf = buf.subarray(p, p + blockLength);
      this.synthesizeBlock(blockBuf);
      p += blockLength;
    }
  }
  synthesizeBlock(buf) {
    const n = buf.length;
    const deltaTime = n / this.sampleRate;
    this.calculateNewBlockParameters(deltaTime);
    for (let i = 0; i < n; i++) {
      const lambda1 = i / n;
      const lambda2 = (i + 0.5) / n;
      const glottalOutput = this.glottis.step(lambda1);
      const vocalOutput1 = this.tract.step(glottalOutput, lambda1);
      const vocalOutput2 = this.tract.step(glottalOutput, lambda2);
      buf[i] = (vocalOutput1 + vocalOutput2) * 0.125;
    }
  }
  calculateNewBlockParameters(deltaTime) {
    this.glottis.adjustParameters(deltaTime);
    this.tractShaper.adjustTractShape(deltaTime);
    this.tract.calculateNewBlockParameters();
  }
}

// ── Voice (per-note instance) ──────────────────────────────────────────────
class Voice {
  constructor(sampleRate) {
    this.synth = new Synthesizer(sampleRate);
    this.active = false;
    this.note = -1;
    this.velocity = this.velocityTarget = 1;
    this.releaseGain = 1;
    this.releasing = false;
    this.releaseRate = 0; // gain decrease per sample
    // Disable auto-wobble for musical use
    this.synth.glottis.autoWobble = false;
    this.synth.glottis.alwaysVoice = false;
    this.synth.glottis.isTouched = false;
  }
  /** A voice for words: silent and with the mouth at rest until the first sound shapes it. */
  startWords(note, velocity, params) {
    this.noteOn(note, velocity, params);
    const { glottis, tract, tractShaper } = this.synth;
    for (const wave of [tract.left, tract.right, tract.noseLeft, tract.noseRight]) wave.fill(0);
    tract.noseDiameter[0] = 0.01;
    glottis.intensity = 1;
    glottis.smoothFrequency = glottis.oldFrequency = glottis.newFrequency = glottis.targetFrequency;
    glottis.voicing = glottis.breath = 0;
    tractShaper.movementSpeed = 45; // a hand moves the mouth at 15, too slow for speech: a stop never closed
    tractShaper.velumSpeed = 3; // and the vowel after M or N stayed nasal to its middle
  }
  /** The mouth, voice and breath move on to the next sound of the words. */
  shapeSound({ params, voicing, breath, noise, bright, pitch }, sing) {
    const { glottis, tract, tractShaper } = this.synth;
    glottis.targetTenseness = params.tenseness;
    glottis.voicingTarget = voicing;
    glottis.breathTarget = breath;
    // Spoken words have the melody of a sentence; sung words keep the pitch of their key
    if (!sing) glottis.targetFrequency = 440 * Math.pow(2, (this.note + pitch - 69) / 12);
    tractShaper.velumTarget = params.velumTarget;
    tractShaper.tongueIndex = params.tongueIndex;
    tractShaper.tongueDiameter = params.tongueDiameter;
    const target = tractShaper.targetDiameter;
    for (let i = 0; i < tract.n; i++) target[i] = i < tract.lipStart ? tractShaper.getRestDiameter(i) : params.lipDiameter;
    const at = Math.floor(params.constrictionIndex);
    for (let i = at - 1; i <= at + 1; i++) target[i] = Math.min(target[i], params.constrictionDiameter);

    tract.turbulencePoints = tract.turbulencePoints.filter((p) => isNaN(p.endTime));
    for (const p of tract.turbulencePoints) p.endTime = tract.time;
    if (noise > 0) {
      tract.turbulencePoints.push({ position: at, diameter: params.constrictionDiameter, gain: noise, bright, last: 0, startTime: tract.time, endTime: NaN });
    }
  }
  noteOn(note, velocity, params) {
    this.synth.tractShaper.movementSpeed = 15;
    this.synth.tractShaper.velumSpeed = 1;
    this.synth.tract.turbulencePoints = [];
    const { glottis } = this.synth;
    glottis.voicing = glottis.voicingTarget = glottis.breath = glottis.breathTarget = 1;
    const freq = 440 * Math.pow(2, (note - 69) / 12);
    this.synth.glottis.targetFrequency = freq;
    this.synth.glottis.isTouched = true;
    this.synth.glottis.alwaysVoice = true;
    this.active = true;
    this.note = note;
    this.velocity = this.velocityTarget = velocity;
    this.releaseGain = 1;
    this.releasing = false;
    this.applyParams(params);
  }
  noteOff(sampleRate) {
    this.releasing = true;
    // Fade out over ~30ms
    this.releaseRate = 1 / (sampleRate * 0.03);
    this.synth.glottis.isTouched = false;
    this.synth.glottis.alwaysVoice = false;
  }
  applyParams(params) {
    if (params.tenseness !== undefined)
      this.synth.glottis.targetTenseness = params.tenseness;
    if (params.velumTarget !== undefined)
      this.synth.tractShaper.velumTarget = params.velumTarget;
    if (params.vibratoAmount !== undefined)
      this.synth.glottis.vibratoAmount = params.vibratoAmount;
    if (params.vibratoFrequency !== undefined)
      this.synth.glottis.vibratoFrequency = params.vibratoFrequency;

    // 1. Set tongue shape first — this determines the base tract diameter
    if (params.tongueIndex !== undefined)
      this.synth.tractShaper.tongueIndex = params.tongueIndex;
    if (params.tongueDiameter !== undefined)
      this.synth.tractShaper.tongueDiameter = params.tongueDiameter;
    // Rebuild base tract from tongue position
    this.synth.tractShaper.shapeMainTract();

    // 2. Apply lip/constriction AFTER shapeMainTract so they aren't overwritten
    if (params.lipDiameter !== undefined) {
      for (let i = this.synth.tract.lipStart; i < this.synth.tract.n; i++) {
        this.synth.tractShaper.targetDiameter[i] = params.lipDiameter;
      }
    }
    if (params.constrictionIndex !== undefined && params.constrictionDiameter !== undefined) {
      const idx = Math.floor(params.constrictionIndex);
      if (idx >= 2 && idx < this.synth.tract.n - 2) {
        this.synth.tractShaper.targetDiameter[idx] = params.constrictionDiameter;
        this.synth.tractShaper.targetDiameter[idx - 1] = params.constrictionDiameter;
        this.synth.tractShaper.targetDiameter[idx + 1] = params.constrictionDiameter;
      }
    }
  }
}

// ── Processor ──────────────────────────────────────────────────────────────
const MAX_VOICES = 8;
/** Seconds the sung words wait after a key up for the next key, as in the speech chips. */
const CARRY_ON = 0.08;

class PinkTromboneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = [];
    for (let i = 0; i < MAX_VOICES; i++) {
      this.voices.push(new Voice(sampleRate));
    }
    this.params = {
      tenseness: 0.6,
      tongueIndex: 12.9,
      tongueDiameter: 2.43,
      lipDiameter: 1.5,
      velumTarget: 0.01,
      vibratoAmount: 0.005,
      vibratoFrequency: 6,
      constrictionIndex: 25,
      constrictionDiameter: 3,
    };
    // The words being said: { voice, frames, index, left, sing, key, endIn }, null when nothing is said
    this.words = null;
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.port.onmessage = (e) => this.handleMessage(e.data);
    this.port.postMessage({ type: 'ready' });
  }

  handleMessage(msg) {
    switch (msg.type) {
      case 'noteOn':
      case 'noteOff':
      case 'speak':
        if (this.noteEvents.push(msg, currentTime)) this.applyNoteEvent(msg);
        break;
      case 'allNotesOff':
        // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
        this.noteEvents.cancelFrom(msg.time ?? currentTime);
        if (this.noteEvents.push(msg, currentTime)) this.applyNoteEvent(msg);
        break;
      case 'param': {
        if (msg.key in this.params) {
          this.params[msg.key] = msg.value;
          // Apply to all active voices
          for (const v of this.voices) {
            if (v.active) this.applyParamsTo(v, { [msg.key]: msg.value });
          }
        }
        break;
      }
      case 'params': {
        Object.assign(this.params, msg.params);
        for (const v of this.voices) {
          if (v.active) this.applyParamsTo(v, msg.params);
        }
        break;
      }
      case 'pitchBend': {
        // msg.value is semitones offset
        for (const v of this.voices) {
          if (v.active && !v.releasing) {
            const freq = 440 * Math.pow(2, (v.note + msg.value - 69) / 12);
            v.synth.glottis.targetFrequency = freq;
          }
        }
        break;
      }
    }
  }

  /** The words shape their own mouth, so a knob reaches only their vibrato. */
  applyParamsTo(voice, params) {
    if (voice !== this.words?.voice) voice.applyParams(params);
    else voice.synth.glottis.vibratoAmount = this.params.vibratoAmount;
  }

  /**
   * The rule of the speech chips (src/engine/speech/SpeechChipSynth.ts). Spoken: a key says the words once, to their end.
   * Sung: a key struck while the words run carries them on at its pitch, the last vowel sounds while the key is down,
   * and the newest key up ends them.
   * With `holdAt` the frames are one syllable of a sung text (src/engine/speech/sungSyllables.ts): each key starts its
   * own, sound `holdAt` lasts while the key is down and the sounds after it follow the key up. `goesOn`: the next
   * note holds the same syllable, so the key up waits for it.
   */
  speak({ note, key, velocity, sing, frames, holdAt, goesOn }) {
    const words = this.words;
    if (words) {
      const { voice } = words;
      const carryOn = holdAt === undefined && sing && words.sing && words.index <= words.holdAt && !words.holding;
      voice.note = note;
      voice.synth.glottis.targetFrequency = 440 * Math.pow(2, (note - 69) / 12);
      voice.velocityTarget = velocity;
      Object.assign(words, { key, sing, endIn: Infinity });
      if (carryOn) return;
      this.startFrames(words, frames, holdAt, goesOn);
      return;
    }
    const voice = this.voices.find((v) => !v.active) ?? this.voices.find((v) => v.releasing) ?? this.voices[0];
    voice.startWords(note, velocity, this.params);
    this.words = { voice, key, sing, endIn: Infinity };
    this.startFrames(this.words, frames, holdAt, goesOn);
    const { tract, tractShaper } = voice.synth;
    tract.diameter.set(tractShaper.targetDiameter);
    this.port.postMessage({ type: 'speaking', on: true });
  }

  startFrames(words, frames, holdAt, goesOn = false) {
    Object.assign(words, {
      frames, index: 0, left: frames[0].seconds, holding: false, syllable: holdAt !== undefined, goesOn,
      holdAt: holdAt ?? frames.findLastIndex((f) => f.vowel),
    });
    words.voice.shapeSound(frames[0], words.sing);
  }

  wordsKeyUp() {
    const { words } = this;
    if (!words?.sing) return;
    words.key = null;
    // Held on the last vowel: the consonants after it end the word. Else the next key may still carry the words on.
    // A syllable that is not held yet is sung to its end.
    if (words.holding && !words.goesOn) words.left = 0;
    else if (words.goesOn || !words.syllable) words.endIn = Math.min(words.endIn, CARRY_ON);
  }

  endWords() {
    if (!this.words) return;
    this.words.voice.noteOff(sampleRate);
    this.words = null;
    this.port.postMessage({ type: 'speaking', on: false });
  }

  /** Moves the words on by `seconds`. */
  advanceWords(seconds) {
    const { words } = this;
    if (!words) return;
    words.endIn -= seconds;
    if (words.endIn <= 0) { this.endWords(); return; }
    words.left -= seconds;
    while (words.left <= 0) {
      words.holding = words.sing && words.key !== null && words.index === words.holdAt;
      if (words.holding) return;
      if (++words.index === words.frames.length) { this.endWords(); return; }
      words.left += words.frames[words.index].seconds;
      words.voice.shapeSound(words.frames[words.index], words.sing);
    }
  }

  allocateVoice(note) {
    // Reuse voice with same note
    for (const v of this.voices) {
      if (v.active && v.note === note) return v;
    }
    // Find inactive voice
    for (const v of this.voices) {
      if (!v.active) return v;
    }
    // Find releasing voice
    for (const v of this.voices) {
      if (v.releasing) return v;
    }
    // Steal oldest voice
    return this.voices[0];
  }

  applyNoteEvent(msg) {
    switch (msg.type) {
      case 'noteOn': {
        const voice = this.allocateVoice(msg.note);
        voice.noteOn(msg.note, msg.velocity || 1, this.params);
        break;
      }
      case 'speak':
        this.speak(msg);
        break;
      case 'noteOff':
        if (msg.note === this.words?.key) this.wordsKeyUp();
        for (const v of this.voices) {
          if (v.active && v.note === msg.note && v !== this.words?.voice) v.noteOff(sampleRate);
        }
        break;
      case 'allNotesOff':
        // A key up without its note leaves spoken words to run to their end; Stop does not
        if (msg.keyUp) this.wordsKeyUp();
        else this.endWords();
        for (const v of this.voices) {
          if (v.active && v !== this.words?.voice) v.noteOff(sampleRate);
        }
        break;
    }
  }

  /** Mix every active voice into buf[from, from + segLen) */
  renderSegment(buf, tempBuf, from, segLen) {
    const seg = tempBuf.subarray(from, from + segLen);
    this.advanceWords(segLen / sampleRate);
    for (const voice of this.voices) {
      if (!voice.active) continue;

      // Render this voice
      seg.fill(0);
      voice.synth.synthesize(seg);

      // Mix into output with velocity and release envelope
      for (let i = 0; i < segLen; i++) {
        if (voice.releasing) {
          voice.releaseGain -= voice.releaseRate;
          if (voice.releaseGain <= 0) {
            voice.releaseGain = 0;
            voice.active = false;
            break;
          }
        }
        voice.velocity = moveTowards(voice.velocity, voice.velocityTarget, 0.002, 0.002);
        buf[from + i] += seg[i] * voice.velocity * voice.releaseGain;
      }
    }
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || !output[0]) return true;
    const buf = output[0];
    const len = buf.length;

    // Clear output
    buf.fill(0);

    const tempBuf = new Float32Array(len);

    // Render in segments so a queued note event keys the voices at its own frame, not at the block start
    let done = 0;
    while (done < len) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, len - done, sampleRate);
      const segLen = off > 0 ? off : len - done;
      this.renderSegment(buf, tempBuf, done, segLen);
      done += segLen;
    }

    return true;
  }
}

registerProcessor('pink-trombone-processor', PinkTromboneProcessor);
