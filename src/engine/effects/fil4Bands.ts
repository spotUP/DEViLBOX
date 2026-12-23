/**
 * The bands of a Fil4 EQ, and the flat `EffectConfig.parameters` map they are
 * stored in (`hpEnabled`, `lsGain`, `p1Freq` ... `p4Gain`, `masterGain`).
 * No audio code here: the stores use it too.
 */
export interface Fil4Params {
  hp:  { enabled: boolean; freq: number; q: number };
  lp:  { enabled: boolean; freq: number; q: number };
  ls:  { enabled: boolean; freq: number; gain: number; q: number };
  hs:  { enabled: boolean; freq: number; gain: number; q: number };
  p:   Array<{ enabled: boolean; freq: number; bw: number; gain: number }>;
  masterGain: number;
}

const DEFAULT_PARAMS: Fil4Params = {
  hp: { enabled: false, freq: 20, q: 0.7 },
  lp: { enabled: false, freq: 20000, q: 0.7 },
  ls: { enabled: false, freq: 80, gain: 0, q: 0.7 },
  hs: { enabled: false, freq: 8000, gain: 0, q: 0.7 },
  p: [
    { enabled: false, freq: 200,  bw: 1.0, gain: 0 },
    { enabled: false, freq: 500,  bw: 1.0, gain: 0 },
    { enabled: false, freq: 2000, bw: 1.0, gain: 0 },
    { enabled: false, freq: 8000, bw: 1.0, gain: 0 },
  ],
  masterGain: 1.0,
};

export function cloneFil4Params(p: Fil4Params): Fil4Params {
  return {
    hp: { ...p.hp },
    lp: { ...p.lp },
    ls: { ...p.ls },
    hs: { ...p.hs },
    p: p.p.map(b => ({ ...b })),
    masterGain: p.masterGain,
  };
}

/** Every band with the prefix of its stored keys. */
function bandsOf(p: Fil4Params): Array<[string, Record<string, number | boolean>]> {
  return [
    ['hp', p.hp], ['lp', p.lp], ['ls', p.ls], ['hs', p.hs],
    ...p.p.map((b, i): [string, Record<string, number | boolean>] => [`p${i + 1}`, b]),
  ];
}
const storedKey = (prefix: string, field: string) => prefix + field[0].toUpperCase() + field.slice(1);

export function fil4ToStored(params: Fil4Params): Record<string, number> {
  const stored: Record<string, number> = { masterGain: params.masterGain };
  for (const [prefix, band] of bandsOf(params)) {
    for (const [field, value] of Object.entries(band)) stored[storedKey(prefix, field)] = Number(value);
  }
  return stored;
}

/** `base` with the stored values laid over it. A missing key or a value that is no number keeps the base. */
export function fil4FromStored(stored: Record<string, unknown>, base: Fil4Params = DEFAULT_PARAMS): Fil4Params {
  const params = cloneFil4Params(base);
  const read = (key: string, held: number): number => {
    const v = stored[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : held;
  };
  params.masterGain = read('masterGain', params.masterGain);
  for (const [prefix, band] of bandsOf(params)) {
    for (const [field, held] of Object.entries(band)) {
      const value = read(storedKey(prefix, field), Number(held));
      band[field] = typeof held === 'boolean' ? value !== 0 : value;
    }
  }
  return params;
}
