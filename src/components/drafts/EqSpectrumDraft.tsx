/**
 * Draft GF-1: spectrum behind the equaliser curve.
 * A mock of Fil4EqCurve with its real geometry (freqToX, dbToY, padding, grid). The real
 * component needs a running Fil4EqEffect, so the curve and the spectrum here are faked.
 */
import React, { useEffect, useState } from 'react';
import { Toggle } from '@components/controls/Toggle';
import { freqToX, dbToY } from '@components/effects/Fil4EqCurve';
import { DraftNotes, DraftSection, noise } from './draftParts';

const W = 600, H = 160, PAD_L = 32, PAD_R = 8, PAD_T = 8, PAD_B = 20; // as in Fil4EqCurve
const PLOT_W = W - PAD_L - PAD_R, PLOT_H = H - PAD_T - PAD_B;
const GRID_FREQS = [100, 200, 500, 1000, 2000, 5000, 10000];
const GRID_DBS = [-12, -6, 0, 6, 12];
const BINS = 120;

// Band handle colours of the real component (pass, shelf, parametric).
const BANDS = [
  { freq: 40, gain: 0, color: '#4F8EF7' },
  { freq: 120, gain: 3, color: '#A855F7' },
  { freq: 400, gain: -5, color: '#F59E0B' },
  { freq: 2500, gain: 4, color: '#F59E0B' },
  { freq: 9000, gain: 2.5, color: '#A855F7' },
];

const bell = (f: number, f0: number, gain: number, width: number) => gain * Math.exp(-(Math.log2(f / f0) ** 2) / (2 * width * width));
/** Fake equaliser response in dB: high pass, low shelf, two bells, high shelf. */
const curveDb = (f: number): number =>
  -10 * Math.log10(1 + (40 / f) ** 4) + 3 / (1 + (f / 120) ** 2) + bell(f, 400, -5, 0.5) + bell(f, 2500, 4, 0.7) + 2.5 / (1 + (9000 / f) ** 2);

const binFreq = (i: number) => 20 * 1000 ** (i / (BINS - 1));
const x = (f: number) => PAD_L + freqToX(f, PLOT_W);
const y = (db: number) => PAD_T + dbToY(db, PLOT_H);

/** Fake signal level per bin, 0..1 of the plot height, before the equaliser. */
function fakeSpectrum(t: number): number[] {
  return Array.from({ length: BINS }, (_, i) => {
    const f = binFreq(i);
    const tilt = 0.62 - 0.07 * Math.log2(f / 60);
    const kick = bell(f, 60, 0.28, 0.5) * (0.6 + 0.4 * Math.abs(Math.sin(t * 4.2)));
    const body = bell(f, 320, 0.16, 0.9) + bell(f, 1800, 0.14, 0.8) * (0.7 + 0.3 * Math.sin(t * 2.3 + 1));
    const air = bell(f, 7000, 0.1, 0.6) * (0.5 + 0.5 * Math.abs(Math.sin(t * 7.1)));
    const shimmer = 0.05 * Math.sin(t * 9 + i * 0.9) * noise(i) + 0.03 * Math.sin(t * 3.1 + i * 0.31);
    return Math.max(0, Math.min(1, tilt + kick + body + air + shimmer - 0.25 * (f < 30 ? 1 : 0)));
  });
}

const levelY = (level: number) => PAD_T + PLOT_H * (1 - Math.max(0, Math.min(1, level)));
const linePath = (levels: number[]) => levels.map((l, i) => `${i ? 'L' : 'M'}${x(binFreq(i)).toFixed(1)},${levelY(l).toFixed(1)}`).join('');
const areaPath = (levels: number[]) => `${linePath(levels)}L${PAD_L + PLOT_W},${PAD_T + PLOT_H}L${PAD_L},${PAD_T + PLOT_H}Z`;

const CURVE_PATH = Array.from({ length: 200 }, (_, i) => {
  const f = 20 * 1000 ** (i / 199);
  return `${i ? 'L' : 'M'}${x(f).toFixed(1)},${y(curveDb(f)).toFixed(1)}`;
}).join('');

const EqPlot: React.FC<{ pre: number[]; variant: 'after' | 'both' }> = ({ pre, variant }) => {
  const [on, setOn] = useState(true);
  // After the equaliser: the same signal moved by the curve (36 dB of curve = half the plot here).
  const post = pre.map((l, i) => l + curveDb(binFreq(i)) / 72);
  return (
    <div className="w-[620px] rounded border border-dark-border bg-dark-bg">
      <div className="h-7 px-2 flex items-center gap-3 border-b border-dark-border bg-dark-bgSecondary">
        <span className="text-[11px] font-medium text-text-secondary">Parametric equaliser</span>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[10px] text-text-secondary">Spectrum</span>
          <Toggle label="Spectrum" hideLabel size="sm" value={on} onChange={setOn} />
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Equaliser curve with spectrum">
        {on && <path d={areaPath(post)} fill="var(--color-text-muted)" opacity={0.3} />}
        {on && variant === 'both' && <path d={linePath(pre)} fill="none" stroke="var(--color-text-secondary)" strokeWidth={1} opacity={0.7} />}
        {GRID_FREQS.map((f) => <line key={f} x1={x(f)} x2={x(f)} y1={PAD_T} y2={PAD_T + PLOT_H} stroke="var(--color-border)" strokeWidth={1} />)}
        {GRID_DBS.map((db) => <line key={db} x1={PAD_L} x2={PAD_L + PLOT_W} y1={y(db)} y2={y(db)} stroke={db === 0 ? 'var(--color-border-light)' : 'var(--color-border)'} strokeWidth={1} />)}
        {GRID_DBS.map((db) => <text key={db} x={PAD_L - 4} y={y(db) + 3} textAnchor="end" fontSize={9} fill="var(--color-text-muted)">{db > 0 ? `+${db}` : db}</text>)}
        {GRID_FREQS.map((f) => <text key={f} x={x(f)} y={H - 6} textAnchor="middle" fontSize={9} fill="var(--color-text-muted)">{f >= 1000 ? `${f / 1000}k` : f}</text>)}
        <path d={CURVE_PATH} fill="none" stroke="var(--color-bg)" strokeWidth={5} strokeLinejoin="round" />
        <path d={CURVE_PATH} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinejoin="round" />
        {BANDS.map((b) => <circle key={b.freq} cx={x(b.freq)} cy={y(curveDb(b.freq))} r={6} fill={b.color} stroke="var(--color-bg)" strokeWidth={1.5} />)}
      </svg>
      {variant === 'both' && on && (
        <div className="h-6 px-2 flex items-center gap-3 border-t border-dark-border text-[10px] text-text-secondary">
          <span className="flex items-center gap-1"><span className="w-3 h-px bg-text-secondary" />Before the equaliser</span>
          <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-sm bg-text-muted opacity-40" />After the equaliser</span>
        </div>
      )}
    </div>
  );
};

const EqSpectrumDraft: React.FC = () => {
  const [pre, setPre] = useState(() => fakeSpectrum(1));
  useEffect(() => {
    const id = window.setInterval(() => setPre(fakeSpectrum(performance.now() / 1000)), 50);
    return () => window.clearInterval(id);
  }, []);
  return (
    <>
      <div className="flex flex-wrap gap-3 items-start">
        <DraftSection title="A. One grey fill, signal after the equaliser" recommended tradeOff="Curve stays the only strong line. No view of the signal before the equaliser.">
          <EqPlot pre={pre} variant="after" />
        </DraftSection>
        <DraftSection title="B. Fill after, thin line before" tradeOff="Shows what the equaliser changed. Three shapes in one plot is busier.">
          <EqPlot pre={pre} variant="both" />
        </DraftSection>
      </div>
      <DraftNotes
        exists={[
          'The equaliser curve with draggable bands (Fil4EqCurve). It has no spectrum.',
          'Analyser data exists for the visualizers; the equaliser does not read it yet.',
        ]}
        questions={[
          'A or B?',
          'Spectrum on by default, or off until switched on?',
          'Grey spectrum as drawn, or tinted with the accent colour?',
        ]}
      />
    </>
  );
};

export default EqSpectrumDraft;
