/**
 * SoundFontZoneEditor - key and velocity zones of a SoundFont instrument on a map, and per zone the range,
 * root key, tuning, sample and loop, plus extract to sample. Presentation only: the zones come from
 * useSoundFontZones, edits and extract go through lib/soundfont/zoneEditActions (undo, saved with the song).
 */
import React, { useMemo, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { notify } from '@stores/useNotificationStore';
import type { FluidSynthConfig } from '@/engine/fluidsynth/FluidSynthSynth';
import { useSoundFontZones } from '@/hooks/useSoundFontZones';
import { extractSf2Zone, sf2SampleOptions, type Sf2, type Sf2LoopMode, type Sf2Zone, type Sf2ZoneEdit } from '@/lib/soundfont/sf2Zones';
import { editSoundFontZone, extractSoundFontZone, keyName } from '@/lib/soundfont/zoneEditActions';

// Zone fills: a decorative palette like the channel colours, one colour per zone
const ZONE_FILL = ['#1d4ed8', '#0e7490', '#15803d', '#0f766e', '#a16207', '#c2410c', '#b91c1c', '#6d28d9'];
const KEY_W = 9, MAP_H = 150, KEYS_H = 30, MAP_W = 128 * KEY_W;
const kx = (k: number) => k * KEY_W;
const vy = (v: number) => MAP_H - (v / 128) * MAP_H;
const isBlack = (k: number) => [1, 3, 6, 8, 10].includes(k % 12);
const whole = (v: number) => String(Math.round(v));

const SELECT = 'bg-dark-bgTertiary text-text-primary border border-dark-borderLight rounded px-2 py-1 text-[11px]';
const GROUP_TITLE = 'text-[11px] font-medium text-text-primary';

const LOOP_OPTIONS: Array<{ value: Sf2LoopMode; label: string }> = [
  { value: 'none', label: 'No loop' },
  { value: 'sustain', label: 'Loop while the key is held' },
  { value: 'always', label: 'Loop also after release' },
];

const ZoneMap: React.FC<{ zones: Sf2Zone[]; selected: number; onSelect: (index: number) => void }> = ({ zones, selected, onSelect }) => {
  const zone = zones[selected];
  return (
    <div className="flex gap-1.5">
      <div className="flex flex-col justify-between text-[10px] text-text-secondary text-right shrink-0" style={{ height: MAP_H }}>
        <span>Hard <span className="font-mono">127</span></span><span>Velocity</span><span>Soft <span className="font-mono">0</span></span>
      </div>
      {/* The map is wider than a phone: it scrolls sideways, the fields stay below */}
      <div className="overflow-x-auto min-w-0">
        <svg width={MAP_W} height={MAP_H + KEYS_H} className="block rounded border border-dark-border bg-dark-bg" role="img" aria-label="Zone map: keys left to right, velocity bottom to top">
          {zones.map((z, i) => {
            const isSel = i === selected;
            const x = kx(z.keyLow), y = vy(z.velHigh + 1), w = kx(z.keyHigh + 1) - x, h = vy(z.velLow) - y;
            return (
              <g key={`${z.id}:${i}`} onClick={() => onSelect(i)} className="cursor-pointer" data-testid={`soundfont-zone-${z.id}`}>
                {/* Overlapping zones sound together: see-through fills keep every one of them visible */}
                <rect x={x + 1} y={y + 1} width={Math.max(1, w - 2)} height={Math.max(1, h - 2)} rx={2} fill={ZONE_FILL[i % ZONE_FILL.length]} opacity={isSel ? 1 : 0.6} stroke={isSel ? 'var(--color-text)' : 'none'} strokeWidth={2} />
                {w > 40 && <text x={x + 6} y={y + 14} fontSize={10} fill="#ffffff" style={{ pointerEvents: 'none' }}>{z.sampleName.slice(0, Math.floor(w / 6))}</text>}
              </g>
            );
          })}
          {zone && <line x1={kx(zone.rootKey) + KEY_W / 2} x2={kx(zone.rootKey) + KEY_W / 2} y1={vy(zone.velHigh + 1) + 2} y2={MAP_H + KEYS_H} stroke="var(--color-text)" strokeDasharray="3 2" style={{ pointerEvents: 'none' }} />}
          {Array.from({ length: 128 }, (_, k) => (
            <g key={k}>
              <rect x={kx(k)} y={MAP_H} width={KEY_W} height={isBlack(k) ? KEYS_H * 0.6 : KEYS_H} fill={zone && k === zone.rootKey ? 'var(--color-accent)' : isBlack(k) ? '#1b1c1f' : '#e6e7ea'} stroke="#6b6d73" strokeWidth={0.5} opacity={zone && k >= zone.keyLow && k <= zone.keyHigh ? 1 : 0.45} />
              {k % 12 === 0 && <text x={kx(k) + 1} y={MAP_H + KEYS_H - 3} fontSize={8} fill="#141518" fontFamily="monospace">{keyName(k)}</text>}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
};

const WAVE_W = 520, WAVE_H = 84;

const Waveform: React.FC<{ sf: Sf2; zone: Sf2Zone }> = ({ sf, zone }) => {
  // The zone's real sample data, one min/max column per pixel
  const path = useMemo(() => {
    const { pcm } = extractSf2Zone(sf, zone);
    const per = Math.max(1, pcm.length / WAVE_W);
    let d = '';
    for (let x = 0; x < WAVE_W && x * per < pcm.length; x++) {
      let lo = 0, hi = 0;
      for (let i = Math.floor(x * per); i < Math.min(pcm.length, Math.floor((x + 1) * per) + 1); i++) { if (pcm[i] < lo) lo = pcm[i]; if (pcm[i] > hi) hi = pcm[i]; }
      d += `M${x},${(WAVE_H / 2 - (hi / 32768) * (WAVE_H / 2)).toFixed(1)}V${(WAVE_H / 2 - (lo / 32768) * (WAVE_H / 2) + 0.5).toFixed(1)}`;
    }
    return d;
    // The sample data depends on the file, the sample and its start, not on the other zone values
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sf.lists[1], zone.sampleId, zone.sampleStart, zone.length]);
  const looped = zone.loopMode !== 'none' && zone.length > 0;
  const px = (frame: number) => (frame / Math.max(1, zone.length)) * WAVE_W;
  return (
    <svg viewBox={`0 0 ${WAVE_W} ${WAVE_H}`} preserveAspectRatio="none" className="block rounded border border-dark-border bg-dark-bg w-full max-w-[520px] h-[84px]" role="img" aria-label="Sample waveform with loop points">
      {looped && <rect x={px(zone.loopStart)} width={Math.max(0, px(zone.loopEnd) - px(zone.loopStart))} y={0} height={WAVE_H} fill="var(--color-bg-active)" />}
      <path d={path} stroke="var(--color-accent)" strokeWidth={1} />
      {looped && [zone.loopStart, zone.loopEnd].map((p, i) => <line key={i} x1={px(p)} x2={px(p)} y1={0} y2={WAVE_H} stroke="var(--color-success)" strokeWidth={1.5} />)}
    </svg>
  );
};

export interface SoundFontZoneEditorProps {
  instrumentId: number;
  config: FluidSynthConfig;
}

export const SoundFontZoneEditor: React.FC<SoundFontZoneEditorProps> = ({ instrumentId, config }) => {
  const { sf, zones, error } = useSoundFontZones(config);
  const [picked, setPicked] = useState(0);
  const selected = Math.min(picked, Math.max(0, zones.length - 1));
  const zone: Sf2Zone | undefined = zones[selected];
  const sampleOptions = useMemo(() => (sf ? sf2SampleOptions(sf).map((s) => ({ value: String(s.id), label: s.name || `Sample ${s.id}` })) : []), [sf]);
  const fontName = config.userSoundFont?.name ?? (config.soundFont === 'gm' ? 'General MIDI SoundFont' : 'Built-in SoundFont');

  const frame = 'col-span-full p-2 rounded border bg-dark-bgSecondary border-dark-border flex flex-col gap-2';
  if (error) return <div className={frame}><span className="text-[11px] text-accent-error">Zones: {error}</span></div>;
  if (!sf) return <div className={frame}><span className="text-[11px] text-text-secondary">Reading the zones of the SoundFont...</span></div>;
  if (!zone) return <div className={frame}><span className="text-[11px] text-text-secondary">{fontName} has no zones for bank {config.bank ?? 0}, program {config.program ?? 0}.</span></div>;

  const edit = (patch: Sf2ZoneEdit) => editSoundFontZone(instrumentId, zone.id, patch);
  const knob = (label: string, field: keyof Sf2ZoneEdit & keyof Sf2Zone, min: number, max: number, format: (v: number) => string, bipolar = false) => (
    <Knob label={label} value={zone[field] as number} min={min} max={max} step={1} size="sm" tone="primary" bipolar={bipolar} formatValue={format}
      onChange={(v) => { if (Math.round(v) !== zone[field]) edit({ [field]: Math.round(v) }); }} />
  );
  const extract = () => {
    const id = extractSoundFontZone(sf, zone);
    if (id >= 0) notify.success(`New sample instrument "${zone.sampleName}", root ${keyName(zone.rootKey)}${zone.loopMode !== 'none' ? ', loop kept' : ''}`);
    else notify.error('No free instrument slot for the sample');
  };

  return (
    <div className={frame} data-testid="soundfont-zone-editor">
      <div className="flex items-center gap-2 flex-wrap">
        <h3 className="text-[11px] font-medium text-text-primary">Zones</h3>
        <span className="text-[11px] text-text-secondary">{fontName}</span>
        <span className="text-[11px] text-text-secondary"><span className="font-mono">{zones.length}</span> zones in this preset</span>
        <CustomSelect value={String(selected)} onChange={(v) => setPicked(parseInt(v, 10))} prefix="Zone" className={`${SELECT} w-64`}
          options={zones.map((z, i) => ({ value: String(i), label: `${i + 1}: ${z.sampleName} (${keyName(z.keyLow)} to ${keyName(z.keyHigh)})` }))} />
      </div>
      <ZoneMap zones={zones} selected={selected} onSelect={setPicked} />
      <div className="flex gap-6 items-start flex-wrap">
        <div className="flex flex-col gap-2">
          <span className={GROUP_TITLE}>Range</span>
          <div className="flex gap-3 flex-wrap">
            {knob('Lowest key', 'keyLow', 0, 127, keyName)}
            {knob('Highest key', 'keyHigh', 0, 127, keyName)}
            {knob('Lowest velocity', 'velLow', 0, 127, whole)}
            {knob('Highest velocity', 'velHigh', 0, 127, whole)}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className={GROUP_TITLE}>Pitch</span>
          <div className="flex gap-3 flex-wrap">
            {knob('Root key', 'rootKey', 0, 127, keyName)}
            {knob('Semitones', 'semitones', -24, 24, whole, true)}
            {knob('Cents', 'cents', -99, 99, whole, true)}
          </div>
        </div>
        <div className="flex flex-col gap-2 min-w-0 max-w-full">
          <span className={GROUP_TITLE}>Sample and loop</span>
          <div className="flex gap-2 flex-wrap">
            <CustomSelect value={String(zone.sampleId)} onChange={(v) => edit({ sampleId: parseInt(v, 10) })} prefix="Sample" options={sampleOptions} className={`${SELECT} w-56`} />
            <CustomSelect value={zone.loopMode} onChange={(v) => edit({ loopMode: v as Sf2LoopMode })} options={LOOP_OPTIONS} className={`${SELECT} w-56`} />
          </div>
          <div className="flex gap-3 items-start flex-wrap">
            <Waveform sf={sf} zone={zone} />
            {knob('Loop start', 'loopStart', 0, Math.max(1, zone.length), whole)}
            {knob('Loop end', 'loopEnd', 0, Math.max(1, zone.length), whole)}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="primary" className="font-normal" onClick={extract}>Extract to sample</Button>
            <span className="text-[10px] text-text-secondary">Makes a normal sample instrument from this zone. The SoundFont stays as it is.</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SoundFontZoneEditor;
