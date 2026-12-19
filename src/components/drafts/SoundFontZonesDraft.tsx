/**
 * Draft GF-7: SoundFont zone editor. Key and velocity zones on a map, and per zone the sample,
 * root key, tuning and loop, plus extract to sample.
 * A mock: the zones are invented, nothing reads a SoundFont file.
 */
import React, { useState } from 'react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { DemoKnob, DraftNotes, DraftSection, SELECT_CLASS, SolidBadge, noise } from './draftParts';

interface Zone { id: number; sample: string; keyLow: number; keyHigh: number; velLow: number; velHigh: number; root: number; loop: string }

const ZONES: Zone[] = [
  { id: 1, sample: 'Piano A1 soft', keyLow: 21, keyHigh: 40, velLow: 0, velHigh: 79, root: 33, loop: 'sustain' },
  { id: 2, sample: 'Piano A1 hard', keyLow: 21, keyHigh: 40, velLow: 80, velHigh: 127, root: 33, loop: 'sustain' },
  { id: 3, sample: 'Piano C3 soft', keyLow: 41, keyHigh: 59, velLow: 0, velHigh: 79, root: 48, loop: 'sustain' },
  { id: 4, sample: 'Piano C3 hard', keyLow: 41, keyHigh: 59, velLow: 80, velHigh: 127, root: 48, loop: 'sustain' },
  { id: 5, sample: 'Piano C5 soft', keyLow: 60, keyHigh: 83, velLow: 0, velHigh: 63, root: 72, loop: 'none' },
  { id: 6, sample: 'Piano C5 medium', keyLow: 60, keyHigh: 83, velLow: 64, velHigh: 103, root: 72, loop: 'none' },
  { id: 7, sample: 'Piano C5 hard', keyLow: 60, keyHigh: 83, velLow: 104, velHigh: 127, root: 72, loop: 'none' },
  { id: 8, sample: 'Piano C7', keyLow: 84, keyHigh: 108, velLow: 0, velHigh: 127, root: 96, loop: 'none' },
];
// Zone fills: the app's channel palette is the decorative palette here, one colour per sample.
const ZONE_FILL = ['#1d4ed8', '#0e7490', '#15803d', '#0f766e', '#a16207', '#c2410c', '#b91c1c', '#6d28d9'];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const keyName = (k: number) => `${NAMES[Math.round(k) % 12]}${Math.floor(Math.round(k) / 12) - 1}`;
const whole = (v: number) => String(Math.round(v));

const KEY_LOW = 21, KEY_HIGH = 108; // piano range shown on the map
const KEY_W = 11, MAP_H = 150, KEYS_H = 30;
const MAP_W = (KEY_HIGH - KEY_LOW + 1) * KEY_W;
const kx = (k: number) => (k - KEY_LOW) * KEY_W;
const vy = (v: number) => MAP_H - (v / 128) * MAP_H;
const isBlack = (k: number) => [1, 3, 6, 8, 10].includes(k % 12);

const ZoneMap: React.FC<{ selected: Zone; onSelect: (id: number) => void }> = ({ selected, onSelect }) => (
  <div className="flex gap-1.5">
    <div className="flex flex-col justify-between text-[10px] text-text-secondary text-right" style={{ height: MAP_H }}>
      <span>Hard <span className="font-mono">127</span></span><span>Velocity</span><span>Soft <span className="font-mono">0</span></span>
    </div>
    <svg width={MAP_W} height={MAP_H + KEYS_H} className="block rounded border border-dark-border bg-dark-bg" role="img" aria-label="Zone map: keys left to right, velocity bottom to top">
      {ZONES.map((z, i) => {
        const isSel = z.id === selected.id;
        const x = kx(z.keyLow), y = vy(z.velHigh + 1), w = kx(z.keyHigh + 1) - x, h = vy(z.velLow) - y;
        return (
          <g key={z.id} onClick={() => onSelect(z.id)} className="cursor-pointer">
            <rect x={x + 1} y={y + 1} width={w - 2} height={h - 2} rx={2} fill={ZONE_FILL[i]} opacity={isSel ? 1 : 0.8} stroke={isSel ? 'var(--color-text)' : 'none'} strokeWidth={2} />
            <text x={x + 6} y={y + 14} fontSize={10} fill="#ffffff" style={{ pointerEvents: 'none' }}>{z.sample}</text>
            {/* Root key marker */}
            {isSel && <line x1={kx(z.root) + KEY_W / 2} x2={kx(z.root) + KEY_W / 2} y1={y + 2} y2={MAP_H + KEYS_H} stroke="var(--color-text)" strokeDasharray="3 2" />}
          </g>
        );
      })}
      {Array.from({ length: KEY_HIGH - KEY_LOW + 1 }, (_, i) => {
        const k = KEY_LOW + i;
        const inZone = k >= selected.keyLow && k <= selected.keyHigh;
        return (
          <g key={k}>
            <rect x={kx(k)} y={MAP_H} width={KEY_W} height={isBlack(k) ? KEYS_H * 0.6 : KEYS_H} fill={k === selected.root ? 'var(--color-accent)' : isBlack(k) ? '#1b1c1f' : '#e6e7ea'} stroke="#6b6d73" strokeWidth={0.5} opacity={inZone ? 1 : 0.45} />
            {k % 12 === 0 && <text x={kx(k) + 1} y={MAP_H + KEYS_H - 3} fontSize={9} fill="#141518" fontFamily="monospace">{keyName(k)}</text>}
          </g>
        );
      })}
    </svg>
  </div>
);

const Waveform: React.FC<{ zone: Zone; loopStart: number; loopEnd: number }> = ({ zone, loopStart, loopEnd }) => {
  const W = 520, H = 84;
  const d = Array.from({ length: 260 }, (_, i) => {
    const amp = Math.exp(-i / 110) * (0.35 + 0.65 * noise(i * 3 + zone.id));
    return `M${i * 2},${H / 2 - amp * H * 0.45}V${H / 2 + amp * H * 0.45}`;
  }).join('');
  const looped = zone.loop !== 'none';
  return (
    <svg width={W} height={H} className="block rounded border border-dark-border bg-dark-bg" role="img" aria-label="Sample waveform with loop points">
      {looped && <rect x={(loopStart / 100) * W} width={Math.max(0, ((loopEnd - loopStart) / 100) * W)} y={0} height={H} fill="var(--color-bg-active)" />}
      <path d={d} stroke="var(--color-accent)" strokeWidth={1} />
      {looped && [loopStart, loopEnd].map((p, i) => <line key={i} x1={(p / 100) * W} x2={(p / 100) * W} y1={0} y2={H} stroke="var(--color-success)" strokeWidth={1.5} />)}
    </svg>
  );
};

const LOOP_OPTIONS = [
  { value: 'none', label: 'No loop' },
  { value: 'sustain', label: 'Loop while the key is held' },
  { value: 'always', label: 'Loop also after release' },
];
const SAMPLE_OPTIONS = ZONES.map((z) => ({ value: z.sample, label: z.sample }));

const SoundFontZonesDraft: React.FC = () => {
  const [selectedId, setSelectedId] = useState(3);
  const [loops, setLoops] = useState<Record<number, string>>({});
  const [samples, setSamples] = useState<Record<number, string>>({});
  const [loopPoints, setLoopPoints] = useState({ start: 46, end: 78 });
  const [extracted, setExtracted] = useState<string | null>(null);
  const base = ZONES.find((z) => z.id === selectedId) ?? ZONES[0];
  const zone: Zone = { ...base, loop: loops[base.id] ?? base.loop, sample: samples[base.id] ?? base.sample };
  const select = (id: number) => { setSelectedId(id); setExtracted(null); };

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-text-secondary">SoundFont</span>
        <span className="text-[11px] text-text-primary">Concert Grand</span>
        <CustomSelect value="0" onChange={() => {}} prefix="Preset" options={[{ value: '0', label: '000 Grand Piano' }, { value: '1', label: '001 Bright Piano' }]} className={`${SELECT_CLASS} w-52`} />
        <span className="text-[11px] text-text-secondary"><span className="font-mono">{ZONES.length}</span> zones in this preset</span>
      </div>
      <DraftSection title="Zone map" tradeOff="Keys run left to right, velocity bottom to top. Click a zone to edit it below; the dashed line is its root key.">
        <ZoneMap selected={zone} onSelect={select} />
      </DraftSection>
      {/* key: a new zone gets fresh knobs at its own values */}
      <DraftSection key={zone.id} title={`Zone ${zone.id}: ${zone.sample}`} tradeOff="Every value of the selected zone. Knobs stay in place for every zone.">
        <div className="flex gap-6 items-start flex-wrap">
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-text-primary">Range</span>
            <div className="flex gap-3">
              <DemoKnob label="Lowest key" initial={zone.keyLow} min={0} max={127} step={1} size="sm" formatValue={keyName} />
              <DemoKnob label="Highest key" initial={zone.keyHigh} min={0} max={127} step={1} size="sm" formatValue={keyName} />
              <DemoKnob label="Lowest velocity" initial={zone.velLow} min={0} max={127} step={1} size="sm" formatValue={whole} />
              <DemoKnob label="Highest velocity" initial={zone.velHigh} min={0} max={127} step={1} size="sm" formatValue={whole} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-text-primary">Pitch</span>
            <div className="flex gap-3">
              <DemoKnob label="Root key" initial={zone.root} min={0} max={127} step={1} size="sm" formatValue={keyName} />
              <DemoKnob label="Semitones" initial={0} min={-24} max={24} step={1} bipolar size="sm" formatValue={whole} />
              <DemoKnob label="Cents" initial={-4} min={-100} max={100} step={1} bipolar size="sm" formatValue={whole} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-text-primary">Sample and loop</span>
            <div className="flex gap-2">
              <CustomSelect value={zone.sample} onChange={(v) => setSamples((s) => ({ ...s, [zone.id]: v }))} prefix="Sample" options={SAMPLE_OPTIONS} className={`${SELECT_CLASS} w-56`} />
              <CustomSelect value={zone.loop} onChange={(v) => setLoops((l) => ({ ...l, [zone.id]: v }))} options={LOOP_OPTIONS} className={`${SELECT_CLASS} w-56`} />
            </div>
            <div className="flex gap-3 items-start">
              <Waveform zone={zone} loopStart={loopPoints.start} loopEnd={loopPoints.end} />
              <DemoKnob label="Loop start" initial={loopPoints.start} min={0} max={100} unit="%" size="sm" formatValue={whole} onValue={(v) => setLoopPoints((p) => ({ ...p, start: v }))} />
              <DemoKnob label="Loop end" initial={loopPoints.end} min={0} max={100} unit="%" size="sm" formatValue={whole} onValue={(v) => setLoopPoints((p) => ({ ...p, end: v }))} />
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="primary" className="font-normal" onClick={() => setExtracted(`New sample instrument 0A "${zone.sample}", root ${keyName(zone.root)}, loop kept`)}>Extract to sample</Button>
              <span className="text-[10px] text-text-secondary">Makes a normal sample instrument from this zone. The SoundFont stays as it is.</span>
              {extracted && <SolidBadge tone="success">{extracted}</SolidBadge>}
            </div>
          </div>
        </div>
      </DraftSection>
      <DraftNotes
        exists={[
          'The SoundFont instrument plays .sf2 files and has an editor with preset, bank, drum kits, transpose, reverb, chorus, gain and polyphony.',
          'Imported SoundFonts are kept in the browser and embedded in the song on export.',
          'No zone view and no zone data on the app side: the file is handed whole to the player. I found no zone code in src/engine/fluidsynth by search.',
        ]}
        questions={[
          'Do zone edits change the SoundFont inside the song only (as drawn), or can the edited SoundFont be exported as a file too?',
          'Extract: one zone to one sample instrument (as drawn), or also all zones of a preset to one multi-sample instrument?',
          'Drag zone edges on the map with the mouse, or knobs only as drawn?',
          'Are envelope and filter per zone in scope, or only range, pitch, loop and sample as you listed?',
          'Can zones be added and deleted, or only changed?',
        ]}
      />
    </>
  );
};

export default SoundFontZonesDraft;
