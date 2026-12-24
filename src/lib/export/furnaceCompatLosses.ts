import type { FurnaceNativeData } from '@/types/tracker';
import type { FurnaceModule } from '../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue, type FurnacePattern, type FurnacePatternCell } from '../import/formats/furnace/FurnacePatternParser';
import { effectNotationOf } from '../tracker/effectNotation';
import { cellToFile, FILE_NOTE_OFF, type FurnaceModuleSong } from './FurnaceModuleExporter';
import { FurnaceSpeeds } from './furnaceSpeeds';

/** Compatibility flags of a song that change what Furnace plays, with the value a new song has. */
const FLAGS = {
  limitSlides: 0, legacyVolumeSlides: 0, compatibleArpeggio: 0, noteOffResetsSlides: 1, targetResetsSlides: 1, arpNonPorta: 0,
  brokenShortcutSlides: 0, ignoreDuplicateSlides: 0, stopPortaOnNoteOff: 0, continuousVibrato: 0, oneTickCut: 0, newInsTriggersInPorta: 1,
  arp0Reset: 1, noSlidesOnFirstTick: 0, brokenPortaLegato: 0, buggyPortaAfterSlide: 0, brokenSpeedSel: 0, e1e2StopOnSameNote: 0,
  e1e2AlsoTakePriority: 0, rowResetsArpPos: 0, resetArpPhaseOnNewNote: 0, pitchSlideSpeed: 4, delayBehavior: 2, jumpTreatment: 0,
  ignoreJumpAtEnd: 0, loopModality: 2, linearPitch: 1, oldSampleOffset: 0,
} as const satisfies Record<string, number>;
export type CompatFlag = keyof typeof FLAGS;
/** Every flag the scanner knows except the ones the export follows. */
export const allFlagsBut = (...followed: CompatFlag[]): CompatFlag[] => (Object.keys(FLAGS) as CompatFlag[]).filter((k) => !followed.includes(k));

type Speeds = ConstructorParameters<typeof FurnaceSpeeds>;
/** The part of a parsed module the scanner reads. */
export interface FlagSong {
  compatFlags?: Record<string, unknown>;
  grooves?: Speeds[1];
  instruments: ReadonlyArray<{ macros: ReadonlyArray<{ code: number; length: number }> }>;
  subsongs: ReadonlyArray<Speeds[0] & { orders: number[][]; ordersLen: number; patLen: number }>;
  patterns: ReadonlyMap<string, { rows: FurnacePatternCell[] }>;
}

type Fx = { type: number; value: number };

/** FurnaceSequencer.cpp:416-446: where the 0Bxx / 0Dxx effects of one row lead. order -1 = no jump, -2 = the next order. */
export function rowJump(fx: readonly Fx[], jumpTreatment: number, ignoreNext: boolean): { order: number; row: number } {
  let order = -1, row = 0;
  for (const e of fx) {
    const v = Math.max(0, e.value);
    if (e.type === 0x0b && (order === -1 || jumpTreatment === 0)) { order = v; if (jumpTreatment) row = 0; }
    if (e.type !== 0x0d || ignoreNext || (jumpTreatment === 1 && order >= 0)) continue;
    if (jumpTreatment === 2 || order < 0) order = -2;
    row = v;
  }
  return { order, row };
}

/** ignoreJumpAtEnd: 0Dxx does nothing in the last order (FurnaceSequencer.cpp:428). */
export const ignoresNextOrder = (m: { compatFlags?: Record<string, unknown>; subsongs: ReadonlyArray<{ ordersLen: number }> }, subsong: number, order: number): boolean =>
  !!m.compatFlags?.ignoreJumpAtEnd && order >= m.subsongs[subsong].ordersLen - 1;

const isJump = (e: Fx): boolean => e.type === 0x0b || e.type === 0x0d;

/**
 * The song with its order list cut where the sequencer jumps, for players that can only start an order at row 0: a jump
 * into the middle of an order, or past other orders, becomes a new order of just the rows that play. The song comes back
 * unchanged when every jump leads to row 0 of the next or an earlier order (`always`: when it has no jump at all).
 * `lens` = rows each order plays, `loop` = the order the song's end leads to. Jumps are written in the first `channels` channels.
 */
export function straightenJumps(m: FurnaceModule, subsong: number, channels: number, always = false): { m: FurnaceModule; lens: number[]; loop: number; lossy: string[] } {
  const s = m.subsongs[subsong], same = { m, lens: s ? Array<number>(s.ordersLen).fill(s.patLen) : [], loop: 0, lossy: [] };
  if (!s?.ordersLen) return same;
  const cellAt = (ch: number, o: number, r: number) => m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[o]}`)?.rows[r];
  const path: Array<{ o: number; r: number }> = [], seen = new Map<string, number>();
  const jt = Number(m.compatFlags?.jumpTreatment ?? 0);
  let o = 0, r = 0, cut = false, stops = false;
  while (!seen.has(`${o}:${r}`)) {
    seen.set(`${o}:${r}`, path.length);
    path.push({ o, r });
    const fx = s.orders.flatMap((_, ch) => cellAt(ch, o, r)?.effects ?? []);
    if (fx.some((e) => e.type === 0xff)) { stops = true; break; }
    const j = rowJump(fx, jt, ignoresNextOrder(m, subsong, o)), plain = rowJump(fx, 0, false);
    if (j.order !== plain.order || j.row !== plain.row) cut = true;
    let no = j.order >= 0 ? j.order : o + 1, nr = j.row;
    if (j.order === -1) { no = r + 1 < s.patLen ? o : o + 1; nr = r + 1 < s.patLen ? r + 1 : 0; }
    if (no >= s.ordersLen) no = 0;
    if (nr >= s.patLen) nr = 0;
    if (j.order !== -1 && (always || nr > 0 || (j.order > o && no !== o + 1))) cut = true;
    o = no; r = nr;
  }
  if (!cut) return same;
  const loopAt = stops ? 0 : seen.get(`${o}:${r}`)!;
  const chunks: Array<{ o: number; r: number; len: number }> = [];
  let loop = 0;
  path.forEach((p, i) => {
    const prev = path[i - 1];
    if (prev && p.o === prev.o && p.r === prev.r + 1 && i !== loopAt) { chunks[chunks.length - 1].len++; return; }
    if (i === loopAt) loop = chunks.length;
    chunks.push({ ...p, len: 1 });
  });
  // An order number is one byte in 0Bxx and in the target players.
  if (chunks.length > 255) return { ...same, lossy: [`0Bxx / 0Dxx jumps to a row (the song needs ${chunks.length} orders, 255 fit; each order starts at row 0)`] };
  const patterns = new Map([...m.patterns].filter(([k]) => !k.startsWith(`${subsong}_`)));
  const orders = s.orders.map((): number[] => []), ids = s.orders.map(() => new Map<string, number>());
  chunks.forEach((c, i) => {
    const end = c.r + c.len - 1, last = i === chunks.length - 1;
    const flow: Fx | null = last ? (!stops && (loop > 0 || c.len < s.patLen) ? { type: 0x0b, value: loop } : null) : c.len < s.patLen ? { type: 0x0d, value: 0 } : null;
    const own = s.orders.slice(0, channels).map((_, ch) => cellAt(ch, c.o, end)?.effects ?? []);
    // Players with one effect per cell: write the jump where one was, else in a cell without effects.
    const flowCh = Math.max(0, own.findIndex((e) => e.some(isJump)) >= 0 ? own.findIndex((e) => e.some(isJump)) : own.findIndex((e) => !e.length));
    s.orders.forEach((list, ch) => {
      const add = flow && ch === flowCh ? flow : null, key = `${list[c.o]}:${c.r}:${c.len}:${add ? `${add.type}/${add.value}` : ''}`;
      let id = ids[ch].get(key);
      if (id === undefined) {
        id = ids[ch].size;
        ids[ch].set(key, id);
        const rows = Array.from({ length: c.len }, (_, k): FurnacePatternCell => {
          const cell = cellAt(ch, c.o, c.r + k) ?? { note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
          return { ...cell, effects: [...cell.effects.filter((e) => !isJump(e)), ...(add && k === c.len - 1 ? [add] : [])] };
        });
        const pattern: FurnacePattern = { subsong, channel: ch, index: id, name: '', rows };
        patterns.set(`${subsong}_${ch}_${id}`, pattern);
      }
      orders[ch].push(id);
    });
  });
  const subsongs = m.subsongs.map((x, i) => (i === subsong ? { ...s, orders, ordersLen: chunks.length } : x));
  return { m: { ...m, subsongs, patterns, compatFlags: { ...m.compatFlags, jumpTreatment: 0, ignoreJumpAtEnd: false } }, lens: chunks.map((c) => c.len), loop, lossy: [] };
}

/** A cell for the scanner; nv = convertFurnaceNoteValue's number, null = no note. */
const flagCell = (nv: number | null, instrument: number, volume: number, effects: Fx[]): FurnacePatternCell => {
  const octave = nv === null || nv >= 253 ? 0 : Math.ceil(nv / 12) - 1; // the parser writes C as note 12 of the octave below
  return { note: nv === null ? 0 : nv >= 253 ? nv - 73 : nv - octave * 12, octave, instrument, volume, effects };
};

/** compatFlagLosses for the native song data of a loaded module (notes as convertFurnaceNoteValue gives them). */
export function nativeFlagLosses(native: FurnaceNativeData, subsong: number, channels: number, instruments: ReadonlyArray<{ macros?: ReadonlyArray<{ code?: number; data: ArrayLike<number> }> }>, ignored: readonly CompatFlag[]): string[] {
  const s = native.subsongs[subsong], patterns = new Map<string, { rows: FurnacePatternCell[] }>();
  s.channels.forEach((c, ch) => c.patterns.forEach((p, i) => patterns.set(`0_${ch}_${i}`, {
    rows: p.rows.map((x) => flagCell(x.note < 0 || x.note === 252 ? null : x.note, x.ins, x.vol, x.effects.map((e) => ({ type: e.cmd, value: e.val })))),
  })));
  const macros = instruments.map((i) => ({ macros: (i?.macros ?? []).map((x) => ({ code: x.code ?? -1, length: x.data.length })) }));
  return compatFlagLosses({ compatFlags: native.compatFlags, grooves: native.grooves, instruments: macros, subsongs: [s], patterns }, 0, channels, ignored);
}

/** compatFlagLosses for an editor song on its way to a Furnace-shaped export. */
export function moduleSongFlagLosses(song: FurnaceModuleSong, channels: number, ignored: readonly CompatFlag[]): string[] {
  if (!song.compatFlags) return [];
  const insIndex = new Map(song.instruments.map((i, n) => [i.id, n] as const)), patterns = new Map<string, { rows: FurnacePatternCell[] }>();
  const patLen = Math.max(1, ...song.patterns.map((p) => p.length)), width = Math.max(0, ...song.patterns.map((p) => p.channels.length));
  song.patterns.forEach((p, i) => p.channels.forEach((chan, ch) => {
    const rows = chan.rows.slice(0, p.length).map((cell) => {
      const f = cellToFile(cell, insIndex, '', [], effectNotationOf(chan.channelMeta), []);
      return flagCell(f.note < 0 ? null : f.note >= FILE_NOTE_OFF ? f.note - FILE_NOTE_OFF + 253 : f.note - 60, f.ins, f.vol, f.fx.filter((e) => e.type >= 0).map((e) => ({ type: e.type, value: e.val })));
    });
    // A pattern shorter than the longest one ends early, as 0D00 does.
    if (ch === 0 && p.length < patLen && rows.length && !rows[rows.length - 1].effects.some(isJump)) rows[rows.length - 1].effects.push({ type: 0x0d, value: 0 });
    patterns.set(`0_${ch}_${i}`, { rows });
  }));
  const sub = { orders: Array.from({ length: width }, () => song.songPositions), ordersLen: song.songPositions.length, patLen, speed1: song.initialSpeed, speed2: song.speed2 ?? song.initialSpeed, speedPattern: song.speedPattern };
  const grooves = song.grooves?.map((val) => ({ len: val.includes(0) ? val.indexOf(0) : val.length, val }));
  const instruments = song.instruments.map((i) => ({ macros: (i.furnace?.macros ?? []).map((x) => ({ code: x.code ?? -1, length: x.data.length })) }));
  return compatFlagLosses({ compatFlags: song.compatFlags, grooves, instruments, subsongs: [sub], patterns }, 0, channels, ignored);
}

/**
 * Loss lines for the flags in `ignored`: only those the song sets to another value than a new song has and that
 * meet a row where the value changes the sound. Follows the sequencer's channel state row by row.
 * shortcut: EDxx rows count at the row start and slides count in linear pitch, so a slide's end can be some ticks off.
 */
export function compatFlagLosses(m: FlagSong, subsong: number, channels: number, ignored: readonly CompatFlag[]): string[] {
  const s = m.subsongs[subsong];
  // The engine knows linear pitch as off (0) or full (any other value, FurnaceSongParser.ts).
  const num = (k: CompatFlag): number => { const v = Number(m.compatFlags?.[k] ?? FLAGS[k]); return k === 'linearPitch' ? Math.min(1, v) : v; };
  const open = new Set(ignored.filter((k) => num(k) !== FLAGS[k])), hits = new Set<CompatFlag>();
  if (!open.size) return [];
  const hit = (k: CompatFlag): void => { if (open.has(k)) hits.add(k); };
  const cellAt = (ch: number, o: number, r: number) => m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[o]}`)?.rows[r];
  const chans = Array.from({ length: channels }, () => ({ note: 0, old: 0, ins: -1, on: false, sounding: false, pitch: 0, target: 0, speed: 0,
    porta: false, arrived: false, short: false, lastPorta: 0, vib: 0, lastVib: 0, arp: 0, vol: Infinity, volSpeed: 0, legato: false, fine: 0x80, sampleOff: 0 }));
  const speeds = new FurnaceSpeeds(s, m.grooves ?? []);
  const unit = num('pitchSlideSpeed') || 4, seen = new Set<string>();
  let o = 0, r = 0;
  for (;;) {
    if (seen.has(`${o}:${r}`)) {
      for (const [ch, c] of chans.entries()) {
        const first = cellAt(ch, o, r), v = first ? convertFurnaceNoteValue(first) : -1;
        if ((c.sounding && v < 0) || c.arp || c.vib || c.volSpeed || c.speed || c.legato || c.fine !== 0x80) hit('loopModality');
      }
      break;
    }
    seen.add(`${o}:${r}`);
    const all = s.orders.flatMap((_, ch) => cellAt(ch, o, r)?.effects ?? []);
    for (const e of all) speeds.effect(e.type, e.value);
    const jt = num('jumpTreatment'), skip = ignoresNextOrder(m, subsong, o);
    const to = (treatment: number, ignore: boolean): { o: number; r: number } => {
      const j = rowJump(all, treatment, ignore);
      const at = j.order === -1 ? (r + 1 < s.patLen ? { o, r: r + 1 } : { o: o + 1, r: 0 }) : { o: j.order === -2 ? o + 1 : j.order, r: j.row };
      return { o: at.o < s.ordersLen ? at.o : 0, r: at.r < s.patLen ? at.r : 0 };
    };
    const next = to(jt, skip), differs = (a: { o: number; r: number }): boolean => a.o !== next.o || a.r !== next.r;
    if (differs(to(FLAGS.jumpTreatment, skip))) hit('jumpTreatment');
    if (differs(to(jt, false))) hit('ignoreJumpAtEnd');
    const [first, second] = speeds.pair(), ticks = speeds.next();
    // FurnaceSequencer.cpp:1405-1415, read after the position has moved on to the next row.
    const odd = (next.r & 1) !== 0, swap = (s.patLen & 1) !== 0 && (next.o & 1) !== 0;
    if (ticks !== Math.max(1, odd !== swap ? first : second)) hit('brokenSpeedSel');
    for (const [ch, c] of chans.entries()) {
      const cell = cellAt(ch, o, r), nv = cell ? convertFurnaceNoteValue(cell) : -1, isNote = nv >= 0 && nv < 253;
      const fx = (cell?.effects ?? []).filter((e) => e.type >= 0).map((e) => ({ type: e.type, v: Math.max(0, e.value) }));
      const arpMacro = (i: number): boolean => !!m.instruments[i]?.macros.some((x) => x.code === 1 && x.length > 0);
      const newIns = !!cell && cell.instrument >= 0 && cell.instrument !== c.ins;
      if (cell && cell.instrument >= 0) c.ins = cell.instrument;
      const wasOn = c.on;
      if (nv === 253 || nv === 254) {
        if (c.porta && c.sounding) { hit('noteOffResetsSlides'); if (c.speed) hit('stopPortaOnNoteOff'); }
        c.on = c.sounding = false;
      } else if (isNote) {
        c.old = c.note; c.note = nv;
        if (c.arp) { hit('compatibleArpeggio'); hit('resetArpPhaseOnNewNote'); }
      }
      if (cell && cell.volume >= 0) c.vol = cell.volume * 256;
      let called = false, shortNow = false, last = 0;
      const stop = (): void => { c.speed = 0; c.porta = false; };
      const start = (target: number, speed: number, porta: boolean): void => { c.target = target * 128; c.speed = speed; c.porta = porta; c.arrived = false; };
      for (const { type: t, v } of fx) {
        if (t === 0x01 || t === 0x02) {
          if (last === t || last === 0x03) hit('ignoreDuplicateSlides');
          if (last === 0xe1 && num('ignoreDuplicateSlides')) hit('e1e2AlsoTakePriority');
          last = t;
          if (arpMacro(c.ins)) hit('arpNonPorta');
          if (v) { start(t === 0x01 ? 119 : -60, v, false); c.short = false; } else stop();
        } else if (t === 0x03 || t === 0x06) {
          if (t === 0x03 && v) c.lastPorta = v;
          if (!v || !c.lastPorta) stop();
          else {
            called = true; last = 0x03;
            if (c.note === c.old && !c.porta && c.pitch !== c.note * 128 && c.sounding) hit('buggyPortaAfterSlide');
            start(c.note, c.lastPorta, true); c.short = false;
          }
        } else if (t === 0xe1 || t === 0xe2) {
          if (arpMacro(c.ins)) hit('brokenShortcutSlides');
          if (v & 15) { start(c.note + (t === 0xe1 ? v & 15 : -(v & 15)), (v >> 4) * 4, true); c.short = shortNow = true; last = 0xe1; } else stop();
        } else if (t === 0x04) { if (v) c.lastVib = v; c.vib = v & 15; }
        else if (t === 0x00) { if (!v && c.arp) hit('arp0Reset'); c.arp = v; }
        else if (t === 0xea) c.legato = v > 0;
        else if (t === 0xe5) c.fine = v;
        else if (t === 0xf3 || t === 0xf4) c.volSpeed = t === 0xf3 ? v : -v;
        else if ((t === 0xec || t === 0xed || t === 0xfc || t === 0xe7) && v) {
          const fires = (mode: number): boolean => mode === 2 || v < ticks || (mode === 1 && t === 0xed && v === ticks);
          if (fires(num('delayBehavior')) !== fires(FLAGS.delayBehavior)) hit('delayBehavior');
          if (t === 0xec && v < ticks) c.sounding = false;
        }
        if (t === 0x05) c.vib = v ? c.lastVib & 15 : 0;
        if (t === 0x0a || t === 0xfa || t === 0x05 || t === 0x06) c.volSpeed = (v & 15 ? -(v & 15) : v >> 4) * (t === 0xfa ? 256 : 64);
        if (t >= 0x90 && t <= 0x9f) { // FurnaceSequencer.cpp:888-906
          if (t < 0x93) { const sh = (t - 0x90) * 8; c.sampleOff = (c.sampleOff & ~(0xff << sh)) | (v << sh); }
          if (t > 0x92 || c.sampleOff !== (((t & 15) << 8) | v) * 256) hit('oldSampleOffset');
        }
        if (t === 0xe5 ? v !== 0x80 : t === 0x04 ? v & 15 : v && [0x01, 0x02, 0x03, 0x06, 0xe1, 0xe2, 0xf1, 0xf2].includes(t)) hit('linearPitch');
        if (v && m.compatFlags?.linearPitch && [0x01, 0x02, 0x03, 0x06, 0xe1, 0xe2, 0xf1, 0xf2].includes(t)) hit('pitchSlideSpeed');
      }
      if (isNote && m.instruments[c.ins]?.macros.some((x) => x.code === 4 && x.length > 0)) hit('linearPitch');
      if (newIns && wasOn && (c.porta || called)) hit('newInsTriggersInPorta');
      if (isNote && !(called && wasOn)) {
        if (c.vib) hit('continuousVibrato');
        if (c.legato && c.porta) hit('brokenPortaLegato');
        if (c.porta && wasOn && !shortNow && !c.legato) {
          if (c.arrived) hit('targetResetsSlides');
          if (c.short) hit('e1e2StopOnSameNote');
          c.target = nv * 128;
        } else {
          if (c.sounding && wasOn && !c.legato && !called) hit('oneTickCut');
          if (!wasOn && !called && !shortNow) stop();
          c.pitch = nv * 128;
        }
        c.on = true;
      }
      if (isNote && !fx.some((e) => e.type === 0xec && e.v && e.v < ticks)) c.sounding = true;
      if (c.speed || c.volSpeed) hit('noSlidesOnFirstTick');
      if (c.arp) hit('rowResetsArpPos');
      if (c.speed) {
        const left = c.target - c.pitch, move = c.speed * unit * ticks;
        if (Math.abs(left) > move) c.pitch += Math.sign(left) * move;
        else {
          c.pitch = c.target;
          if (num('targetResetsSlides')) { if (c.porta) { c.old = c.note; c.note = c.target / 128; } stop(); } else c.arrived = true;
        }
        // 01xx / 02xx stop at 156 (FurnaceSequencer.cpp:695) and at the chip's lowest note, both counted from C-5 = 60 here.
        if (!c.porta && (c.pitch > 96 * 128 || c.pitch < -59 * 128)) hit('limitSlides');
      }
      c.vol += c.volSpeed * ticks;
      if (c.vol < 0) { hit('legacyVolumeSlides'); c.vol = c.volSpeed = 0; }
    }
    if (all.some((e) => e.type === 0xff)) break;
    ({ o, r } = next);
  }
  return [...hits].map((k) => `compatibility flag ${k} is not followed`);
}
