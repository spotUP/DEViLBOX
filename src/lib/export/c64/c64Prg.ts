/**
 * Runnable C64 program around a GoatTracker relocated player (.prg at $1000, or a PSID payload at its own load address via C64PlayerEntry:
 * $1000 = init with the subtune in A, $1003 = play once per frame).
 * Layout: BASIC line `10 SYS2061` at $0801, boot code at $080D, zero padding,
 * the player at $1000, then the player screen (1000 screen codes + 1000
 * colours) right after the player. The boot code copies the screen to $0400 /
 * colour RAM, inits subtune 0, plays from CIA 1 timer A and runs two raster IRQs: line 240 sets the
 * scroll row's $D016 fine scroll, line 251 resets it and steps the scroller once per frame (deferred
 * after play when it cut into a nested play call). The main loop draws the meters once per frame.
 *
 * Screen = the 'c64' tile of thoughts/shared/design/player-ui/player-screens.html
 * (40x25 text, m 0, mx 1, three voice labels, time + song counter, 1-pixel smooth scroll).
 */
import { Cpu6502 } from '@/lib/import/cpu/Cpu6502';

const BASIC = 0x0801;
const CODE = 0x080d;
const SCREEN = 0x0400;
const COLS = 40, ROWS = 25;
/** VU bars (design: barRows = 25 - 8, bx 14, bw 4): bar i fills columns x + 4i .. x + 4i + 2, rows bottom - rows + 1 .. bottom. */
export const C64_BARS = { x: 14, bottom: 20, rows: 17 } as const;
const BAR_X = C64_BARS.x, BAR_BOTTOM = C64_BARS.bottom, BAR_ROWS = C64_BARS.rows;

/** VIC-II colour index per design role (npal(C64_HW) in player-screens.html). */
export const C64_ROLE_COLOUR = { bg: 0, rule: 11, text: 1, dim: 15, bar: 7, barlo: 8, cap: 3, logo: 10, time: 3 } as const;
type Role = keyof typeof C64_ROLE_COLOUR;

/** ASCII -> C64 screen code (uppercase/graphics set); unknown characters become a space. */
function screenCode(ch: string): number {
  const c = ch.toUpperCase().charCodeAt(0);
  if (c >= 0x41 && c <= 0x5a) return c - 0x40;
  if (c >= 0x20 && c <= 0x3f) return c;
  return 0x20;
}

/** The static player screen: [screen codes, colours], 1000 bytes each. */
export function c64Screen(title: string, author: string, songCount = 1, song = 1): [Uint8Array, Uint8Array] {
  const scr = new Uint8Array(COLS * ROWS).fill(0x20), col = new Uint8Array(COLS * ROWS).fill(C64_ROLE_COLOUR.text);
  const put = (x: number, y: number, s: string, role: Role) => {
    for (let i = 0; i < s.length && x + i < COLS; i++) { scr[y * COLS + x + i] = screenCode(s[i]); col[y * COLS + x + i] = C64_ROLE_COLOUR[role]; }
  };
  const rule = (y: number) => { for (let x = 1; x < COLS - 1; x++) { scr[y * COLS + x] = 0x40; col[y * COLS + x] = C64_ROLE_COLOUR.rule; } };
  const mx = 1, tw = COLS - mx - 10, B = ROWS;
  put(mx, 0, 'DEVILBOX', 'logo');
  put(10, 0, (title || 'UNTITLED').padEnd(tw).slice(0, tw), 'text');
  put(mx, 1, `BY ${author}`.slice(0, COLS - 2 * mx), 'dim');
  put(mx, 2, 'SID', 'bar');
  put(COLS - mx - 12, 2, 'COMMODORE 64', 'dim');
  rule(3);
  // Bars: bw 4, bx 14 (design formula); the labels sit under each bar.
  for (let i = 0; i < 3; i++) put(14 + i * 4 + 1, B - 4, String(i + 1), 'dim');
  put(mx, B - 3, '> 00:00', 'time');
  const sng = `SONG ${song}/${songCount}`;
  put(COLS - mx - sng.length, B - 3, sng, 'text');
  rule(B - 2);
  for (let x = mx; x < COLS - mx; x++) col[(B - 1) * COLS + x] = C64_ROLE_COLOUR.text;
  return [scr, col];
}

/** Two-pass-free 6502 emitter: absolute / relative label references patched at the end. */
class Asm {
  b: number[] = [];
  private labels = new Map<string, number>();
  private fix: Array<{ at: number; label: string; rel: boolean }> = [];
  private org: number;
  constructor(org: number) { this.org = org; }
  get pc(): number { return this.org + this.b.length; }
  l(name: string): void { this.labels.set(name, this.pc); }
  o(...x: number[]): void { this.b.push(...x); }
  /** opcode + 16-bit address (number or label, label may carry +offset as `name+5`). */
  a(op: number, addr: number | string): void {
    this.o(op);
    if (typeof addr === 'number') this.o(addr & 0xff, addr >> 8);
    else { this.fix.push({ at: this.b.length, label: addr, rel: false }); this.o(0, 0); }
  }
  br(op: number, label: string): void { this.o(op); this.fix.push({ at: this.b.length, label, rel: true }); this.o(0); }
  set(name: string, addr: number): void { this.labels.set(name, addr); }
  at(name: string): number { const v = this.labels.get(name); if (v === undefined) throw new Error(`label ${name}`); return v; }
  done(): number[] {
    for (const f of this.fix) {
      const [name, off] = f.label.split('+');
      const t = this.labels.get(name);
      if (t === undefined) throw new Error(`label ${name}`);
      const v = t + Number(off ?? 0);
      if (f.rel) {
        const d = v - (this.org + f.at + 1);
        if (d < -128 || d > 127) throw new Error(`branch to ${name} out of range`);
        this.b[f.at] = d & 0xff;
      } else { this.b[f.at] = v & 0xff; this.b[f.at + 1] = v >> 8; }
    }
    return this.b;
  }
}

/** CPU clock of the machine the .prg targets: NTSC 1022727 Hz, PAL 985248 Hz. */
export const c64CpuClock = (ntsc: boolean): number => (ntsc ? 1022727 : 985248);

/**
 * A player not at $1000 (a PSID payload): init / play addresses, the subtune passed to init in A (0-based), the
 * subtune count for the screen, and `ciaFromInit`: the timer period is written before init, so an init that sets
 * its own CIA 1 timer A period keeps it (PSID speed flag 1).
 */
export interface C64PlayerEntry { init: number; play: number; song: number; songs: number; ciaFromInit: boolean }

/** `hz` player calls per second, driven by CIA 1 timer A so any rate plays exact on the target machine (`ntsc`). */
const SID_STORES = new Set([0x8d, 0x8e, 0x8c, 0x9d, 0x99]); // STA / STX / STY abs, STA abs,X, STA abs,Y

/**
 * The player's SID store instructions, found by running init and `calls` play calls on a 6502 (Cpu6502) over a RAM image of
 * the player: address -> [opcode, operand] for every STA/STX/STY abs and STA abs,X/Y inside the player that wrote only
 * $D400-$D41F, and whose three bytes nothing wrote (no self-modified operand). Other SID writes (indirect, generated code,
 * illegal opcodes) are not listed: they still reach the chip, the meters just do not see them.
 */
export interface SidStoreTrace {
  /** Store address -> [opcode, operand]. */
  sites: Map<number, [number, number]>;
  /** Sites whose code init writes (relocated / unpacked players): patched in RAM after init, not in the file. */
  late: Set<number>;
  /** Play writes $01: an interrupt during play may find the KERNAL or I/O banked out. */
  bank: boolean;
}

export function sidStoreSites(playerPrg: Uint8Array, init: number, play: number, song: number, normal: number, calls = 3000): SidStoreTrace {
  const load = playerPrg[0] | (playerPrg[1] << 8), end = load + playerPrg.length - 2;
  const ram = new Uint8Array(0x10000), touched = new Uint8Array(0x10000), ok = new Map<number, boolean>();
  ram.set(playerPrg.subarray(2), load);
  ram[1] = normal;
  let raster = 0, bank = false;
  const io = (a: number): boolean => a >= 0xd000 && a < 0xe000 && (ram[1] & 3) !== 0 && (ram[1] & 4) !== 0;
  const cpu: Cpu6502 = new Cpu6502({
    read: (a) => (!io(a) ? ram[a] : a === 0xd012 || (a >= 0xd41b && a <= 0xd41c) ? (raster = (raster + 1) & 0xff) : ram[a]),
    write: (a, v) => {
      if (!io(a)) { ram[a] = v; touched[a] = 1; if (a === 1 && inPlay) bank = true; return; }
      if (a >= 0xd400 && a < 0xd800) ok.set(cpu.opPC, (ok.get(cpu.opPC) ?? true) && a < 0xd420);
    },
  });
  let inPlay = false;
  cpu.reset(init); cpu.setA(song); cpu.callSubroutine(init, 4_000_000);
  const byInit = touched.slice();
  touched.fill(0); inPlay = true;
  for (let i = 0; i < calls; i++) cpu.callSubroutine(play, 200_000);
  const sites = new Map<number, [number, number]>(), late = new Set<number>();
  for (const [pc, good] of ok) {
    if (!good || pc + 3 > 0x10000 || touched[pc] | touched[pc + 1] | touched[pc + 2]) continue;
    const op = ram[pc], arg = ram[pc + 1] | (ram[pc + 2] << 8); // the code as init left it
    if (!SID_STORES.has(op) || (arg >> 8) < 0xd3 || (arg >> 8) > 0xd4) continue;
    sites.set(pc, [op, arg]);
    if (pc < load || pc + 3 > end || byInit[pc] | byInit[pc + 1] | byInit[pc + 2]) late.add(pc);
  }
  return { sites, late, bank };
}

/** Scroll text for the player screen's bottom row as screen codes; the build ends it with 0 (screenCode never yields 0). */
export function c64ScrollText(title: string, author: string, message?: string): number[] {
  return [...(message || `${title} BY ${author}   ***   `).slice(0, 250)].map(screenCode); // shortcut: 250 characters, the index is one byte
}

/**
 * VU meters (`meters`, default on): SID registers are write-only, so the player's SID store instructions (sidStoreSites) become a
 * JSR to a stub that does the same store, then the same store into a shadow of the registers, and returns. Every write reaches the
 * chip at the moment the player makes it, in its order (meters-off audio, each store 16 cycles later in the call); the meters read
 * the shadow after play: a gate-on hits the bar full, a held gate falls to the sustain level, gate off to 0. A gate toggled off and
 * on inside one call shows as held (the meters see the call's end state). A store the trace did not find goes to the chip unseen.
 */
export function buildC64Prg(playerPrg: Uint8Array, title: string, author: string, message?: string, timing = { hz: 50, ntsc: false }, entry?: C64PlayerEntry, meters = true): Uint8Array {
  const latch = Math.round(c64CpuClock(timing.ntsc) / timing.hz) - 1, fps = Math.min(255, Math.max(1, Math.round(timing.hz))); // shortcut: clock runs fast above 255 Hz, upgrade if a song needs it
  if (latch < 0x400 || latch > 0xffff) throw new Error(`tick rate ${timing.hz} Hz does not fit the CIA timer`);
  const PLAYER = playerPrg.length < 3 ? -1 : playerPrg[0] | (playerPrg[1] << 8);
  if (!entry && PLAYER !== 0x1000) throw new Error('player must load at $1000');
  const init = entry?.init ?? PLAYER, play = entry?.play ?? PLAYER + 3;
  const playerEnd = PLAYER + playerPrg.length - 2;
  // BASIC ROM hides $A000-$BFFF from reads: a player or screen copy there runs with it banked out ($01 = $36, KERNAL stays for the IRQ).
  const basicOut = playerEnd + 2000 > 0xa000;
  const [scr, col] = c64Screen(title, author, entry?.songs, (entry?.song ?? 0) + 1);
  const msgCodes = c64ScrollText(title, author, message);
  const timeAt = SCREEN + (ROWS - 3) * COLS + 3, rowMsg = SCREEN + (ROWS - 1) * COLS;
  const LDA_I = 0xa9, STA = 0x8d, LDA = 0xad, LDA_X = 0xbd, STA_X = 0x9d, INC = 0xee, DEC = 0xce, CMP_I = 0xc9, BNE = 0xd0;

  const s = new Asm(CODE);
  s.set('SCR', playerEnd); s.set('COL', playerEnd + 1000);
  s.o(0x78); //                                   sei
  if (basicOut) { s.o(LDA_I, 0x36); s.o(0x85, 0x01); } // lda #$36 / sta $01
  s.o(LDA_I, 0x7f); s.a(STA, 0xdc0d); s.a(LDA, 0xdc0d); // CIA timer IRQ off
  s.o(LDA_I, C64_ROLE_COLOUR.bg); s.a(STA, 0xd020); s.a(STA, 0xd021);
  s.o(0xa2, 0x00); //                             ldx #0
  s.l('copy'); // 4 pages each; the last page runs past 1000 bytes into sprite pointers / spare colour RAM, harmless
  for (let p = 0; p < 4; p++) { s.a(LDA_X, `SCR+${p * 256}`); s.a(STA_X, SCREEN + p * 256); s.a(LDA_X, `COL+${p * 256}`); s.a(STA_X, 0xd800 + p * 256); }
  s.o(0xe8); s.br(BNE, 'copy'); //               inx / bne copy
  const timer = (): void => { s.o(LDA_I, latch & 0xff); s.a(STA, 0xdc04); s.o(LDA_I, latch >> 8); s.a(STA, 0xdc05); }; // CIA 1 timer A period = clock / hz
  if (entry?.ciaFromInit) timer();
  // Raster lines (text rows start at 51 + 8 * row): the message row is row 24, lines 243-250. Meter level units are pixels.
  const FX_LINE = 240, END_LINE = 251, MAX = BAR_ROWS * 8, ATK = 34, DCY = 2, HOLD = 25;
  const NORMAL = basicOut ? 0x36 : 0x37;
  const trace = sidStoreSites(playerPrg, init, play, entry?.song ?? 0, NORMAL);
  const sites = meters ? trace.sites : new Map<number, [number, number]>(), nest = !trace.bank;
  s.o(LDA_I, entry?.song ?? 0); s.a(0x20, init); // jsr init (subtune in A)
  if (meters) for (const pc of trace.late) for (let k = 0; k < 3; k++) { s.a(LDA, `J${pc}+${k}`); s.a(STA, pc + k); } // code init wrote
  s.o(LDA_I, 0); const irqLo = s.b.length - 1; s.a(STA, 0x0314);
  s.o(LDA_I, 0); const irqHi = s.b.length - 1; s.a(STA, 0x0315);
  if (!entry?.ciaFromInit) timer();
  s.o(LDA_I, 0x81); s.a(STA, 0xdc0d); //          timer A IRQ on
  s.o(LDA_I, 0x11); s.a(STA, 0xdc0e); //          load latch, run continuous
  s.o(LDA_I, 0x1b); s.a(STA, 0xd011); //          text mode, raster compare bit 8 = 0
  s.o(LDA_I, 0xc8); s.a(STA, 0xd016);
  s.o(LDA_I, FX_LINE); s.a(STA, 0xd012); s.o(LDA_I, 1); s.a(STA, 0xd01a); s.a(STA, 0xd019); // raster IRQ on
  s.o(0x58); //                                   cli
  // Main loop: meters once per frame (the raster IRQ sets FR after the message row); never delays the player.
  s.l('loop'); s.a(LDA, 'FR'); s.br(0xf0, 'loop'); s.o(LDA_I, 0); s.a(STA, 'FR');
  if (meters) {
    // Level per voice in pixels (0..MAX): a gate-on (HIT, from the player IRQ) rises ATK per frame to full, then falls DCY per
    // frame to the sustain level while the gate is held, to 0 after; the cap holds HOLD frames above the bar, then falls 1 per frame.
    s.o(0xa2, 2); s.l('mv');
    s.a(0xbc, 'V7'); s.a(LDA_X, 'HIT'); s.br(0xf0, 'nh'); s.o(LDA_I, 0); s.a(STA_X, 'HIT');
    s.a(LDA, 'SH+24'); s.o(0x29, 0x0f); s.br(0xf0, 'nh'); s.o(LDA_I, MAX); s.a(STA_X, 'PK');
    s.l('nh'); s.a(LDA_X, 'PK'); s.br(BNE, 'tg');
    s.a(0xb9, 'SH+4'); s.o(0x29, 0x09); s.o(CMP_I, 0x01); s.br(BNE, 'z'); //  gate on, test bit off
    s.a(0xb9, 'SH+4'); s.o(0x29, 0xf0); s.br(0xf0, 'z'); //                    a waveform selected
    s.a(LDA, 'SH+24'); s.o(0x29, 0x0f); s.br(0xf0, 'z'); //                    master volume above 0
    s.a(0xb9, 'SH+6'); s.o(0x4a, 0x4a, 0x4a, 0x4a, 0xa8); s.a(0xb9, 'SUS'); s.a(0x4c, 'tg');
    s.l('z'); s.o(LDA_I, 0);
    s.l('tg'); s.a(STA, 'T');
    s.a(LDA_X, 'LV'); s.a(0xcd, 'T'); s.br(0xb0, 'dn');
    s.o(0x69, ATK); s.a(0xcd, 'T'); s.br(0x90, 'st'); s.a(LDA, 'T');
    s.l('st'); s.a(STA_X, 'LV'); s.a(0x4c, 'pk');
    s.l('dn'); s.br(BNE, 'dd'); s.o(LDA_I, 0); s.a(STA_X, 'PK'); s.a(0x4c, 'pk'); // reached the target: attack done
    s.l('dd'); s.o(0x38, 0xe9, DCY); s.br(0x90, 'dt'); s.a(0xcd, 'T'); s.br(0xb0, 'st');
    s.l('dt'); s.a(LDA, 'T'); s.a(0x4c, 'st');
    s.l('pk'); s.a(LDA_X, 'LV'); s.a(0xdd, 'CP'); s.br(0x90, 'fc'); s.a(STA_X, 'CP'); s.o(LDA_I, HOLD); s.a(STA_X, 'HD'); s.a(0x4c, 'nv');
    s.l('fc'); s.a(LDA_X, 'HD'); s.br(0xf0, 'dc'); s.a(0xde, 'HD'); s.a(0x4c, 'nv');
    s.l('dc'); s.a(LDA_X, 'CP'); s.br(0xf0, 'nv'); s.a(0xde, 'CP');
    s.l('nv'); s.o(0xca); s.br(0x30, 'mvd'); s.a(0x4c, 'mv'); s.l('mvd');
    // Draw: bars of 3 character cells at columns 14 / 18 / 22, rows 20 (bottom) up to 4; the top cell of a bar is a partial
    // block (1/8 steps), the cap a full cell above it.
    s.o(0xa2, 2); s.l('dv'); s.a(0x8e, 'VX');
    s.a(LDA_X, 'LV'); s.o(0x4a, 0x4a, 0x4a); s.a(STA, 'L'); s.a(LDA_X, 'LV'); s.o(0x29, 0x07); s.a(STA, 'P');
    s.a(LDA_X, 'CP'); s.br(0xf0, 'nc'); s.o(0x4a, 0x4a, 0x4a, CMP_I, BAR_ROWS); s.br(0x90, 'cs'); s.o(LDA_I, BAR_ROWS - 1); s.br(BNE, 'cs');
    s.l('nc'); s.o(LDA_I, 0xff); s.l('cs'); s.a(STA, 'C');
    s.o(0xa0, BAR_ROWS - 1); s.l('bl');
    s.a(0xcc, 'L'); s.br(0xb0, 'nb'); s.o(LDA_I, 0xa0); s.a(0x99, 'CH'); s.o(LDA_I, C64_ROLE_COLOUR.bar); s.a(0x99, 'CL'); s.br(BNE, 'nx');
    s.l('nb'); s.br(BNE, 'nb2'); s.a(0xae, 'P'); s.br(0xf0, 'nb2'); s.a(LDA_X, 'PART'); s.a(0x99, 'CH'); s.o(LDA_I, C64_ROLE_COLOUR.bar); s.a(0x99, 'CL'); s.br(BNE, 'nx');
    s.l('nb2'); s.a(0xcc, 'C'); s.br(BNE, 'bk'); s.o(LDA_I, 0xa0); s.a(0x99, 'CH'); s.o(LDA_I, C64_ROLE_COLOUR.cap); s.a(0x99, 'CL'); s.br(BNE, 'nx');
    s.l('bk'); s.o(LDA_I, 0x20); s.a(0x99, 'CH');
    s.l('nx'); s.o(0x88); s.br(0x10, 'bl');
    s.a(LDA, 'VX'); s.o(0x0a, 0x0a, 0xaa);
    for (let r = 0; r < BAR_ROWS; r++) {
      const at = (BAR_BOTTOM - r) * COLS + BAR_X;
      s.a(LDA, `CH+${r}`); for (let c = 0; c < 3; c++) s.a(STA_X, SCREEN + at + c);
      s.a(LDA, `CL+${r}`); for (let c = 0; c < 3; c++) s.a(STA_X, 0xd800 + at + c);
    }
    s.a(0xae, 'VX'); s.o(0xca); s.br(0x30, 'dvd'); s.a(0x4c, 'dv'); s.l('dvd');
  }
  s.a(0x4c, 'loop');
  const irq = s.pc;
  s.a(LDA, 0xd019); s.o(0x4a); s.br(0x90, 'cia'); s.a(0x4c, 'rast');
  // Player IRQ (CIA 1 timer A). With the timer masked the raster IRQ may cut into play (a few dozen cycles), so the message row
  // switches on time; not when play writes $01 (the IRQ could find the KERNAL banked out).
  s.l('cia'); s.a(LDA, 0xdc0d);
  if (nest) { s.o(LDA_I, 0x7f); s.a(STA, 0xdc0d); s.o(LDA_I, 1); s.a(STA, 'IP'); s.o(0x58); }
  s.a(0x20, play); //                            jsr play
  if (meters) { // gate-on edges per call into HIT (the call's end state)
    s.o(0xa2, 2); s.l('ge'); s.a(0xbc, 'V7'); s.a(0xb9, 'SH+4'); s.o(0x29, 0x09, CMP_I, 0x01); s.br(BNE, 'gf');
    s.a(LDA_X, 'GP'); s.br(BNE, 'gn'); s.o(LDA_I, 1); s.a(STA_X, 'GP'); s.a(STA_X, 'HIT'); s.br(BNE, 'gn');
    s.l('gf'); s.o(LDA_I, 0); s.a(STA_X, 'GP');
    s.l('gn'); s.o(0xca); s.br(0x10, 'ge');
  }
  if (nest) {
    s.o(0x78); s.o(LDA_I, 0); s.a(STA, 'IP'); s.o(LDA_I, 0x81); s.a(STA, 0xdc0d); // a timer IRQ due meanwhile fires on rti
    s.a(LDA, 'PEND'); s.br(0xf0, 'np'); s.o(LDA_I, 0); s.a(STA, 'PEND'); s.a(0x20, 'SCR'); s.l('np');
  }
  // Time: mm:ss in screen RAM, one second per `fps` player calls.
  s.a(DEC, 'FRM'); s.br(BNE, 'cx');
  s.o(LDA_I, fps); s.a(STA, 'FRM');
  for (const [d, lim] of [[4, 0x3a], [3, 0x36], [1, 0x3a]] as const) {
    s.a(INC, timeAt + d); s.a(LDA, timeAt + d); s.o(CMP_I, lim); s.br(BNE, 'cx'); s.o(LDA_I, 0x30); s.a(STA, timeAt + d);
  }
  s.a(INC, timeAt);
  s.l('cx'); s.a(0x4c, 0xea81); //               restore registers, rti
  // Raster IRQ: at FX_LINE (row 23's blank bottom lines) the message row's fine scroll + 38 columns, at END_LINE (row 24 done)
  // back to 40 columns unscrolled, frame flag for the main loop. Late past END_LINE (play ran with interrupts off): both at once.
  s.l('rast'); s.o(LDA_I, 1); s.a(STA, 0xd019);
  s.a(LDA, 'RP'); s.br(BNE, 'rb');
  s.a(LDA, 'FX'); s.a(STA, 0xd016); s.o(LDA_I, END_LINE); s.a(STA, 0xd012); s.a(INC, 'RP');
  s.a(0x2c, 0xd011); s.br(0x30, 'rb'); s.a(LDA, 0xd012); s.o(CMP_I, END_LINE); s.br(0xb0, 'rb');
  s.a(0x4c, 0xea81);
  s.l('rb'); s.o(LDA_I, 0xc8); s.a(STA, 0xd016); s.o(LDA_I, FX_LINE); s.a(STA, 0xd012); s.o(LDA_I, 0); s.a(STA, 'RP'); s.a(INC, 'FR');
  if (nest) { s.a(LDA, 'IP'); s.br(0xf0, 'sn'); s.a(INC, 'PEND'); s.a(0x4c, 0xea81); } // cut into play: scroll after it, never delay it
  s.l('sn'); s.o(0x58); s.a(0x20, 'SCR'); s.a(0x4c, 0xea81); // the player IRQ may cut into the scroll
  // Message: 1 pixel per frame on the last row (38-column mode there hides the edges); a character every 8 frames. Runs after
  // row 24 is drawn (line 251 on), so the shift cannot tear.
  s.l('SCR'); s.a(DEC, 'FX'); s.a(LDA, 'FX'); s.o(CMP_I, 0xbf); s.br(BNE, 'sx'); s.o(LDA_I, 0xc7); s.a(STA, 'FX');
  s.o(0xa2, 0x00); s.l('sh'); s.a(LDA_X, rowMsg + 1); s.a(STA_X, rowMsg); s.o(0xe8, 0xe0, 39); s.br(BNE, 'sh');
  s.a(0xae, 'MP'); s.a(LDA_X, 'MSG'); s.br(BNE, 'put'); s.o(0xa2, 0x00); s.a(LDA, 'MSG');
  s.l('put'); s.a(STA, rowMsg + 39); s.o(0xe8); s.a(0x8e, 'MP');
  s.l('sx'); s.o(0x60);
  s.l('FRM'); s.o(fps); s.l('FX'); s.o(0xc7); s.l('RP'); s.o(0); s.l('FR'); s.o(0); s.l('MP'); s.o(0); s.l('IP'); s.o(0); s.l('PEND'); s.o(0);
  if (meters) {
    // Store stubs: the player's store, then the same store into the shadow (SH + register).
    for (const [pc, [op, arg]] of sites) { s.l(`W${pc}`); s.a(op, arg); s.a(op, `SH+${arg - 0xd400}`); s.o(0x60); }
    for (const pc of trace.late) { s.l(`J${pc}`); s.a(0x20, `W${pc}`); } // jsr stub, copied over the store after init
    s.l('VX'); s.o(0); s.l('L'); s.o(0); s.l('P'); s.o(0); s.l('C'); s.o(0); s.l('T'); s.o(0);
    s.l('V7'); s.o(0, 7, 14);
    for (const n of ['GP', 'HIT', 'PK', 'LV', 'CP', 'HD']) { s.l(n); s.o(0, 0, 0); }
    // Sustain nibble -> pixels (round(n * MAX / 15)); partial cells, 1/8 .. 7/8 from the bottom (screen codes, 7/8 reversed).
    s.l('SUS'); s.o(...Array.from({ length: 16 }, (_, n) => Math.round((n * MAX) / 15)));
    s.l('PART'); s.o(0x20, 0x64, 0x6f, 0x79, 0x62, 0xf8, 0xf7, 0xe3);
    s.l('SH'); s.o(...new Array(32).fill(0)); s.l('CH'); s.o(...new Array(BAR_ROWS).fill(0x20)); s.l('CL'); s.o(...new Array(BAR_ROWS).fill(0));
  }
  // Screen code 0 is '@' and ends the message; screenCode never yields it.
  s.l('MSG'); s.o(...msgCodes, 0);
  const code = s.done();
  code[irqLo] = irq & 0xff; code[irqHi] = irq >> 8;

  const stub = [0x0b, 0x08, 0x0a, 0x00, 0x9e, ...'2061'.split('').map((c) => c.charCodeAt(0)), 0x00, 0x00, 0x00, ...code];
  const hex = (n: number): string => `$${n.toString(16).toUpperCase().padStart(4, '0')}`;
  if (BASIC + stub.length > PLAYER) throw new Error(`The player loads at ${hex(PLAYER)}, inside the start-up program (${hex(BASIC)}-${hex(BASIC + stub.length - 1)}).`);
  if (playerEnd + 2000 > 0xd000) throw new Error(`The player ends at ${hex(playerEnd - 1)}; the player screen after it does not fit below $D000.`);
  const out = new Uint8Array(2 + (playerEnd - BASIC) + 2000);
  out[0] = BASIC & 0xff; out[1] = BASIC >> 8;
  out.set(stub, 2);
  out.set(playerPrg.subarray(2), 2 + (PLAYER - BASIC));
  for (const pc of sites.keys()) if (!trace.late.has(pc)) { const w = s.at(`W${pc}`), o = 2 + (pc - BASIC); out[o] = 0x20; out[o + 1] = w & 0xff; out[o + 2] = w >> 8; }
  out.set(scr, 2 + (playerEnd - BASIC));
  out.set(col, 2 + (playerEnd - BASIC) + 1000);
  return out;
}
