/**
 * Fil4EqPanel — Master FX panel for Fil4EqEffect.
 * Curve display + 8 band columns: HP | LoShelf | P1–P4 | HiShelf | LP
 */
import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { Fil4EqCurve, type BandId } from './Fil4EqCurve';
import { Button } from '@components/ui/Button';
import type { Fil4EqEffect } from '@/engine/effects/Fil4EqEffect';
import { Fader } from '@components/controls/Fader';
import { Knob } from '@components/controls/Knob';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { computeGenreBaseline } from '@engine/dub/AutoEQ';
import { useTrackerAnalysisStore } from '@/stores/useTrackerAnalysisStore';
import { CustomSelect } from '@components/common/CustomSelect';
import { EQ_PRESETS, eqPresetFil4, eqPresetOfFil4 } from '@/constants/eqPresets';
import { autoEqStatus as computeAutoEqStatus } from '@/lib/dub/autoEqStatus';
import { GENRE_PRESET_NAMES, GENRE_PRESET_ENERGY, GENRE_PRESET_DANCEABILITY, genreOfParams } from '@/lib/dub/genrePresetMatch';

interface BandState {
  enabled: boolean;
  freq: number;
  gain: number;
  q: number;
  bw: number;
}

interface PanelState {
  hp: BandState;
  lp: BandState;
  ls: BandState;
  hs: BandState;
  p: BandState[];
  masterGain: number;
}

function stateFromEffect(effect: Fil4EqEffect): PanelState {
  const p = effect.getParams();
  return {
    hp: { enabled: p.hp.enabled, freq: p.hp.freq, gain: 0,          q: p.hp.q, bw: 1 },
    lp: { enabled: p.lp.enabled, freq: p.lp.freq, gain: 0,          q: p.lp.q, bw: 1 },
    ls: { enabled: p.ls.enabled, freq: p.ls.freq, gain: p.ls.gain,  q: p.ls.q, bw: 1 },
    hs: { enabled: p.hs.enabled, freq: p.hs.freq, gain: p.hs.gain,  q: p.hs.q, bw: 1 },
    p:  p.p.map(b => ({ enabled: b.enabled, freq: b.freq, gain: b.gain, q: 1.0, bw: b.bw })),
    masterGain: p.masterGain,
  };
}

// ── Value formatters ──────────────────────────────────────────────────────────
const fmtHz = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `${Math.round(v)}`;
const fmtDb = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
const fmtQ  = (v: number) => v.toFixed(2);
const fmtBw = (v: number) => `${v.toFixed(2)}`;

// ── EqKnob — compact labeled knob ────────────────────────────────────────────
interface EqKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  fmt?: (v: number) => string;
}

const EqKnob: React.FC<EqKnobProps> = ({ label, value, min, max, step = 0.01, onChange, fmt }) => (
  <div className="flex justify-center w-full">
    <Knob label={label} value={value} min={min} max={max} step={step}
      onChange={onChange} formatValue={fmt} size="xs" tone="primary" />
  </div>
);

// ─────────────────────────────────────────────────────────────────────────────

/** Narrowest the curve is still readable at, and the panel's old fixed size. */
const CURVE_MIN_WIDTH = 552;
/** Past this the band handles are further apart than they are useful. */
const CURVE_MAX_WIDTH = 1400;
/** The panel's own horizontal padding, which the canvas does not get. */
const CURVE_PADDING = 16;
/** Room for two slider rows side by side, each still long enough to aim with. */
const TWO_COLUMN_WIDTH = 720;

interface Props { effect: Fil4EqEffect; copies?: readonly Fil4EqEffect[] }

export const Fil4EqPanel: React.FC<Props> = ({ effect, copies }) => {
  const dubBus    = useDrumPadStore(s => s.dubBus);
  const setDubBus = useDrumPadStore(s => s.setDubBus);

  /**
   * The panel's own width, measured.
   *
   * The curve was a fixed 552px canvas, so in the Dub Deck's EQ tab — which is
   * as wide as the deck — it sat in the left third with dead space beside it,
   * and the two slider rows stacked underneath for no reason. Reported
   * 2026-09-21: "the eq could be full width here and the sliders can be two
   * coloumns not stacked on top".
   *
   * Measured from the container rather than keyed to a viewport breakpoint,
   * because this same panel also renders in the narrow Master FX rack: what
   * decides the layout is how much room THIS panel has, not how wide the
   * window is.
   */
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelWidth, setPanelWidth] = useState(CURVE_MIN_WIDTH);
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const measure = () => setPanelWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The canvas draws at this width; below the floor it would be unreadable and
  // above the ceiling the handles are further apart than they are useful.
  const curveWidth = Math.max(CURVE_MIN_WIDTH, Math.min(CURVE_MAX_WIDTH, panelWidth - CURVE_PADDING));
  const sideBySide = panelWidth >= TWO_COLUMN_WIDTH;

  const [state, setState] = useState<PanelState>(() => stateFromEffect(effect));
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(() => {
    const onP = () => setState(stateFromEffect(effect));
    effect.on('params', onP);
    return () => { effect.off('params', onP); };
  }, [effect]);

  /**
   * What the Auto EQ line should say, from the analysis store's own state
   * rather than from the absence of a result.
   */
  const analysisState = useTrackerAnalysisStore((s) => s.analysisState);
  const analysisError = useTrackerAnalysisStore((s) => s.error);
  const autoEqStatus = computeAutoEqStatus({
    genre: dubBus?.autoEqLastGenre ?? '',
    strength: dubBus?.autoEqStrength ?? 0.85,
    analysisState,
    error: analysisError,
    busEnabled: !!dubBus?.enabled,
  });

  // Auto-enable a band when any value (freq/gain/q/bw) is changed while it
  // is disabled, UNLESS the patch is itself toggling the enabled flag.
  const autoEnable = (enabled: boolean, patch: Partial<BandState>) =>
    !enabled && !('enabled' in patch);

  const setHP = useCallback((patch: Partial<BandState>) => {
    setState(s => {
      const next = { ...s.hp, ...(autoEnable(s.hp.enabled, patch) ? { enabled: true } : {}), ...patch };
      effect.setHP(next.enabled, next.freq, next.q);
      return { ...s, hp: next };
    });
  }, [effect]);

  const setLP = useCallback((patch: Partial<BandState>) => {
    setState(s => {
      const next = { ...s.lp, ...(autoEnable(s.lp.enabled, patch) ? { enabled: true } : {}), ...patch };
      effect.setLP(next.enabled, next.freq, next.q);
      return { ...s, lp: next };
    });
  }, [effect]);

  const setLS = useCallback((patch: Partial<BandState>) => {
    setState(s => {
      const next = { ...s.ls, ...(autoEnable(s.ls.enabled, patch) ? { enabled: true } : {}), ...patch };
      effect.setLowShelf(next.enabled, next.freq, next.gain, next.q);
      return { ...s, ls: next };
    });
  }, [effect]);

  const setHS = useCallback((patch: Partial<BandState>) => {
    setState(s => {
      const next = { ...s.hs, ...(autoEnable(s.hs.enabled, patch) ? { enabled: true } : {}), ...patch };
      effect.setHighShelf(next.enabled, next.freq, next.gain, next.q);
      return { ...s, hs: next };
    });
  }, [effect]);

  const setP = useCallback((band: 0|1|2|3, patch: Partial<BandState>) => {
    setState(s => {
      const bands = [...s.p];
      bands[band] = { ...bands[band], ...(autoEnable(s.p[band].enabled, patch) ? { enabled: true } : {}), ...patch };
      const b = bands[band];
      effect.setBand(band, b.enabled, b.freq, b.bw, b.gain);
      return { ...s, p: bands };
    });
  }, [effect]);

  const setAutoEqStrength = useCallback((v: number) => setDubBus({ autoEqStrength: v }), [setDubBus]);

  const setGain = useCallback((v: number) => {
    setState(s => { effect.setMasterGain(v); return { ...s, masterGain: v }; });
  }, [effect]);

  const handleBandChange = useCallback((bandId: BandId, patch: { freq?: number; gain?: number; q?: number; bw?: number; enabled?: boolean }) => {
    switch (bandId) {
      case 'hp': setHP(patch); break;
      case 'lp': setLP(patch); break;
      case 'ls': setLS(patch); break;
      case 'hs': setHS(patch); break;
      case 'p0': setP(0, patch); break;
      case 'p1': setP(1, patch); break;
      case 'p2': setP(2, patch); break;
      case 'p3': setP(3, patch); break;
    }
  }, [setHP, setLP, setLS, setHS, setP]);

  const toggle = (on: boolean, onClick: () => void) => (
    <Button
      type="button"
      variant="compact"
      onClick={onClick}
      className={on ? 'border-accent-highlight bg-accent-highlight/20 text-accent-highlight w-full' : 'w-full'}
    >
      {on ? 'ON' : 'OFF'}
    </Button>
  );

  const col = (label: string, content: React.ReactNode) => (
    <div key={label} className="flex flex-col items-stretch gap-1 px-2 py-1 border-r border-dark-border last:border-0 min-w-[88px]">
      <span className="text-[9px] font-mono text-text-secondary font-bold text-center">{label}</span>
      {content}
    </div>
  );

  const applyGenrePreset = useCallback((genre: string) => {
    if (genre === '') return;
    // Shared EQ presets (the bank every master EQ card uses) carry an 'eq:' prefix.
    if (genre.startsWith('eq:')) {
      const p = eqPresetFil4(genre.slice(3));
      if (!p) return;
      effect.setHP(p.hp.enabled, p.hp.freq, p.hp.q);
      effect.setLP(p.lp.enabled, p.lp.freq, p.lp.q);
      effect.setLowShelf(p.ls.enabled, p.ls.freq, p.ls.gain, p.ls.q);
      effect.setHighShelf(p.hs.enabled, p.hs.freq, p.hs.gain, p.hs.q);
      p.p.forEach((b, i) => effect.setBand(i as 0|1|2|3, b.enabled, b.freq, b.bw, b.gain));
      effect.setMasterGain(p.masterGain);
      return;
    }
    const curve = computeGenreBaseline(genre, GENRE_PRESET_ENERGY, GENRE_PRESET_DANCEABILITY);
    effect.setHP(curve.hp.enabled, curve.hp.freq, curve.hp.q);
    effect.setLowShelf(curve.ls.enabled, curve.ls.freq, curve.ls.gain ?? 0, curve.ls.q ?? 0.8);
    effect.setHighShelf(curve.hs.enabled, curve.hs.freq, curve.hs.gain ?? 0, curve.hs.q ?? 0.8);
    [curve.p0, curve.p1, curve.p2, curve.p3].forEach((band, i) => {
      effect.setBand(i as 0|1|2|3, band.enabled, band.freq, band.bw ?? 1.2, band.gain ?? 0);
    });
    effect.setMasterGain(1.0);
  }, [effect]);

  /** The genre curve the bands sit on right now, or '' (see genrePresetMatch.ts). */
  const activeGenre = useMemo(() => {
    const params = effect.getParams();
    const eq = eqPresetOfFil4(params);
    return eq ? `eq:${eq}` : genreOfParams(params) ?? '';
  }, [effect, state]);

  const resetFlat = useCallback(() => {
    effect.setHP(false, 25, 0.7);
    effect.setLP(false, 20000, 0.7);
    effect.setLowShelf(false, 80, 0, 0.8);
    effect.setHighShelf(false, 10000, 0, 0.8);
    ([0,1,2,3] as const).forEach(i => effect.setBand(i, false, [200,500,2000,8000][i], 1.0, 0));
    effect.setMasterGain(1.0);
  }, [effect]);

  return (
    <div ref={panelRef} className="flex flex-col gap-2 p-2 bg-dark-bgSecondary rounded-lg select-none">

      {/* Preset row */}
      <div className="flex items-center gap-2">
        <span className="text-[9px] font-mono text-text-muted shrink-0">Preset</span>
        {/* Shows the genre whose curve the bands still equal - derived from
            the parameters, so a dragged band or Flat deselects by itself. It
            was a one-shot picker that reset to its placeholder and never
            showed the active curve, and it ran full width (owner, 2026-10-04). */}
        <CustomSelect
          value={activeGenre}
          onChange={applyGenrePreset}
          options={[
            ...EQ_PRESETS.filter(p => p.id !== 'flat').map(p => ({ value: `eq:${p.id}`, label: p.label })),
            ...GENRE_PRESET_NAMES.map(g => ({ value: g, label: g })),
          ]}
          placeholder="Select preset…"
          className="text-[10px] font-mono"
          title="Apply an EQ preset or genre curve; the active one is shown while the bands still match it"
        />
        <Button variant="default" size="sm"
          type="button"
          onClick={resetFlat}
          className="text-[9px] font-mono text-text-muted hover:text-accent-error transition-colors px-1.5 py-0.5 rounded border border-dark-borderLight hover:border-accent-error shrink-0"
          title="Reset all bands to flat (0 dB)"
        >
          Flat
        </Button>
      </div>

      {/* Curve */}
      <Fil4EqCurve effect={effect} copies={copies} width={curveWidth} height={120} onBandChange={handleBandChange} />

      {/* The two slider rows, side by side when there is room for both.
          Stacked they took two rows of height to carry one control each. */}
      <div className={sideBySide ? 'grid grid-cols-2 gap-x-4 items-center' : 'contents'}>

      {/* Master gain strip */}
      <div className="flex items-center gap-2 px-1">
        <span className="text-[9px] font-mono text-text-muted w-8 shrink-0">Gain</span>
        <Knob
          value={state.masterGain} min={0} max={2} step={0.01}
          onChange={setGain}
          size="xs" tone="primary" hideValue
          title="Master gain"
        />
        <span className="text-[9px] font-mono text-text-secondary w-12 text-right tabular-nums shrink-0">
          {(20 * Math.log10(Math.max(state.masterGain, 0.001))).toFixed(1)} dB
        </span>
      </div>

      {/* Auto EQ bar */}
      {dubBus && (
        <div className={`flex items-center gap-2 px-1 py-0.5 text-[10px] font-mono${sideBySide ? '' : ' border-t border-dark-border'}`}>
          <span className="text-accent-highlight shrink-0">⚡</span>
          <span className="text-text-secondary font-bold shrink-0">Auto EQ</span>
          {/* Say what is actually happening. This read `analyzing…` whenever
              `autoEqLastGenre` was empty, which is its value until the ONNX
              capture-and-classify pipeline has been run BY HAND — loading a
              song does not start it. So the label sat on "analyzing…" forever
              in a session where nothing was analysing at all, and it looked
              hung. Reported 2026-09-21.

              The improv EQ does not depend on this any more (it reads live
              audio since 2026-09-19), so an un-analysed song is a normal
              state, not a failure — it just means no genre baseline. */}
          <span className="text-text-muted shrink-0" title={autoEqStatus.title}>
            {autoEqStatus.text}
          </span>
          <Knob
            value={dubBus.autoEqStrength ?? 0.85} min={0} max={1} step={0.01}
            onChange={setAutoEqStrength}
            size="xs" tone="highlight" hideValue
            title={`Auto EQ strength: ${Math.round((dubBus.autoEqStrength ?? 0.85) * 100)}%`}
          />
          <span className="text-text-secondary tabular-nums shrink-0">
            {Math.round((dubBus.autoEqStrength ?? 0.85) * 100)}%
          </span>
        </div>
      )}
      </div>

      {/* Band columns — freq shown as read-only label (drag on curve to change), gain via vertical fader */}
      <div className="flex items-start border border-dark-border rounded overflow-x-auto">

        {/* HP — no gain fader, just freq label + Q slider + toggle */}
        {col('HP', <>
          <span className="text-[8px] font-mono text-text-muted text-center block">{fmtHz(state.hp.freq)}</span>
          <EqKnob label="Q" value={state.hp.q} min={0.1} max={4} step={0.01}
            onChange={v => setHP({ q: v })} fmt={fmtQ} />
          {toggle(state.hp.enabled, () => setHP({ enabled: !state.hp.enabled }))}
        </>)}

        {/* Lo Shelf — vertical gain fader */}
        {col('Lo Shelf', <>
          <span className="text-[8px] font-mono text-text-muted text-center block">{fmtHz(state.ls.freq)}</span>
          <div className="flex flex-col items-center gap-1">
            <Fader
              value={state.ls.gain}
              min={-24} max={24}
              onChange={v => setLS({ gain: Math.round(v * 2) / 2 })}
              size="md"
              color="accent-primary"
              formatValue={fmtDb}
              title={`Low Shelf gain — ${fmtDb(state.ls.gain)}`}
            />
          </div>
          {toggle(state.ls.enabled, () => setLS({ enabled: !state.ls.enabled }))}
          <EqKnob label="Q" value={state.ls.q} min={0.1} max={2} step={0.01}
            onChange={v => setLS({ q: v })} fmt={fmtQ} />
        </>)}

        {([0,1,2,3] as const).map(i => col(`P${i+1}`, <>
          <span className="text-[8px] font-mono text-text-muted text-center block">{fmtHz(state.p[i].freq)}</span>
          <div className="flex flex-col items-center gap-1">
            <Fader
              value={state.p[i].gain}
              min={-24} max={24}
              onChange={v => setP(i, { gain: Math.round(v * 2) / 2 })}
              size="md"
              color="accent-primary"
              formatValue={fmtDb}
              title={`Peak ${i + 1} gain — ${fmtDb(state.p[i].gain)}`}
            />
          </div>
          {toggle(state.p[i].enabled, () => setP(i, { enabled: !state.p[i].enabled }))}
          <EqKnob label="BW" value={state.p[i].bw} min={0.05} max={4} step={0.05}
            onChange={v => setP(i, { bw: v })} fmt={fmtBw} />
        </>))}

        {/* Hi Shelf — vertical gain fader */}
        {col('Hi Shelf', <>
          <span className="text-[8px] font-mono text-text-muted text-center block">{fmtHz(state.hs.freq)}</span>
          <div className="flex flex-col items-center gap-1">
            <Fader
              value={state.hs.gain}
              min={-24} max={24}
              onChange={v => setHS({ gain: Math.round(v * 2) / 2 })}
              size="md"
              color="accent-primary"
              formatValue={fmtDb}
              title={`High Shelf gain — ${fmtDb(state.hs.gain)}`}
            />
          </div>
          {toggle(state.hs.enabled, () => setHS({ enabled: !state.hs.enabled }))}
          <EqKnob label="Q" value={state.hs.q} min={0.1} max={2} step={0.01}
            onChange={v => setHS({ q: v })} fmt={fmtQ} />
        </>)}

        {/* LP — no gain fader, just freq label + Q slider + toggle */}
        {col('LP', <>
          <span className="text-[8px] font-mono text-text-muted text-center block">{fmtHz(state.lp.freq)}</span>
          <EqKnob label="Q" value={state.lp.q} min={0.1} max={4} step={0.01}
            onChange={v => setLP({ q: v })} fmt={fmtQ} />
          {toggle(state.lp.enabled, () => setLP({ enabled: !state.lp.enabled }))}
        </>)}

      </div>
    </div>
  );
};
