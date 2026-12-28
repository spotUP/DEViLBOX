/**
 * Cover designer, second design round: six covers with depth, material and one strong image each,
 * drawn from the song's own data (pattern cells, a sample waveform, the sample outlines, the order list).
 * Static SVG in a 600 by 600 box, nothing external, no randomness: the same song gives the same picture.
 * Same props as CoverArt in coverDesignerArt.tsx plus an optional `song`; without it the demo data is drawn.
 * Fonts are the ones in public/fonts (the product embeds them in the saved picture).
 */
import React from 'react';
import {
  COVER_SIZE, DEMO_PATTERN_ROWS, demoPatternRow, demoWave, fitSize, metaLine, paletteOf,
  type CoverDesign, type CoverPalette,
} from './coverDesignerDraftState';

// --- Song data the covers are drawn from ---

export interface CoverSongCell {
  /** Note as the pattern editor shows it, 'C-2'; '---' for an empty cell. */
  note: string;
  instrument: number;
  /** Effect as shown, 'C40'; '...' for none. */
  effect: string;
}
export interface CoverSongSample {
  name: string;
  /** Loudness outline of the sample, 0..1, any length. */
  envelope: number[];
}
export interface CoverSong {
  /** Pattern rows in play order: cells[row][channel]. */
  cells: CoverSongCell[][];
  /** A stretch of one sample, -1..1. */
  wave: number[];
  samples: CoverSongSample[];
  orders: number[];
}

/** The draft's demo pattern and waveform in the shape of a song (demo data, not a real song). */
export function demoCoverSong(): CoverSong {
  const cells = Array.from({ length: DEMO_PATTERN_ROWS }, (_, r) => {
    const t = demoPatternRow(r).split(' ');
    return [0, 1, 2, 3].map((c) => ({ note: t[1 + c * 3], instrument: parseInt(t[2 + c * 3], 16) || 0, effect: t[3 + c * 3] }));
  });
  const samples = ['kick', 'bass', 'lead', 'hat', 'pad'].map((name, i) => ({
    name, envelope: demoWave(64, i * 37).map((v, k) => Math.abs(v) * (0.4 + 0.6 * Math.abs(Math.sin(k / (5 + i * 3))))),
  }));
  return { cells, wave: demoWave(600, 0), samples, orders: [0, 1, 0, 2, 3, 1, 4, 2, 0, 5, 3, 1] };
}

// --- Small tools ---

const S = COVER_SIZE;
const DISPLAY = "'Archivo', 'Archivo SemiBold', 'Inter', sans-serif";
const TECH = "'Rajdhani', 'Chakra Petch', sans-serif";
const CHAKRA = "'Chakra Petch', 'Rajdhani', sans-serif";
const WIDE = "'Orbitron', 'Chakra Petch', sans-serif";
const MONO = "'JetBrains Mono', 'IBM Plex Mono', monospace";
const BLACK = '#000000';
const WHITE = '#ffffff';

const hex2 = (n: number): string => (n & 255).toString(16).toUpperCase().padStart(2, '0');
const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** Colour between two hex colours. */
const mix = (a: string, b: string, t: number): string => {
  const A = rgb(a), B = rgb(b);
  return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const f1 = (n: number): string => n.toFixed(1);

/** Repeatable number source, seeded from the song. */
const rng = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** One number for the whole song: pattern cells, orders and sample names. */
export function coverSongSeed(song: CoverSong): number {
  let h = 2166136261;
  const eat = (s: string): void => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); };
  song.cells.slice(0, 64).forEach((row) => row.forEach((c) => eat(c.note + c.instrument + c.effect)));
  eat(song.orders.join(','));
  song.samples.forEach((s) => eat(s.name));
  return h >>> 0;
}

const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
/** Semitone number of a shown note, -1 for an empty cell. */
const pitchOf = (note: string): number => {
  const i = NOTE_NAMES.indexOf(note.slice(0, 2));
  const octave = parseInt(note.slice(2), 10);
  return i < 0 || Number.isNaN(octave) ? -1 : octave * 12 + i;
};
const rowAt = (song: CoverSong, i: number): CoverSongCell[] => {
  const n = Math.max(song.cells.length, 1);
  return song.cells[((i % n) + n) % n] ?? [];
};
/** The row where the busiest stretch of `span` rows starts, on a beat; plus the user's own offset. */
const busyStart = (song: CoverSong, span: number, offset: number): number => {
  let best = 0, most = -1;
  for (let s = 0; s + span <= Math.max(song.cells.length, span); s += 4) {
    let n = 0;
    for (let r = s; r < s + span; r++) n += rowAt(song, r).filter((c) => pitchOf(c.note) >= 0 || c.effect !== '...').length;
    if (n > most) { most = n; best = s; }
  }
  return best + offset;
};
/** A value of `w` at t in 0..1, between its points. */
const waveAt = (w: number[], t: number): number => {
  if (w.length === 0) return 0;
  const x = clamp(t, 0, 1) * (w.length - 1);
  const i = Math.floor(x);
  return w[i] + ((w[Math.min(i + 1, w.length - 1)] - w[i]) * (x - i));
};

interface LayerProps { d: CoverDesign; p: CoverPalette; id: string; song: CoverSong; seed: number }

/** Print grain over the whole cover: fine and weak, so small text stays readable. */
const Grain: React.FC<{ id: string; seed: number; strength?: number }> = ({ id, seed, strength = 0.1 }) => (
  <g>
    <filter id={`${id}-grain`} x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={seed % 97} />
      <feColorMatrix type="matrix" values="1.7 0 0 0 -0.35  1.7 0 0 0 -0.35  1.7 0 0 0 -0.35  0 0 0 0 1" />
    </filter>
    <rect width={S} height={S} filter={`url(#${id}-grain)`} opacity={strength} style={{ mixBlendMode: 'overlay' }} />
  </g>
);

/** Dark corners. */
const Vignette: React.FC<{ id: string; strength?: number; cy?: number }> = ({ id, strength = 0.7, cy = 0.5 }) => (
  <g>
    <radialGradient id={`${id}-vig`} cx={0.5} cy={cy} r={0.75}>
      <stop offset={0.45} stopColor={BLACK} stopOpacity={0} />
      <stop offset={1} stopColor={BLACK} stopOpacity={strength} />
    </radialGradient>
    <rect width={S} height={S} fill={`url(#${id}-vig)`} />
  </g>
);

// --- 1. Pattern Page: a close look at the pattern editor on a screen, the title on the cursor row ---

const PatternPage: React.FC<LayerProps> = ({ d, p, id, song, seed }) => {
  const pitch = 31;
  const cursor = 9;
  const size = fitSize(d.title, 455, 58 * (d.titleSize / 100), 0.6);
  const first = busyStart(song, 20, d.position) - 4;
  const quiet = mix(p.dim, p.ink, 0.22);
  const band = Math.max(size + 22, 54);
  const tones = [p.accent2, p.accent, mix(p.accent2, p.ink, 0.55), mix(p.accent, p.ink, 0.5)];
  const rowY = (i: number): number => 300 + (i - cursor) * pitch + (i > cursor ? band / 2 + 26 : i < cursor ? -(band / 2 - 14) : 0);
  const blurOf = (i: number): number => { const far = Math.abs(i - cursor); return far <= 3 ? 0 : far <= 6 ? 1 : far <= 10 ? 2 : 3; };
  const row = (i: number): React.ReactNode => {
    const y = rowY(i);
    const index = first + i;
    return (
      <g key={i} opacity={[1, 0.92, 0.78, 0.6][blurOf(i)]}>
        {index % 4 === 0 && <rect x={-300} y={y - pitch / 2} width={1300} height={pitch} fill={p.ink} opacity={0.045} />}
        <text x={34} y={y} fill={index % 4 === 0 ? mix(p.dim, p.ink, 0.6) : quiet}>{hex2(index)}</text>
        {rowAt(song, index).slice(0, 5).map((c, ch) => {
          const x = 92 + ch * 152;
          const on = pitchOf(c.note) >= 0;
          const tone = tones[c.instrument % tones.length];
          return (
            <g key={ch}>
              {on && <rect x={x - 12} y={y - 10} width={5} height={20} fill={tone} />}
              <text x={x} y={y} fill={on ? p.ink : quiet}>{c.note}</text>
              <text x={x + 48} y={y} fill={on ? tone : quiet}>{c.instrument ? hex2(c.instrument) : '..'}</text>
              <text x={x + 84} y={y} fill={c.effect === '...' ? quiet : mix(p.ink, p.accent, 0.35)}>{c.effect}</text>
            </g>
          );
        })}
      </g>
    );
  };
  const indices = Array.from({ length: 30 }, (_, k) => k - 5).filter((i) => i !== cursor);
  return (
    <g>
      <defs>
        {[1, 2, 3].map((b) => <filter key={b} id={`${id}-dof${b}`} x="-5%" y="-20%" width="110%" height="140%"><feGaussianBlur stdDeviation={[0, 0.9, 2, 3.6][b]} /></filter>)}
        <filter id={`${id}-bloom`} x="-20%" y="-150%" width="140%" height="400%"><feGaussianBlur stdDeviation={22} /></filter>
        <pattern id={`${id}-scan`} width={4} height={3} patternUnits="userSpaceOnUse"><rect width={4} height={1.1} fill={BLACK} opacity={0.3} /></pattern>
        <linearGradient id={`${id}-band`} x1={0} y1={0} x2={0} y2={1}>
          <stop offset={0} stopColor={mix(p.accent, WHITE, 0.3)} /><stop offset={0.12} stopColor={p.accent} /><stop offset={1} stopColor={mix(p.accent, BLACK, 0.18)} />
        </linearGradient>
        <linearGradient id={`${id}-floor`} x1={0} y1={0} x2={0} y2={1}>
          <stop offset={0.52} stopColor={BLACK} stopOpacity={0} /><stop offset={0.82} stopColor={BLACK} stopOpacity={0.97} />
        </linearGradient>
        <linearGradient id={`${id}-sheen`} x1={0} y1={0} x2={1} y2={1}>
          <stop offset={0} stopColor={WHITE} stopOpacity={0.13} /><stop offset={0.45} stopColor={WHITE} stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect width={S} height={S} fill={mix(p.bg, BLACK, 0.25)} />
      <g transform="translate(300 300) rotate(-11) skewX(-16) scale(1.16) translate(-300 -300)">
        <g fontFamily={MONO} fontSize={20} dominantBaseline="central">
          {[0, 1, 2, 3].map((b) => (
            <g key={b} filter={b ? `url(#${id}-dof${b})` : undefined}>
              {b === 1 && [0, 1, 2, 3, 4, 5].map((ch) => <rect key={ch} x={72 + ch * 152} y={-300} width={1} height={1200} fill={p.dim} opacity={0.7} />)}
              {indices.filter((i) => blurOf(i) === b).map(row)}
            </g>
          ))}
        </g>
        <rect x={-300} y={300 - band / 2 - 8} width={1300} height={band + 16} fill={p.accent} opacity={0.75} filter={`url(#${id}-bloom)`} />
        <rect x={-300} y={300 - band / 2} width={1300} height={band} fill={`url(#${id}-band)`} />
        <text x={88} y={300} dominantBaseline="central" fontFamily={MONO} fontWeight={800} fontSize={size} fill={mix(p.bg, BLACK, 0.3)}>{d.title}</text>
        <rect x={150} y={300 + band / 2 + 7} width={1200} height={36} fill={p.ink} />
        <text x={162} y={300 + band / 2 + 25} dominantBaseline="central" fontFamily={MONO} fontWeight={500} fontSize={21} fill={mix(p.bg, BLACK, 0.3)}>{d.artist}</text>
        <rect x={-300} y={-300} width={1300} height={1300} fill={`url(#${id}-scan)`} />
      </g>
      <rect width={S} height={S} fill={`url(#${id}-floor)`} />
      <Vignette id={id} strength={0.7} />
      <rect width={S} height={S} fill={`url(#${id}-sheen)`} />
      <g fontFamily={MONO}>
        <text x={34} y={556} fontSize={15} fontWeight={500} fill={p.ink}>{metaLine(d)}</text>
        <text x={34} y={578} fontSize={12.5} fill={p.accent2}>{d.note}</text>
      </g>
      <Grain id={id} seed={seed} />
    </g>
  );
};

// --- 2. Disk Label: a real disk lying on another one, the label printed with the song's waveform ---

const Disk: React.FC<{ d: CoverDesign; p: CoverPalette; id: string; song: CoverSong; hue: number; printed: boolean }> = ({ d, p, id, song, hue, printed }) => {
  const shell = `hsl(${hue} 46% 40%)`;
  const shellLight = `hsl(${hue} 50% 54%)`;
  const shellDark = `hsl(${hue} 50% 24%)`;
  const inkOnPaper = '#14151a';
  const body = 'M10 0H384L420 36V430a10 10 0 0 1-10 10H10a10 10 0 0 1-10-10V10A10 10 0 0 1 10 0Z';
  const size = fitSize(d.title, 318, 50 * (d.titleSize / 100), 0.56);
  const bins = 96;
  const outline = Array.from({ length: bins }, (_, i) => {
    let peak = 0;
    for (let k = 0; k < 6; k++) peak = Math.max(peak, Math.abs(waveAt(song.wave, (i + k / 6) / bins)));
    return 2 + peak * 26;
  });
  const waveShape = `M52 338${outline.map((h, i) => `L${f1(52 + (i * 316) / (bins - 1))} ${f1(338 - h)}`).join('')}${outline.map((_, k) => { const i = bins - 1 - k; return `L${f1(52 + (i * 316) / (bins - 1))} ${f1(338 + outline[i])}`; }).join('')}Z`;
  // The order list as a bar code: one bar per position, its width from the pattern number.
  const bars: React.ReactNode[] = [];
  let barX = 368;
  for (const [i, o] of song.orders.entries()) {
    const w = 1.5 + (o % 3) * 1.5;
    barX -= w + 2;
    if (barX < 262) break;
    bars.push(<rect key={i} x={barX} y={392} width={w} height={32} fill={inkOnPaper} />);
  }
  return (
    <g>
      <defs>
        <linearGradient id={`${id}-shell`} x1={0} y1={0} x2={1} y2={1}><stop offset={0} stopColor={shellLight} /><stop offset={0.5} stopColor={shell} /><stop offset={1} stopColor={shellDark} /></linearGradient>
        <linearGradient id={`${id}-metal`} x1={0} y1={0} x2={1} y2={0}>
          <stop offset={0} stopColor="#8d929a" /><stop offset={0.18} stopColor="#eceef0" /><stop offset={0.4} stopColor="#aeb3ba" /><stop offset={0.7} stopColor="#f4f5f6" /><stop offset={1} stopColor="#7d828a" />
        </linearGradient>
        <linearGradient id={`${id}-paper`} x1={0} y1={0} x2={1} y2={1}><stop offset={0} stopColor={WHITE} /><stop offset={1} stopColor="#d9dce0" /></linearGradient>
        <linearGradient id={`${id}-gloss`} x1={0} y1={0} x2={1} y2={0.6}><stop offset={0.2} stopColor={WHITE} stopOpacity={0} /><stop offset={0.42} stopColor={WHITE} stopOpacity={0.2} /><stop offset={0.52} stopColor={WHITE} stopOpacity={0} /></linearGradient>
        <pattern id={`${id}-brush`} width={6} height={2} patternUnits="userSpaceOnUse"><rect width={6} height={0.7} fill={BLACK} opacity={0.1} /></pattern>
        <clipPath id={`${id}-body`}><path d={body} /></clipPath>
        <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={14} /></filter>
        <filter id={`${id}-tiny`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={2.5} /></filter>
      </defs>
      <path d={body} transform="translate(14 22)" fill={BLACK} opacity={0.6} filter={`url(#${id}-soft)`} />
      <path d={body} fill={`url(#${id}-shell)`} />
      <g clipPath={`url(#${id}-body)`}>
        <path d={body} fill="none" stroke={WHITE} strokeWidth={3} opacity={0.45} transform="translate(1.5 1.5)" />
        <path d={body} fill="none" stroke={BLACK} strokeWidth={4} opacity={0.4} transform="translate(-2 -2)" />
        {/* The slide of the shutter, the shutter and its window */}
        <rect x={86} y={-2} width={262} height={154} rx={4} fill={shellDark} />
        <rect x={124} y={4} width={204} height={150} fill={BLACK} opacity={0.5} filter={`url(#${id}-tiny)`} />
        <rect x={120} y={-2} width={204} height={150} rx={3} fill={`url(#${id}-metal)`} />
        <rect x={120} y={-2} width={204} height={150} rx={3} fill={`url(#${id}-brush)`} />
        <rect x={120} y={144} width={204} height={4} fill={BLACK} opacity={0.25} />
        <rect x={254} y={22} width={46} height={106} rx={3} fill="#0d0e12" />
        <rect x={257} y={25} width={40} height={100} rx={2} fill="#3b2c26" />
        <rect x={257} y={25} width={40} height={30} rx={2} fill={WHITE} opacity={0.08} />
        <path d="M26 44l14-22 14 22Z" fill={shellDark} />
        {/* The paper label */}
        <rect x={32} y={180} width={356} height={262} fill={BLACK} opacity={0.35} filter={`url(#${id}-tiny)`} />
        <rect x={34} y={178} width={352} height={264} rx={3} fill={`url(#${id}-paper)`} />
        <rect x={34} y={178} width={352} height={40} fill={p.accent} />
        {printed && (
          <g>
            <text x={52} y={205} fontFamily={DISPLAY} fontWeight={800} fontSize={20} fill={inkOnPaper}>{d.label}</text>
            <text x={368} y={204} textAnchor="end" fontFamily={MONO} fontWeight={500} fontSize={13} fill={inkOnPaper}>{d.catalogue}</text>
            <text x={50} y={228 + size * 0.8} fontFamily={DISPLAY} fontWeight={800} fontSize={size} fill={inkOnPaper}>{d.title}</text>
            <text x={52} y={296} fontFamily={DISPLAY} fontWeight={600} fontSize={19} fill={mix(p.accent, inkOnPaper, 0.35)}>{d.artist}</text>
            <path d="M52 338H368" stroke={inkOnPaper} strokeWidth={0.8} opacity={0.5} />
            <path d={waveShape} fill={mix(p.accent, inkOnPaper, 0.15)} />
            <path d="M52 380H368" stroke={inkOnPaper} strokeWidth={0.8} opacity={0.35} />
            <text x={52} y={404} fontFamily={MONO} fontSize={11} fill={inkOnPaper}>{d.year}</text>
            <text x={52} y={421} fontFamily={MONO} fontSize={fitSize(d.note, 196, 11, 0.6)} fill={inkOnPaper} opacity={0.85}>{d.note}</text>
            {bars}
          </g>
        )}
        <rect x={16} y={396} width={14} height={16} rx={2} fill="#0a0b0e" />
        <rect x={392} y={396} width={14} height={16} rx={2} fill={shellDark} />
        <rect x={-10} y={-10} width={440} height={460} fill={`url(#${id}-gloss)`} />
      </g>
    </g>
  );
};

const DiskLabel: React.FC<LayerProps> = ({ d, p, id, song, seed }) => {
  const hue = seed % 360;
  return (
    <g>
      <defs>
        <radialGradient id={`${id}-desk`} cx={0.25} cy={0.15} r={1.1}>
          <stop offset={0} stopColor={mix(p.bg, WHITE, 0.22)} /><stop offset={0.55} stopColor={p.bg} /><stop offset={1} stopColor={mix(p.bg, BLACK, 0.5)} />
        </radialGradient>
      </defs>
      <rect width={S} height={S} fill={`url(#${id}-desk)`} />
      <g transform="translate(168 142) rotate(14 210 220)"><Disk d={d} p={p} id={`${id}-under`} song={song} hue={(hue + 150) % 360} printed={false} /></g>
      <g transform="translate(64 52) rotate(-7 210 220)"><Disk d={d} p={p} id={`${id}-top`} song={song} hue={hue} printed /></g>
      <Vignette id={id} strength={0.55} />
      <Grain id={id} seed={seed} strength={0.09} />
    </g>
  );
};

// --- 3. Scope Trace: the sample wound into a ring on a tube screen ---

const ScopeTrace: React.FC<LayerProps> = ({ d, p, id, song, seed }) => {
  const cx = 300, cy = 236, R = 132, A = 58, N = 900;
  const ring = Array.from({ length: N + 1 }, (_, k) => {
    const edge = Math.min(1, k / 30, (N - k) / 30);
    const r = R + A * waveAt(song.wave, k / N) * edge;
    const a = (k / N) * Math.PI * 2 - Math.PI / 2;
    return `${f1(cx + r * Math.cos(a))},${f1(cy + r * Math.sin(a))}`;
  }).join(' ');
  const delay = 9 + (seed % 9);
  const knot = Array.from({ length: 420 }, (_, k) => `${f1(cx + 62 * waveAt(song.wave, k / 600))},${f1(cy + 62 * waveAt(song.wave, (k + delay) / 600))}`).join(' ');
  const size = fitSize(d.title, 512, 84 * (d.titleSize / 100), 0.5);
  const hot = mix(p.accent, WHITE, 0.7);
  return (
    <g>
      <defs>
        <radialGradient id={`${id}-tube`} cx={0.5} cy={0.4} r={0.75}>
          <stop offset={0} stopColor={mix(p.bg, p.accent, 0.2)} /><stop offset={0.6} stopColor={p.bg} /><stop offset={1} stopColor={mix(p.bg, BLACK, 0.7)} />
        </radialGradient>
        <radialGradient id={`${id}-glass`} cx={0.3} cy={0.18} r={0.55}><stop offset={0} stopColor={WHITE} stopOpacity={0.16} /><stop offset={1} stopColor={WHITE} stopOpacity={0} /></radialGradient>
        <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation={11} /></filter>
        <filter id={`${id}-halo`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation={3} /></filter>
        <filter id={`${id}-rim`} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation={12} /></filter>
        <clipPath id={`${id}-screen`}><rect x={14} y={14} width={572} height={572} rx={48} /></clipPath>
      </defs>
      <rect width={S} height={S} fill="#070708" />
      <rect x={14} y={14} width={572} height={572} rx={48} fill={`url(#${id}-tube)`} />
      <g clipPath={`url(#${id}-screen)`}>
        <g stroke={p.dim} strokeWidth={1} fill="none" opacity={0.75}>
          {Array.from({ length: 13 }, (_, i) => <path key={i} d={`M${cx + (i - 6) * 52} 0V600M0 ${cy + (i - 6) * 52}H600`} opacity={i === 6 ? 1 : 0.45} />)}
          {Array.from({ length: 61 }, (_, i) => <path key={i} d={`M${f1(cx + (i - 30) * 10.4)} ${cy - 4}v8M${cx - 4} ${f1(cy + (i - 30) * 10.4)}h8`} />)}
          <circle cx={cx} cy={cy} r={R} opacity={0.6} /><circle cx={cx} cy={cy} r={R + A} opacity={0.3} strokeDasharray="2 6" />
        </g>
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          <polyline points={ring} stroke={p.accent} strokeWidth={9} opacity={0.75} filter={`url(#${id}-glow)`} />
          <polyline points={ring} stroke={p.accent} strokeWidth={4} opacity={0.9} filter={`url(#${id}-halo)`} />
          <polyline points={knot} stroke={p.accent2} strokeWidth={3} opacity={0.6} filter={`url(#${id}-halo)`} />
          <polyline points={knot} stroke={mix(p.accent2, WHITE, 0.5)} strokeWidth={0.9} opacity={0.9} />
          <polyline points={ring} stroke={hot} strokeWidth={1.7} />
        </g>
        <text x={44} y={520} fontFamily={TECH} fontWeight={700} fontSize={size} fill={p.accent} opacity={0.8} filter={`url(#${id}-halo)`}>{d.title}</text>
        <text x={44} y={520} fontFamily={TECH} fontWeight={700} fontSize={size} fill={mix(p.ink, WHITE, 0.4)}>{d.title}</text>
        <text x={47} y={552} fontFamily={WIDE} fontWeight={500} fontSize={17} letterSpacing={7} fill={p.accent2}>{d.artist.toUpperCase()}</text>
        <text x={556} y={552} textAnchor="end" fontFamily={MONO} fontSize={12.5} fill={mix(p.ink, p.bg, 0.25)}>{metaLine(d)}</text>
        <rect x={14} y={14} width={572} height={572} rx={48} fill={`url(#${id}-glass)`} />
        <rect x={2} y={2} width={596} height={596} rx={56} fill="none" stroke={BLACK} strokeWidth={30} opacity={0.8} filter={`url(#${id}-rim)`} />
      </g>
      <rect x={14} y={14} width={572} height={572} rx={48} fill="none" stroke={WHITE} strokeWidth={1.2} opacity={0.12} />
      <Grain id={id} seed={seed} strength={0.08} />
    </g>
  );
};

// --- 4. Raster Bars: copper bars as lit tubes, woven through the title ---

/** The title in two lines of about equal length, or one if it has one word. */
const twoLines = (title: string): string[] => {
  const words = title.trim().split(/\s+/);
  if (words.length < 2) return [title.trim()];
  let best = 1;
  const span = (k: number): number => Math.max(words.slice(0, k).join(' ').length, words.slice(k).join(' ').length);
  for (let k = 2; k < words.length; k++) if (span(k) < span(best)) best = k;
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
};

const RasterBars: React.FC<LayerProps> = ({ d, p, id, song, seed }) => {
  const lines = twoLines(d.title.toUpperCase());
  const sizes = lines.map((l) => fitSize(l, 556, 230 * (d.titleSize / 100), 0.67));
  const heights = sizes.map((s) => s * 0.74);
  const gap = 26;
  const block = heights.reduce((a, b) => a + b, 0) + gap * (lines.length - 1);
  let top = 310 - block / 2;
  const baselines = heights.map((h) => { top += h; const y = top; top += gap; return y; });
  const notes = song.cells.flatMap((row) => row).filter((c) => pitchOf(c.note) >= 0);
  const scale = [...new Set(notes.map((c) => pitchOf(c.note)))].sort((x, y) => x - y);
  const next = rng(seed);
  /** Bar k takes its colour from the pitch of the song's k-th note and its thickness from that note's instrument. */
  const tube = (k: number): { c: string; h: number; jitter: number } => {
    const c = notes.length ? notes[k % notes.length] : undefined;
    const t = c && scale.length > 2 ? scale.indexOf(pitchOf(c.note)) / (scale.length - 1) : next();
    return { c: mix(p.accent, p.accent2, t), h: 14 + (c ? (c.instrument * 7 + pitchOf(c.note)) % 6 : 2) * 11, jitter: c ? (pitchOf(c.note) % 12) - 6 : 0 };
  };
  const back = Array.from({ length: 6 }, (_, k) => { const b = tube(k * 3); return { ...b, y: clamp(84 + k * 76 + b.jitter * 4, 70, 520 - b.h), key: `b${k}` }; });
  // Two thin bars in front clip only the corners of the turned title, so the letters stay whole.
  const front = [310 - block / 2 - 36, 310 + block / 2 + 24].map((y, k) => ({ c: tube(k * 5 + 1).c, h: 10, y, key: `f${k}` }));
  const deep = mix(p.bg, BLACK, 0.55);
  const bar = (b: { c: string; h: number; y: number; key: string }): React.ReactNode => (
    <g key={b.key}>
      <rect x={-20} y={b.y + b.h * 0.35 + 9} width={640} height={b.h} fill={BLACK} opacity={0.55} filter={`url(#${id}-drop)`} />
      <rect x={-20} y={b.y} width={640} height={b.h} fill={b.c} />
      <rect x={-20} y={b.y} width={640} height={b.h} fill={`url(#${id}-tube)`} />
      {b.key[0] === 'b' && <rect x={-20} y={b.y} width={640} height={b.h} fill={deep} opacity={0.5} />}
    </g>
  );
  const far = Array.from({ length: 11 }, (_, k) => ({ c: tube(k * 2 + 7).c, y: 70 + next() * 450, h: 3 + next() * 6 }));
  return (
    <g>
      <defs>
        <linearGradient id={`${id}-tube`} x1={0} y1={0} x2={0} y2={1}>
          <stop offset={0} stopColor={BLACK} stopOpacity={0.6} /><stop offset={0.24} stopColor={BLACK} stopOpacity={0} />
          <stop offset={0.3} stopColor={WHITE} stopOpacity={0.1} /><stop offset={0.38} stopColor={WHITE} stopOpacity={0.6} /><stop offset={0.47} stopColor={WHITE} stopOpacity={0.05} />
          <stop offset={0.6} stopColor={BLACK} stopOpacity={0} /><stop offset={1} stopColor={BLACK} stopOpacity={0.75} />
        </linearGradient>
        <filter id={`${id}-drop`} x="-5%" y="-150%" width="110%" height="400%"><feGaussianBlur stdDeviation={7} /></filter>
        <filter id={`${id}-far`} x="0" y="0" width="100%" height="100%"><feGaussianBlur stdDeviation={1.3} /></filter>
        <filter id={`${id}-type`} x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur stdDeviation={9} /></filter>
        <pattern id={`${id}-dots`} width={10} height={10} patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><circle cx={5} cy={5} r={2.6} fill={mix(p.bg, p.ink, 0.2)} /></pattern>
        <linearGradient id={`${id}-fade`} x1={0} y1={0} x2={1} y2={1}><stop offset={0} stopColor={WHITE} /><stop offset={0.7} stopColor={BLACK} /></linearGradient>
        <mask id={`${id}-tone`}><rect width={S} height={S} fill={`url(#${id}-fade)`} /></mask>
        <radialGradient id={`${id}-room`} cx={0.3} cy={0.2} r={1}><stop offset={0} stopColor={mix(p.bg, p.dim, 0.6)} /><stop offset={0.7} stopColor={p.bg} /><stop offset={1} stopColor={deep} /></radialGradient>
      </defs>
      <rect width={S} height={S} fill={`url(#${id}-room)`} />
      <rect width={S} height={S} fill={`url(#${id}-dots)`} mask={`url(#${id}-tone)`} />
      <g opacity={0.5} filter={`url(#${id}-far)`}>{far.map((b, k) => <rect key={k} x={0} y={b.y} width={S} height={b.h} fill={b.c} />)}</g>
      {back.map(bar)}
      <g transform="rotate(-6 300 310)" fontFamily={DISPLAY} fontWeight={800}>
        {lines.map((l, i) => <text key={i} x={22 + 16} y={baselines[i] + 20} fontSize={sizes[i]} fill={BLACK} opacity={0.7} filter={`url(#${id}-type)`}>{l}</text>)}
        {lines.map((l, i) => Array.from({ length: 9 }, (_, k) => <text key={`${i}-${k}`} x={22 + (9 - k) * 1.1} y={baselines[i] + (9 - k) * 1.5} fontSize={sizes[i]} fill={mix(deep, p.accent, 0.08 + k * 0.03)}>{l}</text>))}
        {lines.map((l, i) => <text key={i} x={22} y={baselines[i]} fontSize={sizes[i]} fill={p.ink}>{l}</text>)}
      </g>
      {front.map(bar)}
      <text x={24} y={44} fontFamily={DISPLAY} fontWeight={800} fontSize={26} fill={p.ink}>{d.artist}</text>
      <text x={576} y={42} textAnchor="end" fontFamily={MONO} fontWeight={500} fontSize={13} fill={p.accent2}>{metaLine(d)}</text>
      <text x={24} y={578} fontFamily={MONO} fontSize={12.5} fill={mix(p.ink, p.bg, 0.2)}>{d.note}</text>
      <Grain id={id} seed={seed} strength={0.12} />
    </g>
  );
};

// --- 5. Sample List: every sample is one ridge of a landscape, far to near ---

const SampleList: React.FC<LayerProps> = ({ d, p, id, song, seed }) => {
  const next = rng(seed);
  const used = song.samples.filter((s) => s.envelope.some((v) => v > 0.02));
  const count = clamp(used.length, 5, 8);
  const sunX = 350 + (seed % 170);
  const lit = mix(p.accent, WHITE, 0.25);
  const near = mix(p.accent, BLACK, 0.74);
  const ridges = Array.from({ length: count }, (_, i) => {
    const sample = used.length ? used[i % used.length] : { name: '', envelope: [0.5] };
    const t = i / (count - 1);
    const base = 300 + t * 250;
    const amp = 80 + t * 60;
    const flip = (seed >> i) & 1;
    const phase = next() * 6.28;
    const points = Array.from({ length: 65 }, (_, k) => {
      const u = flip ? 1 - k / 64 : k / 64;
      const env = [-0.04, -0.02, 0, 0.02, 0.04].reduce((a, o) => a + waveAt(sample.envelope, clamp(u + o, 0, 1)), 0) / 5;
      const hill = 0.3 + 0.2 * Math.sin(phase + (k / 64) * (2.5 + i)) + 0.07 * (next() - 0.5);
      return `${f1(-10 + k * 9.7)} ${f1(base - (hill + 0.6 * Math.min(env, 1)) * amp)}`;
    });
    // Lit from behind: the far sheets glow in the accent, the near ones fall into the dark.
    const tone = t < 0.5 ? mix(lit, p.accent, t * 2) : mix(p.accent, near, Math.pow((t - 0.5) * 2, 0.7));
    return { key: i, name: sample.name.trim(), tone, line: `M${points.join('L')}`, shape: `M${points.join('L')}V610H-10Z` };
  });
  const names = ridges.filter((r) => r.name).slice(-6);
  const size = fitSize(d.title, 520, 76 * (d.titleSize / 100), 0.56);
  return (
    <g>
      <defs>
        <linearGradient id={`${id}-sky`} x1={0} y1={0} x2={0} y2={1}>
          <stop offset={0} stopColor={mix(p.bg, BLACK, 0.3)} /><stop offset={0.3} stopColor={mix(p.bg, p.accent2, 0.16)} /><stop offset={0.55} stopColor={mix(p.bg, p.accent2, 0.5)} />
        </linearGradient>
        <filter id={`${id}-cut`} x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation={9} /></filter>
        <filter id={`${id}-sunglow`} x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation={30} /></filter>
        <linearGradient id={`${id}-fall`} x1={0} y1={0} x2={0} y2={1}><stop offset={0} stopColor={BLACK} stopOpacity={0} /><stop offset={1} stopColor={BLACK} stopOpacity={0.4} /></linearGradient>
      </defs>
      <rect width={S} height={S} fill={`url(#${id}-sky)`} />
      <circle cx={sunX} cy={250} r={80} fill={mix(p.accent2, WHITE, 0.5)} opacity={0.5} filter={`url(#${id}-sunglow)`} />
      <circle cx={sunX} cy={250} r={54} fill={mix(p.accent2, WHITE, 0.72)} />
      {ridges.map((r) => (
        <g key={r.key}>
          <path d={r.shape} transform="translate(0 -7)" fill={BLACK} opacity={0.55} filter={`url(#${id}-cut)`} />
          <path d={r.shape} fill={r.tone} />
          <path d={r.shape} fill={`url(#${id}-fall)`} />
          <path d={r.line} fill="none" stroke={mix(r.tone, WHITE, 0.35)} strokeWidth={1.2} opacity={0.8} />
        </g>
      ))}
      <text x={38} y={96} fontFamily={CHAKRA} fontWeight={700} fontSize={size} fill={p.ink}>{d.title}</text>
      <text x={40} y={132} fontFamily={CHAKRA} fontWeight={500} fontSize={25} fill={mix(p.accent2, WHITE, 0.3)}>{d.artist}</text>
      <text x={40} y={158} fontFamily={MONO} fontSize={12.5} fill={mix(p.ink, p.bg, 0.25)}>{metaLine(d)}</text>
      <g fontFamily={MONO} fontSize={12}>
        {names.map((r, i) => (
          <g key={r.key} transform={`translate(${40 + (i % 2) * 270} ${544 + Math.floor(i / 2) * 19})`}>
            <rect x={0} y={-9} width={9} height={9} fill={r.tone === near ? p.accent : mix(r.tone, p.accent, 0.5)} />
            <text x={17} y={0} fill={mix(p.ink, p.bg, 0.15)}>{r.name.slice(0, 22)}</text>
          </g>
        ))}
      </g>
      <Grain id={id} seed={seed} strength={0.16} />
    </g>
  );
};

// --- 6. Hex Dump: the pattern's numbers as a block of towers, one per value ---

const HexDump: React.FC<LayerProps> = ({ d, p, id, song, seed }) => {
  const cols = 12, depth = 14, tw = 38, th = 19;
  const ox = 392, oy = 168;
  const first = busyStart(song, depth, d.position);
  const value = (i: number, j: number): number => {
    const c = rowAt(song, first + j)[Math.floor(i / 3)];
    if (!c) return 0;
    const field = i % 3;
    if (field === 0) return pitchOf(c.note) < 0 ? 0 : clamp((pitchOf(c.note) - 6) / 36, 0.12, 1);
    if (field === 1) return c.instrument ? 0.2 + ((c.instrument * 5) % 16) / 20 : 0;
    return c.effect === '...' ? 0 : 0.1 + (parseInt(c.effect.slice(1), 16) || 0) / 255 * 0.7;
  };
  const towers: React.ReactNode[] = [];
  for (let s = 0; s <= cols + depth - 2; s++) {
    for (let i = Math.max(0, s - depth + 1); i <= Math.min(cols - 1, s); i++) {
      const j = s - i;
      const v = value(i, j);
      const h = v === 0 ? 3 : 10 + v * 150;
      const x = ox + (i - j) * (tw / 2), y = oy + (i + j) * (th / 2);
      const base = v === 0 ? mix(p.bg, p.dim, 0.7) : i % 3 === 0 ? mix(p.dim, p.accent, 0.35 + v * 0.65) : i % 3 === 1 ? mix(p.dim, p.accent2, 0.3 + v * 0.6) : mix(p.dim, p.ink, 0.2 + v * 0.5);
      const left = `M${x - tw / 2} ${y + th / 2 - h}L${x} ${y + th - h}V${y + th}L${x - tw / 2} ${y + th / 2}Z`;
      const right = `M${x + tw / 2} ${y + th / 2 - h}L${x} ${y + th - h}V${y + th}L${x + tw / 2} ${y + th / 2}Z`;
      towers.push(
        <g key={`${i}-${j}`}>
          <path d={left} fill={mix(base, BLACK, 0.18)} /><path d={right} fill={mix(base, BLACK, 0.58)} />
          {v > 0 && <path d={left} fill={`url(#${id}-ao)`} />}
          {v > 0 && <path d={right} fill={`url(#${id}-ao)`} />}
          <path d={`M${x} ${y - h}L${x + tw / 2} ${y + th / 2 - h}L${x} ${y + th - h}L${x - tw / 2} ${y + th / 2 - h}Z`} fill={mix(base, WHITE, v === 0 ? 0.04 : 0.42)} />
        </g>,
      );
    }
  }
  const size = fitSize(d.title.toUpperCase(), 372, 66 * (d.titleSize / 100), 0.5);
  const leftCornerX = ox - depth * (tw / 2), leftCornerY = oy + depth * (th / 2);
  const startY = leftCornerY + (30 - leftCornerX) * 0.5 + 20;
  const hexLine = (r: number): string => `${hex2(r * 4)}00  ${rowAt(song, first + r).slice(0, 2).map((c) => `${hex2(Math.max(pitchOf(c.note), 0))} ${hex2(c.instrument)} ${c.effect === '...' ? '00 00' : `0${c.effect[0]} ${c.effect.slice(1)}`}`).join('  ')}`;
  return (
    <g>
      <defs>
        <radialGradient id={`${id}-ground`} cx={0.2} cy={0.1} r={1.1}>
          <stop offset={0} stopColor={mix(p.bg, p.dim, 0.75)} /><stop offset={0.6} stopColor={p.bg} /><stop offset={1} stopColor={mix(p.bg, BLACK, 0.6)} />
        </radialGradient>
        <linearGradient id={`${id}-ao`} x1={0} y1={0} x2={0} y2={1}><stop offset={0.3} stopColor={BLACK} stopOpacity={0} /><stop offset={1} stopColor={BLACK} stopOpacity={0.55} /></linearGradient>
        <filter id={`${id}-cast`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation={16} /></filter>
      </defs>
      <rect width={S} height={S} fill={`url(#${id}-ground)`} />
      <g stroke={p.dim} strokeWidth={1} opacity={0.35}>
        {Array.from({ length: 40 }, (_, k) => <path key={k} d={`M${-600 + k * tw} 0l1200 600M${-600 + k * tw} 600l1200 -600`} />)}
      </g>
      <path d={`M${ox} ${oy - 10}L${ox + cols * tw / 2 + 60} ${oy + cols * th / 2 + 40}L${ox + (cols - depth) * tw / 2 + 50} ${oy + (cols + depth) * th / 2 + 50}L${leftCornerX} ${leftCornerY + 20}Z`} fill={BLACK} opacity={0.7} filter={`url(#${id}-cast)`} />
      {towers}
      <g transform={`matrix(1 0.5 0 1 30 ${f1(startY)})`}>
        {[5, 4, 3, 2, 1].map((k) => <text key={k} x={k * 1.2} y={size * 0.76 + k * 1.6} fontFamily={TECH} fontWeight={700} fontSize={size} fill={mix(p.accent, BLACK, 0.45)}>{d.title.toUpperCase()}</text>)}
        <text x={0} y={size * 0.76} fontFamily={TECH} fontWeight={700} fontSize={size} fill={p.ink}>{d.title.toUpperCase()}</text>
        <text x={2} y={size * 0.76 + 34} fontFamily={WIDE} fontWeight={500} fontSize={17} letterSpacing={6} fill={p.accent2}>{d.artist.toUpperCase()}</text>
        <text x={2} y={size * 0.76 + 58} fontFamily={MONO} fontSize={12.5} fill={mix(p.ink, p.bg, 0.2)}>{metaLine(d)}</text>
        <g fontFamily={MONO} fontSize={10.5} fill={mix(p.dim, p.ink, 0.4)}>
          {[0, 1, 2, 3].map((r) => <text key={r} x={2} y={size * 0.76 + 86 + r * 15}>{hexLine(r)}</text>)}
        </g>
      </g>
      <Vignette id={id} strength={0.6} />
      <Grain id={id} seed={seed} strength={0.1} />
    </g>
  );
};

const STYLE_LAYERS: Record<CoverDesign['style'], React.FC<LayerProps>> = {
  'pattern-page': PatternPage,
  'disk-label': DiskLabel,
  'scope': ScopeTrace,
  'raster-bars': RasterBars,
  'sample-list': SampleList,
  'hex-dump': HexDump,
};

export interface CoverArtRound2Props {
  design: CoverDesign;
  /** Prefix for gradient and filter ids; unique per drawn copy. */
  id: string;
  x?: number;
  y?: number;
  /** Drawn edge length; the art is always laid out at 600. */
  size?: number;
  /** The loaded song; the demo data when left out. */
  song?: CoverSong;
}

const DEMO_SONG = demoCoverSong();

/** The cover as a nested SVG box (it clips itself), to place inside a mockup. */
export const CoverArtRound2: React.FC<CoverArtRound2Props> = ({ design, id, x = 0, y = 0, size = S, song = DEMO_SONG }) => {
  const p = paletteOf(design);
  const Style = STYLE_LAYERS[design.style];
  return (
    <svg x={x} y={y} width={size} height={size} viewBox={`0 0 ${S} ${S}`} data-testid="cover-art" data-style={design.style}>
      <Style d={design} p={p} id={id} song={song} seed={coverSongSeed(song)} />
      {design.frame && <rect x={12} y={12} width={S - 24} height={S - 24} fill="none" stroke={p.ink} strokeWidth={3} />}
    </svg>
  );
};
