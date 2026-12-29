/**
 * tingRecord.ts - record mode of the Up Rough Ting pads: the front (both views) and MIDI write what they play into the pattern.
 * Groups A to D start at their own channel, counted from the cursor. A pad never overwrites another one: it takes the next free channel.
 * Plain functions and no hook, because the MIDI store records with them too.
 */
import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';
import { MAX_CHANNELS } from '@/constants/trackerConstants';
import { channelCountIsFixed, getActiveFormatLimits } from '@/lib/formatCompatibility';
import { columnPatchAt } from '@/lib/tracker/columnPatchAt';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { cellAt, NOTE_OFF, placeOf, planNow, recordNote, recordsAtPlayhead, windowMayWrite, writeOff, type Place, type Written } from '@/lib/tracker/recordNote';
import { getToneEngine } from '@engine/ToneEngine';
import type { UpRoughTingSynth } from '@engine/upRoughTing/UpRoughTingSynth';
import { TING_GROUP_PADS, TING_PLAY_LOOP, tingFilePad, tingNotePatch, tingPlayed, tingValue } from '@engine/upRoughTing/upRoughTingKit';
import { TING_SONG_SPEED, tingProjectSong } from '@engine/upRoughTing/tingProjectSong';
import type { TingPackProject } from '@engine/upRoughTing/upRoughTingPacks';
import { UP_ROUGH_TING_FIRST_NOTE } from '@engine/upRoughTing/upRoughTingParams';
import { useCursorStore } from '@stores/useCursorStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useMixerStore } from '@stores/useMixerStore';
import { notify } from '@stores/useNotificationStore';
import { createEmptyPattern, useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';

/** Notes that wait for their note off: a held pad by what holds it, a loop by instrument and pad. */
const holds = new Map<string, Written>();
const loops = new Map<string, Written & { instrumentId: number; pad: number; replaced?: ReturnType<typeof cellAt> }>();

/** Where a loop pressed now starts: the next bar. songClock.ts counts the bar from the pattern start in the same way. */
function nextBar(row: number): Place {
  const { speed, timeSignature } = useTransportStore.getState();
  const rows = (TICKS_PER_QUARTER * timeSignature[0]) / speed;
  return placeOf(Math.ceil((Math.floor(row / rows) + 1) * rows));
}

function lights(instrumentId: number): Pick<UpRoughTingSynth, 'sounding' | 'waiting'> | undefined {
  const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  const synth = instrument && getToneEngine().getInstrument(instrumentId, instrument);
  return synth && 'sounding' in synth ? synth as UpRoughTingSynth : undefined;
}
const lit = (groups: readonly number[] | undefined, pad: number): boolean =>
  ((groups?.[Math.floor(pad / TING_GROUP_PADS)] ?? 0) >> (pad % TING_GROUP_PADS) & 1) === 1;

/**
 * A pad or key goes down or up. Call it before the sound starts: a Loop pad is switched by what sounds until now.
 * `asPad`: the key is the pad itself also with Keys on, as the pads of the desktop view play.
 */
export function tingRecord(holder: string, instrumentId: number, key: number, down: boolean, volume?: number, asPad = false): void {
  const mayWrite = useEditorStore.getState().recordMode && windowMayWrite();
  if (!down) {
    const held = holds.get(holder);
    holds.delete(holder);
    // also with Record off by now: the note was written, so it gets its end
    if (held && windowMayWrite() && recordsAtPlayhead()) writeOff(held);
    return;
  }
  const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  const note = midiToNoteValue(key);
  if (!instrument || !note) return;

  const config = instrument.upRoughTing ?? {};
  const keys = asPad ? null : tingPlayed(config, key), pad = keys?.pad ?? key - UP_ROUGH_TING_FIRST_NOTE;
  if (pad < 0 || pad >= 4 * TING_GROUP_PADS) return;
  const mode = tingValue(config, 'pad', pad, 'playMode');
  const loop = !keys && mode === TING_PLAY_LOOP, loopKey = `${instrumentId}:${pad}`;
  if (!mayWrite) {
    if (loop) loops.delete(loopKey); // switched without Record: the note written earlier no longer belongs to what sounds
    return;
  }
  const synth = lights(instrumentId), playing = recordsAtPlayhead();

  if (loop && (lit(synth?.sounding, pad) || lit(synth?.waiting, pad))) {
    const started = loops.get(loopKey);
    loops.delete(loopKey);
    if (!started) return;
    // still waiting for its bar: it never sounds, so its note goes and what it replaced, as a note off, comes back
    if (playing && !lit(synth?.sounding, pad)) {
      if (cellAt(started, started.channel)?.note === started.note) {
        const { note: oldNote = 0, instrument: oldInstrument = 0, volume: oldVolume = 0 } = started.replaced ?? {};
        useTrackerStore.getState().setCell(started.channel, started.row, columnPatchAt(started.channel, started.row, 0, { note: oldNote, instrument: oldInstrument, volume: oldVolume }, started.pattern), started.pattern);
      }
    } else writeOff(started);
    return;
  }

  const plan = planNow();
  if (!plan.write) return;
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  const to: Place = loop && playing ? nextBar(useTransportStore.getState().currentRow) : { pattern: currentPatternIndex, row: plan.row };
  const patch = tingNotePatch(config, note, undefined, asPad);
  // a channel is taken while a held pad or a running loop has its note open there: a new note would cut it
  const taken = new Set([
    ...[...holds].filter(([who]) => who !== holder).map(([, w]) => w.channel),
    ...[...loops.values()].filter((l) => l.instrumentId === instrumentId && l.pad !== pad && (lit(synth?.sounding, l.pad) || lit(synth?.waiting, l.pad))).map((l) => l.channel),
  ]);
  const channels = patterns[to.pattern]?.channels.length ?? 0;
  let channel = useCursorStore.getState().cursor.channelIndex + Math.floor(pad / TING_GROUP_PADS);
  for (; channel < channels; channel++) {
    if (taken.has(channel)) continue;
    const cell = cellAt(to, channel);
    if (!cell?.note || cell.note === NOTE_OFF) break;
    if (cell.note === patch.note && cell.instrument === instrumentId && (!keys || cell.eff === patch.eff)) break; // the same pad again
  }
  if (channel >= channels) {
    notify.warning('No free channel for this pad. Move the cursor to the left or add a channel.');
    return;
  }
  const replaced = playing ? cellAt(to, channel) : undefined; // step entry can insert a row, and then nothing was replaced
  if (!recordNote({ note, instrumentId, channel, row: to.row, noteColumn: 0, volume, patternIndex: to.pattern, tingPad: asPad })) return;
  const written: Written = { ...to, channel, note: patch.note ?? note };
  if (loop) loops.set(loopKey, { ...written, instrumentId, pad, replaced });
  else if (mode !== 0 && playing) holds.set(holder, written); // step entry has no length, so no note off
  if (plan.nextCursorRow !== null) useCursorStore.getState().moveCursorToRow(plan.nextCursorRow);
}

/** Pads pressed and let go at one time, the switch of a bank: in step entry they share a row and the cursor moves once. */
export function tingRecordTogether(instrumentId: number, keys: readonly number[], asPad = false): void {
  const { rowIndex } = useCursorStore.getState().cursor;
  let next = rowIndex;
  for (const key of keys) {
    tingRecord(`bank:${instrumentId}:${key}`, instrumentId, key, true, undefined, asPad);
    tingRecord(`bank:${instrumentId}:${key}`, instrumentId, key, false);
    const { cursor, moveCursorToRow } = useCursorStore.getState();
    if (cursor.rowIndex === rowIndex) continue;
    next = cursor.rowIndex;
    moveCursorToRow(rowIndex);
  }
  if (next !== rowIndex) useCursorStore.getState().moveCursorToRow(next);
}

/** No note stands in the song. */
export const songHasNoNotes = (): boolean => !useTrackerStore.getState().patterns.some((p) => p.channels.some((c) => c.rows.some((r) => r.note)));

/**
 * The loops that start with a project of a pack (pads as the file counts them), as notes on row 0 of the first pattern: group A
 * from channel 1, B from 2, C from 3, D from 4. Only into a song without notes. Returns how many were written.
 */
export function writeTingStarts(instrumentId: number, starts: readonly number[]): number {
  const { patterns, patternOrder, setCell } = useTrackerStore.getState();
  const first = patternOrder[0] ?? 0, channels = patterns[first]?.channels.length ?? 0;
  if (!windowMayWrite() || !songHasNoNotes()) return 0;
  const taken = new Set<number>();
  for (const filePad of starts) {
    const pad = tingFilePad(filePad), note = midiToNoteValue(UP_ROUGH_TING_FIRST_NOTE + pad);
    let channel = Math.floor(pad / TING_GROUP_PADS);
    while (taken.has(channel)) channel++;
    if (channel >= channels) continue;
    setCell(channel, 0, { note, instrument: instrumentId }, first);
    if (cellAt({ pattern: first, row: 0 }, channel)?.note === note) taken.add(channel); // the song format can refuse it
  }
  return taken.size;
}

/**
 * The patterns, scenes and start loops of an opened project of a pack, after its sounds are on the pads. New patterns behind those of the
 * song and a new order, one Undo step; only into a song without notes. `told`: what was written and what was not, for the panel.
 */
export function writeTingProject(instrumentId: number, project: TingPackProject): { starts: number; told: string[] } {
  const { starts = [], patterns: read } = project;
  const tracker = useTrackerStore.getState(), instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  if (!read?.length || !instrument) return { starts: writeTingStarts(instrumentId, starts), told: ['no patterns read'] };
  const refusal = !songHasNoNotes() ? 'the song has notes already'
    : !windowMayWrite() || getActiveFormatLimits() || channelCountIsFixed() ? 'the format of the open song cannot hold them'
      : useTransportStore.getState().speed !== TING_SONG_SPEED ? `the song does not play at speed ${TING_SONG_SPEED}` : null;
  if (refusal) return { starts: writeTingStarts(instrumentId, starts), told: [`patterns and scenes not written: ${refusal}`] };

  const song = tingProjectSong(project, instrument.upRoughTing ?? {}, instrumentId, MAX_CHANNELS);
  if (!song.patterns.length) return { starts: writeTingStarts(instrumentId, starts), told: song.told };
  const first = tracker.patterns.length, channels = Math.max(song.channels, ...tracker.patterns.map((p) => p.channels.length));
  tracker.multiPatternEdit(`Patterns of ${project.name}`, (state) => {
    for (const p of state.patterns) if (p.channels.length < channels) p.channels.push(...createEmptyPattern(p.length, channels).channels.slice(p.channels.length));
    for (const { name, length, cells } of song.patterns) {
      const pattern = { ...createEmptyPattern(length, channels), name };
      for (const { channel, row, cell } of cells) Object.assign(pattern.channels[channel].rows[row], cell);
      state.patterns.push(pattern);
    }
    state.patternOrder = song.order.map((i) => first + i);
    state.currentPositionIndex = 0;
  });
  useMixerStore.getState().fitStrips(channels);
  useTrackerStore.getState().setCurrentPattern(first + song.order[0]);
  return { starts: song.starts, told: song.told };
}
