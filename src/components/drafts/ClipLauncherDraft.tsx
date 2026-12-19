/**
 * Draft GF-8: the clip launcher as its own view beside Tracker and DJ. A column per channel,
 * a row per scene, a loop length per clip, queued and playing states, stop per channel and for all.
 * It replaces today's live mode. A mock with a fake clock: click a clip to queue it.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { CustomSelect } from '@components/common/CustomSelect';
import { DEMO_CHANNELS, DraftNotes, DraftSection, SELECT_CLASS, noise, useDemoTick } from './draftParts';

const SCENES = ['Intro', 'Verse', 'Build', 'Drop', 'Break', 'Outro'];
const CLIP_NAMES = ['Main', 'Fill', 'Half time', 'Busy', 'Sparse', 'Rise'];
const LENGTHS = [1, 2, 4, 8];
const LENGTH_OPTIONS = LENGTHS.map((b) => ({ value: String(b), label: `${b} ${b === 1 ? 'bar' : 'bars'}` }));
const QUANTISE_OPTIONS = [
  { value: 'bar', label: 'On the next bar' },
  { value: 'beat', label: 'On the next beat' },
  { value: 'clip', label: 'When the playing clip ends' },
  { value: 'now', label: 'At once' },
];
const BEATS_PER_BAR = 4;

/** Which slots hold a clip, and its first loop length in bars. */
const hasClip = (scene: number, ch: number) => noise(scene * 11 + ch * 5 + 2) > 0.28;
const firstLength = (scene: number, ch: number) => LENGTHS[Math.floor(noise(scene * 3 + ch * 7) * LENGTHS.length)];

/** Per channel: the scene playing (or null), the scene queued, 'stop' queued, and the beat the playing clip started on. */
interface Column { playing: number | null; queued: number | 'stop' | null; since: number }

const ClipLauncherDraft: React.FC = () => {
  const [columns, setColumns] = useState<Column[]>(() => DEMO_CHANNELS.map((_, ch) => ({ playing: hasClip(1, ch) ? 1 : null, queued: null, since: 0 })));
  const [lengths, setLengths] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState({ scene: 1, ch: 4 });
  const [quantise, setQuantise] = useState('bar');
  const [running, setRunning] = useState(true);
  const beat = useDemoTick(running, 380);
  const lengthOf = (scene: number, ch: number) => lengths[`${scene}:${ch}`] ?? firstLength(scene, ch);

  // The fake clock: queued clips start on the boundary the launch setting names.
  const lengthsRef = useRef(lengthOf);
  useEffect(() => { lengthsRef.current = lengthOf; });
  useEffect(() => {
    setColumns((cols) => cols.map((c, ch) => {
      if (c.queued === null) return c;
      const clipBeats = c.playing === null ? 1 : lengthsRef.current(c.playing, ch) * BEATS_PER_BAR;
      const due = quantise === 'now' || quantise === 'beat' || (quantise === 'bar' && beat % BEATS_PER_BAR === 0) || (quantise === 'clip' && (beat - c.since) % clipBeats === 0);
      return due ? { playing: c.queued === 'stop' ? null : c.queued, queued: null, since: beat } : c;
    }));
  }, [beat, quantise]);

  const queue = (ch: number, target: number | 'stop') =>
    setColumns((cols) => cols.map((c, i) => (i === ch && (target === 'stop' ? c.playing !== null : true) ? { ...c, queued: target } : c)));
  const launchScene = (scene: number) => setColumns((cols) => cols.map((c, ch) => ({ ...c, queued: hasClip(scene, ch) ? scene : c.playing !== null ? 'stop' : null })));
  const stopAll = () => setColumns((cols) => cols.map((c) => ({ ...c, queued: c.playing !== null ? 'stop' : null })));
  const blink = beat % 2 === 0;

  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[11px] text-text-secondary">View</span>
        <TabStrip tabs={[{ id: 'tracker', label: 'Tracker' }, { id: 'dj', label: 'DJ' }, { id: 'launcher', label: 'Launcher' }, { id: 'drumpad', label: 'Drum pads' }, { id: 'vj', label: 'VJ' }]} active="launcher" onChange={() => {}} ariaLabel="Main view" className="w-[380px]" />
        <Button size="sm" variant="default" className="font-normal" icon={running ? <Square size={11} /> : <Play size={11} />} onClick={() => setRunning((r) => !r)}>{running ? 'Stop clock' : 'Start clock'}</Button>
        <span className="text-[11px] text-text-secondary">Bar <span className="font-mono text-text-primary">{String(Math.floor(beat / BEATS_PER_BAR) + 1).padStart(3, '0')}</span> beat <span className="font-mono text-text-primary">{(beat % BEATS_PER_BAR) + 1}</span></span>
        <span className="ml-4 text-[11px] text-text-secondary">Clips start</span>
        <CustomSelect value={quantise} onChange={setQuantise} options={QUANTISE_OPTIONS} className={`${SELECT_CLASS} w-52`} />
      </div>

      <DraftSection title="Launcher view" tradeOff="Click a clip to queue it; it starts on the next bar and the clip above or below it in the same channel stops. A scene button queues its whole row.">
        <div className="inline-grid gap-1" style={{ gridTemplateColumns: `repeat(${DEMO_CHANNELS.length}, 112px) 120px` }}>
          {DEMO_CHANNELS.map((c) => (
            <div key={c.name} className="h-7 px-2 flex items-center rounded-sm bg-dark-bgTertiary border-t-2 text-[11px] font-medium text-text-primary" style={{ borderTopColor: c.color ?? undefined }}>{c.name}</div>
          ))}
          <div className="h-7 px-2 flex items-center text-[11px] font-medium text-text-primary">Scenes</div>

          {SCENES.map((sceneName, scene) => (
            <React.Fragment key={sceneName}>
              {DEMO_CHANNELS.map((c, ch) => {
                const col = columns[ch];
                if (!hasClip(scene, ch)) {
                  return <div key={ch} className="h-11 rounded-sm border border-dashed border-dark-borderLight" title="Empty slot. Drop a pattern here." />;
                }
                const isPlaying = col.playing === scene, isQueued = col.queued === scene;
                const stopping = isPlaying && col.queued !== null;
                const isSel = selected.scene === scene && selected.ch === ch;
                const beats = lengthOf(scene, ch) * BEATS_PER_BAR;
                const progress = isPlaying ? (((beat - col.since) % beats) + 1) / beats : 0;
                return (
                  <div
                    key={ch}
                    role="button"
                    tabIndex={0}
                    aria-label={`${c.name}, ${sceneName}: ${isPlaying ? 'playing' : isQueued ? 'queued' : 'stopped'}`}
                    onClick={() => { setSelected({ scene, ch }); queue(ch, scene); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') queue(ch, scene); }}
                    className={`relative h-11 pl-2.5 pr-1.5 flex flex-col justify-center rounded-sm overflow-hidden cursor-pointer border ${isSel ? 'border-accent-primary' : 'border-dark-border'} ${isPlaying ? 'bg-dark-bgActive' : 'bg-dark-bgTertiary hover:bg-dark-bgHover'}`}
                  >
                    <span className="absolute inset-y-0 left-0 w-1" style={{ background: c.color ?? undefined }} />
                    <div className="flex items-center gap-1">
                      {isPlaying && <Play size={10} className={stopping && !blink ? 'text-text-muted' : 'text-accent-success'} fill="currentColor" aria-hidden />}
                      {isQueued && <Play size={10} className={blink ? 'text-accent-warning' : 'text-text-muted'} aria-hidden />}
                      <span className={`text-[11px] truncate ${isPlaying || isQueued ? 'text-text-primary' : 'text-text-secondary'}`}>{CLIP_NAMES[(scene + ch) % CLIP_NAMES.length]}</span>
                    </div>
                    <div className="flex justify-between text-[10px] text-text-secondary">
                      <span>{isQueued ? 'Queued' : stopping ? 'Stops soon' : isPlaying ? 'Playing' : ''}</span>
                      <span className="font-mono">{lengthOf(scene, ch)} bar</span>
                    </div>
                    {isPlaying && <span className="absolute bottom-0 left-1 h-0.5" style={{ width: `calc(${progress * 100}% - 4px)`, background: c.color ?? undefined }} />}
                  </div>
                );
              })}
              <Button size="sm" variant="default" className="!h-11 !justify-start font-normal" icon={<Play size={11} />} onClick={() => launchScene(scene)}>{sceneName}</Button>
            </React.Fragment>
          ))}

          {DEMO_CHANNELS.map((c, ch) => (
            <Button key={c.name} size="sm" variant="default" className="font-normal" icon={<Square size={10} />} aria-label={`Stop ${c.name}`} onClick={() => queue(ch, 'stop')}>
              {columns[ch].queued === 'stop' ? 'Stops soon' : 'Stop'}
            </Button>
          ))}
          <Button size="sm" variant="danger" className="font-normal" icon={<Square size={10} />} onClick={stopAll}>Stop all</Button>
        </div>
      </DraftSection>

      <DraftSection title={`Selected clip: ${DEMO_CHANNELS[selected.ch].name}, ${SCENES[selected.scene]}`} tradeOff="The strip under the grid. A clip is a pattern's channel, looped at its own length.">
        <div className="flex items-center gap-3 flex-wrap text-[11px]">
          <span className="text-text-secondary">Source</span>
          <span className="text-text-primary">Pattern <span className="font-mono">{String(selected.scene).padStart(2, '0')}</span>, channel {DEMO_CHANNELS[selected.ch].name}</span>
          <span className="text-text-secondary">Loop length</span>
          <CustomSelect value={String(lengthOf(selected.scene, selected.ch))} onChange={(v) => setLengths((l) => ({ ...l, [`${selected.scene}:${selected.ch}`]: Number(v) }))} options={LENGTH_OPTIONS} className={`${SELECT_CLASS} w-28`} />
          <Button size="sm" variant="default" className="font-normal">Edit in Tracker</Button>
          <span className="text-text-secondary">Clips of different lengths drift against each other and meet again; an 8 bar pad under a 1 bar drum loop.</span>
        </div>
      </DraftSection>
      <DraftNotes
        exists={[
          'Live mode: a switch on the tracker, pattern queueing from the number keys, launch at once, at the end of the bar or of the pattern, and queued channel actions (stutter, roll, fade, kill).',
          'Four main views: Tracker, DJ, Drum pads, VJ. The launcher would be the fifth.',
          'No clip grid, no scenes, no loop length per clip. A pattern plays all its channels together today.',
        ]}
        questions={[
          'Is a clip one channel of a pattern (as drawn), or its own small pattern that belongs only to the launcher?',
          'Live mode has stutter, roll, filter sweep, fade and kill per channel. Do they move into the launcher, or go away with live mode?',
          'A level fader, mute and solo under every column, or does the mixer stay the only place for that?',
          'Does a scene button stop the channels that have no clip in that row (as drawn), or leave them playing?',
          'Should the launcher record what you launch into the song order?',
          'More than 8 channels: the grid scrolls sideways. More than 6 scenes: it scrolls down. Fine?',
        ]}
      />
    </>
  );
};

export default ClipLauncherDraft;
