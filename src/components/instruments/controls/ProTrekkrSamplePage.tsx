/**
 * ProTrekkrSamplePage - the sample side of the ProTrekkr instrument editor: per-split waveform,
 * loop type and points, base note, finetune, amplify and fade decay; per-instrument default volume
 * and beat sync. Length and channel count are read-only (the shim never resizes the PCM).
 *
 * ProTrekkr has no sample envelopes and no per-sample panning; neither is shown.
 *
 * Values live in instrument.parameters: the ptk_param names (sample_vol, basenote_<s>) and the
 * field-table keys `sample.<field>.<split>` / `sample.<field>` (protrekkrGridWasm.ts readProTrekkrParams),
 * so import, export and the live engine all use the same single path. The waveform is read from the
 * song file through the grid module (ptk_sample_pcm) and drawn by the shared drawSampleWaveform.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { ParamSection, ParamKnobCell, PARAM_LABEL as LABEL } from '@components/instruments/shared';
import { useFormatStore } from '@stores/useFormatStore';
import { drawSampleWaveform } from '@/utils/audio/drawSampleWaveform';

export interface ProTrekkrSamplePageProps {
  /** 0-based ProTrekkr instrument slot. */
  slot: number;
  read: (key: string) => number;
  write: (updates: Record<string, number>) => void;
  noteName: (note: number) => string;
}

const LOOP_TYPES = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Forward' },
  { value: '2', label: 'Ping-Pong' },
];
const LOOP_VIEW = ['off', 'forward', 'pingpong'] as const;
// Pack scheme (SMP_PACK_*, replay.h; 2 TrueSpeech is unused) and the bitrate tables of replay.cpp:
// stored in the .ptk per instrument, applied when ProTrekkr packs the song for a .ptp.
const PACK_SCHEMES = [
  { value: '0', label: 'GSM' },
  { value: '1', label: 'MP3' },
  { value: '3', label: 'None' },
  { value: '4', label: 'ATRAC3' },
  { value: '5', label: 'ADPCM' },
  { value: '6', label: '8 Bit' },
  { value: '7', label: 'WavPack' },
];
const MP3_BITRATES = [64, 88, 96, 128, 160, 192].map((k, i) => ({ value: String(i), label: `${k} kbps` }));
const AT3_BITRATES = [66, 105, 132].map((k, i) => ({ value: String(i), label: `${k} kbps` }));

/** Left (or mono) channel of one split as an AudioBuffer for drawSampleWaveform; null without a song file or sample. */
function useSplitBuffer(slot: number, split: number): AudioBuffer | null {
  const fileData = useFormatStore((s) => s.protrekkrFileData);
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  useEffect(() => {
    let live = true;
    setBuffer(null);
    if (!fileData || typeof AudioBuffer === 'undefined') return;
    void (async () => {
      const { openProTrekkrSong, protrekkrSamplePcm } = await import('@/engine/protrekkr/protrekkrGridWasm');
      const m = await openProTrekkrSong(new Uint8Array(fileData));
      const pcm = protrekkrSamplePcm(m, slot, split, 0);
      if (!live || !pcm) return;
      const out = new AudioBuffer({ length: pcm.length, sampleRate: 44100 });
      const ch = out.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
      setBuffer(out);
    })().catch(() => { /* no waveform for an unreadable song; the controls still work */ });
    return () => { live = false; };
  }, [fileData, slot, split]);
  return buffer;
}

const SplitWaveform: React.FC<{ buffer: AudioBuffer | null; loopType: number; loopStart: number; loopEnd: number; length: number }> = (
  { buffer, loopType, loopStart, loopEnd, length },
) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ctx = canvas.getContext('2d');
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!ctx || !w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);
      drawSampleWaveform(ctx, w, h, {
        audioBuffer: buffer,
        viewStart: 0, viewEnd: 1, selectionStart: -1, selectionEnd: -1,
        loopEnabled: loopType > 0 && length > 0,
        loopStart: length > 0 ? loopStart / length : 0,
        loopEnd: length > 0 ? loopEnd / length : 1,
        loopType: LOOP_VIEW[loopType] ?? 'off',
        playbackPosition: 0, activeDrag: null,
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [buffer, loopType, loopStart, loopEnd, length]);
  return <canvas ref={ref} className="w-full h-[140px] rounded border border-dark-border bg-dark-bg" />;
};

const Cell: React.FC<{
  label: string; value: number; min: number; max: number; step?: number; center: number;
  bipolar?: boolean; format: (v: number) => string; onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, center, bipolar, format, onChange }) => (
  <ParamKnobCell label={label}>
    <Knob value={value} min={min} max={max} step={step} size="sm" tone="primary" bipolar={bipolar}
      defaultValue={center} title={label} formatValue={format} onChange={onChange} />
  </ParamKnobCell>
);

export const ProTrekkrSamplePage: React.FC<ProTrekkrSamplePageProps> = ({ slot, read, write, noteName }) => {
  const splits = Array.from({ length: 16 }, (_, s) => s).filter((s) => read(`sample_type_${s}`) !== 0);
  const [picked, setPicked] = useState(0);
  const split = splits.includes(picked) ? picked : (splits[0] ?? 0);
  const key = (f: string) => `sample.${f}.${split}`;
  const length = read(key('length'));
  const loopType = read(key('loop_type'));
  const pack = read('sample.pack');
  const bitrateKey = pack === 1 ? 'sample.mp3_bitrate' : 'sample.at3_bitrate';
  const bitrates = pack === 1 ? MP3_BITRATES : pack === 4 ? AT3_BITRATES : null;
  const buffer = useSplitBuffer(slot, split);
  const round = (v: number) => Math.round(v);

  return (
    <ParamSection title="Sample">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          <span className={`${LABEL} w-16`}>Split</span>
          {splits.length === 0 && <span className="text-[10px] font-mono text-text-muted">This instrument holds no sample</span>}
          {splits.map((s) => (
            <Button key={s} variant="default" size="sm" aria-pressed={s === split}
              className={s === split ? 'bg-accent-primary text-text-inverse' : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'}
              title={`Split ${s}: base note ${noteName(read(`basenote_${s}`))}`}
              onClick={() => setPicked(s)}>
              {s}
            </Button>
          ))}
        </div>

        {splits.length > 0 && <>
          <SplitWaveform buffer={buffer} loopType={loopType} loopStart={read(key('loop_start'))} loopEnd={read(key('loop_end'))} length={length} />
          <div className="flex items-center gap-3 flex-wrap text-[10px] font-mono text-text-secondary">
            <span>Length {length} samples</span>
            <span>{read(key('channels')) > 1 ? 'Stereo' : 'Mono'}</span>
            <span className="flex items-center gap-1">
              <span className={LABEL}>Loop Type</span>
              <CustomSelect value={String(loopType)} onChange={(v) => write({ [key('loop_type')]: Number(v) })} options={LOOP_TYPES}
                title="Loop type of this split"
                className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs" />
            </span>
          </div>
          <div className="flex flex-wrap gap-x-1 gap-y-2">
            <Cell label="Loop Start" value={read(key('loop_start'))} min={0} max={Math.max(1, length)} center={0}
              format={(v) => String(round(v))} onChange={(v) => write({ [key('loop_start')]: round(v) })} />
            <Cell label="Loop End" value={read(key('loop_end'))} min={0} max={Math.max(1, length)} center={length}
              format={(v) => String(round(v))} onChange={(v) => write({ [key('loop_end')]: round(v) })} />
            <Cell label="Base Note" value={read(`basenote_${split}`)} min={0} max={119} center={48}
              format={(v) => noteName(round(v))} onChange={(v) => write({ [`basenote_${split}`]: round(v) })} />
            <Cell label="Finetune" value={read(key('finetune'))} min={-128} max={127} center={0} bipolar
              format={(v) => String(round(v))} onChange={(v) => write({ [key('finetune')]: round(v) })} />
            {/* shortcut: Amplify 0..4 and Fade Decay 0..0.5 knob ranges are not read from the original editor (not vendored); widen if a song stores more */}
            <Cell label="Amplify" value={read(key('amplify'))} min={0} max={4} step={0.01} center={1}
              format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => write({ [key('amplify')]: v })} />
            <Cell label="Fade Decay" value={read(key('decay'))} min={0} max={0.5} step={0.001} center={0}
              format={(v) => v.toFixed(3)} onChange={(v) => write({ [key('decay')]: v })} />
          </div>
        </>}

        <div className="flex flex-wrap items-end gap-x-1 gap-y-2">
          <Cell label="Default Volume" value={read('sample_vol')} min={0} max={128} center={64}
            format={(v) => `${Math.round((round(v) / 128) * 100)}%`} onChange={(v) => write({ sample_vol: round(v) })} />
          <Cell label="Beat Lines" value={read('sample.beat_lines')} min={1} max={128} center={16}
            format={(v) => String(round(v))} onChange={(v) => write({ 'sample.beat_lines': round(v) })} />
          <Toggle label="Beat Sync" value={read('sample.beat_sync') !== 0} tone="primary" size="sm"
            onChange={(on) => write({ 'sample.beat_sync': on ? 1 : 0 })} />
          <span className="flex items-center gap-1">
            <span className={LABEL}>Pack Scheme</span>
            <CustomSelect value={String(pack)} onChange={(v) => write({ 'sample.pack': Number(v) })} options={PACK_SCHEMES}
              title="Sample codec ProTrekkr uses when it packs the song" className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs" />
          </span>
          {bitrates && <span className="flex items-center gap-1">
            <span className={LABEL}>Bitrate</span>
            <CustomSelect value={String(read(bitrateKey))} onChange={(v) => write({ [bitrateKey]: Number(v) })} options={bitrates}
              title="Bitrate of the pack codec" className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs" />
          </span>}
        </div>
      </div>
    </ParamSection>
  );
};
