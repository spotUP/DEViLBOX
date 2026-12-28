/* tw_main.c - Up Rough Ting on the Amiga beside the system: the engine test of tg_main.c as a program that multitasks.
 * The same kit, song, test voices and core (tg_play.c), so the same bytes for Paula; the check of tools/up-rough-ting-amiga.py proves it.
 * Sound: the four channels are asked from audio.device and each block is a CMD_WRITE on each of them, AHEAD blocks ahead (2). The blocks are
 * made in this task at priority 5 (PRIORITY). Keys and numbers: a window on the Workbench, drawn by a second task at priority 0. From a shell it needs no key (TEMPLATE) and
 * writes NAME. Built for a 68060 without a C library; the structures are those of the NDK, the calls go through tw_call (tw_head.s).
 * Page: up-rough-ting/amiga/README.md */
#include <string.h>

#include <exec/execbase.h>
#include <exec/memory.h>
#include <dos/dos.h>
#include <dos/dostags.h>
#include <devices/audio.h>
#include <devices/timer.h>
#include <graphics/gfxbase.h>
#include <graphics/text.h>
#include <intuition/intuition.h>

#include "tg_play.h"

#define NAME "T:UpRoughTing-Result.txt"
#define TEMPLATE "EFFECTS/K,VOICES/K/N,SENT/K/N,SECONDS/K/N,SONG/S,AHEAD/K/N,KEEP/S,PRIORITY/K/N,KIT/K"
enum { ARENA = 0x200000, STACK = 0x10000, MOST = 8, CHIP = MOST * TG_CHANNELS * TG_BLOCK, QUEUE = 32, SETTLE = 8, LETTERS = 2048, ROWS = 18, COLUMNS = 76 };
enum { PRECEDENCE = -50 }; /* what the ROM Kernel Manual names for music: a program that asks higher gets the channels */
enum { D0, D1, D2, D3, A0, A1, A2, A3 };

/* tw_head.s */
extern ur_u8 tg_image[], tg_image_end[], tg_end[], tg_stack[];
extern const ur_u32 tg_relocs[], tg_kit_length;
ur_u32 tg_core(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]);
ur_u32 tw_call(void *base, int entry, const ur_u32 registers[8]);
void tw_begin(struct IOAudio *request);
ur_u32 tw_swap(void *function, void *argument, ur_u8 *lower, ur_u8 *upper);

/* The system's functions that are used, with the registers of the NDK's FD files. */
#define CALL(base, entry, ...) tw_call(base, entry, (const ur_u32[8]){__VA_ARGS__})
#define P(x) [x] = (ur_u32)
#define Forbid() CALL(SysBase, -132, 0)
#define Permit() CALL(SysBase, -138, 0)
#define AllocMem(size, kind) ((ur_u8 *)CALL(SysBase, -198, P(D0)(size), P(D1)(kind)))
#define FreeMem(at, size) CALL(SysBase, -210, P(A1)(at), P(D0)(size))
#define FindTask(name) ((struct Task *)CALL(SysBase, -294, P(A1)(name)))
#define SetTaskPri(task, pri) ((int)CALL(SysBase, -300, P(A1)(task), P(D0)(pri)))
#define Wait(signals) CALL(SysBase, -318, P(D0)(signals))
#define GetMsg(port) ((void *)CALL(SysBase, -372, P(A0)(port)))
#define ReplyMsg(message) CALL(SysBase, -378, P(A1)(message))
#define CloseLibrary(base) CALL(SysBase, -414, P(A1)(base))
#define OpenDevice(name, unit, request, flags) ((signed char)CALL(SysBase, -444, P(A0)(name), P(D0)(unit), P(A1)(request), P(D1)(flags)))
#define CloseDevice(request) CALL(SysBase, -450, P(A1)(request))
#define DoIO(request) CALL(SysBase, -456, P(A1)(request))
#define CheckIO(request) CALL(SysBase, -468, P(A1)(request))
#define WaitIO(request) ((signed char)CALL(SysBase, -474, P(A1)(request)))
#define AbortIO(request) CALL(SysBase, -480, P(A1)(request))
#define RawDoFmt(text, values, put, to) CALL(SysBase, -522, P(A0)(text), P(A1)(values), P(A2)(put), P(A3)(to))
#define TypeOfMem(at) CALL(SysBase, -534, P(A1)(at))
#define OpenLibrary(name, version) ((void *)CALL(SysBase, -552, P(A1)(name), P(D0)(version)))
#define CacheClearU() CALL(SysBase, -636, 0)
#define CreateMsgPort() ((struct MsgPort *)CALL(SysBase, -666, 0))
#define DeleteMsgPort(port) CALL(SysBase, -672, P(A0)(port))
#define Open(name, mode) CALL(DOSBase, -30, P(D1)(name), P(D2)(mode))
#define Close(file) CALL(DOSBase, -36, P(D1)(file))
#define Write(file, from, length) CALL(DOSBase, -48, P(D1)(file), P(D2)(from), P(D3)(length))
#define Read(file, to, length) CALL(DOSBase, -42, P(D1)(file), P(D2)(to), P(D3)(length))
#define Seek(file, at, from) ((int)CALL(DOSBase, -66, P(D1)(file), P(D2)(at), P(D3)(from)))
#define Delay(ticks) CALL(DOSBase, -198, P(D1)(ticks))
#define CreateNewProc(tags) ((void *)CALL(DOSBase, -498, P(D1)(tags)))
#define ReadArgs(pattern, values, more) ((void *)CALL(DOSBase, -798, P(D1)(pattern), P(D2)(values), P(D3)(more)))
#define FreeArgs(args) CALL(DOSBase, -858, P(D1)(args))
#define PutStr(text) CALL(DOSBase, -948, P(D1)(text))
#define CloseWindow(window) CALL(IntuitionBase, -72, P(A0)(window))
#define EasyRequestArgs(window, easy, idcmp, values) CALL(IntuitionBase, -588, P(A0)(window), P(A1)(easy), P(A2)(idcmp), P(A3)(values))
#define OpenWindowTagList(new, tags) ((struct Window *)CALL(IntuitionBase, -606, P(A0)(new), P(A1)(tags)))
#define Text(port, text, length) CALL(GfxBase, -60, P(A1)(port), P(A0)(text), P(D0)(length))
#define SetFont(port, font) CALL(GfxBase, -66, P(A1)(port), P(A0)(font))
#define Move(port, x, y) CALL(GfxBase, -240, P(A1)(port), P(D0)(x), P(D1)(y))
#define RectFill(port, x, y, x2, y2) CALL(GfxBase, -306, P(A1)(port), P(D0)(x), P(D1)(y), P(D2)(x2), P(D3)(y2))
#define SetAPen(port, pen) CALL(GfxBase, -342, P(A1)(port), P(D0)(pen))
#define ReadEClock(to) CALL(TimerBase, -60, P(A0)(to))

typedef struct { ur_u8 *arena; const ur_u8 *file; ur_u8 *chip; int shell; } visit;

/* All below here but tw_start() and say() runs in the moved copy of the program, where these are. */
static struct ExecBase *SysBase;
static void *DOSBase, *IntuitionBase, *TimerBase;
static struct GfxBase *GfxBase;
static tg_play play;
static ur_u8 queue[QUEUE];
static unsigned written, taken;
static struct MsgPort *port;
static struct IOAudio control, io[MOST][TG_CHANNELS];
static int sent[MOST];       /* the block is with audio.device */
static int ahead = 2;        /* AHEAD: blocks made before they sound, 2 to MOST. A key is heard `ahead` - 1 to `ahead` blocks of 20 ms later */
static int priority = 5;     /* PRIORITY: over the shells and the Workbench (0), under input.device (20): the pointer and the network stay alive. Over 20 only to measure:
                              * what is then left of the highest load over the average is interrupts, not tasks */
static ur_u8 *chip;          /* channels 0 to 3 of block 0, then of block 1, ... */
static ur_u32 step;          /* what a block lasts, in steps of the E clock (709379 Hz on a PAL machine): a sample is `period` colour clocks, the E clock 5 */
static ur_u32 sum, blocks, highest, missed, settle; /* as in tg_main.c, in steps of the E clock; sum and blocks are halved when they grow */
static ur_u32 measured, busy, since;                /* blocks and their steps since the E clock stood at `since` */
enum { FIRST = 10 };
static ur_u32 made, woke, gap, turn, drew, least, first[FIRST]; /* blocks made at all; the last wake-up; the longest: wake-up to wake-up, wake-up to Wait, drawing; fewest blocks with the device at a wake-up; `made` at the first misses */

void *memcpy(void *to, const void *from, size_t n) {
  ur_u8 *t = to;
  const ur_u8 *f = from;
  for (; n >= 4; n -= 4, t += 4, f += 4) *(ur_u32 *)(void *)t = *(const ur_u32 *)(const void *)f; /* the 68060 takes odd addresses */
  while (n--) *t++ = *f++;
  return to;
}
void *memset(void *to, int value, size_t n) {
  const ur_u32 v = (value & 255) * 0x01010101u;
  ur_u8 *t = to;
  for (; n >= 4; n -= 4, t += 4) *(ur_u32 *)(void *)t = v;
  while (n--) *t++ = (ur_u8)v;
  return to;
}

/* ---- the sound: as tg_main.c makes it, so the check can compare ---- */

void tg_press(int raw) { queue[written % QUEUE] = (ur_u8)raw; written++; }

/* No entry of the kit may run beside the mixer, so the keys come in here. 1 = the load is another now. */
static int block(ur_u8 *out) {
  int changed = 0;
  for (; taken != written; taken++) changed |= tg_key(&play, queue[taken % QUEUE]);
  tg_block(&play, out);
  return changed;
}

int tg_setup(ur_u8 *arena, const ur_u8 *file, ur_u32 length) {
  return tg_init(&play, (ur_u8 *)0, (ur_u32)arena, (ur_u32)arena + ARENA, tg_core, 0, file, length);
}

/* The program as it lies in memory now, for the address `to`. */
void tg_move(ur_u8 *to) {
  const ur_u32 by = (ur_u32)(to - tg_image);
  const ur_u32 *at = tg_relocs;
  ur_u32 n = *at++;
  memcpy(to, tg_image, (size_t)(tg_image_end - tg_image));
  for (; n; n--) *(ur_u32 *)(void *)(to + *at++) += by;
}

ur_u32 tg_sum(const ur_u8 *file, ur_u32 length) { /* as in tg_main.c; only the check asks */
  const ur_u32 *at = (const ur_u32 *)(const void *)file;
  ur_u32 total = 0x811C9DC5;
  for (length = (length + 3) / 4; length; length--) total = (total ^ *at++) * 16777619u;
  return total;
}

/* The check of the tool, see tw_head.s. */
void tg_host_blocks(ur_u8 *out, int count) { for (; count; count--, out += TG_CHANNELS * TG_BLOCK) block(out); }
ur_u32 tg_host_memory(int which) { return which ? play.kit.free - play.kit.base : play.kit.samples - play.kit.base; }

/* ---- measuring ---- */

static ur_u32 now(void) {
  struct EClockVal clock;
  ReadEClock(&clock);
  return clock.ev_lo; /* shortcut: 32 bits turn round after 100 minutes, so a measurement must be shorter; F10 begins a new one */
}

static void anew(void) {
  sum = blocks = highest = missed = measured = busy = gap = turn = drew = woke = 0;
  least = (ur_u32)ahead;
  play.ever = play.stops = 0;
  settle = SETTLE; /* the start of the voices is not what a case costs */
}

/* Block `n` of the `ahead`. The time is that of the same work as in tg_main.c (keys, song, kit, effects), but by the clock on the wall:
 * interrupts and tasks of a higher priority that ran meanwhile are in it. */
static void render(int n) {
  const ur_u32 from = now();
  ur_u32 took;
  if (block(chip + n * TG_CHANNELS * TG_BLOCK)) anew();
  took = now() - from;
  tg_load(&play, took, step); /* the overload rule: also while the numbers settle, a block that runs over is a missed one */
  made++;
  if (settle) { settle--; since = now(); return; }
  sum += took;
  busy += took;
  blocks++;
  measured++;
  if (took > highest) highest = took;
  if (sum > 1000000) { sum /= 2; blocks /= 2; } /* sum * 1000 must stay in 32 bits */
}

/* ---- text ---- */

#define ADD(to, text, ...) do { const ur_u32 values_[] = {__VA_ARGS__}; RawDoFmt(text, values_, put, to); while (*to) to++; } while (0)
static const unsigned short put[] = {0x16C0, 0x4E75}; /* move.b d0,(a3)+; rts: what RawDoFmt calls for each character */

/* The state and the numbers, five lines. */
static char *figures(char *to) {
  static const char *const names[] = {"Delay ", "Reverb ", "Distortion ", "Chorus ", "Filter ", "Compressor ", "Phaser "};
  const ur_u32 average = blocks ? sum * 1000 / (blocks * step) : 0, high = highest * 1000 / step, wall = (now() - since) / 1000;
  const ur_u32 spare = !measured || !wall || busy / wall > 1000 ? 0 : 1000 - busy / wall;
  const char *name;
  int i, value;
  ADD(to, "Voices sounding %ld, test voices %ld, sent to the effect %ld, song %s\n", (ur_u32)tg_sounding(&play), (ur_u32)play.voices,
      (ur_u32)(play.sent < play.voices ? play.sent : play.voices), (ur_u32)(play.song ? "plays" : "off"));
  name = tg_knob(&play, &value);
  ADD(to, "Song at %ld.%02ld BPM, %s", (ur_u32)play.kit.master[UR_MASTER_TEMPO] / 100, (ur_u32)play.kit.master[UR_MASTER_TEMPO] % 100, (ur_u32)(play.bar ? "only bar" : "all bars,"));
  ADD(to, " %ld of %ld. Control: %s %ld\n", (ur_u32)(play.bar ? play.bar : play.bars), (ur_u32)play.bars, (ur_u32)name, (ur_u32)value);
  ADD(to, "Effects: %s", (ur_u32)(play.effects ? "" : "none"));
  for (i = 0; i < 7; i++) if (play.effects >> i & 1) ADD(to, "%s", (ur_u32)names[i]);
  ADD(to, "\nStopped for overload now: %s", (ur_u32)(play.keep ? "the rule is off (Help)" : play.stopped ? "" : "none"));
  for (i = 0; i < 7; i++) if (play.stopped >> i & 1) ADD(to, "%s", (ur_u32)names[i]);
  if (play.stops) {
    ADD(to, "%s%ld times: ", (ur_u32)(play.stopped ? "- in all " : " - in all "), (ur_u32)play.stops);
    for (i = 0; i < 7; i++) if (play.ever >> i & 1) ADD(to, "%s", (ur_u32)names[i]);
  }
  ADD(to, "\nLoad of a block: average %ld.%ld %%, highest %ld.%ld %%\n", average / 10, average % 10, high / 10, high % 10);
  ADD(to, "Missed blocks %ld, blocks measured %ld\n", missed, measured);
  ADD(to, "Time outside the work for blocks %ld.%ld %% of the time on the wall%s\n", spare / 10, spare % 10,
      (ur_u32)(missed ? " (NOT spare time: blocks were missed, the pauses after them are in it)" : ""));
  ADD(to, "Longest, in 1/10 ms: wake-up to wake-up %ld, wake-up to waiting again %ld, drawing the window %ld. Fewest blocks waiting at a wake-up %ld\n",
      gap * 10000 / SysBase->ex_EClockFrequency, turn * 10000 / SysBase->ex_EClockFrequency, drew * 10000 / SysBase->ex_EClockFrequency, least);
  ADD(to, "First missed blocks, by number:%s", (ur_u32)(missed ? "" : " none"));
  for (i = 0; i < FIRST && (ur_u32)i < missed; i++) ADD(to, " %ld", first[i]);
  ADD(to, "%s", (ur_u32)"\n");
  return to;
}

static void show(struct Window *w) {
  static const char keys[] = "\nArrow up, down: test voices. Arrow right, left: of them sent to the effect\n"
    "F1 Delay  F2 Reverb  F3 Distortion  F4 Chorus  F5 Filter  F6 Compressor\nF7 Phaser  F8 all effects off  F9 song  F10 measure anew  Help overload rule\n"
    "Keypad 8, 2: choose a control. Keypad 4, 6: turn it. Keypad 0: loop one bar\n"
    "Pads: the key rows from 1, Q, A and Z are the groups A, B, C and D\nPads of C and D are loops: the same key stops them\n"
    "Del: silence. Esc or the close gadget: end";
  struct RastPort *rp = w->RPort;
  const int high = rp->TxHeight, left = w->BorderLeft, top = w->BorderTop + 2;
  char text[LETTERS], *line = text, *end;
  int row;
  Forbid(); /* the sound task changes the numbers; it waits for the text only, never for the drawing */
  memcpy(figures(text), keys, sizeof keys);
  Permit();
  for (row = 0; *line; row++, line = *end ? end + 1 : end) {
    for (end = line; *end && *end != '\n'; end++) {}
    SetAPen(rp, 0);
    RectFill(rp, left, top + row * high, w->Width - w->BorderRight - 1, top + (row + 1) * high - 1);
    SetAPen(rp, 1);
    Move(rp, left + 4, top + row * high + rp->TxBaseline);
    Text(rp, line, end - line);
  }
}

/* The window is drawn by a task of its own at priority 0. Measured on the A1200: drawing it takes 283 ms, 14 blocks; in the sound
 * task that was a missed block at every drawing. */
static struct Window *shown; /* 0: the drawing task must end */
static volatile int drawing; /* it lives */

static void draw(void) {
  while (shown) {
    const ur_u32 from = now();
    show(shown);
    if (now() - from > drew) drew = now() - from;
    Delay(25);
  }
  Forbid(); /* until this task is gone */
  drawing = 0;
}

/* ---- playing ---- */

static void command(int what) {
  control.ioa_Request.io_Command = (UWORD)what;
  DoIO(&control);
}

/* All blocks are made: `first` and then the others play, all four channels from the same moment. */
static void start(int first) {
  int b, c;
  command(CMD_STOP);
  for (b = 0; b < ahead; b++) for (c = 0; c < TG_CHANNELS; c++) {
    io[(first + b) % ahead][c].ioa_Request.io_Flags = ADIOF_PERVOL;
    tw_begin(&io[(first + b) % ahead][c]);
    sent[(first + b) % ahead] = 1;
  }
  command(CMD_START);
}

static void quiet(void) {
  int b, c;
  for (b = 0; b < ahead; b++) for (c = 0; c < TG_CHANNELS; c++) if (sent[b]) {
    AbortIO(&io[b][c]);
    (void)WaitIO(&io[b][c]);
  }
  for (b = 0; b < ahead; b++) sent[b] = 0;
}

/* -> 0, or why it ended early. seconds 0: until Esc. */
static const char *run(struct Window *w, ur_u32 seconds, ur_u32 *ran) {
  const ur_u32 heard = 1u << port->mp_SigBit, typed = 1u << w->UserPort->mp_SigBit, begun = now();
  int n, c;
  for (n = 0; n < ahead; n++) render(n);
  start(n = 0);
  for (;;) {
    const ur_u32 got = Wait(heard | typed | SIGBREAKF_CTRL_C), at = now();
    ur_u32 waiting = 0;
    struct IntuiMessage *m;
    for (c = 0; c < ahead; c++) waiting += !CheckIO(&io[c][TG_CHANNELS - 1]);
    if (!settle) {
      if (woke && at - woke > gap) gap = at - woke;
      if (waiting < least) least = waiting;
      woke = at;
    }
    *ran = (now() - begun) / SysBase->ex_EClockFrequency;
    if (got & SIGBREAKF_CTRL_C || (seconds && *ran >= seconds)) return 0;
    while ((m = GetMsg(w->UserPort))) {
      const ur_u32 class = m->Class;
      const int code = m->Code, again = m->Qualifier & IEQUALIFIER_REPEAT;
      ReplyMsg(m);
      if (class == IDCMP_CLOSEWINDOW || (class == IDCMP_RAWKEY && code == 0x45)) return 0;
      if (class == IDCMP_RAWKEY && (!again || code == 0x2D || code == 0x2F)) tg_press((code & 127) == 0x46 ? code - 1 : code); /* Del is silence, as from a drawer */
    }
    while (CheckIO(&io[n][TG_CHANNELS - 1])) { /* block n has played, the others sound or wait: there is their time for the next */
      for (c = 0, sent[n] = 0; c < TG_CHANNELS; c++) sent[n] |= WaitIO(&io[n][c]) != 0; /* here: one of them failed */
      if (sent[n]) { sent[n] = 0; return "ANOTHER PROGRAM TOOK THE SOUND CHANNELS"; }
      sent[n] = 1;
      render(n);
      for (c = 0; c < TG_CHANNELS; c++) {
        io[n][c].ioa_Request.io_Flags = ADIOF_PERVOL;
        tw_begin(&io[n][c]);
      }
      if (!CheckIO(&io[(n + ahead - 1) % ahead][TG_CHANNELS - 1])) { n = (n + 1) % ahead; continue; }
      /* The last block ended before this one was with the device: Paula ran dry, and the channels may start apart. Begin again
       * together, after a pause for the tasks below us: a load over 100 % must not stop the system. */
      if (!settle) { if (missed < FIRST) first[missed] = made; missed++; }
      if (!settle && woke && now() - woke > turn) turn = now() - woke;
      quiet();
      Delay(1);
      for (c = 1; c < ahead; c++) render((n + c) % ahead);
      start(n);
      woke = 0; /* the pause is no wake-up that came late */
    }
    if (!settle && woke && now() - woke > turn) turn = now() - woke;
  }
}

static int count(const ur_u32 *given, int most) { return !given ? 0 : *given > (ur_u32)most ? most : (int)*given; }

/* The kit file of the shell's KIT. -> its memory, `length` long, or 0 */
static ur_u8 *read_kit(const char *name, ur_u32 *length) {
  const ur_u32 file = Open(name, MODE_OLDFILE);
  ur_u8 *at = 0;
  int size = 0;
  if (!file) return 0;
  if (Seek(file, 0, OFFSET_END) >= 0 && (size = Seek(file, 0, OFFSET_BEGINNING)) > 0 && (at = AllocMem(size, MEMF_PUBLIC)) && Read(file, at, size) != (ur_u32)size) {
    FreeMem(at, size);
    at = 0;
  }
  Close(file);
  *length = (ur_u32)size;
  return at;
}

static const char *session(visit *v) {
  static ur_u8 all[] = {15};
  static char text[LETTERS];
  const ur_u8 *header;
  struct TextFont *font = GfxBase->DefaultFont; /* never proportional */
  const ur_u32 tags[] = {WA_Title, (ur_u32)"Up Rough Ting", WA_InnerWidth, COLUMNS * font->tf_XSize + 8u, WA_InnerHeight, ROWS * font->tf_YSize + 4u,
    WA_IDCMP, IDCMP_RAWKEY | IDCMP_CLOSEWINDOW, WA_Flags, WFLG_DRAGBAR | WFLG_DEPTHGADGET | WFLG_CLOSEGADGET | WFLG_ACTIVATE | WFLG_NOCAREREFRESH, TAG_END};
  const ur_u32 child[] = {NP_Entry, (ur_u32)draw, NP_Name, (ur_u32)"Up Rough Ting window", NP_Priority, 0, NP_StackSize, 4 * LETTERS, TAG_END};
  ur_u32 arg[9] = {0}, ran = 0, file, length = tg_kit_length;
  const ur_u8 *kit = v->file;
  ur_u8 *own = 0;
  struct Task *me = FindTask(0);
  struct Window *w;
  const char *why, *s;
  char *to = text;
  void *args = 0;
  int i, b, c, before;
  if (v->shell && !(args = ReadArgs(TEMPLATE, arg, 0))) return "THE ARGUMENTS ARE NOT UNDERSTOOD. THEY ARE " TEMPLATE;
  why = "THE KIT FILE CANNOT BE READ";
  if (arg[8] && !(kit = own = read_kit((const char *)arg[8], &length))) goto out;
  why = "THIS IS NO KIT, OR IT DOES NOT FIT IN MEMORY";
  if (!tg_setup(v->arena, kit, length)) goto out;
  if (arg[5]) ahead = count((const ur_u32 *)arg[5], MOST) < 2 ? 2 : count((const ur_u32 *)arg[5], MOST);
  if (arg[7]) priority = count((const ur_u32 *)arg[7], 30);
  header = play.kit.ram + play.kit.base; /* the song header the kit has made, see amiga-hybrid/amiga/hy_amiga.s */
  chip = v->chip;
  step = TG_BLOCK * (header[8] << 8 | header[9]) / 5;
  why = "THE CORE DOES NOT MAKE BLOCKS OF 572 SAMPLES";
  if ((header[10] << 8 | header[11]) != TG_BLOCK || !step) goto out;
  control.ioa_Request.io_Message.mn_Node.ln_Pri = PRECEDENCE;
  control.ioa_Request.io_Message.mn_ReplyPort = port;
  control.ioa_Request.io_Message.mn_Length = sizeof control;
  control.ioa_Data = all;
  control.ioa_Length = sizeof all;
  why = "THE SOUND CHANNELS ARE IN USE";
  if (OpenDevice(AUDIONAME, 0, &control, 0)) goto out;
  for (b = 0; b < MOST; b++) for (c = 0; c < TG_CHANNELS; c++) {
    io[b][c] = control;
    io[b][c].ioa_Request.io_Unit = (struct Unit *)(1u << c);
    io[b][c].ioa_Request.io_Command = CMD_WRITE;
    io[b][c].ioa_Data = chip + (b * TG_CHANNELS + c) * TG_BLOCK;
    io[b][c].ioa_Length = TG_BLOCK;
    io[b][c].ioa_Period = (UWORD)(header[8] << 8 | header[9]);
    io[b][c].ioa_Volume = header[7] & 1 || c < 2 ? 64 : 1; /* 14 bits: channels 0 and 1 are the high bytes, 2 and 3 the low 6 bits */
    io[b][c].ioa_Cycles = 1;
  }
  why = "THE WINDOW DOES NOT OPEN";
  if ((w = OpenWindowTagList(0, tags))) {
    SetFont(w->RPort, font);
    for (s = (const char *)arg[0]; s && *s; s++) if (*s >= '1' && *s <= '7') tg_key(&play, 0x50 + *s - '1'); /* as F1 to F7 */
    for (i = count((const ur_u32 *)arg[2], TG_TEST_VOICES); i; i--) tg_key(&play, 0x4E);
    for (i = count((const ur_u32 *)arg[1], TG_TEST_VOICES); i; i--) tg_key(&play, 0x4C);
    if (arg[4]) tg_key(&play, 0x58);
    if (arg[6]) tg_key(&play, 0x5F); /* as Help: no effect is stopped, for measuring a load over 100 % */
    anew();
    shown = w;
    drawing = 1;
    if (!CreateNewProc(child)) drawing = 0; /* then the window stays empty; the sound and the result do not need it */
    Delay(25); /* Intuition draws the opening and activating of the window in input.device at priority 20, over the sound task: let it end first. shortcut: reasoned, not measured apart from the other changes; drop it if a run without it misses no block */
    before = SetTaskPri(me, priority);
    why = run(w, (ur_u32)count((const ur_u32 *)arg[3], 3600), &ran);
    quiet();
    SetTaskPri(me, before);
    shown = 0;
    while (drawing) Delay(1);
    CloseWindow(w);
  }
  CloseDevice(&control);
  if (!why) {
    ADD(to, "Up Rough Ting on the Amiga, beside the system. Task priority %ld, memory of the core: %s, 68060 known to the system: %s\n", (ur_u32)priority,
        (ur_u32)(TypeOfMem(v->arena) & MEMF_FAST ? "fast" : "NOT FAST"), (ur_u32)(SysBase->AttnFlags & 128 ? "yes" : "no"));
    ADD(to, "Ran %ld seconds, %ld blocks ahead: a key is heard %ld to %ld ms later\n", ran, (ur_u32)ahead, (ahead - 1) * 20u, ahead * 20u);
    to = figures(to);
    ADD(to, "%s", (ur_u32)"The load is the time from the start to the end of the work for a block (keys, song, kit, effects), read from the\n"
        "E clock, against the time a block sounds. Interrupts and tasks of a higher priority that ran meanwhile are in it.\n"
        "Time outside the work is spare time only when no block was missed. A missed block: Paula ran dry, then a pause of 20 ms.\n"
        "Stopped for overload: a block took longer than it sounds or the load was over 94 %, so the effect switched on last was\n"
        "stopped; it comes back by itself after 2 s with room for it. The load above is with those effects stopped. KEEP: no rule.\n");
    if ((file = Open(NAME, MODE_NEWFILE))) {
      Write(file, text, to - text);
      Close(file);
    }
    if (v->shell) PutStr(text);
  }
out:
  if (own) FreeMem(own, length);
  if (args) FreeArgs(args);
  return why;
}

/* On its own stack, in the moved copy. -> 0, or what went wrong. */
static const char *tw_play(visit *v) {
  static struct timerequest clock;
  const char *why = "A LIBRARY OR THE TIMER DOES NOT OPEN";
  int timer;
  SysBase = *(struct ExecBase **)4;
  DOSBase = OpenLibrary("dos.library", 37);
  IntuitionBase = OpenLibrary("intuition.library", 37);
  GfxBase = OpenLibrary("graphics.library", 37);
  port = CreateMsgPort();
  timer = !OpenDevice(TIMERNAME, UNIT_MICROHZ, &clock, 0);
  if (DOSBase && IntuitionBase && GfxBase && port && timer) {
    TimerBase = clock.tr_node.io_Device;
    why = session(v);
  }
  if (timer) CloseDevice(&clock);
  if (port) DeleteMsgPort(port);
  if (GfxBase) CloseLibrary(GfxBase);
  if (IntuitionBase) CloseLibrary(IntuitionBase);
  if (DOSBase) CloseLibrary(DOSBase);
  return why;
}

/* ---- start: in the copy that AmigaDOS loaded, which has no memory for the variables above ---- */

/* From a shell no requester: nobody may be there to answer it. */
static void say(const char *text, int shell) {
  struct ExecBase *SysBase = *(struct ExecBase **)4;
  void *DOSBase = OpenLibrary("dos.library", 37), *IntuitionBase = OpenLibrary("intuition.library", 37);
  const struct EasyStruct easy = {sizeof easy, 0, (UBYTE *)"Up Rough Ting", (UBYTE *)text, (UBYTE *)"OK"};
  ur_u32 file, length = 0;
  while (text[length]) length++;
  if (shell && DOSBase) {
    PutStr("Up Rough Ting: ");
    PutStr(text);
    PutStr("\n");
    if ((file = Open(NAME, MODE_NEWFILE))) {
      Write(file, "FAILED: ", 8);
      Write(file, text, length);
      Write(file, "\n", 1);
      Close(file);
    }
  } else if (IntuitionBase) EasyRequestArgs(0, &easy, 0, 0);
  if (IntuitionBase) CloseLibrary(IntuitionBase);
  if (DOSBase) CloseLibrary(DOSBase);
}

/* (the kit, 1 = from a shell) -> the return code. The image is moved as tg_drawer() moves it, so the core lies as it does there. */
int tw_start(const ur_u8 *file, int shell) {
  struct ExecBase *SysBase = *(struct ExecBase **)4;
  const ur_u32 size = (ur_u32)(tg_end - tg_image) + 16;
  ur_u8 *room = AllocMem(size, MEMF_PUBLIC | MEMF_CLEAR), *arena = AllocMem(ARENA, MEMF_PUBLIC | MEMF_CLEAR);
  visit v = {arena, file, AllocMem(CHIP, MEMF_CHIP | MEMF_CLEAR), shell};
  const char *text = "NOT ENOUGH MEMORY: 3 MB ARE NEEDED";
  if (room && arena && v.chip) {
    ur_u8 *to = (ur_u8 *)(((ur_u32)room + 15) & ~15u);
    const ur_u32 by = (ur_u32)(to - tg_image);
    tg_move(to);
    CacheClearU();
    text = (const char *)((ur_u32 (*)(void *, void *, ur_u8 *, ur_u8 *))(void *)((ur_u8 *)(void *)tw_swap + by))((ur_u8 *)(void *)tw_play + by, &v, tg_stack - STACK + by, tg_stack + by);
  }
  if (text) say(text, shell);
  if (v.chip) FreeMem(v.chip, CHIP);
  if (arena) FreeMem(arena, ARENA);
  if (room) FreeMem(room, size);
  return text ? 20 : 0;
}
