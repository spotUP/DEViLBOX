/**
 * GTUltra SID Instrument Presets — Classic SID sounds for quick instrument creation.
 *
 * Each preset defines ADSR, waveform, and table pointer suggestions.
 * These are curated from classic C64 game soundtracks and well-known
 * SID composition techniques.
 *
 * ADSR values are raw SID register values (4-bit each):
 * - Attack:  0-15 (2ms to 8s)
 * - Decay:   0-15 (6ms to 24s)
 * - Sustain: 0-15 (volume level 0-15)
 * - Release: 0-15 (6ms to 24s)
 */

export interface GTSIDPreset {
  name: string;
  category: 'bass' | 'lead' | 'pad' | 'arp' | 'drum' | 'fx' | 'classic' | 'template';
  description: string;
  ad: number;     // Attack/Decay byte (high nibble = A, low nibble = D)
  sr: number;     // Sustain/Release byte (high nibble = S, low nibble = R)
  waveform: number; // SID waveform bits (0x10=tri, 0x20=saw, 0x40=pulse, 0x80=noise)
  pulseWidth?: number; // 0-4095 (only for pulse wave)
  vibdelay?: number;
  gatetimer?: number;
  // Suggested table programs (indices into wave/pulse/filter tables)
  suggestedWaveTable?: number[];
  suggestedPulseTable?: number[];
  suggestedFilterTable?: number[];
}

export const SID_PRESETS: GTSIDPreset[] = [
  // ── Bass ──
  {
    name: 'Classic Bass',
    category: 'bass',
    description: 'Punchy sawtooth bass, staple of C64 game music',
    ad: 0x09, sr: 0x00,
    waveform: 0x21, // saw + gate
  },
  {
    name: 'Sub Bass',
    category: 'bass',
    description: 'Deep triangle bass for low-end rumble',
    ad: 0x0A, sr: 0x00,
    waveform: 0x11, // tri + gate
  },
  {
    name: 'Acid Bass',
    category: 'bass',
    description: 'Pulse wave with filter sweep — acid house feel',
    ad: 0x08, sr: 0x00,
    waveform: 0x41, // pulse + gate
    pulseWidth: 2048,
  },
  {
    name: 'Hubbard Bass',
    category: 'bass',
    description: 'Rob Hubbard style — saw attack into pulse sustain',
    ad: 0x09, sr: 0xA0,
    waveform: 0x21, // saw → pulse (via wavetable)
  },
  {
    name: 'Galway Bass',
    category: 'bass',
    description: 'Martin Galway style — short punchy bass',
    ad: 0x07, sr: 0x00,
    waveform: 0x21,
  },

  // ── Lead ──
  {
    name: 'Classic Lead',
    category: 'lead',
    description: 'Bright sawtooth lead for melodies',
    ad: 0x0A, sr: 0x9A,
    waveform: 0x21,
  },
  {
    name: 'Pulse Lead',
    category: 'lead',
    description: 'Warm pulse wave lead with medium sustain',
    ad: 0x09, sr: 0xA9,
    waveform: 0x41,
    pulseWidth: 1024,
  },
  {
    name: 'PWM Lead',
    category: 'lead',
    description: 'Pulse width modulation lead — rich and animated',
    ad: 0x09, sr: 0xA9,
    waveform: 0x41,
    pulseWidth: 2048,
  },
  {
    name: 'Triangle Lead',
    category: 'lead',
    description: 'Pure triangle wave — flute-like tone',
    ad: 0x2A, sr: 0xAA,
    waveform: 0x11,
  },
  {
    name: 'Sync Lead',
    category: 'lead',
    description: 'Hard sync sawtooth — metallic bite',
    ad: 0x09, sr: 0xA9,
    waveform: 0x23, // saw + sync + gate
  },
  {
    name: 'Ring Mod Lead',
    category: 'lead',
    description: 'Ring modulated triangle — bell-like overtones',
    ad: 0x2A, sr: 0x8A,
    waveform: 0x15, // tri + ring + gate
  },

  // ── Pad / Atmosphere ──
  {
    name: 'Soft Pad',
    category: 'pad',
    description: 'Slow attack triangle pad for ambience',
    ad: 0x8C, sr: 0x8C,
    waveform: 0x11,
  },
  {
    name: 'Pulse Pad',
    category: 'pad',
    description: 'Wide pulse pad with slow release',
    ad: 0x6B, sr: 0x9B,
    waveform: 0x41,
    pulseWidth: 3072,
  },
  {
    name: 'Saw Pad',
    category: 'pad',
    description: 'Sawtooth pad — full and bright',
    ad: 0x6B, sr: 0x8B,
    waveform: 0x21,
  },

  // ── Arpeggio ──
  {
    name: 'Fast Arp',
    category: 'arp',
    description: 'Quick arpeggio pulse for chip-tune feel',
    ad: 0x08, sr: 0x80,
    waveform: 0x41,
    pulseWidth: 2048,
    gatetimer: 2,
  },
  {
    name: 'Saw Arp',
    category: 'arp',
    description: 'Sawtooth arpeggio — classic chiptune chord',
    ad: 0x09, sr: 0x00,
    waveform: 0x21,
    gatetimer: 2,
  },

  // ── Drums / Percussion ──
  {
    name: 'Snare',
    category: 'drum',
    description: 'Noise-based snare drum',
    ad: 0x00, sr: 0x00,
    waveform: 0x81, // noise + gate
  },
  {
    name: 'Kick',
    category: 'drum',
    description: 'Triangle kick with pitch sweep (via wavetable)',
    ad: 0x09, sr: 0x00,
    waveform: 0x11,
  },
  {
    name: 'Hi-Hat',
    category: 'drum',
    description: 'Short noise burst for hi-hat',
    ad: 0x00, sr: 0x00,
    waveform: 0x81,
    gatetimer: 1,
  },
  {
    name: 'Tom',
    category: 'drum',
    description: 'Triangle tom with medium decay',
    ad: 0x07, sr: 0x00,
    waveform: 0x11,
  },

  // ── FX ──
  {
    name: 'Laser',
    category: 'fx',
    description: 'Descending pitch sweep — pew pew!',
    ad: 0x00, sr: 0x00,
    waveform: 0x41,
    pulseWidth: 2048,
  },
  {
    name: 'Explosion',
    category: 'fx',
    description: 'Long noise decay for explosions',
    ad: 0x0D, sr: 0x00,
    waveform: 0x81,
  },
  {
    name: 'Alarm',
    category: 'fx',
    description: 'Alternating frequency alarm tone',
    ad: 0x09, sr: 0xF0,
    waveform: 0x41,
    pulseWidth: 1024,
  },

  // ── Classic C64 Sounds ──
  {
    name: 'Commando',
    category: 'classic',
    description: 'Rob Hubbard Commando-style lead',
    ad: 0x09, sr: 0x00,
    waveform: 0x41,
    pulseWidth: 1536,
  },
  {
    name: 'Monty Bass',
    category: 'classic',
    description: 'Monty on the Run bass line style',
    ad: 0x09, sr: 0x00,
    waveform: 0x21,
  },
  {
    name: 'Last Ninja',
    category: 'classic',
    description: 'Ben Daglish Last Ninja style melody',
    ad: 0x0A, sr: 0x9A,
    waveform: 0x41,
    pulseWidth: 2048,
  },
  {
    name: 'Forbidden Forest',
    category: 'classic',
    description: 'Paul Norman atmospheric pad',
    ad: 0x6B, sr: 0x8B,
    waveform: 0x11,
  },
  {
    name: 'Ocean Loader',
    category: 'classic',
    description: 'Martin Galway Ocean loader style',
    ad: 0x09, sr: 0xA0,
    waveform: 0x41,
    pulseWidth: 2560,
  },

  // ── Template (with table programs) ──
  {
    name: 'PWM Bass',
    category: 'template',
    description: 'Pulse width modulation bass with smooth PWM sweep',
    ad: 0x09, sr: 0xA0,
    waveform: 0x41,
    pulseWidth: 2048,
    suggestedPulseTable: [0x08, 0x40, 0x08, 0xC0],
  },
  {
    name: 'Filter Sweep Lead',
    category: 'template',
    description: 'Sawtooth lead with automated filter sweep',
    ad: 0x0A, sr: 0x9A,
    waveform: 0x21,
    suggestedFilterTable: [0x01, 0xFF, 0x01, 0xE0, 0x01, 0xC0, 0x01, 0xA0, 0x01, 0x80],
  },
  {
    name: 'Arpeggio Pad',
    category: 'template',
    description: 'Triangle pad with 3-note arpeggio via wavetable',
    ad: 0x2A, sr: 0x8A,
    waveform: 0x11,
    gatetimer: 2,
    suggestedWaveTable: [0x11, 0x11, 0x11],
  },
  {
    name: 'Drum Kit Kick',
    category: 'template',
    description: 'Pitch-sweep kick drum with noise transient',
    ad: 0x00, sr: 0x00,
    waveform: 0x81,
    suggestedWaveTable: [0x81, 0x11, 0x11],
  },
  {
    name: 'Wobble Bass',
    category: 'template',
    description: 'Sawtooth bass with rhythmic filter wobble',
    ad: 0x09, sr: 0x00,
    waveform: 0x21,
    suggestedFilterTable: [0x01, 0xFF, 0x01, 0x40, 0x01, 0xFF, 0x01, 0x40],
  },
  {
    name: 'Chip Chord',
    category: 'template',
    description: 'Fast arp pulse chord with PWM animation',
    ad: 0x08, sr: 0x80,
    waveform: 0x41,
    pulseWidth: 2048,
    gatetimer: 2,
    suggestedWaveTable: [0x41, 0x41, 0x41],
    suggestedPulseTable: [0x08, 0x60, 0x08, 0xA0, 0x08, 0x60],
  },

  // ── Dub and sound system ──
  { name: 'SID Acid Saw', category: 'bass', description: '303-style sawtooth bass, fast attack, medium decay', ad: 0x09, sr: 0x00, waveform: 0x21 },
  { name: 'SID 303 Pulse', category: 'bass', description: 'Punchy pulse bass with 303 character', ad: 0x08, sr: 0x00, waveform: 0x41 },
  { name: 'SID Sub Bass', category: 'bass', description: 'Deep triangle bass that holds its level', ad: 0x09, sr: 0xA0, waveform: 0x11 },
  { name: 'Steppers Bass', category: 'bass', description: 'Hard saw bass for steppers riddims, short decay', ad: 0x06, sr: 0x00, waveform: 0x21 },
  { name: 'Digital Bass', category: 'bass', description: 'Pulse and saw combined, gritty digital bass', ad: 0x07, sr: 0x50, waveform: 0x61 },
  { name: 'Sub Swell', category: 'bass', description: 'Slow triangle swell, sub bass build-up', ad: 0x80, sr: 0xF7, waveform: 0x11 },
  { name: 'SID Dub Siren', category: 'lead', description: 'Pulse siren with a long sustain', ad: 0x20, sr: 0xF0, waveform: 0x41 },
  { name: 'Saw Siren', category: 'lead', description: 'Sawtooth siren, harsher dub horn', ad: 0x30, sr: 0xF0, waveform: 0x21 },
  { name: 'Sonar Ping', category: 'lead', description: 'Triangle ping for dub effects', ad: 0x04, sr: 0x00, waveform: 0x11 },
  { name: 'Dub Pulse Pad', category: 'pad', description: 'Slow attack pulse pad for dub washes', ad: 0x90, sr: 0xFA, waveform: 0x41 },
  { name: 'Dub Saw Pad', category: 'pad', description: 'Warm sawtooth pad, slow attack and long release', ad: 0xA0, sr: 0xFB, waveform: 0x21 },
  { name: 'SID Snare Crack', category: 'drum', description: 'Tight noise burst', ad: 0x04, sr: 0x00, waveform: 0x81 },
  { name: 'SID Hi-Hat', category: 'drum', description: 'Short crisp noise burst', ad: 0x02, sr: 0x00, waveform: 0x81 },
  { name: 'Laser Zap', category: 'fx', description: 'Fast pulse stab', ad: 0x02, sr: 0x00, waveform: 0x41 },
  { name: 'Radio Riser', category: 'fx', description: 'Slow noise attack, builds before a drop', ad: 0xA0, sr: 0xF5, waveform: 0x81 },
];

/**
 * Get presets by category
 */
export function getPresetsByCategory(category: GTSIDPreset['category']): GTSIDPreset[] {
  return SID_PRESETS.filter(p => p.category === category);
}

export const GT_PRESET_CATEGORY_LABELS: Record<GTSIDPreset['category'], string> = {
  bass: 'Bass', lead: 'Lead', pad: 'Pad', arp: 'Arpeggio',
  drum: 'Drum', fx: 'Effects', classic: 'Classic', template: 'Template',
};

/**
 * Get all unique categories
 */
export function getPresetCategories(): GTSIDPreset['category'][] {
  return [...new Set(SID_PRESETS.map(p => p.category))];
}


/** One table program a preset carries, as GoatTracker rows (left/right), ending with an FF jump row. */
export interface PresetTableProgram {
  kind: 'wave' | 'pulse' | 'filter';
  left: number[];
  right: number[];
}

/**
 * Turn a preset's suggested tables into whole table programs.
 * Wave lists are left bytes only (right 0x80 = no note change); pulse/filter lists are
 * left/right pairs. Each program ends with FF 00 (stop). The caller places them through
 * the sound designer adapter, which allocates free rows and sets the instrument pointer.
 */
export function presetTablePrograms(preset: GTSIDPreset): PresetTableProgram[] {
  const out: PresetTableProgram[] = [];
  if (preset.suggestedWaveTable?.length) {
    out.push({
      kind: 'wave',
      left: [...preset.suggestedWaveTable, 0xFF],
      right: [...preset.suggestedWaveTable.map(() => 0x80), 0x00],
    });
  }
  const pairs = (kind: 'pulse' | 'filter', bytes?: number[]) => {
    if (!bytes?.length) return;
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < bytes.length; i += 2) { left.push(bytes[i]); right.push(bytes[i + 1] ?? 0); }
    out.push({ kind, left: [...left, 0xFF], right: [...right, 0x00] });
  };
  // GoatTracker has no pulse width field: the first pulse row sets it. A pulse sound that names no width gets a square
  // wave, because width 0 (or the last instrument's width) is silence or chance.
  const isPulse = (preset.waveform & 0x40) !== 0;
  const width = preset.pulseWidth ?? (isPulse && !preset.suggestedPulseTable?.length ? 0x800 : undefined);
  pairs('pulse', [...(width === undefined ? [] : [0x80 | (width >> 8), width & 0xFF]), ...(preset.suggestedPulseTable ?? [])]);
  pairs('filter', preset.suggestedFilterTable);
  return out;
}
