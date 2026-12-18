/**
 * Owner 2026-11-03: "tfmx pattern scroll is broken it scrolls too fast and stops scrolling after a while in
 * turrican bonus".
 *
 * Cause: the grid row was guessed from elapsed time (a 20 ms jiffy against a timing table built from voice 0's
 * waits only, ignoring tempo and loops), so it ran ahead and then stuck on the table's last entry.
 *
 * Now the native decoder reports the trackstep it plays and the mdat offset of the pattern command it is on
 * (TFMXDecoder::getPlayPosition), and tfmxGridPositionAt maps that to the grid cell holding that command.
 * This pins the mapping on the real song: every command cell the grid shows is found again at its own pattern
 * and row when the decoder reports its step and offset.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTFMXFile, tfmxCommandTicks, tfmxTrackTiming } from '@/lib/import/formats/TFMXParser';
import { tfmxCommandDelay, tfmxGridPositionAt } from '@/engine/tfmx/tfmxPlayPosition';

const bytes = readFileSync('public/data/songs/tfmx/mdat.turrican_bonus');
const song = parseTFMXFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'mdat.turrican_bonus');

describe('TFMX: the grid follows the decoder position (mdat.turrican_bonus)', () => {
  it('every grid command cell is found at its own pattern and row from the step and offset the decoder reports', () => {
    const layout = song.uadePatternLayout!;
    const native = song.tfmxNative!;
    const gridSteps = native.gridSteps;
    const rowCount = (p: number) => song.patterns[p]?.length ?? 0;
    expect(gridSteps.length).toBe(song.patterns.length);
    expect(new Set(gridSteps).size, 'one grid pattern per trackstep').toBe(gridSteps.length);

    let checked = 0;
    let lastPattern = -1;
    for (let p = 0; p < song.patterns.length; p++) {
      expect(gridSteps[p], `grid pattern ${p} shows a trackstep`).toBeGreaterThanOrEqual(0);
      for (let row = 0; row < rowCount(p); row++) {
        for (let ch = 0; ch < layout.numChannels; ch++) {
          const offset = layout.getCellFileOffset!(p, row, ch);
          if (offset < 0) continue;
          // the step the grid pattern stands for really plays this command on one of its tracks (independent of gridSteps' own order);
          // the column is the Paula voice the command plays on, not the track (tfmxGridVoiceColumns.test.ts)
          const step = native.tracksteps.find((t) => t.stepIndex === gridSteps[p])!;
          expect(step.voices.some((v) => native.patterns[v.patternNum]?.some((c) => c.fileOffset === offset)), `step ${gridSteps[p]} column ${ch} plays offset ${offset}`).toBe(true);
          const at = tfmxGridPositionAt(layout, gridSteps, native.gridRowTicks, rowCount, gridSteps[p], offset, -1);
          expect(at, `pattern ${p} row ${row} voice ${ch}`).toEqual({ pattern: p, row });
          checked++;
          lastPattern = p;
        }
      }
    }
    // the scroll reaches the song's last grid pattern (it used to stop part way)
    expect(lastPattern).toBe(song.patterns.length - 1);
    expect(checked).toBeGreaterThan(song.patterns.length);
  });

  it('a step the grid does not show, or an offset that is no command of it, holds the grid still', () => {
    const layout = song.uadePatternLayout!;
    const gridSteps = song.tfmxNative!.gridSteps;
    const rowCount = (p: number) => song.patterns[p]?.length ?? 0;
    expect(tfmxGridPositionAt(layout, gridSteps, song.tfmxNative!.gridRowTicks, rowCount, -5, 0, -1)).toBeNull();
    expect(tfmxGridPositionAt(layout, gridSteps, song.tfmxNative!.gridRowTicks, rowCount, gridSteps[0], 0x7fffffff, -1)).toBeNull();
  });

  // Owner 2026-11-03: "whould the individual channels scroll separately in tfmx or why is it acting weird?"
  // Rows were command indexes per voice, so row N was a different moment on each voice and one cursor
  // could only be right for one voice. Rows are now pattern ticks: a command sits on the tick it plays.
  it('a grid row is the same pattern tick on every voice: each command sits on the tick the decoder plays it', () => {
    const layout = song.uadePatternLayout!;
    const native = song.tfmxNative!;
    const buf = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Decoder rule, written out here (Chris/Pattern.cpp): Note+wait 0x7F..0xBF holds ee + 1 ticks, F3 holds bb + 1.
    const holds = (o: number) => (buf[o] >= 0x7f && buf[o] < 0xc0 ? buf[o + 3] + 1 : buf[o] === 0xf3 ? buf[o + 1] + 1 : 0);
    let compared = 0;
    for (let p = 0; p < song.patterns.length; p++) {
      const ticks = native.gridRowTicks[p];
      expect(ticks.length).toBe(song.patterns[p].length);
      for (let r = 1; r < ticks.length; r++) expect(ticks[r]).toBeGreaterThanOrEqual(ticks[r - 1]);
      const step = native.tracksteps.find((t) => t.stepIndex === native.gridSteps[p])!;
      for (let ch = 0; ch < layout.numChannels; ch++) {
        const voice = step.voices[ch];
        if (!voice || voice.isStop || voice.isHold) continue;
        let tick = 0;
        for (const cmd of native.patterns[voice.patternNum] ?? []) {
          // a track's command sits in the column of the voice it plays on, so look in every column
          let row = 0;
          while (row < ticks.length && !Array.from({ length: layout.numChannels }, (_, c) => layout.getCellFileOffset!(p, row, c)).includes(cmd.fileOffset)) row++;
          if (row === ticks.length) { const s = native.gridStackOffsets?.[p] ?? []; for (let i = 0; i < s.length; i += 3) if (s[i] === cmd.fileOffset) row = s[i + 2]; } // stacked on its tick
          // only a command the step ends before (first F0 of any track) is left out
          if (row === ticks.length) { expect(tick, `step ${step.stepIndex} track ${ch} shows offset ${cmd.fileOffset}`).toBeGreaterThanOrEqual(ticks[ticks.length - 1]); break; }
          // A row is the song's step (owner 2026-12-17), so a command off the step sits on its row with a delay:
          // row tick + delay is the tick the decoder plays it.
          let delay = 0;
          const delays = native.gridDelays?.[p] ?? [];
          for (let i = 0; i < delays.length; i += 3) if (delays[i] === cmd.fileOffset) delay = delays[i + 1];
          expect(ticks[row] + delay, `step ${step.stepIndex} voice ${ch} offset ${cmd.fileOffset}`).toBe(tick);
          tick += holds(cmd.fileOffset);
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(song.patterns.length * 4);
  });

  // Owner 2026-12-17: "the tfmx channels do they have different length? it looks like we draw empty positions
  // where there should be none". A step ends on the first F0 any track reaches; the grid drew every track's
  // whole pattern (turrican 2 level 0-intro step 3: 195 rows drawn, 35 played) and nothing for a held track.
  it('a grid pattern ends where its step ends, and a held track shows its pattern on from there', () => {
    const layout = song.uadePatternLayout!;
    const native = song.tfmxNative!;
    const buf = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let ended = 0, held = 0, heldShown = 0;
    for (let p = 0; p < song.patterns.length; p++) {
      const ticks = native.gridRowTicks[p];
      const step = native.tracksteps.find((t) => t.stepIndex === native.gridSteps[p])!;
      const ends = step.voices.filter((v) => v && !v.isStop && !v.isHold)
        .map((v) => tfmxTrackTiming(buf, native.patternPointers, native.patternPointers[v.patternNum]).endTick).filter((t) => t >= 0);
      if (ends.length > 0) { expect(ticks[ticks.length - 1], `step ${step.stepIndex} rows past its end`).toBeLessThanOrEqual(Math.min(...ends)); ended++; }
      const before = native.tracksteps.find((t) => t.stepIndex === native.gridSteps[p] - 1);
      step.voices.forEach((v, t) => {
        const was = before?.voices[t];
        if (!v?.isHold || !was || was.isStop || was.isHold || before!.isEFFE) return;
        held++;
        const offsets = new Set((native.patterns[was.patternNum] ?? []).map((c) => c.fileOffset));
        for (let row = 0; row < ticks.length; row++) for (let c = 0; c < layout.numChannels; c++) if (offsets.has(layout.getCellFileOffset!(p, row, c))) { heldShown++; return; }
      });
    }
    expect(ended).toBeGreaterThan(song.patterns.length / 2);
    // this song holds no track; measured on turrican 2 level 0-intro (not in the repo): track reports off the grid 1450 -> 89 in 120 s
    expect(heldShown).toBe(held);
  });

  it('while a voice waits on a note, the cursor moves down the ticks of that wait', () => {
    const layout = song.uadePatternLayout!;
    const native = song.tfmxNative!;
    const rowCount = (p: number) => song.patterns[p]?.length ?? 0;
    let checked = 0;
    for (let p = 0; p < song.patterns.length && checked < 50; p++) {
      const ticks = native.gridRowTicks[p];
      for (let row = 0; row < ticks.length; row++) {
        const first = layout.getCellFileOffset!(p, row, 0);
        if (first < 0) continue;
        // The row's command that holds the voice: its first, or one stacked after it (a note, then an F3 wait).
        const stacked = native.gridStackOffsets?.[p] ?? [];
        const inRow = [first];
        for (let i = 0; i + 2 < stacked.length; i += 3) if (stacked[i + 1] === 0 && stacked[i + 2] === row) inRow.push(stacked[i]);
        const offset = inRow.find((o) => tfmxCommandTicks(bytes, o) >= 3);
        if (offset === undefined) continue;
        // A row is the song's step (owner 2026-12-17), not a tick: the command plays on row tick + delay, holds the
        // ticks the decoder gives it (Chris/Pattern.cpp), and the cursor is on the row that holds the tick playing.
        const rowStep = native.gridTicksPerRow ?? 1;
        const start = ticks[row] + tfmxCommandDelay(native.gridDelays?.[p], offset, 0);
        const held = tfmxCommandTicks(bytes, offset);
        const duration = start + held <= ticks[ticks.length - 1] + rowStep ? held : 0; // the hold ends inside the pattern
        if (duration < 3) continue;
        // decoder wait counts down duration - 1 .. 0 while the voice holds this command
        for (let wait = duration - 1; wait >= 0; wait--) {
          const at = tfmxGridPositionAt(layout, native.gridSteps, native.gridRowTicks, rowCount, native.gridSteps[p], offset, wait, native.gridStackOffsets, native.gridDelays)!;
          expect(at.pattern).toBe(p);
          const playing = start + duration - 1 - wait;
          expect(ticks[at.row], `pattern ${p} row ${row} wait ${wait}`).toBe(playing - (playing % rowStep));
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});
