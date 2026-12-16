/**
 * The real DUB-1 generator's action stream against the written song: every stab, ping, bass note and drum hit has
 * its cell, and every song-state move (Song Cutoff, Echo Send, Noise Echo, Arc, Arc Depth, each stab's throw, the
 * glides) has its lane value on its row. Playing the cells is the machine's song.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fm1DubSongToTracker } from '../writeFm1DubSong';
import { readFm1DubWasmData, FM1DUB_EV } from '@/engine/fm1dub/fm1dubWasm';
import { FM1DUB_KIT_NOTES } from '@/engine/fm1dub/fm1dubParams';
import { midiToXMNote } from '@/lib/xmConversions';

const dir = path.resolve(__dirname, '../../../../public/fm1dub');
const PIECE = 1;
const SEED = 1;

describe('DUB-1 generated song: every action is pattern data', () => {
  it('has a cell or lane value for each generator action at its row', async () => {
    const data = await readFm1DubWasmData(fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8'),
      fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')));
    // 400 bars: past the outro, so its throws and the noise into the echo are in the stream
    const gen = await data.generate(PIECE, SEED, 400);
    const song = fm1DubSongToTracker(data, PIECE, gen, 't');
    const events = [...gen.events].sort((a, b) => a.time - b.time);
    const bpm = data.pieces[PIECE]!.params[data.index.tempo]!;
    const rowFrames = (44100 * 60) / (bpm * 4);
    const nearest = (t: number) => Math.round(t / rowFrames);
    const place = (t: number) => { const p = t / rowFrames; const r = Math.floor(p); return Math.round((p - r) * 6) >= 6 ? r + 1 : r; };
    const curves = song.extras?.automation ?? [];
    const channels = song.patterns[0]!.channels;
    const laneValue = (ch: number, param: number, row: number) => {
      const c = curves.find((k) => k.patternId === song.patterns[Math.floor(row / 64)]!.id && k.channelIndex === ch &&
        k.parameter === `fm1dub.${param}`);
      if (!c) return data.pieces[PIECE]!.params[param];
      const pt = [...c.points].reverse().find((p) => p.row <= row % 64)!;
      const d = data.params[param]!;
      return Math.round(d.min + pt.value * (d.max - d.min));
    };

    // Expected value per (param, row): the last move of a row wins; a stab's throw sits on its note row
    const sf = data.index.songFirst;
    const want = new Map<string, number>();
    let thrown = 0;
    for (const e of events) {
      if (e.kind === FM1DUB_EV.param) want.set(`${e.note}:${nearest(e.time)}`, e.arg);
      if (e.kind === FM1DUB_EV.chord) { want.set(`${sf + 5}:${place(e.time)}`, e.arg ? 1 : 0); thrown += e.arg ? 1 : 0; }
    }
    expect(thrown).toBeGreaterThan(0);
    expect([...want.keys()].some((k) => k.startsWith(`${sf + 2}:`))).toBe(true); // the outro's noise into the echo
    let checked = 0;
    for (const [key, v] of want) {
      const [param, row] = key.split(':').map(Number) as [number, number];
      const off = param - sf;
      const chs = off === 0 || off === 5 ? [0] : off === 2 ? [11] : [0, 11];
      for (const ch of chs) expect(laneValue(ch, param, row), `param ${param} row ${row} channel ${ch}`).toBe(v);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);

    // Notes: a cell with the note on a channel of its lane at its row (a note at volume 00 under its fader writes none)
    // the part faders per row as the writer reads them: a move on its nearest row, the last of a row wins
    const fader = Array.from({ length: 6 }, () => new Map<number, number>());
    for (const e of events) if (e.kind === FM1DUB_EV.fader) fader[e.note]!.set(nearest(e.time), e.vel);
    const faderAt = (part: number, row: number) => {
      let v = 127;
      for (const [r, g] of fader[part]!) if (r <= row) v = g;
      return v;
    };
    const laneOf = (kind: number, arg: number) => kind === FM1DUB_EV.chord ? 'Chord' : kind === FM1DUB_EV.ping ? `Ping ${arg + 1}` :
      kind === FM1DUB_EV.bassOn ? 'Bass' : ['Kick', 'Shaker', 'Open Hat', 'Rim', 'Clap'][arg]!;
    let notes = 0;
    for (const e of events) {
      const isNote = e.kind === FM1DUB_EV.chord || e.kind === FM1DUB_EV.ping || e.kind === FM1DUB_EV.bassOn || e.kind === FM1DUB_EV.drum;
      if (!isNote) continue;
      const part = e.kind === FM1DUB_EV.chord ? 0 : e.kind === FM1DUB_EV.ping ? 1 : e.kind === FM1DUB_EV.bassOn ? 2 : e.arg === 0 ? 3 : 4;
      const row = place(e.time);
      if (Math.round((e.vel * faderAt(part, row) / 127) * 64 / 127) === 0) continue; // volume 00 at its strike
      const lane = laneOf(e.kind, e.arg);
      const note = midiToXMNote(e.kind === FM1DUB_EV.drum ? FM1DUB_KIT_NOTES[e.arg]! : e.note);
      const hit = song.patterns[Math.floor(row / 64)]!.channels.some((c) =>
        (c.name === lane || c.name.startsWith(`${lane} `)) && c.rows[row % 64]!.note === note);
      expect(hit, `${lane} note ${e.note} row ${row}`).toBe(true);
      notes++;
    }
    expect(notes).toBeGreaterThan(100);
    expect(channels.every((c) => c.instrumentId !== null)).toBe(true);
  }, 60_000);
});
