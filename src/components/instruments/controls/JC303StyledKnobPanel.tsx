import { Toggle } from '@components/controls/Toggle';
import { SilverStickers } from '@components/mobile-mock/SilverStickers';
import React, { useRef, useLayoutEffect, useState, useEffect, useCallback, memo } from 'react';
import { Lightbulb } from 'lucide-react';
import type { TB303Config } from '@typedefs/instrument';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import { TB303_PRESETS, matchTB303Preset } from '@constants/tb303Presets';
import { Knob } from '@components/controls/Knob';
import { KnobFaceContext, useKnobFace } from '@components/controls/knobFace';
import { tb303KnobTone } from './TB303ClassicKnobs';
// Toggle import removed — no longer used in reference-matching layout
import { getToneEngine } from '@engine/ToneEngine';
import { wideCutoffHz, wideEnvModPercent } from '@engine/db303/wideRange';
import { useMIDIStore } from '@stores';
import { clsx } from 'clsx';
import { CustomSelect } from '@components/common/CustomSelect';
import { useVisualizationAnimation } from '@/hooks/useVisualizationAnimation';
import { CURRENT_VERSION } from '@generated/changelog';
import { clearPlot, plotDisplay, plotInk, plotInkAlpha } from '@components/visualization/plotDisplay';
import { byName } from '@lib/presets/presetGroups';
import { useThemeStore } from '@stores/useThemeStore';
import { SILVER_THEME_ID } from '@components/mobile-mock/mobileMockFlag';

/** The tab words as printed on the Silver 303 panel (owner 2026-12-23: mixed case in the Silver themes only). */
const SILVER_TAB_PRINT: Partial<Record<string, string>> = { osc: 'Osc', mojo: 'Mojo', devilfish: 'Devilfish' };

interface JC303StyledKnobPanelProps {
  config: TB303Config;
  onChange: (updates: Partial<TB303Config>) => void;
  onPresetLoad?: (preset: Record<string, unknown>) => void;
  isBuzz3o3?: boolean;
  instrumentId?: number;
  /** Optional action buttons rendered in the top-right corner of the panel */
  headerActions?: React.ReactNode;
  /** When set, only controls whose paramKey is listed stay enabled; every other control renders disabled (never removed). Used by hosts with fewer fields than DB303, e.g. the ProTrekkr 303 units. */
  enabledParams?: ReadonlySet<string>;
  /** Renames control paramKeys (MIDI routing + live knob updates) for hosts that route elsewhere, e.g. cutoff -> sid303.cutoff. */
  paramKeys?: Readonly<Record<string, string>>;
  /** Render Waveform as a Saw/Pulse switch instead of the blend knob, for hosts with only two waveforms (the SID 303). */
  waveformSwitch?: boolean;
  /** Resonance double-click value; DB303 0. Hosts whose resonance knob is centered (SID 303 voice: 0.5 = the song as written) pass 0.5. */
  resonanceDefault?: number;
  /** Panel title for hosts that are not DB303 (e.g. "SID 303 (DevilSID)"); hides the DB-303/JC-303 engine pick, which does not apply there. */
  title?: string;
  /** The host's own preset list, shown in the PRESET menu instead of the DB303 presets. */
  presetMenu?: { value: string; options: React.ComponentProps<typeof CustomSelect>['options']; onSelect: (value: string) => void };
}

// Calibration constants from db303 source truth
const CUTOFF_MIN = 314;
const CUTOFF_MAX = 2394;
const DECAY_MIN = 200;
const DECAY_MAX = 2000;
const SLIDE_MIN = 2;
const SLIDE_MAX = 360;
const LFO_RATE_MIN = 0.05;
const LFO_RATE_MAX = 20;

// 303 Quick Tips - actionable acid sound design wisdom
const TB303_QUICK_TIPS = [
  "ACID SCREAM: Cutoff LOW (20-30%) + Resonance HIGH (90%+) + Env Mod HIGH (90%+) = maximum squelch",
  "The filter envelope is the soul of acid. Env Mod controls HOW FAR the filter sweeps, Decay controls HOW LONG",
  "For fat basslines, keep Resonance below 40% and Cutoff around 50%. Resonance scoops out the bass!",
  "Accent doesn't just add volume — it pushes the filter HARDER. Accent + high Env Mod = face-melting sweep",
  "Classic 303 trick: Set Cutoff to 0%, Env Mod to 100%, Resonance to 80%. Every note becomes a filter sweep from zero",
  "Slides are everything in acid. Enable Devil Fish mods and crank the Slide time for long, gliding portamento",
  "SAW wave = buzzy, aggressive acid. SQR wave = hollow, woody, more vintage. Mix with Sub Osc for both",
  "PWM on square wave adds movement and thickness. Automate it with the LFO for evolving textures",
  "Sub Oscillator adds weight without muddying the filter. Set SubG to 30-50% for solid low-end foundation",
  "Devil Fish 'Drive' pushes the filter into saturation. Even small amounts (10-20%) add analog warmth",
  "The Korg Ladder filter (in Mods) has a completely different character — darker, more aggressive self-oscillation",
  "For dub techno bass: Cutoff 40%, Reso 30%, Env Mod 50%, Decay 70%. Warm and deep, not screaming",
  "Quick reset: Double-click any knob to snap it back to its default value",
  "Try the Phaser effect at low mix (10-20%) for subtle stereo movement on your acid lines",
  "Delay + high feedback + short time = metallic resonance. Great for industrial acid textures",
  "LFO → Filter at slow rate creates classic auto-wah. Speed it up for ring-mod-like timbres",
  "Accent works best on every 2nd or 4th note. Too many accents = no accents. Let them breathe",
  "Diode character (in Mods) adds asymmetric distortion — the secret sauce of real 303 clones",
  "LP/BP mix blends lowpass and bandpass. Bandpass at high resonance creates nasal, vocal-like tones",
  "For TB-303 authenticity: SAW wave, Cutoff 25%, Reso 60%, Env Mod 75%, Decay 40%. Pure Roland acid",
];

/** Combined scope: filter response curve (always) + live waveform (when playing).
 *  Single canvas avoids z-index / layering issues between two transparent canvases. */
const DB303Scope: React.FC<{ config: TB303Config; instrumentId: number }> = memo(({ config, instrumentId }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const [logicalWidth, setLogicalWidth] = useState(200);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });
  const HEIGHT = 80;

  // Track container width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0) setLogicalWidth(Math.floor(r.width));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Setup canvas DPI
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = logicalWidth * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctxRef.current = ctx;
  }, [logicalWidth]);

  // Animation frame — draws filter curve + waveform overlay
  const onFrame = useCallback((): boolean => {
    const ctx = ctxRef.current;
    if (!ctx) return false;
    const w = logicalWidth;
    const h = HEIGHT;
    const cfg = configRef.current;

    // Dark background; under a 303 look the display window of the frame shows through
    clearPlot(ctx, w, h, '#0d0d0d');
    const lcd = plotDisplay() !== null;

    // --- Check for live audio first ---
    const engine = getToneEngine();
    const analyser = engine.getInstrumentAnalyser(instrumentId);
    let hasAudio = false;

    if (analyser) {
      const waveform = analyser.getWaveform();
      const hasActivity = analyser.hasActivity();
      if (hasActivity) {
        hasAudio = true;
        // Live waveform — draw instead of filter curve
        ctx.strokeStyle = plotInk('#ffcc00');
        ctx.lineWidth = 1.5;
        ctx.shadowColor = '#ffcc00';
        ctx.shadowBlur = lcd ? 0 : 4; // print on a display does not glow
        ctx.beginPath();
        const sliceW = w / waveform.length;
        for (let i = 0; i < waveform.length; i++) {
          const y = ((waveform[i] + 1) / 2) * h;
          if (i === 0) ctx.moveTo(i * sliceW, y); else ctx.lineTo(i * sliceW, y);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    }

    // --- Filter response curve (only when not playing) ---
    if (!hasAudio) {
      const cutoff = cfg.filter?.cutoff ?? 0.5;
      const resonance = cfg.filter?.resonance ?? 0;
      const envMod = cfg.filterEnvelope?.envMod ?? 0.5;
      const Q = 0.5 + resonance * 24.5;
      const zeroDbY = h * 0.45;
      const dbScale = h * 0.02;

      const mag = (f: number, fc: number, q: number): number => {
        if (fc <= 0.001) return f < 0.001 ? 1 : 0.0001;
        const ratio = f / fc;
        const r2 = ratio * ratio;
        return 1 / Math.max(Math.sqrt((1 - r2) * (1 - r2) + r2 / (q * q)), 0.0001);
      };

      const drawFilterCurve = (fc: number, q: number, style: string, lw: number, dash?: number[]) => {
        ctx.beginPath();
        ctx.strokeStyle = style;
        ctx.lineWidth = lw;
        if (dash) ctx.setLineDash(dash);
        else ctx.setLineDash([]);
        for (let i = 0; i < w; i++) {
          const f = i / w;
          const db = 20 * Math.log10(Math.max(mag(f, fc, q), 0.0001));
          const y = Math.max(2, Math.min(h - 2, zeroDbY - db * dbScale));
          if (i === 0) ctx.moveTo(i, y); else ctx.lineTo(i, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };

      // EnvMod sweep ghost
      if (envMod > 0.02) {
        const sweepFc = Math.min(1, cutoff + envMod * (1 - cutoff));
        drawFilterCurve(sweepFc, Q, lcd ? plotInkAlpha('', 0.6, 1) : 'rgba(255, 204, 0, 0.12)', 1, [4, 4]);
      }
      // Main filter curve
      drawFilterCurve(cutoff, Q, lcd ? plotInk('') : 'rgba(255, 204, 0, 0.4)', 1.5);
      // Glow pass
      if (!lcd) {
        ctx.shadowColor = '#ffcc00';
        ctx.shadowBlur = 3;
        drawFilterCurve(cutoff, Q, 'rgba(255, 204, 0, 0.15)', 1);
        ctx.shadowBlur = 0;
      }

      // Label
      ctx.fillStyle = lcd ? plotInkAlpha('', 0.6) : 'rgba(255, 204, 0, 0.25)';
      ctx.font = '7px monospace';
      ctx.fillText('FILTER', 4, h - 4);
    }

    return hasAudio;
  }, [instrumentId, logicalWidth]);

  // The live waveform follows the signal, so the loop sleeps while the app is
  // silent (useFrameGate); the static filter curve then redraws once per edit.
  const { invalidate } = useVisualizationAnimation({ onFrame, fps: 30 });
  useEffect(() => { invalidate(); }, [config, invalidate]);

  return (
    <div ref={containerRef} className="w-full" style={{ height: `${HEIGHT}px` }}>
      <canvas
        ref={canvasRef}
        className="rounded"
        style={{ width: '100%', height: `${HEIGHT}px`, display: 'block' }}
      />
    </div>
  );
});
DB303Scope.displayName = 'DB303Scope';

/** Diagnostics overlay — shows WASM readback values when window.DB303_TRACE = true */
const DB303DiagnosticsOverlay: React.FC<{ instrumentId: number }> = ({ instrumentId }) => {
  const [diag, setDiag] = useState<Record<string, number> | null>(null);
  const [traceEnabled, setTraceEnabled] = useState(false);

  useEffect(() => {
    const check = () => {
      setTraceEnabled(typeof window !== 'undefined' && !!(window as unknown as Record<string, unknown>).DB303_TRACE);
    };
    check();
    const interval = setInterval(check, 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!traceEnabled) { setDiag(null); return; }
    let cancelled = false;
    const poll = async () => {
      try {
        const { getToneEngine } = await import('@engine/ToneEngine');
        const engine = getToneEngine();
        const instrumentsMap = (engine as unknown as Record<string, Map<number, Record<string, (...args: unknown[]) => unknown>> | undefined>).instruments;
        const synthInstance = instrumentsMap?.get(instrumentId);
        if (synthInstance?.getDiagnostics) {
          const d = await synthInstance.getDiagnostics() as Record<string, number> | null;
          if (!cancelled && d && Object.keys(d).length > 0) setDiag(d);
        }
      } catch { /* ignore */ }
    };
    poll();
    const interval = setInterval(poll, 500);
    return () => { cancelled = true; clearInterval(interval); };
  }, [instrumentId, traceEnabled]);

  if (!traceEnabled || !diag) return null;

  return (
    <div className="absolute inset-0 flex items-end pointer-events-none" style={{ fontSize: '8px', fontFamily: 'monospace' }}>
      <div className="bg-dark-bg/70 text-accent-success px-2 py-0.5 rounded-t flex gap-3 flex-wrap">
        {diag.cutoff !== undefined && <span>CUT:{(diag.cutoff as number).toFixed(3)}</span>}
        {diag.resonance !== undefined && <span>RES:{(diag.resonance as number).toFixed(3)}</span>}
        {diag.envMod !== undefined && <span>ENV:{(diag.envMod as number).toFixed(3)}</span>}
        {diag.volume !== undefined && <span>VOL:{(diag.volume as number).toFixed(3)}</span>}
        {diag.peakAmplitude !== undefined && <span>PEAK:{(diag.peakAmplitude as number).toFixed(4)}</span>}
        {diag.currentNote !== undefined && <span>NOTE:{diag.currentNote}</span>}
      </div>
    </div>
  );
};

type TB303Tab = 'osc' | 'mojo' | 'lfo' | 'devilfish' | 'fx';

// Panel size follows its content: the classic row ends at x 735 (Level knob 670 + 65), mirrored by
// the 40 px left margin. Every tab row is laid out to fit inside it (px-6 padding).
const PANEL_WIDTH = 775;
const TAB_CONTENT_TOP = 324;
// Two rows of md knobs plus padding; the tips bar sits below this band, never over it.
const TAB_CONTENT_HEIGHT = 212;
const TIPS_BAR_HEIGHT = 28;
export const JC303_PANEL_HEIGHT = TAB_CONTENT_TOP + TAB_CONTENT_HEIGHT + TIPS_BAR_HEIGHT;
// Tailwind shadow classes stay on the element; format looks drop them (--ft-soft-shadow, treatment-tokens.css).
const SOFT_SHADOW = 'var(--ft-soft-shadow, var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow, 0 0 #0000), var(--tw-shadow))';

export const JC303StyledKnobPanel: React.FC<JC303StyledKnobPanelProps> = memo(({
  config: rawConfig,
  onChange,
  onPresetLoad,
  isBuzz3o3 = false,
  instrumentId,
  headerActions,
  enabledParams,
  paramKeys,
  resonanceDefault = 0,
  waveformSwitch,
  title,
  presetMenu,
}) => {
  const off = (key?: string) => !!enabledParams && (!key || !enabledParams.has(key));
  const pk = (key: string) => paramKeys?.[key] ?? key;
  // A look may draw the knobs (see controls/knobFace.ts); null in every normal theme.
  const knobFace = useKnobFace();
  // Defensive defaults — guard against partially-loaded configs from persistence
  const config: TB303Config = {
    ...DEFAULT_TB303,
    ...rawConfig,
    oscillator: { ...DEFAULT_TB303.oscillator, ...rawConfig.oscillator },
    filter: { ...DEFAULT_TB303.filter, ...rawConfig.filter },
    filterEnvelope: { ...DEFAULT_TB303.filterEnvelope, ...rawConfig.filterEnvelope },
    accent: { ...DEFAULT_TB303.accent, ...rawConfig.accent },
    slide: { ...DEFAULT_TB303.slide, ...rawConfig.slide },
  };

  const [activeTab, setActiveTabRaw] = useState<TB303Tab>('osc');
  // The preset list shows the preset last loaded on this instrument, else the one the config still matches.
  const [loadedPreset, setLoadedPreset] = useState<{ id?: number; name: string }>();
  const shownPreset = (loadedPreset && loadedPreset.id === instrumentId ? loadedPreset.name : matchTB303Preset(rawConfig)) ?? '';

  // Clamp tab if isBuzz3o3 hides LFO/FX
  const effectiveTab = (isBuzz3o3 && (activeTab === 'lfo' || activeTab === 'fx')) ? 'osc' : activeTab;
  const setActiveTab = (tab: TB303Tab) => {
    // Prevent setting hidden tabs in Buzz3o3 mode
    if (isBuzz3o3 && (tab === 'lfo' || tab === 'fx')) return;
    setActiveTabRaw(tab);
  };

  // Use ref for config to prevent stale closures in throttled callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  // Sync MIDI knob page when UI tab changes
  // Pages match KNOB_303_PAGES order: 0=Main, 1=MOJO, 2=DevilFish, 3=Korg, 4=LFO, 5=FX, 6=Oscillator
  const setKnobPage = useMIDIStore(s => s.setKnobPage);
  useEffect(() => {
    const tabToPage: Record<TB303Tab, number> = { osc: 6, mojo: 1, devilfish: 2, lfo: 4, fx: 5 };
    const page = tabToPage[effectiveTab];
    if (page !== undefined) setKnobPage(page);
  }, [effectiveTab, setKnobPage]);

  // Cycling quick tips
  const [tipIndex, setTipIndex] = useState(() => Math.floor(Math.random() * TB303_QUICK_TIPS.length));
  const [tipFading, setTipFading] = useState(false);
  const cycleTip = useCallback((direction: 1 | -1) => {
    setTipFading(true);
    setTimeout(() => {
      setTipIndex(i => (i + direction + TB303_QUICK_TIPS.length) % TB303_QUICK_TIPS.length);
      setTipFading(false);
    }, 200);
  }, []);
  useEffect(() => {
    const interval = setInterval(() => cycleTip(1), 12000);
    return () => clearInterval(interval);
  }, [cycleTip]);

  // Update helpers - all receiving 0-1 from knobs
  const updateFilter = (key: string, value: number) => {
    onChange({ filter: { ...configRef.current.filter, [key]: value } });
  };

  const updateFilterEnvelope = (key: string, value: number) => {
    const updates: Partial<TB303Config> = {
      filterEnvelope: { ...configRef.current.filterEnvelope, [key]: value }
    };
    
    // CRITICAL: When changing decay, also update devilFish.normalDecay
    // The WASM uses normalDecay (not filterEnvelope.decay) for the actual filter envelope
    if (key === 'decay') {
      updates.devilFish = {
        ...DEFAULT_TB303.devilFish,
        ...(configRef.current.devilFish || {}),
        normalDecay: value
      } as TB303Config['devilFish'];
    }
    
    onChange(updates);
  };

  const updateAccent = (key: string, value: number) => {
    onChange({ accent: { ...configRef.current.accent, [key]: value } });
  };

  const updateDevilFish = (key: string, value: number | boolean | string) => {
    const currentDF = configRef.current.devilFish || {
      enabled: true, normalDecay: 0.5, accentDecay: 0.5, vegDecay: 0.5, vegSustain: 0,
      softAttack: 0, filterTracking: 0, filterFmDepth: 0, sweepSpeed: 'normal' as const,
      accentSweepEnabled: true, highResonance: false, muffler: 'off' as const,
    };
    onChange({ devilFish: { ...currentDF, [key]: value } as TB303Config['devilFish'] });
  };

  const updateOscillatorParam = (key: string, value: number | string) => {
    onChange({ oscillator: { ...configRef.current.oscillator, [key]: value } });
  };

  const updateSlide = (time: number) => {
    onChange({ slide: { ...configRef.current.slide, time } });
  };

  const updateTuning = (tuning: number) => {
    onChange({ tuning });
  };

  const updateLfo = (updates: Record<string, number | boolean>) => {
    const currentLfo = configRef.current.lfo || {
      waveform: 0, rate: 0, contour: 0, pitchDepth: 0, pwmDepth: 0, filterDepth: 0, stiffDepth: 0
    };
    onChange({ lfo: { ...currentLfo, ...updates } as TB303Config['lfo'] });
  };

  const updateChorus = (updates: Record<string, number | boolean>) => {
    const currentChorus = configRef.current.chorus || { enabled: false, mode: 1, mix: 0.3 };
    onChange({ chorus: { ...currentChorus, ...updates } as TB303Config['chorus'] });
  };

  const updateDelay = (key: string, value: number | boolean) => {
    const currentDelay = configRef.current.delay || { enabled: false, time: 3, feedback: 0, tone: 0.5, mix: 0, stereo: 0.75 };
    // Auto-enable delay when any param is adjusted (reference has no enable toggle)
    onChange({ delay: { ...currentDelay, enabled: true, [key]: value } as TB303Config['delay'] });
  };

  const updatePhaser = (key: string, value: number | boolean) => {
    const currentPhaser = configRef.current.phaser || { enabled: false, rate: 0.5, depth: 0.7, feedback: 0, mix: 0 };
    onChange({ phaser: { ...currentPhaser, [key]: value } as TB303Config['phaser'] });
  };

  const updateOverdrive = (key: string, value: number) => {
    const currentOD = configRef.current.overdrive || { amount: 0 };
    onChange({ overdrive: { ...currentOD, [key]: value } as TB303Config['overdrive'] });
  };

  // Absolute positioning helpers for Row 1
  const style = (x: number, y: number, width: number, height: number) => ({
    left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`,
    position: 'absolute' as const,
  });

  const labelStyle = (x: number, y: number, width: number) => ({
    left: `${x}px`, top: `${y}px`, width: `${width}px`,
    position: 'absolute' as const, textAlign: 'center' as const,
    fontSize: '10px', fontWeight: 'bold', color: 'var(--color-text-muted)',
    textTransform: 'uppercase' as const, letterSpacing: '0.08em',
  });

  // Tab definitions
  const tabDefs: { id: TB303Tab; label: string; color: string; bgClass: string; textClass: string; ledOn?: boolean }[] = [
    { id: 'osc', label: 'OSC', color: '#06b6d4', bgClass: 'bg-accent-highlight', textClass: 'text-accent-highlight' },
    { id: 'mojo', label: 'MOJO', color: '#ff9900', bgClass: 'bg-accent-warning', textClass: 'text-accent-warning' },
    ...(!isBuzz3o3 ? [
      { id: 'lfo' as TB303Tab, label: 'LFO', color: '#a855f7', bgClass: 'bg-accent-secondary', textClass: 'text-accent-secondary', ledOn: config.lfo?.enabled || false },
    ] : []),
    { id: 'devilfish', label: 'DEVILFISH', color: '#ff3333', bgClass: 'bg-accent-error', textClass: 'text-accent-error' },
    ...(!isBuzz3o3 ? [
      { id: 'fx' as TB303Tab, label: 'FX', color: '#22c55e', bgClass: 'bg-accent-success', textClass: 'text-accent-success', ledOn: !!(config.chorus?.mode || config.delay?.mix) },
    ] : []),
  ];

  const silverPrint = useThemeStore((s) => s.currentThemeId.startsWith(SILVER_THEME_ID));
  const totalHeight = JC303_PANEL_HEIGHT;

  const shadowClasses: Record<string, string> = {
    osc: 'shadow-accent-highlight/30',
    mojo: 'shadow-accent-warning/30',
    devilfish: 'shadow-accent-error/30',
    lfo: 'shadow-accent-secondary/30',
    fx: 'shadow-accent-success/30'
  };

  return (
    <KnobFaceContext.Provider value={knobFace}>
    <div
      className="w-full overflow-x-auto overflow-y-hidden py-2 select-none"
      style={{ minHeight: `${totalHeight + 16}px` }}
    >
      <div
        className="db303-editor relative mx-auto bg-[#1a1a1a] rounded-xl shadow-lg border-b-4 border-r-2 border-dark-border/40 overflow-hidden"
        style={{
          width: `${PANEL_WIDTH}px`, height: `${totalHeight}px`, boxShadow: SOFT_SHADOW,
          background: 'linear-gradient(180deg, #252525 0%, #1a1a1a 100%)',
        }}
      >
        {/* --- PANEL DECORATIONS --- */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-0 left-0 right-0 h-1 bg-dark-bg/20"></div>
          <div className="absolute top-[110px] left-4 right-4 h-[2px] bg-dark-bg/40 shadow-[0_1px_0_rgba(255,255,255,0.02)]"></div>
          <div style={labelStyle(40, 115, 600)} className="text-accent-primary opacity-80">Classic</div>
          <div className="absolute left-4 right-4 h-[2px] bg-dark-bg/40 shadow-[0_1px_0_rgba(255,255,255,0.02)]" style={{ top: '285px' }}></div>
        </div>

        {/* --- ROW 1: CLASSIC Controls (Always Visible) --- */}
        <div style={style(40, 145, 65, 80)}><Knob disabled={off('tuning')} paramKey={pk('tuning')} value={config.tuning ?? 0.5} min={0} max={1} defaultValue={0.5} bipolar onChange={updateTuning} label="Tone" size="md" tone={tb303KnobTone('tuning')} formatValue={v => (v - 0.5 > 0 ? '+' : '') + Math.round((v - 0.5) * 100) + 'c'} /></div>
        <div style={style(145, 145, 65, 100)}>
          <Knob disabled={off('cutoff')} paramKey={pk('cutoff')} value={config.filter.cutoff} min={0} max={1} defaultValue={0.5} onChange={(v) => updateFilter('cutoff', v)} label="Cutoff" size="md" tone={tb303KnobTone('cutoff')} formatValue={v => Math.round(config.devilFish?.extendedCutoff ? wideCutoffHz(v) : CUTOFF_MIN * Math.pow(CUTOFF_MAX / CUTOFF_MIN, v)) + ' Hz'} />
          <label className="flex items-center gap-1 justify-center mt-1 cursor-pointer">
            <Toggle disabled={off()} label="Wide Cutoff" value={config.devilFish?.extendedCutoff || false} onChange={(v) => updateDevilFish('extendedCutoff', v)} size="sm" hideLabel />
            <span className="text-[8px] text-text-secondary uppercase">Wide</span>
          </label>
        </div>
        <div style={style(250, 145, 65, 80)}><Knob disabled={off('resonance')} paramKey={pk('resonance')} value={config.filter.resonance} min={0} max={1} defaultValue={resonanceDefault} onChange={(v) => updateFilter('resonance', v)} label="Reso" size="md" tone={tb303KnobTone('resonance')} formatValue={v => Math.round(v * 100) + '%'} /></div>
        <div style={style(355, 145, 65, 100)}>
          <Knob disabled={off('envMod')} paramKey={pk('envMod')} value={config.filterEnvelope.envMod} min={0} max={1} defaultValue={0.5} onChange={(v) => updateFilterEnvelope('envMod', v)} label="EnvMod" size="md" tone={tb303KnobTone('envMod')} formatValue={v => Math.round(config.devilFish?.extendedEnvMod ? wideEnvModPercent(v) : v * 100) + '%'} />
          <label className="flex items-center gap-1 justify-center mt-1 cursor-pointer">
            <Toggle disabled={off()} label="Wide Envelope Modulation" value={config.devilFish?.extendedEnvMod || false} onChange={(v) => updateDevilFish('extendedEnvMod', v)} size="sm" hideLabel />
            <span className="text-[8px] text-text-secondary uppercase">Wide</span>
          </label>
        </div>
        <div style={style(460, 145, 65, 80)}><Knob disabled={off('decay')} paramKey={pk('decay')} value={config.filterEnvelope.decay} min={0} max={1} defaultValue={0.5} onChange={(v) => updateFilterEnvelope('decay', v)} label="Decay" size="md" tone={tb303KnobTone('decay')} formatValue={v => Math.round(DECAY_MIN * Math.pow(DECAY_MAX / DECAY_MIN, v)) + ' ms'} /></div>
        <div style={style(565, 145, 65, 80)}><Knob disabled={off('accent')} paramKey={pk('accent')} value={config.accent.amount} min={0} max={1} defaultValue={0.5} onChange={(v) => updateAccent('amount', v)} label="Accent" size="md" tone={tb303KnobTone('accent')} formatValue={v => Math.round(v * 100) + '%'} /></div>
        <div style={style(670, 145, 65, 80)}><Knob disabled={off('volume')} paramKey={pk('volume')} value={config.volume ?? 0.75} min={0} max={1} defaultValue={0.75} onChange={(v) => onChange({ volume: v })} label="Level" size="md" color="#00ffff" formatValue={v => Math.round(v * 100) + '%'} /></div>

        {/* --- TAB BAR --- */}
        <div role="tablist" style={{ position: 'absolute', left: 20, right: 20, top: 290, height: 30 }} className="flex items-center gap-1.5">
          {tabDefs.map(t => (
            <button
              key={t.id}
              role="tab"
              aria-selected={effectiveTab === t.id}
              onClick={() => setActiveTab(t.id)}
              style={effectiveTab === t.id ? { boxShadow: SOFT_SHADOW } : undefined}
              className={clsx(
                "relative px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-full border transition-all duration-200",
                effectiveTab === t.id
                  ? `${t.bgClass} text-text-primary border-transparent shadow-lg ${shadowClasses[t.id] || ''}`
                  : `bg-dark-bg/40 ${t.textClass} border-dark-borderLight/5 hover:border-dark-borderLight/10 hover:bg-dark-bg/60`
              )}
            >
              {(silverPrint && SILVER_TAB_PRINT[t.id]) || t.label}
              {t.ledOn !== undefined && (
                <span 
                  className={clsx(
                    "absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-dark-border/50 transition-all duration-300",
                    t.ledOn ? t.bgClass : "bg-dark-bgActive"
                  )}
                  style={t.ledOn ? { boxShadow: `var(--ft-soft-shadow, 0 0 6px ${t.color})` } : undefined}
                />
              )}
            </button>
          ))}
          {/* Page indicator for MIDI controller */}
          <span className="ml-auto text-[9px] text-text-muted font-mono tracking-wider">
            {tabDefs.findIndex(t => t.id === effectiveTab) + 1}/{tabDefs.length}
          </span>
        </div>

        {/* --- TAB CONTENT --- */}
        <div className="db303-editor-page" style={{ position: 'absolute', left: 0, right: 0, top: TAB_CONTENT_TOP, height: TAB_CONTENT_HEIGHT, zIndex: 5 }}>

          {/* OSC Tab — Oscillator controls */}
          {effectiveTab === 'osc' && (
            <div className="flex items-center gap-3 h-full px-6">
              {waveformSwitch ? (
                <div style={{ width: '65px' }} className="flex justify-center"><Toggle disabled={off('waveform')} value={(config.oscillator.waveformBlend ?? 0) >= 0.5} onChange={(on) => updateOscillatorParam('waveformBlend', on ? 1 : 0)} label={(config.oscillator.waveformBlend ?? 0) >= 0.5 ? 'Pulse' : 'Saw'} title="Waveform: off = Saw, on = Pulse" /></div>
              ) : (
                <div style={{ width: '65px' }}><Knob disabled={off('waveform')} paramKey={pk('waveform')} value={config.oscillator.waveformBlend ?? (config.oscillator.type === 'square' ? 1 : 0)} min={0} max={1} defaultValue={0} onChange={(v) => updateOscillatorParam('waveformBlend', v)} label="Waveform" size="md" color="#06b6d4" formatValue={v => v < 0.05 ? 'SAW' : v > 0.95 ? 'SQR' : Math.round(v * 100) + '%'} /></div>
              )}
              <div style={{ width: '65px' }}><Knob disabled={off('pulseWidth')} paramKey={pk('pulseWidth')} value={config.oscillator.pulseWidth ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateOscillatorParam('pulseWidth', v)} label="Pulse W" size="md" color="#06b6d4" formatValue={v => Math.round(50 + v * 49) + '%'} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('pitchToPw')} paramKey={pk('pitchToPw')} value={config.oscillator.pitchToPw ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateOscillatorParam('pitchToPw', v)} label="P→PW" size="md" color="#06b6d4" formatValue={v => Math.round(v * 100) + '%'} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('subOscGain')} paramKey={pk('subOscGain')} value={config.oscillator.subOscGain ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateOscillatorParam('subOscGain', v)} label="Sub Osc" size="md" color="#06b6d4" formatValue={v => Math.round(v * 100) + '%'} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('subOscBlend')} paramKey={pk('subOscBlend')} value={config.oscillator.subOscBlend ?? 1} min={0} max={1} defaultValue={1} onChange={(v) => updateOscillatorParam('subOscBlend', v)} label="Sub Wave" size="md" color="#06b6d4" formatValue={v => v < 0.5 ? '-2 Oct' : '-1 Oct'} /></div>
            </div>
          )}

          {/* MOJO Tab — Filter character shaping */}
          {effectiveTab === 'mojo' && (
            <div className="flex flex-col gap-2 h-full overflow-y-auto px-6 py-2">
              <div className="flex items-center gap-3">
                <div style={{ width: '65px' }}><Knob disabled={off('passbandCompensation')} paramKey={pk('passbandCompensation')} value={config.devilFish?.passbandCompensation ?? 0.9} min={0} max={1} defaultValue={0.9} onChange={(v) => updateDevilFish('passbandCompensation', v)} label="Bass" size="md" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('resTracking')} paramKey={pk('resTracking')} value={config.devilFish?.resTracking ?? 0.7} min={0} max={1} defaultValue={0.7} onChange={(v) => updateDevilFish('resTracking', v)} label="Rez" size="md" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('filterInputDrive')} paramKey={pk('filterInputDrive')} value={config.devilFish?.filterInputDrive ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('filterInputDrive', v)} label="Satur" size="md" color="#ff9900" formatValue={v => (v * 10).toFixed(1)} /></div>
                <div className="w-px h-14 bg-dark-bgHover flex-shrink-0" />
                <div style={{ width: '65px' }}><Knob disabled={off('diodeCharacter')} paramKey={pk('diodeCharacter')} value={config.devilFish?.diodeCharacter ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('diodeCharacter', v)} label="Bite" size="md" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('duffingAmount')} paramKey={pk('duffingAmount')} value={config.devilFish?.duffingAmount ?? 0} min={-1} max={1} defaultValue={0} bipolar onChange={(v) => updateDevilFish('duffingAmount', v)} label="Tension" size="md" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('lpBpMix')} paramKey={pk('lpBpMix')} value={config.devilFish?.lpBpMix ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('lpBpMix', v)} label="LP/BP" size="md" color="#ff9900" formatValue={v => v < 0.05 ? 'LP' : v > 0.95 ? 'BP' : 'Mix'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('stageNLAmount')} paramKey={pk('stageNLAmount')} value={config.devilFish?.stageNLAmount ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('stageNLAmount', v)} label="StgNL" size="md" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex flex-col gap-1.5 flex-shrink-0">
                  <div className="flex flex-col gap-1">
                    <label className="text-[8px] font-bold text-accent-warning/70">FILTER</label>
                    <CustomSelect disabled={off()} value={String(config.devilFish?.filterSelect ?? 1)} onChange={(v) => updateDevilFish('filterSelect', parseInt(v))} className="bg-[#111] text-[10px] text-accent-warning border border-accent-warning/20 rounded px-1 py-1 outline-none focus:border-accent-warning" options={[{ value: '0', label: 'DiodeLadder' }, { value: '5', label: 'MissThang-20' }]} />
                  </div>
                  <label className="flex items-center gap-1 cursor-pointer flex-shrink-0">
                    <Toggle disabled={off()} label="Korg Filter On" value={config.devilFish?.korgEnabled ?? false} onChange={(v) => updateDevilFish('korgEnabled', v)} size="sm" hideLabel />
                    <span className="text-[8px] text-accent-warning/70 font-bold">KORG</span>
                  </label>
                </div>
              {config.devilFish?.korgEnabled && (
                <>
                  <div className="w-px h-14 bg-dark-bgHover flex-shrink-0" />
                  <div style={{ width: '60px' }}><Knob disabled={off('korgBite')} paramKey={pk('korgBite')} value={config.devilFish?.korgBite ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgBite', v)} label="Bite" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                  <div style={{ width: '60px' }}><Knob disabled={off('korgClip')} paramKey={pk('korgClip')} value={config.devilFish?.korgClip ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgClip', v)} label="Clip" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                  <div style={{ width: '60px' }}><Knob disabled={off('korgCrossmod')} paramKey={pk('korgCrossmod')} value={config.devilFish?.korgCrossmod ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgCrossmod', v)} label="Xmod" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                  <div style={{ width: '60px' }}><Knob disabled={off('korgQSag')} paramKey={pk('korgQSag')} value={config.devilFish?.korgQSag ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgQSag', v)} label="Q-Sag" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                  <div style={{ width: '60px' }}><Knob disabled={off('korgSharpness')} paramKey={pk('korgSharpness')} value={config.devilFish?.korgSharpness ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgSharpness', v)} label="Sharp" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                  <div style={{ width: '60px' }}><Knob disabled={off()} value={config.devilFish?.korgStiffness ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgStiffness', v)} label="Stiff" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                  <div style={{ width: '60px' }}><Knob disabled={off()} value={config.devilFish?.korgWarmth ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgWarmth', v)} label="Warm" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                  <div style={{ width: '60px' }}><Knob disabled={off()} value={config.devilFish?.korgFilterFm ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('korgFilterFm', v)} label="FiltFM" color="#ff9900" formatValue={v => Math.round(v * 100) + '%'} /></div>
                </>
              )}
              </div>
            </div>
          )}

          {/* LFO Tab — Modulation */}
          {effectiveTab === 'lfo' && !isBuzz3o3 && (
            <div className="flex flex-col gap-2 h-full overflow-y-auto px-6 py-2">
              <div className="flex items-center gap-3 flex-shrink-0">
              {/* Enable toggle */}
              <label className="flex flex-col items-center gap-1 cursor-pointer flex-shrink-0">
                <span className="text-[9px] font-bold text-accent-secondary/60 tracking-wider">ON</span>
                <Toggle disabled={off()} label="LFO On" value={config.lfo?.enabled ?? false} onChange={(v) => updateLfo({ enabled: v })} size="sm" hideLabel />
              </label>
              <div className="w-px h-14 bg-dark-bgHover flex-shrink-0" />
              {/* Waveform buttons */}
              <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                <span className="text-[9px] font-bold text-accent-secondary/60 tracking-wider">WAVE</span>
                <div className="flex gap-1.5 items-center">
                  {[0, 1, 2, 3, 4, 5].map(w => (
                    <button key={w} aria-pressed={config.lfo?.waveform === w} disabled={off()} onClick={() => updateLfo({ enabled: true, waveform: w })} style={config.lfo?.waveform === w ? { boxShadow: 'var(--ft-soft-shadow, 0 0 8px rgba(168,85,247,0.4))' } : undefined} className={clsx("w-10 h-8 text-[10px] font-bold rounded-md border-2 transition-all", config.lfo?.waveform === w ? "bg-accent-secondary text-text-inverse border-accent-secondary" : "bg-dark-bg/50 text-accent-secondary/50 border-accent-secondary/25 hover:border-accent-secondary/50 hover:text-accent-secondary")}>
                      {['TRI', 'SAW', 'SAW▼', 'SQR', 'S&H', 'NSE'][w]}
                    </button>
                  ))}
                </div>
              </div>
              </div>
              <div className="flex items-center gap-3 flex-shrink-0">
              <div style={{ width: '65px' }}><Knob disabled={off('lfoRate')} paramKey={pk('lfoRate')} value={config.lfo?.rate ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateLfo({ enabled: true, rate: v })} label="Rate" size="md" color="#a855f7" formatValue={v => { const r = LFO_RATE_MIN * Math.pow(LFO_RATE_MAX/LFO_RATE_MIN, v); return r >= 10 ? r.toFixed(1) + 'Hz' : r.toFixed(2) + 'Hz'; }} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('lfoContour')} paramKey={pk('lfoContour')} value={config.lfo?.contour ?? 0} min={-1} max={1} defaultValue={0} bipolar onChange={(v) => updateLfo({ enabled: true, contour: v })} label="Contour" size="md" color="#a855f7" formatValue={v => Math.round(v * 100) + '%'} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('lfoPwmDepth')} paramKey={pk('lfoPwmDepth')} value={config.lfo?.pwmDepth ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateLfo({ enabled: true, pwmDepth: v })} label="PWM Mod" size="md" color="#a855f7" formatValue={v => Math.round(v * 100) + '%'} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('lfoPitchDepth')} paramKey={pk('lfoPitchDepth')} value={config.lfo?.pitchDepth ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateLfo({ enabled: true, pitchDepth: v })} label="Pitch" size="md" color="#a855f7" formatValue={v => '+' + Math.round(v * 12) + ' semi'} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('lfoFilterDepth')} paramKey={pk('lfoFilterDepth')} value={config.lfo?.filterDepth ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateLfo({ enabled: true, filterDepth: v })} label="Filter" size="md" color="#a855f7" formatValue={v => '+' + (v * 2).toFixed(1) + ' oct'} /></div>
              <div style={{ width: '65px' }}><Knob disabled={off('lfoStiffDepth')} paramKey={pk('lfoStiffDepth')} value={config.lfo?.stiffDepth ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateLfo({ enabled: true, stiffDepth: v })} label="Tension" size="md" color="#a855f7" formatValue={v => Math.round(v * 100) + '%'} /></div>
              </div>
            </div>
          )}

          {/* DEVILFISH Tab — Circuit modification params */}
          {effectiveTab === 'devilfish' && (
            <div className="flex flex-col gap-1.5 h-full overflow-y-auto px-6 py-2">
              {/* Row 1: Envelope & Filter mods */}
              <div className="flex items-center gap-3 flex-shrink-0">
                <label className="flex flex-col items-center gap-1 cursor-pointer flex-shrink-0">
                  <span className="text-[9px] font-bold text-accent-error/60 tracking-wider">DF</span>
                  <Toggle disabled={off()} label="Devil Fish On" value={config.devilFish?.enabled ?? true} onChange={(v) => updateDevilFish('enabled', v)} size="sm" hideLabel />
                </label>
                <div className="w-px h-14 bg-dark-bgHover flex-shrink-0" />
                <div style={{ width: '65px' }}><Knob disabled={off('filterFmDepth')} paramKey={pk('filterFmDepth')} value={config.devilFish?.filterFmDepth ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('filterFmDepth', v)} label="Filt FM" size="md" color="#ff3333" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('filterTracking')} paramKey={pk('filterTracking')} value={config.devilFish?.filterTracking ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('filterTracking', v)} label="Filt Trk" size="md" tone={tb303KnobTone('filterTracking')} formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('slideTime')} paramKey={pk('slideTime')} value={config.slide?.time ?? 0.17} min={0} max={1} defaultValue={0.17} onChange={updateSlide} label="Slide" size="md" tone={tb303KnobTone('slideTime')} formatValue={v => Math.round(SLIDE_MIN * Math.pow(SLIDE_MAX / SLIDE_MIN, v)) + ' ms'} /></div>
                <div className="flex flex-col items-center gap-1 flex-shrink-0">
                  <span className="text-[8px] font-bold text-accent-error/60">SLIDE</span>
                  <div className="flex gap-1">
                    {(['linear', 'exponential'] as const).map(m => (
                      <button key={m} aria-pressed={config.slide?.mode === m} disabled={off()} onClick={() => onChange({ slide: { ...configRef.current.slide, mode: m } })}
                        className={clsx("px-1.5 py-0.5 text-[9px] font-bold rounded border transition-all",
                          config.slide?.mode === m ? "bg-accent-error text-text-inverse border-accent-error" : "bg-dark-bg/50 text-accent-error/50 border-accent-error/25 hover:border-accent-error/50"
                        )}>
                        {m === 'linear' ? 'LIN' : 'EXP'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="w-px h-14 bg-dark-bgHover flex-shrink-0" />
                <div style={{ width: '65px' }}><Knob disabled={off('softAttack')} paramKey={pk('softAttack')} value={config.devilFish?.softAttack ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('softAttack', v)} label="S.Atk" size="md" tone={tb303KnobTone('softAttack')} formatValue={v => (0.3 * Math.pow(100, v)).toFixed(1) + ' ms'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off()} value={config.devilFish?.accentAttack ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('accentAttack', v)} label="Acc Atk" size="md" color="#ff3333" formatValue={v => (0.3 * Math.pow(100, v)).toFixed(1) + ' ms'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('normalDecay')} paramKey={pk('normalDecay')} value={config.devilFish?.normalDecay ?? 0.5} min={0} max={1} defaultValue={0.5} onChange={(v) => updateDevilFish('normalDecay', v)} label="N.Dec" size="md" tone={tb303KnobTone('normalDecay')} formatValue={v => Math.round(DECAY_MIN * Math.pow(DECAY_MAX / DECAY_MIN, v)) + ' ms'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('accentDecay')} paramKey={pk('accentDecay')} value={config.devilFish?.accentDecay ?? 0.5} min={0} max={1} defaultValue={0.5} onChange={(v) => updateDevilFish('accentDecay', v)} label="Acc Dec" size="md" tone={tb303KnobTone('accentDecay')} formatValue={v => Math.round(DECAY_MIN * Math.pow(DECAY_MAX / DECAY_MIN, v)) + ' ms'} /></div>
              </div>
              {/* Row 2: Accent soft attack, VEG, Ensemble, Controls */}
              <div className="flex items-center gap-3 flex-shrink-0">
                <div style={{ width: '65px' }}><Knob disabled={off('accentSoftAttack')} paramKey={pk('accentSoftAttack')} value={config.devilFish?.accentSoftAttack ?? 0.5} min={0} max={1} defaultValue={0.5} onChange={(v) => updateDevilFish('accentSoftAttack', v)} label="Acc Soft" size="md" color="#ff3333" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div className="w-px h-14 bg-dark-bgHover flex-shrink-0" />
                <div style={{ width: '65px' }}><Knob disabled={off('vegDecay')} value={config.devilFish?.vegDecay ?? 0.5} min={0} max={1} defaultValue={0.5} onChange={(v) => updateDevilFish('vegDecay', v)} label="VEG Dec" size="md" color="#ff3333" formatValue={v => Math.round(16 + v * 2984) + ' ms'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('vegSustain')} value={config.devilFish?.vegSustain ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('vegSustain', v)} label="VEG Sus" size="md" color="#ff3333" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div style={{ width: '65px' }}><Knob disabled={off('ensembleAmount')} paramKey={pk('ensembleAmount')} value={config.devilFish?.ensembleAmount ?? 0} min={0} max={1} defaultValue={0} onChange={(v) => updateDevilFish('ensembleAmount', v)} label="Ensem" size="md" color="#ff3333" formatValue={v => Math.round(v * 100) + '%'} /></div>
                <div className="w-px h-14 bg-dark-bgHover flex-shrink-0" />
                {/* Compact toggles/selects */}
                <div className="flex flex-col gap-1.5 flex-shrink-0">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <Toggle disabled={off('accentSweepEnabled')} label="Accent Sweep" value={config.devilFish?.accentSweepEnabled ?? true} onChange={(v) => updateDevilFish('accentSweepEnabled', v)} size="sm" hideLabel />
                    <span className="text-[8px] text-accent-error/80 font-bold">Acc Sweep</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <Toggle disabled={off('highResonance')} label="High Resonance" value={config.devilFish?.highResonance ?? false} onChange={(v) => updateDevilFish('highResonance', v)} size="sm" hideLabel />
                    <span className="text-[8px] text-accent-error/80 font-bold">Hi Reso</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <Toggle disabled={off()} label="Tempo Relative" value={config.tempoRelative ?? false} onChange={(v) => onChange({ tempoRelative: v })} size="sm" hideLabel />
                    <span className="text-[8px] text-accent-error/80 font-bold">Tempo Rel</span>
                  </label>
                </div>
                <div className="flex flex-col gap-1.5 flex-shrink-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[8px] text-accent-error/60 font-bold w-10">Speed</span>
                    <CustomSelect disabled={off('sweepSpeed')} value={config.devilFish?.sweepSpeed ?? 'normal'} onChange={(v) => updateDevilFish('sweepSpeed', v)} className="bg-[#111] text-[9px] text-accent-error border border-accent-error/20 rounded px-1 py-0.5 outline-none" options={[{ value: 'fast', label: 'Fast' }, { value: 'normal', label: 'Normal' }, { value: 'slow', label: 'Slow' }]} />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[8px] text-accent-error/60 font-bold w-10">Muffler</span>
                    <CustomSelect disabled={off('muffler')} value={config.devilFish?.muffler ?? 'off'} onChange={(v) => updateDevilFish('muffler', v)} className="bg-[#111] text-[9px] text-accent-error border border-accent-error/20 rounded px-1 py-0.5 outline-none" options={[{ value: 'off', label: 'Off' }, { value: 'soft', label: 'Soft' }, { value: 'hard', label: 'Hard' }, ...(isBuzz3o3 ? [] : [{ value: 'dark', label: 'Dark' }, { value: 'mid', label: 'Mid' }, { value: 'bright', label: 'Bright' }])]} />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[8px] text-accent-error/60 font-bold w-10">OS</span>
                    <CustomSelect disabled={off()} value={String(config.devilFish?.oversamplingOrder ?? 2)} onChange={(v) => updateDevilFish('oversamplingOrder', parseInt(v))} className="bg-[#111] text-[9px] text-accent-error border border-accent-error/20 rounded px-1 py-0.5 outline-none" options={[{ value: '0', label: 'None' }, { value: '1', label: '2x' }, { value: '2', label: '4x' }, { value: '3', label: '8x' }, { value: '4', label: '16x' }]} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* FX Tab — Dimension + Phaser + Delay + Overdrive */}
          {effectiveTab === 'fx' && !isBuzz3o3 && (
            <div className="flex flex-col gap-2 h-full overflow-y-auto px-6 py-2">
              {/* Row 1: Chorus + Phaser */}
              <div className="flex items-start gap-5 flex-shrink-0">
                {/* Dimension (Chorus) */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[9px] font-bold text-accent-success/60 tracking-wider">DIMENSION</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] text-text-secondary flex-shrink-0">Mode</span>
                    <div className="flex gap-1">
                      {[0, 1, 2, 3, 4].map(m => {
                        const activeMode = (config.chorus?.enabled && (config.chorus?.mode ?? 0) > 0) ? (config.chorus?.mode ?? 0) : 0;
                        return (
                          <button key={m} aria-pressed={activeMode === m} disabled={off()} onClick={() => updateChorus({ mode: m, enabled: m > 0 })}
                            className={clsx("px-2.5 py-1 text-[10px] font-bold rounded border transition-all",
                              activeMode === m ? "bg-accent-success text-text-inverse border-accent-success" : "bg-dark-bg/50 text-accent-success/50 border-accent-success/25 hover:border-accent-success/50"
                            )}>
                            {m === 0 ? 'Off' : m}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] text-text-secondary flex-shrink-0 w-8">Mix</span>
                    <Knob disabled={off()} value={config.chorus?.mix ?? 0.5} min={0} max={1} step={0.01} onChange={(v) => updateChorus({ mix: v })} paramKey={pk('chorusMix')} size="sm" hideValue />
                    <span className="text-[10px] text-text-secondary w-8 text-right tabular-nums">{Math.round((config.chorus?.mix ?? 0.5) * 100)}%</span>
                  </div>
                </div>
                <div className="w-px self-stretch bg-dark-bgHover flex-shrink-0" />
                {/* Phaser */}
                <div className="flex flex-col gap-1.5 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] font-bold text-accent-success/60 tracking-wider">PHASER</span>
                    <label className="flex items-center gap-1 cursor-pointer ml-auto">
                      <Toggle disabled={off()} label="Phaser On" value={config.phaser?.enabled ?? false} onChange={(v) => updatePhaser('enabled', v)} size="sm" hideLabel />
                      <span className="text-[8px] text-text-secondary">On</span>
                    </label>
                  </div>
                  {([
                    { label: 'Rate', key: 'rate', min: 0, max: 100, step: 1, value: config.phaser?.rate ?? 50, fmt: (v: number) => `${Math.round(v)}` },
                    { label: 'Depth', key: 'depth', min: 0, max: 100, step: 1, value: config.phaser?.depth ?? 70, fmt: (v: number) => `${Math.round(v)}%` },
                    { label: 'Feedback', key: 'feedback', min: 0, max: 100, step: 1, value: config.phaser?.feedback ?? 0, fmt: (v: number) => `${Math.round(v)}%` },
                    { label: 'Mix', key: 'mix', min: 0, max: 100, step: 1, value: config.phaser?.mix ?? 0, fmt: (v: number) => `${Math.round(v)}%` },
                  ] as const).map(s => (
                    <div key={s.key} className="flex items-center gap-2">
                      <span className="text-[9px] text-text-secondary w-14 flex-shrink-0">{s.label}</span>
                      <Knob disabled={off()} value={s.value} min={s.min} max={s.max} step={s.step} onChange={(v) => updatePhaser(s.key as string, v)} paramKey={`phaser${s.key === 'depth' ? 'Width' : s.key[0].toUpperCase() + s.key.slice(1)}`} size="sm" hideValue />
                      <span className="text-[10px] text-text-secondary w-10 text-right tabular-nums">{s.fmt(s.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
              {/* Row 2: Delay + Overdrive */}
              <div className="flex items-start gap-5 flex-shrink-0">
                {/* Delay */}
                <div className="flex flex-col gap-1.5 flex-1">
                  <span className="text-[9px] font-bold text-accent-success/60 tracking-wider">DELAY</span>
                  {([
                    { label: 'Time', key: 'time', min: 0, max: 16, step: 1, value: config.delay?.time ?? 3, fmt: (v: number) => `${v} 16ths` },
                    { label: 'Feedback', key: 'feedback', min: 0, max: 1, step: 0.01, value: config.delay?.feedback ?? 0.3, fmt: (v: number) => `${Math.round(v * 100)}%` },
                    { label: 'Tone', key: 'tone', min: 0, max: 1, step: 0.01, value: config.delay?.tone ?? 0.5, fmt: (v: number) => v < 0.4 ? 'LP' : v > 0.6 ? 'HP' : 'Bypass' },
                    { label: 'Mix', key: 'mix', min: 0, max: 1, step: 0.01, value: config.delay?.mix ?? 0, fmt: (v: number) => `${Math.round(v * 100)}%` },
                    { label: 'Spread', key: 'stereo', min: 0, max: 1, step: 0.01, value: config.delay?.stereo ?? 0.75, fmt: (v: number) => `${Math.round(v * 100)}%` },
                  ] as const).map(s => (
                    <div key={s.key} className="flex items-center gap-2">
                      <span className="text-[9px] text-text-secondary w-14 flex-shrink-0">{s.label}</span>
                      <Knob disabled={off()} value={s.value} min={s.min} max={s.max} step={s.step} onChange={(v) => {
                          const raw = v;
                          updateDelay(s.key as string, 'convert' in s ? (s as { convert: (v: number) => number }).convert(raw) : raw);
                        }} paramKey={`delay${s.key === 'stereo' ? 'Spread' : s.key[0].toUpperCase() + s.key.slice(1)}`} size="sm" hideValue />
                      <span className="text-[10px] text-text-secondary w-14 text-right tabular-nums">{s.fmt(s.value)}</span>
                    </div>
                  ))}
                </div>
                <div className="w-px self-stretch bg-dark-bgHover flex-shrink-0" />
                {/* Overdrive */}
                <div className="flex flex-col gap-1.5 flex-1">
                  <span className="text-[9px] font-bold text-accent-success/60 tracking-wider">OVERDRIVE</span>
                  {([
                    { label: 'Amount', key: 'amount', min: 0, max: 100, step: 1, value: config.overdrive?.amount ?? 0, fmt: (v: number) => `${Math.round(v)}%` },
                    { label: 'Dry/Wet', key: 'dryWet', min: 0, max: 100, step: 1, value: config.overdrive?.dryWet ?? 100, fmt: (v: number) => `${Math.round(v)}%` },
                    { label: 'Model', key: 'modelIndex', min: 0, max: 1, step: 1, value: config.overdrive?.modelIndex ?? 0, fmt: (v: number) => (v >= 1 ? 'RAT' : 'Soft') },
                  ] as const).map(s => (
                    <div key={s.key} className="flex items-center gap-2">
                      <span className="text-[9px] text-text-secondary w-14 flex-shrink-0">{s.label}</span>
                      <Knob disabled={off()} value={s.value} min={s.min} max={s.max} step={s.step} onChange={(v) => updateOverdrive(s.key as string, v)} size="sm" hideValue />
                      <span className="text-[10px] text-text-secondary w-10 text-right tabular-nums">{s.fmt(s.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Brand & Engine */}
        <div className="absolute top-4 left-6 flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="bg-accent-primary p-1 rounded"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="3"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg></div>
            <div className="flex flex-col -space-y-1">
              <span className="text-text-primary font-black italic text-xl tracking-tighter">{title ?? ((config.engineType ?? 'db303') === 'jc303' ? 'JC-303' : 'DB-303')}</span>
            </div>
          </div>
          <div className="h-8 w-px bg-dark-bgHover"></div>
          {!title && <div className="flex flex-col">
            <label className="text-[8px] font-bold text-text-muted mb-1">ENGINE</label>
            <CustomSelect disabled={off()} value={config.engineType ?? 'db303'} onChange={(v) => onChange({ engineType: v as 'jc303' | 'db303' })} className="bg-[#111] text-[10px] text-accent-primary border border-dark-borderLight/5 rounded px-2 py-1 outline-none focus:border-accent-primary transition-colors" options={[{ value: 'db303', label: 'DB-303' }, { value: 'jc303', label: 'JC-303' }]} />
          </div>}
          <div className="flex flex-col">
            <label className="text-[8px] font-bold text-text-muted mb-1">PRESET</label>
            <CustomSelect value={presetMenu?.value ?? shownPreset} onChange={(v) => { if (presetMenu) { presetMenu.onSelect(v); return; } const p = TB303_PRESETS.find(pr => pr.name === v); if (p) { setLoadedPreset({ id: instrumentId, name: v }); if (onPresetLoad) { onPresetLoad(p); } else if (p.tb303) { onChange(p.tb303 as Partial<TB303Config>); } } }} className="bg-[#111] text-[10px] text-accent-primary border border-dark-borderLight/5 rounded px-2 py-1 outline-none focus:border-accent-primary transition-colors max-w-[160px]" placeholder="Load Preset..." options={presetMenu?.options ?? [...TB303_PRESETS].sort(byName).map((p) => ({ value: p.name ?? '', label: `${p.name ?? ''}${p.effects?.length ? ` [${p.effects.length} FX]` : ''}` }))} />
          </div>
        </div>
        {/* Waveform Scope + Filter Response */}
        {instrumentId !== undefined && (
          <div className="absolute pointer-events-none" style={{ top: '10px', left: '480px', right: '20px', height: '80px' }}>
            <div className="viz-frame w-full h-full">
              <div className="viz-frame__content">
                <DB303Scope config={config} instrumentId={instrumentId} />
                <DB303DiagnosticsOverlay instrumentId={instrumentId} />
              </div>
              <div className="viz-frame__glass" />
              <div className="viz-frame__vignette" />
            </div>
          </div>
        )}
        {/* Header Actions (popout/collapse/close buttons) */}
        {headerActions && (
          <div className="absolute top-2 right-5 z-10 flex items-center gap-1">
            {headerActions}
          </div>
        )}

        {/* Quick Tips Bar */}
        <div className="absolute bottom-0 left-0 right-0 flex items-center gap-2 px-4 bg-dark-bg/50 border-t border-dark-borderLight/5" style={{ zIndex: 2, height: TIPS_BAR_HEIGHT }}>
          <Lightbulb size={12} className="text-accent-warning/70 flex-shrink-0" />
          <button onClick={() => cycleTip(-1)} className="text-text-muted hover:text-text-secondary text-[10px] flex-shrink-0 px-0.5">&lsaquo;</button>
          <span
            className={clsx(
              "text-[10px] text-text-secondary flex-1 transition-opacity duration-200 min-w-0 truncate",
              tipFading ? "opacity-0" : "opacity-100"
            )}
            title={TB303_QUICK_TIPS[tipIndex]}
          >
            {TB303_QUICK_TIPS[tipIndex]}
          </span>
          <button onClick={() => cycleTip(1)} className="text-text-muted hover:text-text-secondary text-[10px] flex-shrink-0 px-0.5">&rsaquo;</button>
          <span className="text-[7px] text-text-muted font-mono flex-shrink-0 ml-2">V{CURRENT_VERSION}</span>
        </div>
        <SilverStickers surface="db303" />
      </div>
    </div>
    </KnobFaceContext.Provider>
  );
});

JC303StyledKnobPanel.displayName = 'JC303StyledKnobPanel';
