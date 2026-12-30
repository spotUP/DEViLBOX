/**
 * Clip launcher view (GF-8): a column per channel, a row per scene. A clip is one channel of a pattern.
 * State and rules: stores/useClipLauncherStore, lib/launcher/clipLauncher. This file only draws them.
 */
import React, { useEffect, useState } from 'react';
import { Play, Plus, Square, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useUIStore } from '@stores/useUIStore';
import { useFormatStore } from '@stores/useFormatStore';
import { launcherRefusalNow, scenesOf, useClipLauncherStore } from '@stores/useClipLauncherStore';
import {
  clipRows, idleColumn, ROWS_PER_BAR, ROWS_PER_BEAT,
  type ColumnAction, type LauncherPatterns, type LaunchQuantise,
} from '@/lib/launcher/clipLauncher';

const SELECT_CLASS = 'h-7 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover';
const QUANTISE_OPTIONS: { value: LaunchQuantise; label: string }[] = [
  { value: 'bar', label: 'On the next bar' },
  { value: 'beat', label: 'On the next beat' },
  { value: 'clip', label: 'When the playing clip ends' },
  { value: 'now', label: 'At once' },
];
const ROLL_OPTIONS = [{ value: '4', label: 'Roll every beat' }, { value: '2', label: 'Roll every half beat' }, { value: '1', label: 'Roll every quarter beat' }];
const LENGTH_OPTIONS = [{ value: '0', label: 'Pattern length' }, ...[1, 2, 4, 8].map((b) => ({ value: String(b), label: `${b} ${b === 1 ? 'bar' : 'bars'}` }))];
const ACTIONS: { id: ColumnAction; label: string; title: string }[] = [
  { id: 'stutter', label: 'Stutter', title: 'Repeat the current beat while held' },
  { id: 'roll', label: 'Roll', title: 'Repeat the last note while held' },
  { id: 'fade', label: 'Fade', title: 'Fade out over four bars, then stop' },
  { id: 'kill', label: 'Kill', title: 'Silence the column while held; the clip keeps its place' },
];
const COLUMN_WIDTH = 124;

export const ClipLauncherView: React.FC = () => {
  const patterns = useTrackerStore((s) => s.patterns) as unknown as LauncherPatterns;
  // Select the stored array and map it here: a selector that builds objects never compares equal, and React loops.
  const songChannels = useTrackerStore((s) => s.patterns[0]?.channels);
  const channels = React.useMemo(() => (songChannels ?? []).map((c, i) => ({ name: c.name || `Channel ${i + 1}`, color: c.color })), [songChannels]);
  const { scenes: stored, columns, quantise, rollRows, row } = useClipLauncherStore(useShallow((s) => ({
    scenes: s.scenes, columns: s.columns, quantise: s.quantise, rollRows: s.rollRows, row: s.row,
  })));
  // The refusal depends on the loaded song's engine data: read it again when the song changes.
  const songKey = useFormatStore((s) => `${s.songFormat}:${s.libopenmptFileData?.byteLength ?? 0}`);
  const refusal = React.useMemo(() => launcherRefusalNow(), [songKey, patterns]); // eslint-disable-line react-hooks/exhaustive-deps
  const [selected, setSelected] = useState({ scene: 0, ch: 0 });
  const scenes = scenesOf(stored, patterns);
  const act = useClipLauncherStore.getState;
  const blink = Math.floor(row / 2) % 2 === 0;

  // 1-9 start a scene, 0 stops everything (the keys live mode used for patterns).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
      if (e.key === '0') { e.preventDefault(); e.stopPropagation(); act().stopAll(); return; }
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= 9) { e.preventDefault(); e.stopPropagation(); act().launchScene(n - 1); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [act]);

  const selScene = scenes[selected.scene];
  const selClip = selScene?.clips[selected.ch] ?? null;
  const patternOptions = [{ value: '-1', label: 'Empty' }, ...patterns.map((p, i) => ({ value: String(i), label: `${String(i).padStart(2, '0')} ${p.name ?? ''}`.trim() }))];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-dark-bg text-text-primary">
      <div data-launcher-bar="top" className="phone-touch flex items-center gap-2 flex-wrap px-3 py-2 border-b border-dark-border">
        <span className="text-[11px] text-text-secondary">Clips start</span>
        <CustomSelect value={quantise} onChange={(v) => act().setQuantise(v as LaunchQuantise)} options={QUANTISE_OPTIONS} className={`${SELECT_CLASS} w-52`} />
        <CustomSelect value={String(rollRows)} onChange={(v) => act().setRollRows(Number(v))} options={ROLL_OPTIONS} className={`${SELECT_CLASS} w-48`} />
        <span className="text-[11px] text-text-secondary">
          Bar <span className="font-mono text-text-primary">{String(Math.floor(row / ROWS_PER_BAR) + 1).padStart(3, '0')}</span>
          {' '}beat <span className="font-mono text-text-primary">{(Math.floor(row / ROWS_PER_BEAT) % 4) + 1}</span>
        </span>
        <Button size="sm" variant="danger" className="font-normal ml-auto" icon={<Square size={10} />} onClick={() => act().stopAll()}>Stop all</Button>
      </div>

      {refusal && (
        <div role="status" className="mx-3 mt-2 px-3 py-2 rounded bg-dark-bgSecondary border border-accent-warning text-[11px] text-text-primary">{refusal}</div>
      )}

      {/* Columns scroll sideways on a narrow screen; clips keep a finger-sized height. */}
      <div className="flex-1 min-h-0 overflow-auto p-3">
        <div className="inline-grid gap-1" style={{ gridTemplateColumns: `repeat(${channels.length}, ${COLUMN_WIDTH}px) 132px` }}>
          {channels.map((c, ch) => (
            <div key={ch} className="h-7 px-2 flex items-center rounded-sm bg-dark-bgTertiary border-t-2 border-dark-borderLight text-[11px] font-medium text-text-primary truncate" style={c.color ? { borderTopColor: c.color } : undefined}>{c.name}</div>
          ))}
          <div className="h-7 px-2 flex items-center text-[11px] font-medium text-text-primary">Scenes</div>

          {scenes.map((scene, si) => (
            <React.Fragment key={si}>
              {channels.map((c, ch) => {
                const clip = scene.clips[ch] ?? null;
                const col = columns[ch] ?? idleColumn();
                const isSel = selected.scene === si && selected.ch === ch;
                if (!clip) {
                  return (
                    <button key={ch} type="button" aria-label={`${c.name}, ${scene.name}: empty slot`} onClick={() => setSelected({ scene: si, ch })}
                      className={`h-11 rounded-sm border border-dashed bg-dark-bg ${isSel ? 'border-accent-primary' : 'border-dark-borderLight'}`} />
                  );
                }
                const isPlaying = col.playing === si, isQueued = col.queued === si;
                const stopping = isPlaying && col.queued !== null;
                const len = clipRows(clip, patterns);
                const progress = isPlaying ? (((row - col.since) % len) + 1) / len : 0;
                const state = isQueued ? 'Queued' : stopping ? 'Stops soon' : isPlaying ? (col.action ? ACTIONS.find((a) => a.id === col.action)!.label : 'Playing') : '';
                return (
                  <button
                    key={ch}
                    type="button"
                    aria-label={`${c.name}, ${scene.name}: ${state || 'stopped'}`}
                    onClick={() => { setSelected({ scene: si, ch }); act().launch(ch, si); }}
                    className={`relative h-11 pl-2.5 pr-1.5 flex flex-col justify-center text-left rounded-sm overflow-hidden border ${isSel ? 'border-accent-primary' : 'border-dark-border'} ${isPlaying ? 'bg-dark-bgActive' : 'bg-dark-bgTertiary hover:bg-dark-bgHover'}`}
                  >
                    <span className="absolute inset-y-0 left-0 w-1 bg-dark-borderLight" style={c.color ? { background: c.color } : undefined} />
                    <span className="flex items-center gap-1">
                      {isPlaying && <Play size={10} className={stopping && !blink ? 'text-text-muted' : 'text-accent-success'} fill="currentColor" aria-hidden />}
                      {isQueued && <Play size={10} className={blink ? 'text-accent-warning' : 'text-text-muted'} aria-hidden />}
                      <span className={`text-[11px] truncate ${isPlaying || isQueued ? 'text-text-primary' : 'text-text-secondary'}`}>
                        {patterns[clip.pattern]?.name || `Pattern ${String(clip.pattern).padStart(2, '0')}`}
                      </span>
                    </span>
                    <span className="flex justify-between text-[10px] text-text-secondary">
                      <span>{state}</span>
                      <span className="font-mono">{len}</span>
                    </span>
                    {isPlaying && <span className="absolute bottom-0 left-1 h-0.5 bg-accent-primary" style={{ width: `calc(${progress * 100}% - 4px)` }} />}
                  </button>
                );
              })}
              <Button size="sm" variant="default" className="!h-11 !justify-start font-normal" icon={<Play size={11} />} aria-label={`Start scene ${scene.name}`} onClick={() => act().launchScene(si)}>
                <span className="truncate">{si < 9 ? `${si + 1}  ` : ''}{scene.name}</span>
              </Button>
            </React.Fragment>
          ))}

          {channels.map((c, ch) => {
            const col = columns[ch] ?? idleColumn();
            return (
              <div key={ch} className="flex flex-col gap-1 pt-1">
                <Button size="sm" variant="default" className="!h-9 font-normal" icon={<Square size={10} />} aria-label={`Stop ${c.name}`} disabled={col.playing === null && col.queued === null} onClick={() => act().stopColumn(ch)}>
                  {col.queued === 'stop' ? 'Stops soon' : 'Stop'}
                </Button>
                <div className="grid grid-cols-2 gap-1">
                  {ACTIONS.map((a) => (
                    <Button key={a.id} size="sm" variant={col.action === a.id ? 'primary' : 'default'} className="!h-9 !px-1 font-normal" title={a.title}
                      aria-pressed={col.action === a.id} aria-label={`${a.label} ${c.name}`} disabled={col.playing === null} onClick={() => act().toggleAction(ch, a.id)}>
                      {a.label}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="pt-1">
            <Button size="sm" variant="default" className="!h-9 font-normal" icon={<Plus size={11} />} onClick={() => act().addScene()}>Add scene</Button>
          </div>
        </div>
      </div>

      {selScene && (
        <div data-launcher-bar="scene" className="phone-touch flex items-center gap-2 flex-wrap px-3 py-2 border-t border-dark-border text-[11px]">
          <span className="text-text-secondary">Scene</span>
          <input
            aria-label="Scene name" value={selScene.name} onChange={(e) => act().renameScene(selected.scene, e.target.value)}
            className="h-7 w-36 px-2 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] focus:outline-none focus:ring-1 focus:ring-accent-primary"
          />
          <span className="text-text-secondary">{channels[selected.ch]?.name} plays pattern</span>
          <CustomSelect value={String(selClip?.pattern ?? -1)} options={patternOptions} className={`${SELECT_CLASS} w-44`}
            onChange={(v) => act().setClip(selected.scene, selected.ch, Number(v) < 0 ? null : { pattern: Number(v), ...(selClip?.bars ? { bars: selClip.bars } : {}) })} />
          {selClip && (
            <>
              <span className="text-text-secondary">Loop length</span>
              <CustomSelect value={String(selClip.bars ?? 0)} options={LENGTH_OPTIONS} className={`${SELECT_CLASS} w-36`}
                onChange={(v) => act().setClip(selected.scene, selected.ch, Number(v) > 0 ? { pattern: selClip.pattern, bars: Number(v) } : { pattern: selClip.pattern })} />
              <Button size="sm" variant="default" className="font-normal" onClick={() => { useTrackerStore.getState().setCurrentPattern(selClip.pattern); useUIStore.getState().setActiveView('tracker'); }}>Edit in Tracker</Button>
            </>
          )}
          <Button size="sm" variant="ghost" className="font-normal ml-auto" icon={<Trash2 size={11} />} onClick={() => { act().removeScene(selected.scene); setSelected({ scene: 0, ch: selected.ch }); }}>Remove scene</Button>
        </div>
      )}
    </div>
  );
};

export default ClipLauncherView;
