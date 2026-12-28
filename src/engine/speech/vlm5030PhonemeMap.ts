/**
 * Maps SAM phoneme codes to VLM5030 LPC parameter frames.
 *
 * Each phoneme maps to K0-K9 coefficient indices, energy index, pitch index.
 * These indices are looked up in the VLM5030 coefficient tables (from MAME tms5110r.hxx).
 *
 * VLM5030 coefficient index ranges:
 * - K0 (K1_TABLE): 0-63 (6-bit) — primary formant F1
 * - K1 (K2_TABLE): 0-31 (5-bit) — primary formant F2
 * - K2-K3 (K3_TABLE): 0-15 (4-bit) — higher formants
 * - K4-K9 (K5_TABLE): 0-7 (3-bit) — spectral fine detail
 * - Energy (ENERGY_TABLE): 0-31 (5-bit)
 * - Pitch (PITCH_TABLE): 0-31 (5-bit), 0=unvoiced
 *
 * The K indices are the ones of tms5220PhonemeMap.ts, each moved to the nearest value of this chip's tables. Both chips
 * run at 8 kHz, but this chip ADDS k * x in its lattice where the TMS5220 subtracts it, so the sign is turned round.
 * An unvoiced TMS5220 frame has only K1 to K4, the rest is 0. The energies give vowels an RMS of 0.1 at the chip's
 * output and each kind of consonant its distance below them (nasals 6 dB, stops and S 9 dB, F, TH and H 15 dB).
 */

export interface VLM5030Frame {
  k: number[];       // K0-K9 indices [10 values]
  energy: number;    // Energy index 0-31
  pitch: number;     // Pitch index 0-31 (0=unvoiced)
  unvoiced: boolean;
  durationMs: number;
}

export function samToVLM5030(samCode: string): VLM5030Frame | null {
  //                              K0  K1  K2  K3  K4  K5  K6  K7  K8  K9
  const map: Record<string, VLM5030Frame> = {
    // === Vowels (voiced) ===
    'IY': { k: [47, 31,  5,  3,  0,  5,  6,  0,  1,  0], energy: 19, pitch: 12, unvoiced: false, durationMs: 150 },
    'IH': { k: [53, 23, 13,  0,  7,  0,  7,  0,  7,  0], energy: 19, pitch: 13, unvoiced: false, durationMs: 120 },
    'EH': { k: [53, 28,  2,  1,  0,  6,  7,  0,  1,  0], energy: 21, pitch: 13, unvoiced: false, durationMs: 140 },
    'AE': { k: [34, 27, 13, 15,  0,  0,  7,  7,  7,  0], energy: 19, pitch: 14, unvoiced: false, durationMs: 150 },
    'AA': { k: [61, 25, 13, 12,  1,  7,  7,  6,  7,  0], energy: 17, pitch: 14, unvoiced: false, durationMs: 160 },
    'AH': { k: [40,  0, 15, 15,  0,  7,  7,  7,  7,  0], energy: 23, pitch: 14, unvoiced: false, durationMs: 130 },
    'AO': { k: [44,  2,  1, 14,  0,  7,  7,  7,  7,  0], energy: 23, pitch: 15, unvoiced: false, durationMs: 150 },
    'UH': { k: [49, 31,  1, 14,  0,  7,  7,  7,  7,  0], energy: 23, pitch: 15, unvoiced: false, durationMs: 120 },
    'AX': { k: [47, 30, 15, 15,  0,  7,  7,  7,  7,  0], energy: 20, pitch: 14, unvoiced: false, durationMs: 90 },
    'IX': { k: [55, 24, 14,  0,  7,  0,  7,  0,  7,  0], energy: 16, pitch: 13, unvoiced: false, durationMs: 90 },
    'ER': { k: [47, 29, 14, 14,  1,  6,  0,  6,  7,  0], energy: 21, pitch: 14, unvoiced: false, durationMs: 160 },
    'UX': { k: [55,  4,  2, 13,  0,  7,  7,  6,  7,  0], energy: 21, pitch: 17, unvoiced: false, durationMs: 130 },
    'OH': { k: [44,  2,  1, 14,  0,  7,  7,  7,  7,  0], energy: 23, pitch: 15, unvoiced: false, durationMs: 150 },

    // === Diphthongs ===
    'EY': { k: [53,  0,  3,  0,  6,  6,  7,  7,  1,  0], energy: 22, pitch: 13, unvoiced: false, durationMs: 200 },
    'AY': { k: [57, 24, 14, 14,  0,  6,  6,  0,  1,  0], energy: 18, pitch: 14, unvoiced: false, durationMs: 200 },
    'OY': { k: [44,  2,  1, 14,  0,  7,  7,  7,  7,  0], energy: 23, pitch: 15, unvoiced: false, durationMs: 200 },
    'AW': { k: [36,  0, 15, 15,  0,  7,  7,  7,  7,  0], energy: 21, pitch: 14, unvoiced: false, durationMs: 200 },
    'OW': { k: [ 5, 27, 11, 15,  1,  0,  7,  7,  7,  0], energy: 14, pitch: 15, unvoiced: false, durationMs: 200 },
    'UW': { k: [ 3, 29, 14,  0,  1,  0,  7,  6,  7,  0], energy: 17, pitch: 17, unvoiced: false, durationMs: 160 },

    // === Glides / Liquids ===
    'R*': { k: [57, 28, 13,  3,  7,  6,  1,  7,  6,  1], energy: 13, pitch: 14, unvoiced: false, durationMs: 100 },
    'RX': { k: [57, 28, 13,  3,  7,  6,  1,  7,  6,  1], energy: 13, pitch: 14, unvoiced: false, durationMs: 100 },
    'L*': { k: [ 3, 30, 12, 13,  2,  0,  6,  0,  7,  0], energy: 10, pitch: 14, unvoiced: false, durationMs: 110 },
    'LX': { k: [ 3, 30, 12, 13,  2,  0,  6,  0,  7,  0], energy: 10, pitch: 14, unvoiced: false, durationMs: 110 },
    'W*': { k: [ 9, 22, 12, 15,  1,  0,  7,  0,  7,  0], energy:  7, pitch: 15, unvoiced: false, durationMs: 80 },
    'WX': { k: [ 9, 22, 12, 15,  1,  0,  7,  0,  7,  0], energy:  7, pitch: 15, unvoiced: false, durationMs: 80 },
    'WH': { k: [ 9, 22, 12, 15,  0,  0,  0,  0,  0,  0], energy:  1, pitch: 0, unvoiced: true,  durationMs: 80 },
    'Y*': { k: [44,  3,  6,  0,  7,  6,  6,  6,  1,  0], energy: 13, pitch: 13, unvoiced: false, durationMs: 80 },
    'YX': { k: [44,  3,  6,  0,  7,  6,  6,  6,  1,  0], energy: 13, pitch: 13, unvoiced: false, durationMs: 80 },

    // === Nasals ===
    'M*': { k: [42,  1,  4, 10,  1,  6,  0,  6,  0,  7], energy: 12, pitch: 14, unvoiced: false, durationMs: 120 },
    'N*': { k: [47, 27,  4, 10,  1,  6,  0,  6,  0,  7], energy: 11, pitch: 14, unvoiced: false, durationMs: 100 },
    'NX': { k: [51,  0,  4, 10,  1,  6,  0,  6,  0,  7], energy: 12, pitch: 14, unvoiced: false, durationMs: 120 },

    // === Fricatives (unvoiced) ===
    'S*': { k: [32, 25,  1, 14,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 140 },
    'SH': { k: [59, 25, 11, 11,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 140 },
    'F*': { k: [42, 28, 14, 14,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 120 },
    'TH': { k: [ 3, 24, 12, 15,  0,  0,  0,  0,  0,  0], energy:  1, pitch: 0, unvoiced: true,  durationMs: 120 },
    '/H': { k: [47, 30, 15, 15,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 80 },
    '/X': { k: [47, 30, 15, 15,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 80 },

    // === Voiced fricatives ===
    'Z*': { k: [32, 25,  1, 14,  0,  7,  7,  7,  7,  0], energy: 10, pitch: 14, unvoiced: false, durationMs: 130 },
    'ZH': { k: [59, 25, 11, 11,  7,  0,  7,  0,  7,  0], energy:  7, pitch: 14, unvoiced: false, durationMs: 120 },
    'V*': { k: [42, 28, 14, 14,  0,  7,  7,  7,  7,  0], energy: 12, pitch: 14, unvoiced: false, durationMs: 100 },
    'DH': { k: [ 3, 24, 12, 15,  7,  0,  7,  0,  6,  0], energy:  4, pitch: 14, unvoiced: false, durationMs: 80 },

    // === Affricates ===
    'CH': { k: [36, 23, 10, 11,  0,  0,  0,  0,  0,  0], energy:  1, pitch: 0, unvoiced: true,  durationMs: 120 },
    'J*': { k: [36, 23, 10, 11,  0,  7,  7,  7,  7,  0], energy:  7, pitch: 14, unvoiced: false, durationMs: 120 },

    // === Stops ===
    'B*': { k: [17, 28, 13,  0,  0,  6,  7,  7,  1,  0], energy:  3, pitch: 14, unvoiced: false, durationMs: 60 },
    'D*': { k: [47, 25,  2, 13,  1,  7,  0,  0,  7,  0], energy: 11, pitch: 14, unvoiced: false, durationMs: 60 },
    'G*': { k: [51, 30,  2, 13,  0,  7,  7,  7,  7,  0], energy: 12, pitch: 14, unvoiced: false, durationMs: 60 },
    'GX': { k: [51, 30,  2, 13,  0,  7,  7,  7,  7,  0], energy: 12, pitch: 14, unvoiced: false, durationMs: 60 },
    'P*': { k: [44, 27, 13, 15,  0,  0,  0,  0,  0,  0], energy:  3, pitch: 0, unvoiced: true,  durationMs: 60 },
    'T*': { k: [34, 26, 12, 15,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 60 },
    'K*': { k: [34, 22, 12, 13,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 60 },
    'KX': { k: [34, 22, 12, 13,  0,  0,  0,  0,  0,  0], energy:  2, pitch: 0, unvoiced: true,  durationMs: 60 },

    // === Other ===
    'DX': { k: [47, 25,  2, 13,  1,  7,  0,  0,  7,  0], energy: 11, pitch: 14, unvoiced: false, durationMs: 40 },
    'Q*': { k: [ 3,  2, 15, 15,  0,  7,  7,  7,  7,  0], energy:  2, pitch: 0, unvoiced: false, durationMs: 20 },

    // === Pause ===
    ' ':  { k: [ 3,  2, 15, 15,  0,  7,  7,  7,  7,  0], energy:  0, pitch: 0, unvoiced: false, durationMs: 120 },
  };

  return map[samCode] ?? null;
}

/** Table sizes. The upper half of each table holds the negative values, so an index is a two's complement number. */
const K_SIZES = [64, 32, 16, 16, 8, 8, 8, 8, 8, 8];
function lerpK(i: number, from: number, to: number, t: number): number {
  const size = K_SIZES[i];
  const signed = (index: number) => (index >= size / 2 ? index - size : index);
  return (Math.round(signed(from) + (signed(to) - signed(from)) * t) + size) % size;
}

/**
 * Interpolate between two frames for coarticulation.
 * Returns a frame with values blended at ratio t (0=from, 1=to).
 */
function lerpFrame(from: VLM5030Frame, to: VLM5030Frame, t: number): VLM5030Frame {
  const sameSource = from.unvoiced === to.unvoiced;
  const k = from.k.map((v, i) => lerpK(i, v, to.k[i], t));
  return {
    k,
    // The chip slides energy through a change between voice and noise, and a voice's energy played as noise is a clipped burst
    energy: sameSource ? Math.round(from.energy + (to.energy - from.energy) * t) : Math.min(from.energy, to.energy),
    pitch: sameSource ? Math.round(from.pitch + (to.pitch - from.pitch) * t) : (t > 0.5 ? to : from).pitch,
    unvoiced: t > 0.5 ? to.unvoiced : from.unvoiced,
    durationMs: 25, // transition frame = 1 LPC frame
  };
}

/** Phoneme categories for energy shaping */
const STOPS = new Set(['P*', 'T*', 'K*', 'KX', 'B*', 'D*', 'G*', 'GX', 'Q*']);
const VOICELESS_STOPS = new Set(['P*', 'T*', 'K*', 'KX']);

const VOWELS = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AH', 'AO', 'UH', 'AX', 'IX', 'ER', 'UX', 'OH']);
const DIPHTHONGS: Record<string, [string, string]> = {
  'EY': ['EH', 'IY'], 'AY': ['AA', 'IY'], 'OY': ['AO', 'IY'],
  'AW': ['AA', 'UX'], 'OW': ['AO', 'UX'], 'UW': ['UX', 'UX'],
};

/**
 * Convert SAM PhonemeTokens to VLM5030 frames with:
 * - Per-phoneme LPC coefficients
 * - Coarticulation (transition frames between phonemes)
 * - Prosody (stress-based pitch/energy + sentence intonation)
 * - Diphthong glides (smooth formant movement within diphthongs)
 * - Consonant-vowel energy ramps (stops burst then ramp into vowels)
 */
export function phonemesToVLM5030Frames(
  tokens: Array<{ code: string; stress: number }>,
  question = false
): VLM5030Frame[] {
  const rawFrames: VLM5030Frame[] = [];
  const tokenCodes: string[] = [];

  for (let ti = 0; ti < tokens.length; ti++) {
    const token = tokens[ti];
    const frame = samToVLM5030(token.code);
    if (frame) {
      const energyBoost = token.stress >= 4 ? 1.15 : token.stress >= 2 ? 1.05 : 1;
      const pitchBoost = token.stress >= 4 ? 2 : token.stress >= 2 ? 1 : 0;

      // Vowel reduction: unstressed vowels become shorter and more central
      let duration = frame.durationMs;
      let k = [...frame.k];
      if (VOWELS.has(token.code) && token.stress === 0) {
        duration = Math.round(duration * 0.7); // shorter
        // Shift K0 and K1 toward the schwa
        const schwa = samToVLM5030('AX')!.k;
        k = k.map((v, n) => (n < 2 ? lerpK(n, v, schwa[n], 0.3) : v));
      }

      rawFrames.push({
        ...frame,
        k,
        durationMs: duration,
        energy: Math.min(31, Math.round(frame.energy * energyBoost)),
        pitch: frame.unvoiced ? 0 : Math.min(31, frame.pitch + pitchBoost),
      });
      tokenCodes.push(token.code);
    }
  }

  if (rawFrames.length === 0) return [];

  // #7: Nasal coarticulation — nasals shift neighboring vowels' K2 toward nasal range
  const NASALS = new Set(['M*', 'N*', 'NX']);
  for (let i = 0; i < rawFrames.length; i++) {
    if (NASALS.has(tokenCodes[i])) {
      // Affect previous vowel (anticipatory nasalization)
      if (i > 0 && VOWELS.has(tokenCodes[i - 1])) {
        rawFrames[i - 1].k[2] = lerpK(2, rawFrames[i - 1].k[2], rawFrames[i].k[2], 0.3);
      }
      // Affect next vowel (carryover nasalization)
      if (i < rawFrames.length - 1 && VOWELS.has(tokenCodes[i + 1])) {
        rawFrames[i + 1].k[2] = lerpK(2, rawFrames[i + 1].k[2], rawFrames[i].k[2], 0.2);
      }
    }
  }

  // #8: Final consonant lengthening — last consonant gets 40% longer
  if (rawFrames.length >= 2) {
    const lastCode = tokenCodes[rawFrames.length - 1];
    if (!VOWELS.has(lastCode) && lastCode !== ' ') {
      rawFrames[rawFrames.length - 1].durationMs = Math.round(rawFrames[rawFrames.length - 1].durationMs * 1.4);
    }
  }

  // Sentence-level intonation
  const totalFrames = rawFrames.length;
  for (let i = 0; i < totalFrames; i++) {
    const f = rawFrames[i];
    if (!f.unvoiced && f.pitch > 0) {
      const pos = i / totalFrames;
      if (question) {
        // Questions: pitch rises in last 30%
        if (pos > 0.7) {
          const rise = Math.round((pos - 0.7) / 0.3 * 4);
          f.pitch = Math.min(31, f.pitch + rise);
        }
      } else {
        // Statements: pitch drops in last 30%
        if (pos > 0.7) {
          const drop = Math.round((pos - 0.7) / 0.3 * 3);
          f.pitch = Math.max(1, f.pitch - drop);
        }
      }
    }
  }

  const result: VLM5030Frame[] = [];
  for (let i = 0; i < rawFrames.length; i++) {
    const curr = rawFrames[i];
    const code = tokenCodes[i];

    // Coarticulation: transition FROM previous phoneme
    if (i > 0) {
      const prev = rawFrames[i - 1];
      result.push(lerpFrame(prev, curr, 0.33));
      result.push(lerpFrame(prev, curr, 0.67));
    }

    // Consonant-vowel energy ramps: stops get brief burst then ramp
    if (STOPS.has(code)) {
      // Burst: short high-energy frame
      result.push({ ...curr, durationMs: 15, energy: Math.min(31, Math.round(curr.energy * 1.3)) });
      // Aspiration: voiceless stops (P/T/K) get a brief noise burst
      if (VOICELESS_STOPS.has(code)) {
        const aspFrame = samToVLM5030('/H'); // use /H (aspiration) formants
        if (aspFrame) {
          result.push({ ...aspFrame, durationMs: 20, unvoiced: true, pitch: 0 });
        }
      }
      // Ramp down: lower energy
      result.push({ ...curr, durationMs: 15, energy: Math.max(1, Math.round(curr.energy * 0.85)) });
      continue;
    }

    // Diphthong glides: split into start→end formant glide
    const diph = DIPHTHONGS[code];
    if (diph) {
      const startFrame = samToVLM5030(diph[0]);
      const endFrame = samToVLM5030(diph[1]);
      if (startFrame && endFrame) {
        const totalMs = curr.durationMs;
        const steps = Math.max(3, Math.round(totalMs / 30));
        for (let s = 0; s < steps; s++) {
          const t = s / (steps - 1);
          result.push({
            ...lerpFrame(
              { ...startFrame, energy: curr.energy, pitch: curr.pitch, unvoiced: curr.unvoiced },
              { ...endFrame, energy: curr.energy, pitch: curr.pitch, unvoiced: curr.unvoiced },
              t
            ),
            durationMs: Math.round(totalMs / steps),
          });
        }
        continue;
      }
    }

    // Regular phoneme: energy envelope shaping for longer phonemes
    const steadyMs = Math.max(25, curr.durationMs - 50);
    if (steadyMs > 75 && VOWELS.has(code)) {
      // Long vowels: attack (25%) → sustain (50%) → release (25%)
      const attackMs = Math.round(steadyMs * 0.2);
      const sustainMs = Math.round(steadyMs * 0.6);
      const releaseMs = steadyMs - attackMs - sustainMs;
      result.push({ ...curr, durationMs: attackMs, energy: Math.max(1, curr.energy - 3) });
      result.push({ ...curr, durationMs: sustainMs });
      result.push({ ...curr, durationMs: releaseMs, energy: Math.max(1, curr.energy - 4) });
    } else {
      result.push({ ...curr, durationMs: steadyMs });
    }
  }

  return result;
}
