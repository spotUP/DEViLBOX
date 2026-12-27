/**
 * UpRoughTingPackCreator - makes a sound pack: samples on the 48 pads, a name and a tempo, saved as one zip that Load Pack opens.
 * It works on a kit of its own and never changes the instrument. What a file holds and how: upRoughTingPackMaker.ts.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { notify } from '@stores/useNotificationStore';
import { showConfirm } from '@stores/useConfirmStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { downloadBlob } from '@components/dialogs/coverDesigner/coverExport';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import {
  loadTingPack, tingFrames, tingPackTempo, tingParam, tingValue, withTingValue, TING_GROUP_LABELS, TING_GROUP_PADS, TING_KEY_PLACES, TING_PLAY_LOOP, type OpenTingPack,
} from '@engine/upRoughTing/upRoughTingKit';
import {
  decodeTingSample, listenToTingPad, makeTingPack, tingKitForPack, tingLoopTempo, tingPackFileName, tingPackNameOf, tingPackNoRoom, tingPadRegion, tingPeaks,
  withoutTingPad, withTingMadeSound, withTingPadMoved, withTingSoundName,
} from '@engine/upRoughTing/upRoughTingPackMaker';
import { TING_PAD_LABELS } from './UpRoughTingFront';

export interface UpRoughTingPackCreatorProps {
  /** The instrument's kit, for "From Pads". It is only read. */
  config: UpRoughTingConfig;
  /** The pack open on the instrument, for "From Open Pack". */
  open?: OpenTingPack | null;
  onClose: () => void;
}

const FIELD = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] px-2 py-1 focus:outline-none focus:ring-1 focus:ring-accent-primary';
const LABEL = 'text-[10px] text-text-secondary';
const SAMPLE_FILES = 'audio/*,.wav,.aif,.aiff,.flac,.mp3,.ogg';
const BAR_CHOICES = [1, 2, 4, 8, 16];
/** Sample Tempo of a pad: outside this, Load Pack leaves the tempo of a loop out. */
const [TEMPO_LOW, TEMPO_HIGH] = [60, 180];
/** Above the dialog, which is at 99990. */
const MENU_LAYER = 99995;
const WAVE = { width: 560, height: 72 };

const padName = (pad: number): string => `${TING_GROUP_LABELS[Math.floor(pad / TING_GROUP_PADS)]} ${TING_PAD_LABELS[TING_KEY_PLACES.indexOf(pad % TING_GROUP_PADS)]}`;
const seconds = (frames: number, rate: number): string => `${(frames / rate).toFixed(3)} s`;

export const UpRoughTingPackCreator: React.FC<UpRoughTingPackCreatorProps> = ({ config, open, onClose }) => {
  const [kit, setKit] = useState<UpRoughTingConfig>({});
  const [name, setName] = useState('My Pack');
  const [tempo, setTempo] = useState(() => useTransportStore.getState().bpm);
  const [pad, setPad] = useState(TING_KEY_PLACES[0]);
  const [changed, setChanged] = useState(false);
  const [listening, setListening] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const songSamples = useInstrumentStore((s) => s.instruments).filter((i) => i.sample?.audioBuffer || i.sample?.url);

  const quiet = (): void => { stop.current?.(); stop.current = null; setListening(false); };
  useEffect(() => () => { stop.current?.(); }, []);

  const edit = (change: (now: UpRoughTingConfig) => UpRoughTingConfig): void => { quiet(); setKit(change); setChanged(true); };
  const set = (key: string, value: number): void => edit((now) => withTingValue(now, 'pad', pad, key, value));
  const loseChanges = async (what: string): Promise<boolean> =>
    !changed || showConfirm({ title: 'Pack not saved', message: `The pack has changes that are not saved. ${what} and lose them?`, confirmLabel: what, danger: true });

  const close = async (): Promise<void> => { if (await loseChanges('Close')) { quiet(); onClose(); } };
  const start = async (from: 'empty' | 'pads' | 'pack'): Promise<void> => {
    if (!(await loseChanges('Start again'))) return;
    quiet();
    try {
      if (from === 'pack' && open) {
        const named = tingPackNameOf(open.pack.name);
        setKit(tingKitForPack(loadTingPack({}, 0, open.pack).config));
        setName(named.name || 'My Pack');
        setTempo(tingPackTempo(open.pack) ?? named.tempo ?? tempo);
      } else setKit(from === 'pads' ? tingKitForPack(config) : {});
      setChanged(false);
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'The open pack could not be read.');
    }
  };

  const warnNoRoom = (of: UpRoughTingConfig): void => { const text = tingPackNoRoom(of); if (text) notify.warning(text, 12000); };
  const addSample = async (bytes: ArrayBuffer, called: string): Promise<void> => {
    try {
      const made = { name: called.replace(/\.[^.]+$/, ''), ...await decodeTingSample(bytes) };
      edit((now) => withTingMadeSound(now, pad, made));
      warnNoRoom(withTingMadeSound(kit, pad, made));
    } catch {
      notify.error(`${called} is not a sound file this browser reads.`);
    }
  };
  const addFile = async (file?: File): Promise<void> => { if (file) await addSample(await file.arrayBuffer(), file.name); };
  const addSongSample = async (id: string): Promise<void> => {
    const instrument = songSamples.find((i) => String(i.id) === id), sample = instrument?.sample;
    if (!instrument || !sample) return;
    try {
      await addSample(sample.audioBuffer ?? await (await fetch(sample.url)).arrayBuffer(), instrument.name || `Instrument ${id}`);
    } catch {
      notify.error(`The sample of ${instrument.name} could not be read.`);
    }
  };

  const save = async (): Promise<void> => {
    try {
      const file = tingPackFileName(name, tempo);
      downloadBlob(new Blob([(await makeTingPack(kit, tempo)).slice()], { type: 'application/zip' }), file);
      setChanged(false);
      notify.success(`Saved ${file}. Load Pack opens it.`);
      warnNoRoom(kit);
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'The pack could not be saved.');
    }
  };

  const listen = (): void => {
    if (listening) { quiet(); return; }
    stop.current = listenToTingPad(kit, pad, () => setListening(false));
    setListening(true);
  };

  const region = tingPadRegion(kit, pad), sound = region?.sound, frames = sound ? tingFrames(sound) : 0;
  const value = (key: string): number => tingValue(kit, 'pad', pad, key);
  const loop = value('playMode') === TING_PLAY_LOOP, loopTempo = tingLoopTempo(kit, pad, tempo);
  const own = kit.pad?.[pad]?.sampleTempo;
  const length = value('timeMode') === 2 ? String(value('bars')) : own !== undefined ? 'own' : 'pack';
  const setLength = (choice: string): void => edit((now) => {
    const { sampleTempo: _tempo, bars: _bars, ...rest } = now.pad?.[pad] ?? {};
    if (choice === 'own') return now;
    return { ...now, pad: { ...now.pad, [pad]: choice === 'pack' ? { ...rest, timeMode: 1 } : { ...rest, timeMode: 2, bars: Number(choice) } } };
  });
  const peaks = sound ? tingPeaks(sound, WAVE.width / 2) : [];
  const filled = Object.keys(kit.pad ?? {}).length;

  return (
    <Modal isOpen onClose={() => void close()} size="2xl" closeOnBackdropClick={false} closeOnEnter={false}>
      <ModalHeader title="Create Pack" subtitle="A sound pack for Up Rough Ting. The instrument is not changed." onClose={() => void close()} />
      <div
        className="flex flex-col gap-3 p-3 bg-dark-bg text-text-primary overflow-y-auto max-h-[75vh]"
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void addFile(e.dataTransfer.files?.[0]); }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <label className={`flex flex-col gap-1 ${LABEL}`}>Pack Name
            <input type="text" className={`${FIELD} w-56`} value={name} maxLength={40} onChange={(e) => { setName(e.target.value); setChanged(true); }} />
          </label>
          <label className={`flex flex-col gap-1 ${LABEL}`}>Tempo (BPM)
            <input type="number" className={`${FIELD} w-24 font-mono`} value={tempo} min={40} max={300} step={0.01}
              onChange={(e) => { const next = Number(e.target.value); if (next >= 40 && next <= 300) { setTempo(next); setChanged(true); } }} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className={LABEL}>Start from</span>
            <Button size="sm" title="All pads empty" onClick={() => void start('empty')}>Empty</Button>
            <Button size="sm" title="The samples and settings of the pads of the instrument, as they are now" onClick={() => void start('pads')}>Pads Now Loaded</Button>
            <Button size="sm" disabled={!open} title={open ? `The pack ${open.pack.name}, as Load Pack places it` : 'No pack is open: open one with Load Pack first'} onClick={() => void start('pack')}>Open Pack</Button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {TING_GROUP_LABELS.map((group, g) => (
            <div key={group} className="flex flex-col gap-0.5 rounded border border-dark-border bg-dark-bgSecondary p-1.5">
              <div className="text-[11px] text-text-secondary px-1 pb-1">{group}</div>
              {TING_PAD_LABELS.map((label, i) => {
                const p = g * TING_GROUP_PADS + TING_KEY_PLACES[i], on = tingPadRegion(kit, p)?.sound;
                return (
                  <Button key={label} size="sm" variant={p === pad ? 'primary' : 'ghost'} className="w-full justify-start gap-2 font-normal" aria-label={`Pad ${padName(p)}`} aria-pressed={p === pad}
                    onClick={() => { quiet(); setPad(p); }}>
                    <span className="w-9 shrink-0 text-left">{label}</span>
                    <span className={`min-w-0 truncate ${on || p === pad ? '' : 'text-text-muted'}`}>{on ? on.name : 'Empty'}</span>
                  </Button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2 rounded border border-dark-border bg-dark-bgSecondary p-2" data-ting-pack-pad>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-text-primary">Pad {padName(pad)}</span>
            <Button size="sm" title="A sound file from the disk. A file dropped on this window goes to this pad too." onClick={() => fileInput.current?.click()}>Add Sample</Button>
            <CustomSelect zIndex={MENU_LAYER} value="" onChange={(id) => void addSongSample(id)} placeholder={songSamples.length ? 'Sample of the Song' : 'The song has no samples'} disabled={!songSamples.length}
              options={songSamples.map((i) => ({ value: String(i.id), label: i.name || `Instrument ${i.id}` }))} title="Puts the sample of an instrument of the song on this pad" />
            {sound && (
              <>
                <Button size="sm" variant={listening ? 'primary' : 'default'} title="Plain playback of the trimmed sample at its level and pitch" onClick={listen}>{listening ? 'Stop' : 'Listen'}</Button>
                <CustomSelect zIndex={MENU_LAYER} value="" onChange={(to) => { edit((now) => withTingPadMoved(now, pad, Number(to))); setPad(Number(to)); }} placeholder="Move to Pad"
                  options={TING_GROUP_LABELS.map((group, g) => ({ label: group, options: TING_PAD_LABELS.map((_, i) => { const p = g * TING_GROUP_PADS + TING_KEY_PLACES[i]; return { value: String(p), label: padName(p), disabled: p === pad }; }) }))}
                  title="Moves the sample and its settings. A sample on the other pad comes back to this one." />
                <Button size="sm" variant="danger" title="Takes the sample off this pad" onClick={() => edit((now) => withoutTingPad(now, pad))}>Clear Pad</Button>
              </>
            )}
          </div>
          {sound && region ? (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <label className={`flex flex-col gap-1 ${LABEL}`}>Sample Name
                  <input type="text" className={`${FIELD} w-56`} value={sound.name} maxLength={48} onChange={(e) => edit((now) => withTingSoundName(now, sound.number, e.target.value))} />
                </label>
                <CustomSelect zIndex={MENU_LAYER} prefix="Play Mode" value={String(value('playMode'))} onChange={(mode) => set('playMode', Number(mode))}
                  options={(tingParam('pad', 'playMode')?.options ?? []).map((label, i) => ({ value: String(i), label }))} />
                {loop && (
                  <CustomSelect zIndex={MENU_LAYER} prefix="Loop Length" value={length} onChange={setLength} title="How long the loop is: that sets the tempo it was made at"
                    options={[
                      { value: 'pack', label: 'At the Pack Tempo' },
                      ...[...new Set([...BAR_CHOICES, ...(length !== 'own' && length !== 'pack' ? [Number(length)] : [])])].sort((a, b) => a - b).map((bars) => ({ value: String(bars), label: bars === 1 ? '1 Bar' : `${bars} Bars` })),
                      ...(own !== undefined ? [{ value: 'own', label: `Own Tempo ${(own / 100).toFixed(2)} BPM` }] : []),
                    ]} />
                )}
                <span className="text-[10px] text-text-secondary font-mono">
                  {seconds(region.to - region.from, sound.rate)}, {sound.rate} Hz, {sound.channels === 2 ? 'stereo' : 'mono'}{loopTempo ? `, ${loopTempo.toFixed(2)} BPM` : ''}
                </span>
                {loopTempo !== undefined && (loopTempo < TEMPO_LOW || loopTempo > TEMPO_HIGH) && (
                  <span className="text-[10px] text-accent-warning">Outside {TEMPO_LOW} to {TEMPO_HIGH} BPM: Load Pack will not take this tempo. Choose another loop length or trim.</span>
                )}
              </div>
              <svg viewBox={`0 0 ${WAVE.width} ${WAVE.height}`} preserveAspectRatio="none" className="w-full h-[72px] rounded border border-dark-border bg-dark-bgTertiary text-accent-primary" role="img" aria-label="Sample and its trim">
                <path d={peaks.map(([low, high], i) => `M${i * 2 + 1} ${(WAVE.height / 2) * (1 - high)}V${(WAVE.height / 2) * (1 - low) + 0.5}`).join('')} stroke="currentColor" strokeWidth={1} fill="none" />
                <rect x={0} y={0} width={(region.from / frames) * WAVE.width} height={WAVE.height} className="fill-dark-bg" opacity={0.75} />
                <rect x={(region.to / frames) * WAVE.width} y={0} width={(1 - region.to / frames) * WAVE.width} height={WAVE.height} className="fill-dark-bg" opacity={0.75} />
              </svg>
              <div className="flex flex-wrap items-start gap-4">
                <Knob label="Trim Start" size="sm" value={region.from} min={0} max={frames - 1} step={1} defaultValue={0} formatValue={(v) => seconds(v, sound.rate)}
                  onChange={(v) => edit((now) => { const from = Math.min(Math.round(v), region.to - 1); return withTingValue(withTingValue(now, 'pad', pad, 'trimStart', from), 'pad', pad, 'trimLength', region.to >= frames ? 0 : region.to - from); })} />
                <Knob label="Trim End" size="sm" value={region.to} min={1} max={frames} step={1} defaultValue={frames} formatValue={(v) => seconds(v, sound.rate)}
                  onChange={(v) => { const to = Math.max(Math.round(v), region.from + 1); set('trimLength', to >= frames ? 0 : to - region.from); }} />
                <Knob label="Level" size="sm" value={value('amplitude')} min={0} max={200} step={1} defaultValue={100} formatValue={(v) => `${Math.round(v)} %`} onChange={(v) => set('amplitude', Math.round(v))} />
                <Knob label="Pitch" size="sm" bipolar value={value('pitch')} min={-1200} max={1200} step={1} defaultValue={0} formatValue={(v) => `${(v / 100).toFixed(2)} st`} onChange={(v) => set('pitch', Math.round(v))} />
              </div>
            </>
          ) : (
            <div className="text-[11px] text-text-muted">This pad is empty. Add a sample, choose one of the song, or drop a sound file on this window.</div>
          )}
        </div>
        <input ref={fileInput} type="file" accept={SAMPLE_FILES} style={{ display: 'none' }} aria-label="Sample file for the pack"
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void addFile(file); }} />
      </div>
      <ModalFooter align="between">
        <span className="text-[11px] text-text-secondary">{filled} of 48 pads hold a sample{changed ? ', not saved' : ''}</span>
        <div className="flex gap-2">
          <Button onClick={() => void close()}>Close</Button>
          <Button variant="primary" disabled={!filled} title="Saves the pack as one zip file. Load Pack opens it." onClick={() => void save()}>Save Pack</Button>
        </div>
      </ModalFooter>
    </Modal>
  );
};
