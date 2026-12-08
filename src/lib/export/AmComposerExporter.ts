/**
 * AmComposerExporter.ts - save an AM-Composer (.amc) song: the module it was loaded from with the four note streams
 * rebuilt from the grid (AmComposerParser.ts: one row per step). A cell that still reads like its loaded entry keeps
 * the entry's bytes, so an unedited song saves byte-exact. An edited note writes the ProTracker period of the note;
 * a note typed on an empty step adds an entry (instrument from the cell, else the voice's last one); a cleared note
 * removes its entry. When the streams change length, every offset behind them (effect streams, sample and loop
 * offsets, the long at $14) moves with them. Samples are passed through.
 * The effect streams are rebuilt the same way from the first effect column (amcEffectCell): a cell that still reads
 * like its loaded entry keeps the entry's bytes; an edited effect keeps the arguments the cell cannot show when the
 * command stays the same; a new slide or arpeggio starts on the voice's last note period and runs until its next note.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { noteToPeriod, periodToGridNote } from '@/lib/amiga/periodNotes';
import {
  AMC_INSTRUMENTS_OFFSET, AMC_INSTRUMENT_SIZE, AMC_ROWS_PER_PATTERN, AMC_STREAMS_OFFSET, AMC_VOICES, AMC_VOLUME_BASE,
  AMC_EFFECT_ARPEGGIO, AMC_EFFECT_FILTER, AMC_EFFECT_SET_PERIOD, AMC_EFFECT_SET_VOLUME, AMC_EFFECT_SLIDE, AMC_RAW_ARPEGGIO_EFFTYP,
  amcCell, amcEffectCell, readAmComposer, type AmcEffect, type AmcNote,
} from '@/lib/import/formats/AmComposerParser';

export interface AmComposerExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const put32 = (b: Uint8Array, o: number, v: number): void => { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; };
const word = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff];

/** J00 as loaded, or J typed from the keyboard (IT's arpeggio letter, effTyp 0x13). */
const isRawArpeggio = (effTyp: number): boolean => effTyp === AMC_RAW_ARPEGGIO_EFFTYP || effTyp === 0x13;

/** The command an effect cell asks for, or 0 when the cell holds no AM-Composer effect. */
function cellCommand(effTyp: number, eff: number): number {
  if (effTyp === 0x00) return eff ? AMC_EFFECT_ARPEGGIO : 0;
  if (isRawArpeggio(effTyp)) return AMC_EFFECT_ARPEGGIO;
  if (effTyp === 0x01 || effTyp === 0x02) return AMC_EFFECT_SLIDE;
  if (effTyp === 0x03) return AMC_EFFECT_SET_PERIOD;
  if (effTyp === 0x0c) return AMC_EFFECT_SET_VOLUME;
  if (effTyp === 0x0e && eff < 0x10) return AMC_EFFECT_FILTER;
  return 0;
}

/**
 * Argument bytes for an edited effect cell. `e` is the loaded entry of the step when it has the same command (its
 * hidden arguments are kept); `period` is the voice's last note period, `ticks` the ticks to its next note.
 */
function effectArgs(command: number, effTyp: number, eff: number, e: AmcEffect | undefined, period: number, ticks: number): number[] | null {
  const a = e ? Array.from(e.args) : null;
  switch (command) {
    case AMC_EFFECT_SET_PERIOD: {
      const p = noteToPeriod(eff);
      return p ? [a ? a[0] : 0, ...word(p)] : null;
    }
    case AMC_EFFECT_SLIDE: {
      const delta = effTyp === 0x01 ? eff : -eff;
      return a ? [a[0], ...word(delta), ...a.slice(3)] : [1, ...word(delta), ...word(Math.min(0xffff, ticks)), ...word(period)];
    }
    case AMC_EFFECT_SET_VOLUME: return [a ? a[0] : 0, ...word(Math.min(64, eff))];
    case AMC_EFFECT_ARPEGGIO: {
      // J00 has no periods of its own: only the loaded entry's can be kept.
      if (isRawArpeggio(effTyp)) return a;
      const base = a ? (a[1] << 8) | a[2] : period;
      if (!base) return null;
      const three = [base, Math.round(base / 2 ** ((eff >> 4) / 12)), Math.round(base / 2 ** ((eff & 0x0f) / 12))];
      return [a ? a[0] : Math.min(0xff, ticks), ...Array.from({ length: 8 }, (_, i) => word(three[i % 3])).flat()];
    }
    case AMC_EFFECT_FILTER: return [eff];
    default: return null;
  }
}

export async function exportAmComposer(song: TrackerSong): Promise<AmComposerExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('AM-Composer export needs the module the song was loaded from');
  if (song.uadeVariableLayout?.formatId !== 'amComposer') throw new Error('AM-Composer export needs the layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.amc').split('/').pop() ?? 'module.amc';
  const loaded = new Uint8Array(src);
  const m = readAmComposer(loaded);
  if (!m) throw new Error('AM-Composer export: the loaded module is not one the grid holds');
  const warnings: string[] = [];

  const streams = m.notes.map((list, ch) => {
    const loadedAt = new Map(list.map((n) => [n.step, n]));
    const out: AmcNote[] = [];
    let lastInstrument = 0;
    for (let step = 0; step < m.steps; step++) {
      const e = loadedAt.get(step);
      const cell = song.patterns[Math.floor(step / AMC_ROWS_PER_PATTERN)]?.channels[ch]?.rows[step % AMC_ROWS_PER_PATTERN];
      let n = e;
      if (cell) {
        const shown = e ? amcCell(e) : undefined;
        const same = shown ? cell.note === shown.note && cell.instrument === shown.instrument && cell.volume === shown.volume
          : cell.note === 0;
        if (!same) {
          const where = `voice ${ch + 1} step ${step}`;
          const period = e && periodToGridNote(e.period) === cell.note ? e.period : noteToPeriod(cell.note);
          const instrument = cell.instrument || (e ? e.instrument : lastInstrument || 1);
          if (cell.note === 0 && !(e && period === e.period)) n = undefined;
          else if (!period) warnings.push(`${where}: note ${cell.note} has no Amiga period; not written`);
          else if (instrument > m.numInstruments) warnings.push(`${where}: instrument ${instrument} is not in the module; not written`);
          else {
            const typed = cell.volume >= AMC_VOLUME_BASE && cell.volume <= AMC_VOLUME_BASE + 64;
            const volume = shown && cell.volume === shown.volume ? e!.volume : typed ? cell.volume - AMC_VOLUME_BASE : e ? e.volume : 64;
            n = { step, instrument, volume, period };
          }
        }
      }
      if (n) { out.push(n); lastInstrument = n.instrument; }
    }
    const bytes = new Uint8Array(out.length * 6 + 4);
    out.forEach((x, i) => bytes.set([x.step >> 8, x.step & 0xff, x.instrument, x.volume, x.period >> 8, x.period & 0xff], i * 6));
    bytes.set([m.steps >> 8, m.steps & 0xff, 0xff, 0xff], out.length * 6);
    return { bytes, out };
  });

  const effectStreams = m.effects.map((list, ch) => {
    const loadedAt = new Map(list.map((e) => [e.step, e]));
    const notes = streams[ch].out;
    const bytes: number[] = [];
    for (let step = 0; step < m.steps; step++) {
      const e = loadedAt.get(step);
      const cell = song.patterns[Math.floor(step / AMC_ROWS_PER_PATTERN)]?.channels[ch]?.rows[step % AMC_ROWS_PER_PATTERN];
      let entry: number[] | null = e ? [e.command, ...e.args] : null;
      const shown = e ? amcEffectCell(e) : { effTyp: 0, eff: 0 };
      if (cell && (cell.effTyp !== shown.effTyp || cell.eff !== shown.eff)) {
        const command = cellCommand(cell.effTyp, cell.eff);
        const where = `voice ${ch + 1} step ${step}`;
        if (command === 0 && cell.effTyp === 0 && cell.eff === 0) entry = null;
        else if (command === 0) warnings.push(`${where}: effect ${cell.effTyp.toString(16)}${cell.eff.toString(16).padStart(2, '0')} is not an AM-Composer effect; not written`);
        else {
          const prev = notes.filter((x) => x.step <= step).pop();
          const next = notes.find((x) => x.step > step)?.step ?? m.steps;
          // The player advances a step every fourth tick.
          const args = effectArgs(command, cell.effTyp, cell.eff, e?.command === command ? e : undefined, prev?.period ?? 0, 4 * (next - step));
          if (args) entry = [command, ...args];
          else warnings.push(`${where}: effect ${cell.effTyp.toString(16)}${cell.eff.toString(16).padStart(2, '0')} needs a note period; not written`);
        }
      }
      if (entry) bytes.push(...word(step), ...entry);
    }
    bytes.push(...word(m.steps), 0xff, 0xff);
    return Uint8Array.from(bytes);
  });

  const oldStart = m.noteOffsets[0];
  const oldEnd = m.effectOffsets[AMC_VOICES - 1] + m.effectSizes[AMC_VOICES - 1];
  const newSize = [...streams.map((x) => x.bytes), ...effectStreams].reduce((s, x) => s + x.length, 0);
  const delta = newSize - (oldEnd - oldStart);
  const data = new Uint8Array(loaded.length + delta);
  data.set(loaded.subarray(0, oldStart));
  let at = oldStart;
  [...streams.map((x) => x.bytes), ...effectStreams].forEach((bytes, i) => { data.set(bytes, at); put32(data, AMC_STREAMS_OFFSET + 4 * i, at); at += bytes.length; });
  data.set(loaded.subarray(oldEnd), at);
  if (delta !== 0) {
    // Every file offset that points behind the note streams moves with them.
    const moved = [0x14];
    for (let i = 0; i < m.numInstruments; i++) moved.push(AMC_INSTRUMENTS_OFFSET + i * AMC_INSTRUMENT_SIZE, AMC_INSTRUMENTS_OFFSET + i * AMC_INSTRUMENT_SIZE + 6);
    for (const o of moved) { const v = u32(loaded, o); if (v >= oldEnd && v <= loaded.length) put32(data, o, v + delta); }
  }
  return { data, filename: name, warnings };
}
