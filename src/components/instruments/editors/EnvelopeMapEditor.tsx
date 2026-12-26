/**
 * Volume and panning envelopes and the note-to-sample map of a sample instrument, for the normal instrument editor.
 * It edits the same stored envelopes and map as the FastTracker 2 view, so each shows the other's changes.
 */
import React, { useId, useRef, useState } from 'react';
import * as Tone from 'tone';
import type { InstrumentConfig } from '@typedefs/instrument';
import { CHANNEL_COLORS, type EnvelopePoints } from '@typedefs/tracker';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { getToneEngine } from '@engine/ToneEngine';
import { keyVoiceConfig, mappedSampleConfig } from '@engine/keyVoiceConfig';
import { playsInstrumentEdits } from '@engine/libopenmpt/OpenMPTEditBridge';
import { xmNoteToNoteName } from '@engine/replayer/PeriodTables';
import { XM_MAP_SIZE, XM_MAX_ENVELOPE_POINTS } from '@lib/import/formats/xmInstrumentBody';
import {
  addPoint, fitEnvelope, flatEnvelope, mapKeys, MAX_ENVELOPE_TICK, movePoint, removePoint,
  scaleEnvelope, setLoopEnd, toggleSustain, type EnvelopeKind,
} from '@lib/instruments/envelopeTools';
import { commitInstrumentMetadata, copiedEnvelope, copyEnvelope, loadShapes, storeShape } from '@lib/instruments/instrumentEdits';

const LABEL = 'text-[10px] text-text-secondary';
const TITLE = 'text-[11px] text-text-primary';

// Drawing units of the envelope: two per tick, two per level step, with a margin that keeps the end points whole.
const UNIT = 2;
const MARGIN = 10;
const WIDTH = MAX_ENVELOPE_TICK * UNIT + 2 * MARGIN;
const HEIGHT = 64 * UNIT + 2 * MARGIN;
/** How near a press must be to take a point, in screen pixels: a finger's reach. */
const GRAB_PIXELS = 16;

const pointX = (tick: number): number => MARGIN + tick * UNIT;
const pointY = (value: number): number => HEIGHT - MARGIN - value * UNIT;

interface EnvelopeEditorProps { instrumentId: number; kind: EnvelopeKind; stored: EnvelopePoints | undefined }

const EnvelopeEditor: React.FC<EnvelopeEditorProps> = ({ instrumentId, kind, stored }) => {
  const saved = stored?.points?.length ? stored : flatEnvelope(kind);
  const [draft, setDraft] = useState<EnvelopePoints | null>(null);
  const [selected, setSelected] = useState(0);
  const [slot, setSlot] = useState(0);
  const [shapes, setShapes] = useState(() => loadShapes(kind));
  const [time, setTime] = useState(100);
  const [level, setLevel] = useState(100);
  const drag = useRef<{ env: EnvelopePoints; index: number } | null>(null);
  const titleId = useId();

  const env = draft ?? saved;
  const point = Math.min(selected, env.points.length - 1);
  const name = kind === 'volume' ? 'Volume Envelope' : 'Panning Envelope';

  const commit = (label: string, next: EnvelopePoints): void => {
    if (JSON.stringify(next) === JSON.stringify(saved)) return;
    // Any edit of an envelope that is off switches it on, in the same undo step: a drawn shape must be heard.
    if (!saved.enabled) next = { ...next, enabled: true };
    commitInstrumentMetadata(instrumentId, label, kind === 'volume' ? { originalEnvelope: next } : { panningEnvelope: next });
  };

  const locate = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = box.width ? WIDTH / box.width : 1;
    const x = (e.clientX - box.left) * scale, y = (e.clientY - box.top) * scale;
    return { x, y, scale, tick: (x - MARGIN) / UNIT, value: (HEIGHT - MARGIN - y) / UNIT };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>): void => {
    const at = locate(e);
    let index = -1, nearest = GRAB_PIXELS * at.scale;
    saved.points.forEach((p, i) => {
      const distance = Math.hypot(pointX(p.tick) - at.x, pointY(p.value) - at.y);
      if (distance <= nearest) { nearest = distance; index = i; }
    });
    let next = saved;
    if (index < 0) ({ env: next, index } = addPoint(saved, at.tick, at.value, kind));
    if (index < 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { env: next, index };
    setSelected(index);
    setDraft(next);
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (!drag.current) return;
    const at = locate(e);
    drag.current.env = movePoint(drag.current.env, drag.current.index, at.tick, at.value, kind);
    setDraft(drag.current.env);
  };
  const endDrag = (keep: boolean): void => {
    const done = drag.current;
    drag.current = null;
    setDraft(null);
    if (done && keep) commit(`Edit ${name}`, done.env);
  };

  const removeSelected = (): void => {
    commit('Remove Envelope Point', removePoint(saved, point));
    setSelected(Math.max(0, point - 1));
  };
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const step = e.shiftKey ? 8 : 1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const move = moves[e.key];
    const p = saved.points[point]!;
    if (move) commit(`Edit ${name}`, movePoint(saved, point, p.tick + move[0], p.value + move[1], kind));
    else if (e.key === 'Delete' || e.key === 'Backspace') removeSelected();
    else if (e.key === 'PageUp') setSelected(Math.max(0, point - 1));
    else if (e.key === 'PageDown') setSelected(Math.min(saved.points.length - 1, point + 1));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const current = env.points[point]!;
  const line = env.points.map((p) => `${pointX(p.tick)},${pointY(p.value)}`).join(' ');
  const hasLoop = env.loopStartPoint !== null && env.loopEndPoint !== null;
  const loopFrom = hasLoop ? pointX(env.points[env.loopStartPoint!]?.tick ?? 0) : 0;
  const loopTo = hasLoop ? pointX(env.points[env.loopEndPoint!]?.tick ?? 0) : 0;

  return (
    <section aria-labelledby={titleId} className="bg-dark-bgSecondary border border-dark-border rounded p-3 space-y-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={titleId} className={TITLE}>{name}</h4>
        <Toggle label="On" value={env.enabled} size="sm" onChange={(enabled) => commit(`Switch ${name}`, { ...saved, enabled })} />
      </div>

      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="block w-full bg-dark-bg border border-dark-border rounded touch-none cursor-crosshair focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary"
        role="application"
        tabIndex={0}
        aria-label={`${name}. Arrow keys move the selected point, Page Up and Page Down select another, Delete removes it.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
        onDoubleClick={removeSelected}
        onKeyDown={onKeyDown}
      >
        <g className="text-dark-borderLight" stroke="currentColor" strokeWidth={0.5}>
          {[0, 16, 32, 48, 64].map((v) => <line key={v} x1={MARGIN} x2={WIDTH - MARGIN} y1={pointY(v)} y2={pointY(v)} />)}
        </g>
        {hasLoop && (
          <g className="text-accent-secondary" data-mark="loop">
            <rect x={loopFrom} y={0} width={loopTo - loopFrom} height={HEIGHT} fill="currentColor" opacity={0.15} />
            <line x1={loopFrom} x2={loopFrom} y1={0} y2={HEIGHT} stroke="currentColor" />
            <line x1={loopTo} x2={loopTo} y1={0} y2={HEIGHT} stroke="currentColor" />
          </g>
        )}
        {env.sustainPoint !== null && (
          <line data-mark="sustain" className="text-accent-warning" stroke="currentColor" strokeDasharray="4 3"
            x1={pointX(env.points[env.sustainPoint]?.tick ?? 0)} x2={pointX(env.points[env.sustainPoint]?.tick ?? 0)} y1={0} y2={HEIGHT} />
        )}
        <g className={env.enabled ? 'text-accent-primary' : 'text-text-muted'}>
          <polyline points={line} fill="none" stroke="currentColor" strokeWidth={1.5} />
          {env.points.map((p, i) => (
            <circle key={i} cx={pointX(p.tick)} cy={pointY(p.value)} r={i === point ? 5 : 3.5} fill="currentColor" className={i === point ? 'text-accent-highlight' : undefined} />
          ))}
        </g>
      </svg>

      <p className={LABEL}>
        Point <span className="font-mono">{point + 1}</span> of <span className="font-mono">{env.points.length}</span>,
        tick <span className="font-mono">{current.tick}</span>, level <span className="font-mono">{kind === 'panning' ? current.value - 32 : current.value}</span>
        {env.points.length >= XM_MAX_ENVELOPE_POINTS && '. The envelope is full.'}
      </p>

      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" aria-pressed={env.sustainPoint === point} variant={env.sustainPoint === point ? 'primary' : 'default'}
          title="Hold the envelope at the selected point until the note is released"
          onClick={() => commit('Set Sustain Point', toggleSustain(saved, point))}>Sustain Here</Button>
        <Button size="sm" onClick={() => commit('Set Envelope Loop', setLoopEnd(saved, 'start', point))}>Loop Start</Button>
        <Button size="sm" onClick={() => commit('Set Envelope Loop', setLoopEnd(saved, 'end', point))}>Loop End</Button>
        <Button size="sm" disabled={!hasLoop} onClick={() => commit('Remove Envelope Loop', { ...saved, loopStartPoint: null, loopEndPoint: null })}>Remove Loop</Button>
        <Button size="sm" disabled={point === 0 || env.points.length <= 2} onClick={removeSelected}>Remove Point</Button>
        <Button size="sm" title="Copy this envelope; paste it here or in another instrument" onClick={() => copyEnvelope(saved)}>Copy</Button>
        <Button size="sm" onClick={() => { const c = copiedEnvelope(); if (c) commit('Paste Envelope', fitEnvelope(c, kind)); }}>Paste</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <CustomSelect
          value={String(slot)}
          onChange={(v) => setSlot(Number(v))}
          options={shapes.map((s, i) => ({ value: String(i), label: `${i + 1}. ${s.name}` }))}
          title="Stored shapes"
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-xs px-2 py-1"
        />
        <Button size="sm" onClick={() => commit('Use Stored Envelope', fitEnvelope(shapes[slot]!.env, kind))}>Use Shape</Button>
        <Button size="sm" title="Keep this envelope in the chosen slot" onClick={() => { storeShape(kind, slot, { name: 'My shape', env: saved }); setShapes(loadShapes(kind)); }}>Store Shape</Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Knob label="Time" unit="%" size="sm" min={10} max={400} step={1} defaultValue={100} value={time} onChange={(v) => setTime(Math.round(v))} />
        <Knob label="Level" unit="%" size="sm" min={0} max={400} step={1} defaultValue={100} value={level} onChange={(v) => setLevel(Math.round(v))} />
        <Button size="sm" onClick={() => { commit('Scale Envelope', scaleEnvelope(saved, time / 100, level / 100, kind)); setTime(100); setLevel(100); }}>Scale</Button>
      </div>
    </section>
  );
};

const SAMPLE_COLORS = CHANNEL_COLORS.filter((c) => c !== null);
const KEY_WIDTH = 16;
const KEY_HEIGHT = 72;
const BLACK_HEIGHT = 44;
const BLACK_WIDTH = 10;
/** White keys left of each semitone of an octave; a black key sits on the line after them. */
const WHITES_BEFORE = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];
const IS_BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
const WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const BOARD_WIDTH = (XM_MAP_SIZE / 12) * 7 * KEY_WIDTH;

const keyX = (key: number): number =>
  (Math.floor(key / 12) * 7 + WHITES_BEFORE[key % 12]!) * KEY_WIDTH - (IS_BLACK[key % 12] ? BLACK_WIDTH / 2 : 0);

/** The key under a place on the drawn keyboard. */
export function keyAt(x: number, y: number): number {
  const inside = Math.max(0, Math.min(BOARD_WIDTH - 1, x));
  const white = Math.floor(inside / KEY_WIDTH);
  const key = Math.floor(white / 7) * 12 + WHITE_SEMITONES[white % 7]!;
  if (y < BLACK_HEIGHT) {
    for (const near of [key - 1, key + 1]) {
      if (near >= 0 && near < XM_MAP_SIZE && IS_BLACK[near % 12] && inside >= keyX(near) && inside < keyX(near) + BLACK_WIDTH) return near;
    }
  }
  return key;
}

const KeyMap: React.FC<{ instrument: InstrumentConfig }> = ({ instrument }) => {
  const meta = instrument.metadata;
  const samples = meta?.multiSamples ?? [];
  const [chosen, setChosen] = useState(0);
  const [draft, setDraft] = useState<number[] | null>(null);
  const drag = useRef<{ map: number[]; key: number; off: () => void } | null>(null);
  const titleId = useId();

  const map = draft ?? mapKeys(meta?.sampleMap, 0, -1, 0);
  const many = samples.length > 1;

  const paint = (from: number, to: number): void => {
    const d = drag.current!;
    d.key = to;
    if (!many) return;
    d.map = mapKeys(d.map, from, to, chosen);
    setDraft(d.map);
  };
  const keyOf = (e: React.PointerEvent<SVGSVGElement>): number => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = box.width ? BOARD_WIDTH / box.width : 1;
    return keyAt((e.clientX - box.left) * scale, (e.clientY - box.top) * scale);
  };
  /** Play the pressed key as it is mapped now, through the engine the test keyboard uses. Returns the release. */
  const play = (key: number, sampleMap: number[]): (() => void) => {
    const note = xmNoteToNoteName(key + 1);
    const config = mappedSampleConfig(keyVoiceConfig({ ...instrument, metadata: { ...meta, sampleMap } }), note);
    const engine = getToneEngine();
    let held = true;
    void engine.ensureInstrumentReady(config).then(() => {
      if (held) engine.triggerNoteAttack(config.id, note, Tone.now(), 0.8, config);
    }).catch((err) => console.warn('[EnvelopeMapEditor] could not play the key', err));
    return () => { held = false; engine.triggerNoteRelease(config.id, note, Tone.now(), config); };
  };
  const end = (keep: boolean): void => {
    const d = drag.current;
    drag.current = null;
    setDraft(null);
    d?.off();
    if (d && keep && many && d.map.some((s, key) => s !== (meta?.sampleMap?.[key] ?? 0))) {
      commitInstrumentMetadata(instrument.id, 'Edit Sample Map', { sampleMap: d.map });
    }
  };

  const keys = Array.from({ length: XM_MAP_SIZE }, (_, key) => key);
  const drawKey = (key: number): React.ReactElement => {
    const black = IS_BLACK[key % 12]!;
    const sample = map[key]!;
    return (
      <rect key={key} data-key={key} data-sample={sample} x={keyX(key)} y={0}
        width={black ? BLACK_WIDTH : KEY_WIDTH} height={black ? BLACK_HEIGHT : KEY_HEIGHT}
        fill={SAMPLE_COLORS[sample % SAMPLE_COLORS.length]} className="text-dark-bg" stroke="currentColor" strokeWidth={black ? 2 : 1}
        style={black ? { filter: 'brightness(0.55)' } : undefined}>
        <title>{`${xmNoteToNoteName(key + 1)}: sample ${sample + 1}`}</title>
      </rect>
    );
  };

  return (
    <section aria-labelledby={titleId} className="bg-dark-bgSecondary border border-dark-border rounded p-3 space-y-2 min-w-0">
      <h4 id={titleId} className={TITLE}>Sample Map</h4>
      <p className={LABEL}>
        {many ? 'Choose a sample, then drag over the keys it plays. A key also sounds when you press it.' : 'This instrument has one sample, and every key plays it. An .xi file or an .xm song can bring more.'}
      </p>
      {many && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Samples">
          {samples.map((s, i) => (
            <Button key={i} size="sm" variant={i === chosen ? 'primary' : 'default'} aria-pressed={i === chosen} onClick={() => setChosen(i)}
              icon={<span className="inline-block w-3 h-3 rounded-sm" style={{ backgroundColor: SAMPLE_COLORS[i % SAMPLE_COLORS.length] }} />}>
              {`${i + 1}. ${s.name || (i === 0 && meta?.sampleName) || ''}`.trimEnd()}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => commitInstrumentMetadata(instrument.id, 'Edit Sample Map', { sampleMap: mapKeys(undefined, 0, XM_MAP_SIZE - 1, chosen) })}>All Keys</Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <div style={{ width: BOARD_WIDTH }}>
          <svg width={BOARD_WIDTH} height={KEY_HEIGHT} className="block touch-none cursor-pointer" role="img" aria-label="Keyboard showing which sample each key plays"
            onPointerDown={(e) => {
              const key = keyOf(e);
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { map, key, off: () => {} };
              paint(key, key);
              drag.current.off = play(key, drag.current.map);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              const key = d && keyOf(e);
              if (d && key !== null && key !== d.key) paint(d.key, key);
            }}
            onPointerUp={() => end(true)}
            onPointerCancel={() => end(false)}>
            {keys.filter((k) => !IS_BLACK[k % 12]).map(drawKey)}
            {keys.filter((k) => IS_BLACK[k % 12]).map(drawKey)}
          </svg>
          {/* Outside the keys, so a finger can scroll the keyboard here. */}
          <div className="flex h-6 items-center">
            {Array.from({ length: XM_MAP_SIZE / 12 }, (_, octave) => (
              <span key={octave} style={{ width: 7 * KEY_WIDTH }} className="text-[10px] font-mono text-text-muted">{xmNoteToNoteName(octave * 12 + 1)}</span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

/** `part` shows one half (a page of the sample editor); without it both show. */
export const EnvelopeMapEditor: React.FC<{ instrument: InstrumentConfig; part?: 'envelopes' | 'map' }> = ({ instrument, part }) => (
  <div className="space-y-3">
    {!playsInstrumentEdits() && (
      <p className="text-[11px] text-accent-warning" role="note">
        This song's format cannot take envelope and sample map edits yet. You hear them on the keyboard and in a saved .xi file, not in the song.
      </p>
    )}
    {part !== 'map' && (
      <div className="grid gap-3 lg:grid-cols-2">
        <EnvelopeEditor instrumentId={instrument.id} kind="volume" stored={instrument.metadata?.originalEnvelope} />
        <EnvelopeEditor instrumentId={instrument.id} kind="panning" stored={instrument.metadata?.panningEnvelope} />
      </div>
    )}
    {part !== 'envelopes' && <KeyMap instrument={instrument} />}
  </div>
);
