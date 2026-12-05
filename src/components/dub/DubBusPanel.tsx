/**
 * DubBusPanel — shared send-FX bus for the drumpad.
 *
 * One SpringReverb + one SpaceEcho for the entire kit. Each pad's
 * `dubSend` feeds post-fader signal into this chain. Designed so dub /
 * sound-system tails can't stack into runaway feedback like per-pad
 * echo chains do.
 *
 * Rendered as a collapsible inline panel — click the "Dub Bus" button to
 * open. Emits no audio of its own until a pad with dubSend > 0 triggers.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { anySendAudible } from '@/lib/dub/sendAudibility';
import type { DubBusSettings } from '@/types/dub';
import { DEFAULT_DUB_BUS, DUB_RETURN_GAIN_MAX, RE201_DELAY_MODES } from '@/types/dub';
import { Speaker } from 'lucide-react';
import { useLiveDubParam } from '@/hooks/useLiveDubParam';
import { TAPE_ECHO_PRESETS } from '@constants/tapeEchoPresets';
import { DUB_SIREN_PRESETS } from '@/constants/synthPresets/dubSiren';
import { SID_SIREN_PRESETS } from '@/engine/dub/SIDDubSynths';
import { DubBusPresetBar } from './DubBusPresetBar';

// Manual siren fires play the pick; the bus plays SID presets only on SID songs.
const SIREN_VOICE_OPTIONS = [
  ...DUB_SIREN_PRESETS.map((p) => ({ value: p.id, label: `Synth: ${p.name}` })),
  ...SID_SIREN_PRESETS.map((p) => ({ value: p.id, label: `SID chip (SID songs only): ${p.name}` })),
];

const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
}> = ({ label, value, min, max, step, onChange, format, disabled }) => (
  <label className={`flex items-center gap-3 text-[11px] font-mono ${disabled ? 'text-text-muted opacity-50' : 'text-text-secondary'}`}>
    <span className="w-24 shrink-0">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className="flex-1 accent-accent-primary disabled:cursor-not-allowed"
    />
    <span className="w-14 shrink-0 text-right text-text-primary">
      {format ? format(value) : value.toFixed(2)}
    </span>
  </label>
);

const Choice = <V extends string>({ label, value, options, onChange }: {
  label: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (v: V) => void;
}) => (
  <label className="flex items-center gap-3 text-[11px] font-mono text-text-secondary">
    <span className="w-24 shrink-0">{label}</span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as V)}
      className="flex-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary px-2 py-0.5 text-[11px] font-mono"
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
);

/**
 * Collapsible section — click the header to toggle visibility. Keeps the
 * 32-control panel scannable: common controls (enable, return, spring,
 * echo, plate) stay expanded at the top while the power-user groups
 * (voicing, coloring, sweep, dub actions) collapse by default.
 */
const Section: React.FC<{
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <div className="h-px bg-dark-borderLight my-1" />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text-muted hover:text-text-secondary transition-colors text-left"
      >
        <span className="inline-block w-3 text-center">{open ? '▾' : '▸'}</span>
        {title}
      </button>
      {open && <>{children}</>}
    </>
  );
};

export const DubBusPanel: React.FC<{ inline?: boolean }> = ({ inline = false }) => {
  const dubBus = useDrumPadStore((s) => s.dubBus);
  const setDubBus = useDrumPadStore((s) => s.setDubBus);
  const applySoundSystemToBank = useDrumPadStore((s) => s.applySoundSystemToBank);
  // Stable array reference — a selector returning a fresh map() would
  // re-render on every store tick.
  const mixerChannels = useMixerStore((s) => s.channels);
  const anyAudibleSend = anySendAudible(mixerChannels.map(c => c?.dubSend));
  const returnIsSilent = dubBus.enabled && !anyAudibleSend;
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  /**
   * Controls that follow the PERFORMER while a move is modulating them, and
   * rest at the user's value otherwise. A dub move drives the audio nodes
   * directly, so without this the slider sits still through an entire filter
   * sweep. See `useLiveDubParam`.
   */
  const liveHpfCutoff = useLiveDubParam(
    'dub.hpfCutoff',
    dubBus.hpfCutoff,
    // The router defines this control as 20..1000 Hz; the panel's own slider
    // stops at 600, so a high Altec sweep pegs it rather than overflowing.
    (n) => 20 + n * 980,
  );
  const liveEchoIntensity = useLiveDubParam('dub.echoIntensity', dubBus.echoIntensity);
  const liveSpringWet = useLiveDubParam('dub.springWet', dubBus.springWet);
  // The improv EQ writes straight to the WASM EQ, so these four follow its
  // announcements. -18..+18 dB, the range the sliders themselves use.
  const eqDb = (n: number) => n * 36 - 18;
  const liveEqB1 = useLiveDubParam('dub.returnEqB1Gain', dubBus.returnEqB1Gain, eqDb);
  const liveEqMid = useLiveDubParam('dub.returnEqGain', dubBus.returnEqGain, eqDb);
  const liveEqB3 = useLiveDubParam('dub.returnEqB3Gain', dubBus.returnEqB3Gain, eqDb);
  const liveEqB4 = useLiveDubParam('dub.returnEqB4Gain', dubBus.returnEqB4Gain, eqDb);
  const liveReturnGain = useLiveDubParam('dub.returnGain', dubBus.returnGain);
  // `echoWet`, `echoRateMs` and `sidechainAmount` are deliberately absent:
  // nothing modulates echoWet or the sidechain outside `setSettings`, and
  // `setEchoRate` already writes the store, so those controls follow it
  // through React. Subscribing them would add a second update path for no
  // gain.

  const patch = useCallback((p: Partial<DubBusSettings>) => setDubBus(p), [setDubBus]);

  // Close on click/tap outside, and on Esc. Only wire listeners while open so
  // we're not paying for a global mousedown listener when the panel is closed.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      // The preset picker's menu is portaled to <body>; a pick there is not "outside".
      if (target instanceof Element && target.closest('[data-context-menu]')) return;
      if (target && wrapperRef.current && !wrapperRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Inline mode: render panel content directly (used by DubDeckStrip BUS tab)
  if (inline) {
    return (
      <div className="flex flex-col gap-2 p-3 overflow-y-auto">
          <div className="flex items-center justify-between pb-1 border-b border-dark-borderLight">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-text-primary">Dub Bus</span>
              {returnIsSilent && (
                <span
                  title="The bus is fed only by channels whose send is open, and every send is closed — so the whole return chain below is silent until you open one."
                  className="px-1.5 py-0.5 text-[9px] font-mono bg-accent-warning/10 border border-accent-warning/50 text-accent-warning rounded"
                >
                  No channel send — bus silent
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {/* KILL — hard-flush the bus. Fires the `dub-panic` event which
                  the engines' mount-useEffects listen to; they run
                  engine.dubPanic() which closes every tap, zeroes feedback,
                  opens the LPF, and drains the SpaceEcho + SpringReverb
                  internal delay lines. Rescues the set when a hold pad got
                  stuck or the echo feedback ran away. Also disables the bus
                  in the store so the UI reflects the kill. */}
              <button
                onClick={() => {
                  window.dispatchEvent(new Event('dub-panic'));
                }}
                className="px-2.5 py-1 text-xs font-mono bg-accent-error/10 border border-accent-error/50 text-accent-error rounded hover:bg-accent-error/20"
                title="Kill the dub bus — drains echo + spring, resets taps, disables bus"
              >
                KILL
              </button>
              <button
                onClick={() => applySoundSystemToBank()}
                className="px-2.5 py-1 text-xs font-mono bg-accent-primary/10 border border-accent-primary/50 text-accent-primary rounded hover:bg-accent-primary/20"
                title="Enable bus + set send=40% on every non-empty pad in this bank (kicks get 20%)"
              >
                Apply Sound System
              </button>
              <label className="flex items-center gap-1 text-xs font-mono text-text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={dubBus.enabled}
                  onChange={(e) => patch({ enabled: e.target.checked })}
                  className="accent-accent-primary"
                />
                Enabled
              </label>
            </div>
          </div>

          <DubBusPresetBar />

          <div className={returnIsSilent ? 'opacity-50' : undefined}>
          <Slider
            label="Return gain"
            value={liveReturnGain}
            min={0}
            max={DUB_RETURN_GAIN_MAX}
            step={0.01}
            onChange={(v) => patch({ returnGain: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <Slider
            label="HPF cutoff"
            value={liveHpfCutoff}
            min={20}
            max={600}
            step={5}
            onChange={(v) => patch({ hpfCutoff: v })}
            format={(v) => `${Math.round(v)} Hz`}
          />
          <Slider
            label="HPF resonance"
            value={dubBus.hpfResonanceDb ?? 0}
            min={0}
            max={6}
            step={0.1}
            onChange={(v) => patch({ hpfResonanceDb: v })}
            format={(v) => v === 0 ? 'off' : `+${v.toFixed(1)} dB`}
          />
          <div className="h-px bg-dark-borderLight my-1" />
          <Choice
            label="Echo engine"
            value={dubBus.echoEngine}
            options={[
              { value: 'spaceEcho',    label: 'Space Echo (classic)' },
              { value: 're201',        label: 'RE-201 (tape + spring)' },
              { value: 'anotherDelay', label: 'AnotherDelay (wow/flutter)' },
              { value: 'reTapeEcho',   label: 'BBD Tape Echo' },
              { value: 'tapeEcho2',    label: 'Tape Echo 2' },
              { value: 'tapeDelay',    label: 'Tape Echo (Loop Wear)' },
            ] as const}
            onChange={(v) => patch({ echoEngine: v })}
          />
          {dubBus.echoEngine === 're201' && (
          <Choice
            label="RE-201 Mode"
            value={String(dubBus.re201DelayMode ?? DEFAULT_DUB_BUS.re201DelayMode)}
            options={RE201_DELAY_MODES.map((m) => ({ value: String(m.value), label: `${m.value} — ${m.label}` }))}
            onChange={(v) => patch({ re201DelayMode: Number(v) })}
          />
          )}
          {dubBus.echoEngine === 'tapeDelay' && (
          <Choice
            label="Tape Wear"
            value={String(Math.max(1, Math.min(TAPE_ECHO_PRESETS.length, dubBus.echoMode ?? 4)))}
            options={TAPE_ECHO_PRESETS.map((p, i) => ({ value: String(i + 1), label: p.name }))}
            onChange={(v) => patch({ echoMode: Number(v) })}
          />
          )}
          {dubBus.echoEngine === 'spaceEcho' && (
          <Choice
            label="SpaceEcho Mode"
            value={String(dubBus.echoMode ?? 4)}
            options={[
              { value: '1',  label: '1 — Head 1 (single short tap)' },
              { value: '2',  label: '2 — Head 2 (single mid tap)' },
              { value: '3',  label: '3 — Head 3 (single long tap)' },
              { value: '4',  label: '4 — H2 + H3 (classic dub double)' },
              { value: '5',  label: '5 — H1 + Spring' },
              { value: '6',  label: '6 — H2 + Spring' },
              { value: '7',  label: '7 — H3 + Spring' },
              { value: '8',  label: '8 — H1 + H2 + Spring' },
              { value: '9',  label: '9 — H2 + H3 + Spring (Tubby)' },
              { value: '10', label: '10 — H1 + H3 + Spring' },
              { value: '11', label: '11 — All heads + Spring' },
              { value: '12', label: '12 — Spring only (reverb)' },
            ] as const}
            onChange={(v) => patch({ echoMode: Number(v) })}
          />
          )}
          <Slider
            label="Spring wet"
            value={liveSpringWet}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ springWet: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <Slider
            label="Echo intensity"
            value={liveEchoIntensity}
            min={0}
            max={0.85}
            step={0.01}
            onChange={(v) => patch({ echoIntensity: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <Slider
            label="Echo wet"
            value={dubBus.echoWet}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ echoWet: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <div className="h-px bg-dark-borderLight my-1" />
          {/* Plate-stage insert — optional post-processing plate reverb
              fed from stereoMerge. Adds a colored tail on top of the
              spring+echo chain; doesn't replace either. Pairs with the
              corresponding Master FX preset for max character. */}
          <Choice
            label="Plate stage"
            value={dubBus.plateStage}
            options={[
              { value: 'off',          label: 'Off' },
              { value: 'madprofessor', label: 'Mad Professor (PCM-70)' },
              { value: 'dattorro',     label: 'Dattorro (metallic plate)' },
            ] as const}
            onChange={(v) => patch({ plateStage: v })}
          />
          <Slider
            label="Plate mix"
            value={dubBus.plateStageMix}
            min={0}
            max={1}
            step={0.01}
            // Never disabled. It used to be `disabled` whenever the stage was
            // Off, which made it a grey knob that did nothing — reported
            // 2026-10-02. Moving the mix now fits the default stage for you
            // (reconcilePlateStage in the store), so the gesture you made is
            // the gesture that lands.
            onChange={(v) => patch({ plateStageMix: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <div className="h-px bg-dark-borderLight my-1" />
          <Choice
            label="Echo sync"
            value={dubBus.echoSyncDivision}
            options={[
              { value: 'off',  label: 'Off (manual ms)' },
              { value: '1/2',  label: 'Half note (long)' },
              { value: '1/4',  label: 'Quarter (on-beat)' },
              { value: '1/4T', label: 'Quarter triplet (Perry)' },
              { value: '1/8D', label: 'Dotted 1/8 (dub skank)' },
              { value: '1/8',  label: 'Eighth' },
              { value: '1/8T', label: 'Eighth triplet (syncopated)' },
              { value: '1/16', label: 'Sixteenth (dense)' },
            ] as const}
            onChange={(v) => patch({ echoSyncDivision: v })}
          />
          <Slider
            label="Echo rate"
            value={dubBus.echoRateMs}
            min={80}
            max={800}
            step={5}
            onChange={(v) => patch({ echoRateMs: v })}
            disabled={dubBus.echoSyncDivision !== 'off'}
            format={(v) =>
              dubBus.echoSyncDivision === 'off' ? `${Math.round(v)} ms` : 'synced'
            }
          />
          <Slider
            label="Feedback High Pass"
            value={dubBus.echoFeedbackHpfHz}
            min={20}
            max={2000}
            step={10}
            onChange={(v) => patch({ echoFeedbackHpfHz: v })}
            format={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`}
            disabled={dubBus.echoEngine !== 'spaceEcho'}
          />
          <Slider
            label="Feedback Low Pass"
            value={dubBus.echoFeedbackLpfHz}
            min={500}
            max={12000}
            step={100}
            onChange={(v) => patch({ echoFeedbackLpfHz: v })}
            format={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`}
            disabled={dubBus.echoEngine !== 'spaceEcho'}
          />
          <Slider
            label="Sidechain duck"
            value={dubBus.sidechainAmount}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ sidechainAmount: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <label className="flex items-center gap-3 text-[11px] font-mono text-text-secondary">
            <span className="w-24 shrink-0">Glue bypass</span>
            <input
              type="checkbox"
              checked={dubBus.glueBypass ?? false}
              onChange={(e) => patch({ glueBypass: e.target.checked })}
              className="w-3.5 h-3.5 accent-accent-primary"
            />
            <span className="text-text-muted">
              {dubBus.glueBypass ? 'Scientist mode — no bus compression (1:1 ratio)' : '3:1 glue compression active'}
            </span>
          </label>
          {/* G13: sidechain source selector. 'bus' = self-compression
              (classic pumping dub); 'channel' = a specific tracker channel
              triggers the duck, so a kick on ch1 can pump the dub return
              even when it isn't in the bus mix. */}
          <Choice
            label="SC source"
            value={dubBus.sidechainSource}
            options={[
              { value: 'bus', label: 'Bus (self)' },
              { value: 'channel', label: 'Channel…' },
              { value: 'drums', label: 'Drums (auto)' },
            ] as const}
            onChange={(v) => patch({ sidechainSource: v })}
          />
          {dubBus.sidechainSource === 'channel' && (
            <label className="flex items-center gap-3 text-[11px] font-mono text-text-secondary">
              <span className="w-24 shrink-0">SC channel</span>
              <input
                type="number"
                min={1}
                max={32}
                value={dubBus.sidechainChannelIndex + 1}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  if (Number.isFinite(n)) {
                    patch({ sidechainChannelIndex: Math.max(0, Math.min(31, n - 1)) });
                  }
                }}
                className="flex-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary px-2 py-0.5 text-[11px] font-mono"
              />
            </label>
          )}

          {/* ── Engineer character preset — curated snapshot of coloring ── */}
          <Section title="Engineer voicing">
          <Choice
            label="Character"
            value={dubBus.characterPreset}
            options={[
              { value: 'custom',       label: 'Custom (manual)' },
              { value: 'tubby',        label: 'King Tubby (weight)' },
              { value: 'scientist',    label: 'Scientist (hollow)' },
              { value: 'perry',        label: 'Lee Perry (wild)' },
              { value: 'madProfessor', label: 'Mad Professor (wide)' },
              { value: 'jammy',        label: 'Prince Jammy (digital)' },
            ] as const}
            onChange={(v) => patch({ characterPreset: v })}
          />
          </Section>

          {/* ── Sound coloring — bass shelf + mid scoop + stereo width ── */}
          <Section title="Sound coloring">
          <Slider
            label="Bass shelf"
            value={dubBus.bassShelfGainDb}
            min={-6}
            max={12}
            step={0.5}
            onChange={(v) => patch({ bassShelfGainDb: v })}
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
          />
          <Slider
            label="Bass shelf Hz"
            value={dubBus.bassShelfFreqHz}
            min={40}
            max={300}
            step={5}
            onChange={(v) => patch({ bassShelfFreqHz: v })}
            format={(v) => `${Math.round(v)} Hz`}
          />
          <Slider
            label="Bass shelf Q"
            value={dubBus.bassShelfQ}
            min={0.3}
            max={2}
            step={0.05}
            onChange={(v) => patch({ bassShelfQ: v })}
            format={(v) => v.toFixed(2)}
          />
          <Slider
            label="Mid scoop"
            value={dubBus.midScoopGainDb}
            min={-12}
            max={3}
            step={0.5}
            onChange={(v) => patch({ midScoopGainDb: v })}
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
          />
          <Slider
            label="Mid scoop Hz"
            value={dubBus.midScoopFreqHz}
            min={300}
            max={2500}
            step={10}
            onChange={(v) => patch({ midScoopFreqHz: v })}
            format={(v) => `${Math.round(v)} Hz`}
          />
          <Slider
            label="Mid scoop Q"
            value={dubBus.midScoopQ}
            min={0.3}
            max={4}
            step={0.05}
            onChange={(v) => patch({ midScoopQ: v })}
            format={(v) => v.toFixed(2)}
          />
          <Slider
            label="Stereo width"
            value={dubBus.stereoWidth}
            min={0}
            max={2}
            step={0.05}
            onChange={(v) => patch({ stereoWidth: v })}
            format={(v) => v === 0 ? 'mono' : v === 1 ? 'stereo' : `${v.toFixed(2)}×`}
          />
          <div className="h-px bg-dark-borderLight my-1" />
          <label className="flex items-center gap-3 text-[11px] font-mono text-text-secondary">
            <span className="w-24 shrink-0">Ping-pong sync</span>
            <input
              type="checkbox"
              checked={dubBus.pingPongSyncToBpm ?? false}
              onChange={(e) => patch({ pingPongSyncToBpm: e.target.checked })}
              className="w-3.5 h-3.5 accent-accent-primary"
            />
            <span className="text-text-muted">
              {dubBus.pingPongSyncToBpm ? 'BPM synced (dotted eighth left, quarter right — Ariwa SDE-3000)' : 'fixed ms values'}
            </span>
          </label>
          <Slider
            label="Ping-pong L delay"
            value={dubBus.pingPongLMs ?? 337}
            min={50}
            max={1000}
            step={5}
            onChange={(v) => patch({ pingPongLMs: v })}
            format={(v) => `${Math.round(v)} ms`}
          />
          <Slider
            label="Ping-pong R delay"
            value={dubBus.pingPongRMs ?? 450}
            min={50}
            max={1000}
            step={5}
            onChange={(v) => patch({ pingPongRMs: v })}
            format={(v) => `${Math.round(v)} ms`}
          />
          <Slider
            label="Ping-pong feedback"
            value={dubBus.pingPongFeedback ?? 0.45}
            min={0}
            max={0.9}
            step={0.01}
            onChange={(v) => patch({ pingPongFeedback: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <div className="h-px bg-dark-borderLight my-1" />
          <Choice
            label="Tape sat mode"
            value={dubBus.tapeSatMode}
            options={[
              { value: 'single',    label: 'Single (30 ips)' },
              { value: 'stack',     label: 'Stack (Perry 4-track)' },
              { value: 'tape15ips', label: 'Tape 15 ips (heavier)' },
            ] as const}
            onChange={(v) => patch({ tapeSatMode: v })}
          />
          <label className="flex items-center gap-3 text-[11px] font-mono text-text-secondary">
            <span className="w-24 shrink-0">HPF stepped</span>
            <input
              type="checkbox"
              checked={dubBus.hpfStepped}
              onChange={(e) => patch({ hpfStepped: e.target.checked })}
              className="accent-accent-primary"
            />
            <span className="text-xs text-text-muted">
              {dubBus.hpfStepped ? 'Altec "Big Knob" — snaps to 11 positions' : 'continuous sweep'}
            </span>
          </label>
          </Section>

          {/* ── Return EQ — parametric EQ on echo/spring return path ── */}
          <Section title="Return EQ (Tubby voicing)">
          <label className="flex items-center gap-3 text-[11px] font-mono text-text-secondary">
            <span className="w-24 shrink-0">Return EQ</span>
            <input
              type="checkbox"
              checked={dubBus.returnEqEnabled}
              onChange={(e) => patch({ returnEqEnabled: e.target.checked })}
              className="accent-accent-primary"
            />
            <span className="text-xs text-text-muted">
              {dubBus.returnEqEnabled ? '4-band parametric on return path' : 'bypassed (flat)'}
            </span>
          </label>
          <Slider
            label="Mid freq"
            value={dubBus.returnEqFreq}
            min={200}
            max={5000}
            step={10}
            onChange={(v) => patch({ returnEqFreq: v })}
            format={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)} Hz`}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="Mid gain"
            value={liveEqMid}
            min={-18}
            max={18}
            step={0.5}
            onChange={(v) => patch({ returnEqGain: v })}
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="Mid Q"
            value={dubBus.returnEqQ}
            min={0.5}
            max={8}
            step={0.1}
            onChange={(v) => patch({ returnEqQ: v })}
            format={(v) => v.toFixed(1)}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="Low shelf freq"
            value={dubBus.returnEqB1Freq}
            min={40}
            max={500}
            step={5}
            onChange={(v) => patch({ returnEqB1Freq: v })}
            format={(v) => `${Math.round(v)} Hz`}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="Low shelf gain"
            value={liveEqB1}
            min={-18}
            max={18}
            step={0.5}
            onChange={(v) => patch({ returnEqB1Gain: v })}
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="Upper mid freq"
            value={dubBus.returnEqB3Freq}
            min={800}
            max={8000}
            step={50}
            onChange={(v) => patch({ returnEqB3Freq: v })}
            format={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)} Hz`}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="Upper mid gain"
            value={liveEqB3}
            min={-18}
            max={18}
            step={0.5}
            onChange={(v) => patch({ returnEqB3Gain: v })}
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="High shelf freq"
            value={dubBus.returnEqB4Freq}
            min={2000}
            max={16000}
            step={100}
            onChange={(v) => patch({ returnEqB4Freq: v })}
            format={(v) => `${(v / 1000).toFixed(1)}k`}
            disabled={!dubBus.returnEqEnabled}
          />
          <Slider
            label="High shelf gain"
            value={liveEqB4}
            min={-18}
            max={18}
            step={0.5}
            onChange={(v) => patch({ returnEqB4Gain: v })}
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
            disabled={!dubBus.returnEqEnabled}
          />
          </Section>

          {/* ── Liquid sweep — comb filter (flanger) or CalfPhaser ── */}
          <Section title={dubBus.sweepMode === 'phaser' ? 'Phase sweep (Mutron)' : 'Liquid sweep (flanger)'}>
          <Choice
            label="Sweep mode"
            value={dubBus.sweepMode}
            options={[
              { value: 'comb',   label: 'Comb filter (flanger)' },
              { value: 'phaser', label: 'True phaser (Mutron)' },
            ] as const}
            onChange={(v) => patch({ sweepMode: v })}
          />
          <Slider
            label="Sweep amount"
            value={dubBus.sweepAmount}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ sweepAmount: v })}
            format={(v) => v === 0 ? 'off' : `${Math.round(v * 100)}%`}
          />
          {dubBus.sweepMode === 'comb' ? (
            <>
            <Slider
              label="Sweep rate"
              value={dubBus.sweepRateHz}
              min={0.05}
              max={5}
              step={0.05}
              onChange={(v) => patch({ sweepRateHz: v })}
              format={(v) => `${v.toFixed(2)} Hz`}
              disabled={dubBus.sweepAmount === 0}
            />
            <Slider
              label="Sweep depth"
              value={dubBus.sweepDepthMs}
              min={0.5}
              max={10}
              step={0.1}
              onChange={(v) => patch({ sweepDepthMs: v })}
              format={(v) => `${v.toFixed(1)} ms`}
              disabled={dubBus.sweepAmount === 0}
            />
            <Slider
              label="Sweep feedback"
              value={dubBus.sweepFeedback}
              min={0}
              max={0.85}
              step={0.01}
              onChange={(v) => patch({ sweepFeedback: v })}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={dubBus.sweepAmount === 0}
            />
            </>
          ) : (
            <>
            <Slider
              label="Phaser rate"
              value={dubBus.phaserRate}
              min={0.01}
              max={10}
              step={0.01}
              onChange={(v) => patch({ phaserRate: v })}
              format={(v) => `${v.toFixed(2)} Hz`}
              disabled={dubBus.sweepAmount === 0}
            />
            <Slider
              label="Phaser depth"
              value={dubBus.phaserDepth}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patch({ phaserDepth: v })}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={dubBus.sweepAmount === 0}
            />
            <Slider
              label="Phaser stages"
              value={dubBus.phaserStages}
              min={2}
              max={12}
              step={2}
              onChange={(v) => patch({ phaserStages: v })}
              format={(v) => `${v} stages`}
              disabled={dubBus.sweepAmount === 0}
            />
            <Slider
              label="Phaser feedback"
              value={dubBus.phaserFeedback}
              min={-0.95}
              max={0.95}
              step={0.01}
              onChange={(v) => patch({ phaserFeedback: v })}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={dubBus.sweepAmount === 0}
            />
            </>
          )}
          </Section>

          {/* ── Post-echo tape saturation — degrading repeats ───────────── */}
          <Section title="Post-echo saturation">
          <label className="flex items-center gap-2 text-[11px] font-mono text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={dubBus.postEchoSatEnabled}
              onChange={(e) => patch({ postEchoSatEnabled: e.target.checked })}
              className="accent-accent-primary"
            />
            Enable post-echo saturation
          </label>
          <Slider
            label="Drive"
            value={dubBus.postEchoSatDrive}
            min={0.1}
            max={5}
            step={0.1}
            onChange={(v) => patch({ postEchoSatDrive: v })}
            format={(v) => `${v.toFixed(1)}×`}
            disabled={!dubBus.postEchoSatEnabled}
          />
          </Section>

          {/* ── Ring modulator — metallic dub textures ─────────────────── */}
          <Section title="Ring modulator">
          <label className="flex items-center gap-2 text-[11px] font-mono text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={dubBus.ringModEnabled}
              onChange={(e) => patch({ ringModEnabled: e.target.checked })}
              className="accent-accent-primary"
            />
            Enable ring modulator
          </label>
          <Slider
            label="Frequency"
            value={dubBus.ringModFreq}
            min={20}
            max={2000}
            step={1}
            onChange={(v) => patch({ ringModFreq: v })}
            format={(v) => `${Math.round(v)} Hz`}
            disabled={!dubBus.ringModEnabled}
          />
          <Slider
            label="Mix"
            value={dubBus.ringModMix}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ ringModMix: v })}
            format={(v) => `${Math.round(v * 100)}%`}
            disabled={!dubBus.ringModEnabled}
          />
          <Slider
            label="Amount"
            value={dubBus.ringModAmount}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ ringModAmount: v })}
            format={(v) => `${Math.round(v * 100)}%`}
            disabled={!dubBus.ringModEnabled}
          />
          </Section>

          {/* ── Lo-fi / voltage starve — bitcrusher degradation ────────── */}
          <Section title="Lo-fi / voltage starve">
          <label className="flex items-center gap-2 text-[11px] font-mono text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={dubBus.lofiEnabled}
              onChange={(e) => patch({ lofiEnabled: e.target.checked })}
              className="accent-accent-primary"
            />
            Enable lo-fi
          </label>
          <Slider
            label="Bit depth"
            value={dubBus.lofiBits}
            min={1}
            max={16}
            step={1}
            onChange={(v) => patch({ lofiBits: v })}
            format={(v) => `${v} bit`}
            disabled={!dubBus.lofiEnabled}
          />
          </Section>

          {/* ── Club simulation — convolution room sim ───────────────── */}
          <Section title="Club simulation">
          <label className="flex items-center gap-2 text-[11px] font-mono text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={dubBus.clubSimEnabled}
              onChange={(e) => patch({ clubSimEnabled: e.target.checked })}
              className="accent-accent-primary"
            />
            Enable club simulation
          </label>
          <Choice
            label="Room preset"
            value={dubBus.clubSimPreset}
            options={[
              { value: 'smallClub',     label: 'Small Club' },
              { value: 'soundSystem',   label: 'Sound System Dance' },
              { value: 'studioMonitor', label: 'Studio Monitor' },
            ] as const}
            onChange={(v) => patch({ clubSimPreset: v })}
          />
          <Slider
            label="Room mix"
            value={dubBus.clubSimMix}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ clubSimMix: v })}
            format={(v) => `${Math.round(v * 100)}%`}
            disabled={!dubBus.clubSimEnabled}
          />
          </Section>

          {/* ── External feedback loop — mixer as instrument ────────────── */}
          <Section title="External feedback loop">
          <Slider
            label="Feedback gain"
            value={dubBus.extFeedbackGain}
            min={0}
            max={0.85}
            step={0.01}
            onChange={(v) => patch({ extFeedbackGain: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <Slider
            label="Feedback EQ freq"
            value={dubBus.extFeedbackEqFreq}
            min={200}
            max={5000}
            step={10}
            onChange={(v) => patch({ extFeedbackEqFreq: v })}
            format={(v) => `${Math.round(v)} Hz`}
            disabled={dubBus.extFeedbackGain === 0}
          />
          <Slider
            label="Feedback EQ gain"
            value={dubBus.extFeedbackEqGain}
            min={-18}
            max={18}
            step={0.5}
            onChange={(v) => patch({ extFeedbackEqGain: v })}
            format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
            disabled={dubBus.extFeedbackGain === 0}
          />
          <Slider
            label="Feedback EQ Q"
            value={dubBus.extFeedbackEqQ}
            min={0.5}
            max={8}
            step={0.1}
            onChange={(v) => patch({ extFeedbackEqQ: v })}
            format={(v) => v.toFixed(1)}
            disabled={dubBus.extFeedbackGain === 0}
          />
          </Section>

          {/* ── Dub Action settings — how much dub-throw/hold/mute pads inject ── */}
          <Section title="Dub actions (deck taps)">
          <Slider
            label="Deck tap amount"
            value={dubBus.deckTapAmount}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patch({ deckTapAmount: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <Slider
            label="Throw length"
            value={dubBus.throwBeats}
            min={0.125}
            max={4}
            step={0.125}
            onChange={(v) => patch({ throwBeats: v })}
            format={(v) => `${v.toFixed(2)} beats`}
          />
          <Choice
            label="Throw quantize"
            value={dubBus.throwQuantize}
            options={[
              { value: 'off',     label: 'Off (immediate)' },
              { value: '1/16',    label: '1/16 (tight grid)' },
              { value: '1/8',     label: '1/8 (half beat)' },
              { value: 'offbeat', label: 'Offbeat (King Tubby)' },
              { value: 'bar',     label: 'Bar (downbeat)' },
            ] as const}
            onChange={(v) => patch({ throwQuantize: v })}
          />
          <Choice
            label="Siren voice"
            value={dubBus.sirenPreset}
            options={SIREN_VOICE_OPTIONS}
            onChange={(v) => patch({ sirenPreset: v })}
          />
          <Slider
            label="Siren feedback"
            value={dubBus.sirenFeedback}
            min={0.5}
            max={0.95}
            step={0.01}
            onChange={(v) => patch({ sirenFeedback: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <Slider
            label="Filter drop"
            value={dubBus.filterDropHz}
            min={80}
            max={800}
            step={5}
            onChange={(v) => patch({ filterDropHz: v })}
            format={(v) => `${Math.round(v)} Hz`}
          />
          </Section>
          </div>
      </div>
    );
  }

  // Popover mode (default): button that toggles a floating panel
  return (
    <div className="relative" ref={wrapperRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        title="Dub Bus — shared send FX for all pads"
        className={`px-2.5 py-1 text-xs font-mono flex items-center gap-1 rounded border transition-colors ${
          dubBus.enabled
            ? 'bg-accent-primary/10 border-accent-primary text-accent-primary'
            : 'bg-dark-bgSecondary border-dark-border text-text-muted hover:text-text-primary'
        }`}
      >
        <Speaker size={12} />
        Dub Bus{dubBus.enabled ? ' · ON' : ''}
      </button>
      {open && (
        <div
          className="absolute right-0 top-full mt-1 z-50 w-80 bg-dark-bgSecondary border border-dark-border rounded shadow-xl p-3 overflow-y-auto max-h-[80vh]"
          onClick={(e) => e.stopPropagation()}
        >
          <DubBusPanel inline />
        </div>
      )}
    </div>
  );
};
