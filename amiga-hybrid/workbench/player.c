/*
 * player.c - Amiga hybrid player, the system-friendly layer: plays a .hyb song beside Workbench and gives
 * everything back. The takeover layer is ../amiga/hy_amiga.s.
 * Plan: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md 4.1; best-ever plan step 10.
 *
 * It knows the core only by its jump table and public state (hy_state). The four channels come from audio.device
 * and are locked, which its documentation (ADCMD_ALLOCATE) asks of a program that writes the audio registers itself.
 * The audio interrupt only moves Paula on to the next buffer and signals; the mixer is a task of its own.
 * Compiled for the 68000, so that it can say what is missing on one. Built and tested by tools/amiga-hybrid-workbench.py.
 */
#include <devices/audio.h>
#include <devices/timer.h>
#include <dos/dosextens.h>
#include <exec/execbase.h>
#include <exec/memory.h>
#include <hardware/adkbits.h>
#include <hardware/cia.h>
#include <hardware/custom.h>
#include <hardware/dmabits.h>
#include <hardware/intbits.h>
#include <intuition/intuition.h>
#include <libraries/gadtools.h>
#include <workbench/startup.h>
#include <workbench/workbench.h>
#include <clib/alib_protos.h>
#include <proto/dos.h>
#include <proto/exec.h>
#include <proto/gadtools.h>
#include <proto/icon.h>
#include <proto/intuition.h>
#include <proto/timer.h>
#include "hy_validate.h"

#define NAME "SoftsynthPlayer"
static const char version[] __attribute__((used)) = "$VER: " NAME " 1.1 (27.12.2026)";

#define CHANNELS 4
/* One buffer sounds and the next one is already in Paula's registers; the mixer fills the other six. A block is
 * 20 ms, so a note is heard 140 ms after it is mixed and the desktop may hold the mixer up for 120 ms. */
#define BUFFERS 8
#define AHEAD (BUFFERS - 1)
#define PRECEDENCE 50    /* audio.device: a music program; alarms may take the channels */
#define MIXER_PRIORITY 15 /* below input.device (20), above everything that draws or reads disks */
#define REPORT 50        /* blocks between two updates of the window */
#define SHARE 10         /* too slow: the desktop gets one block in this many */
#define REST 10          /* but at most this many at once */

/* song header */
#define SONG_FLAGS 0x06
#define SONG_PERIOD 0x08
#define SONG_BLOCK 0x0A
#define FLAG_FOUR 1      /* four 8-bit channels, not 14-bit stereo */
/* public state */
#define STATE_OVERRUNS 4
#define STATE_MASTER 100

#define cu (*(volatile struct Custom *)0xDFF000)
#define ciaa (*(volatile struct CIA *)0xBFE001)

extern UBYTE hy_core[];

struct ExecBase *SysBase;
struct IntuitionBase *IntuitionBase;
struct Library *GadToolsBase, *IconBase;
struct Device *TimerBase;

/* Block n is in buffer n % BUFFERS. */
static struct {
  struct Task *mixer, *window;
  ULONG wake, report, done;        /* signals: to the mixer, to the window twice */
  UBYTE *song, *work, *state, *chip;
  ULONG block, period, four;       /* block: bytes per channel */
  volatile ULONG queued;           /* the block in Paula's registers: it starts after the one that sounds */
  volatile ULONG mixed;            /* blocks finished */
  volatile ULONG overruns, lowest; /* lowest: fewest blocks that were ready */
  volatile ULONG load, loads, seconds;
  volatile UBYTE quit;
  UBYTE volume[BUFFERS];
} p;

static ULONG core_size(void *song) {
  register ULONG d0 asm("d0");
  register void *a0 asm("a0") = song;
  asm volatile("jsr _hy_core" : "=r"(d0), "+r"(a0) : : "d1", "a1", "cc", "memory");
  return d0;
}

static void core_init(void *song, void *work) {
  register void *a0 asm("a0") = song;
  register void *a1 asm("a1") = work;
  asm volatile("jsr _hy_core+4" : "+r"(a0), "+r"(a1) : : "d0", "d1", "cc", "memory");
}

static UBYTE *core_state(void *work) {
  register UBYTE *d0 asm("d0");
  register void *a0 asm("a0") = work;
  asm volatile("jsr _hy_core+28" : "=r"(d0), "+r"(a0) : : "d1", "a1", "cc", "memory");
  return d0;
}

static void core_mix(void *work, UBYTE *out, ULONG block) {
  register void *a0 asm("a0") = work;
  register UBYTE *a1 asm("a1") = out;
  register UBYTE *a2 asm("a2") = out + block;
  register UBYTE *a3 asm("a3") = out + 2 * block;
  register UBYTE *a4 asm("a4") = out + 3 * block;
  asm volatile("jsr _hy_core+8" : "+r"(a0), "+r"(a1) : "r"(a2), "r"(a3), "r"(a4) : "d0", "d1", "cc", "memory");
}

static UBYTE *buffer(ULONG n) { return p.chip + n % BUFFERS * CHANNELS * p.block; }

static void mix_block(void) {
  ULONG master;
  core_mix(p.work, buffer(p.mixed), p.block);
  master = p.state[STATE_MASTER];
  p.volume[p.mixed % BUFFERS] = (master + (master >> 7)) >> 2;
  p.mixed++;
}

static void paula_volume(ULONG n) {
  int c;
  for (c = 0; c < CHANNELS; c++) /* 14-bit: channels 0 and 1 have the high bytes, 2 and 3 the low bits */
    cu.aud[c].ac_vol = p.four ? p.volume[n % BUFFERS] : c < 2 ? 64 : 1;
}

static void paula_pointers(ULONG n) {
  UBYTE *at = buffer(n);
  int c;
  for (c = 0; c < CHANNELS; c++, at += p.block)
    cu.aud[c].ac_ptr = (UWORD *)at;
}

/* Channel 3 is the last to fetch its pointer, so at its interrupt all four have started block p.queued. */
static void audio_interrupt(void) {
  ULONG started = p.queued, ready = p.mixed - started - 1;
  cu.intreq = INTF_AUD3;
  cu.intreq = INTF_AUD3; /* twice: a fast processor leaves too early */
  if (p.four) paula_volume(started);
  if (ready < p.lowest) p.lowest = ready;
  if (ready) {
    p.queued = started + 1;
    paula_pointers(started + 1);
  } else {
    p.overruns++; /* Paula repeats the block */
  }
  Signal(p.mixer, p.wake);
}

static void mixer_task(void) {
  struct EClockVal from, to;
  ULONG busy = 0, count = 0, paused = 0, seen = 0, i;
  p.wake = 1UL << AllocSignal(-1);
  Signal(p.window, p.done);
  while (!p.quit) {
    if (p.mixed - p.queued >= AHEAD) {
      Wait(p.wake);
      paused = p.queued + p.overruns;
      continue;
    }
    if (p.overruns != seen) {
      /* A late block: the queue is empty and the gap is heard already, so only here the desktop gets time, and only
       * when the mixer had no pause for long. A rest while the blocks are in time would make a gap itself. */
      seen = p.overruns;
      i = (p.queued + seen - paused) / SHARE; /* Paula's own clock: every interrupt counts one of the two */
      if (i) {
        SetSignal(0, p.wake);
        for (i = i < REST ? i + 1 : REST; i && !p.quit; i--) Wait(p.wake); /* quit is set before its signal */
        seen = p.overruns;
        paused = p.queued + seen;
        continue;
      }
    }
    ReadEClock(&from);
    mix_block();
    ReadEClock(&to);
    *(ULONG *)(p.state + STATE_OVERRUNS) = p.overruns;
    busy += to.ev_lo - from.ev_lo;
    if (++count == REPORT) { /* the E clock is a fifth of the clock that Paula's period counts */
      p.load = busy / (p.block * p.period * REPORT / 500);
      p.loads += p.load;
      p.seconds++;
      busy = count = 0;
      Signal(p.window, p.report);
    }
  }
  Signal(p.window, p.done);
  Wait(0); /* until the window removes this task */
}

static void put_char(void) { asm volatile("move.b d0,(a3)+"); }

static void format(char *to, const char *text, ULONG value) { RawDoFmt((STRPTR)text, &value, (void (*)())put_char, to); }

static BOOL from_workbench;

static int refuse(const char *why) {
  if (from_workbench) {
    struct EasyStruct es = {sizeof(es), 0, (STRPTR)NAME, (STRPTR)"%s", (STRPTR)"OK"};
    if (IntuitionBase) EasyRequest(NULL, &es, NULL, (ULONG)why);
  } else {
    PutStr((STRPTR)NAME ": ");
    PutStr((STRPTR)why);
    PutStr((STRPTR)"\n");
  }
  return RETURN_ERROR;
}

static void *allocate(ULONG size) { /* fast memory when there is any */
  void *at = AllocMem(size, MEMF_FAST | MEMF_PUBLIC);
  return at ? at : AllocMem(size, MEMF_ANY | MEMF_PUBLIC);
}

/* ---------------------------------------------------------------- the window */

enum { ROW_SONG, ROW_LOAD, ROW_OVERRUNS, ROWS };
#define STOP_ID 1

static struct Window *window;
static struct Gadget *gadgets, *rows[ROWS];
static struct Screen *screen;
static APTR visual;
static char texts[ROWS][40];

static BOOL open_window(void) {
  static const char *labels[ROWS] = {"Song", "Processor load", "Overruns"};
  struct NewGadget ng = {0};
  struct Gadget *g;
  UWORD x, y, w, h, i;
  if (!(screen = LockPubScreen(NULL)) || !(visual = GetVisualInfoA(screen, NULL)) || !(g = CreateContext(&gadgets))) return FALSE;
  x = screen->RastPort.Font->tf_XSize;
  h = screen->Font->ta_YSize + 6;
  w = 46 * x;
  y = screen->WBorTop + screen->Font->ta_YSize + 1 + 4;
  ng.ng_VisualInfo = visual;
  ng.ng_TextAttr = screen->Font;
  ng.ng_LeftEdge = screen->WBorLeft + 16 * x;
  ng.ng_Width = w - 17 * x;
  ng.ng_Height = h;
  ng.ng_Flags = PLACETEXT_LEFT;
  for (i = 0; i < ROWS; i++, y += h + 3) {
    ng.ng_TopEdge = y;
    ng.ng_GadgetText = (STRPTR)labels[i];
    rows[i] = g = CreateGadget(TEXT_KIND, g, &ng, GTTX_Text, (ULONG)texts[i], GTTX_Border, TRUE, TAG_END);
  }
  ng.ng_TopEdge = y + 2;
  ng.ng_Width = 12 * x;
  ng.ng_LeftEdge = screen->WBorLeft + (w - ng.ng_Width) / 2;
  ng.ng_GadgetText = (STRPTR)"Stop";
  ng.ng_GadgetID = STOP_ID;
  ng.ng_Flags = PLACETEXT_IN;
  if (!CreateGadget(BUTTON_KIND, g, &ng, TAG_END)) return FALSE;
  window = OpenWindowTags(NULL, WA_Title, (ULONG)"Softsynth Player", WA_PubScreen, (ULONG)screen, WA_Left, 40, WA_Top, 40,
                          WA_InnerWidth, w, WA_InnerHeight, y + 2 + h + 5 - (screen->WBorTop + screen->Font->ta_YSize + 1),
                          WA_AutoAdjust, TRUE, WA_CloseGadget, TRUE, WA_DragBar, TRUE, WA_DepthGadget, TRUE, WA_Activate, TRUE,
                          WA_Gadgets, (ULONG)gadgets, WA_IDCMP, IDCMP_CLOSEWINDOW | IDCMP_REFRESHWINDOW | BUTTONIDCMP | TEXTIDCMP, TAG_END);
  if (!window) return FALSE;
  GT_RefreshWindow(window, NULL);
  return TRUE;
}

static void close_window(void) {
  if (window) CloseWindow(window);
  FreeGadgets(gadgets);
  if (visual) FreeVisualInfo(visual);
  if (screen) UnlockPubScreen(NULL, screen);
}

static void show(int row, const char *text, ULONG value) {
  char now[sizeof(texts[0])];
  int i = 0;
  format(now, text, value);
  while (now[i] && now[i] == texts[row][i]) i++;
  if (now[i] == texts[row][i]) return;
  CopyMem(now, texts[row], sizeof(now));
  GT_SetGadgetAttrs(rows[row], window, NULL, GTTX_Text, (ULONG)texts[row], TAG_END);
}

/* Until the user stops it (NULL) or another program takes the channels (the reason). */
static const char *run_window(struct IOAudio *lock) {
  struct IntuiMessage *m;
  for (;;) {
    ULONG got = Wait(1UL << window->UserPort->mp_SigBit | 1UL << lock->ioa_Request.io_Message.mn_ReplyPort->mp_SigBit | p.report | SIGBREAKF_CTRL_C);
    BOOL stop = (got & SIGBREAKF_CTRL_C) != 0;
    while ((m = GT_GetIMsg(window->UserPort)) != NULL) {
      ULONG class = m->Class;
      GT_ReplyIMsg(m);
      if (class == IDCMP_CLOSEWINDOW || class == IDCMP_GADGETUP) stop = TRUE; /* Stop is the only button */
      if (class == IDCMP_REFRESHWINDOW) {
        GT_BeginRefresh(window);
        GT_EndRefresh(window, TRUE);
      }
    }
    if (stop) return NULL;
    if (CheckIO((struct IORequest *)lock)) return "Another program has taken the sound channels.";
    show(ROW_LOAD, "%ld percent", p.load);
    show(ROW_OVERRUNS, "%ld", p.overruns);
  }
}

/* ---------------------------------------------------------------- playing */

static const char *play(struct IOAudio *lock) {
  static struct Interrupt handler;
  static struct Task task;
  static ULONG stack[2048];
  struct Interrupt *old_handler;
  const char *why;
  UWORD old_adkcon;
  UBYTE old_filter;
  BYTE old_priority;
  int c;

  p.lowest = BUFFERS;
  while (p.mixed < AHEAD) mix_block();

  task.tc_Node.ln_Type = NT_TASK;
  task.tc_Node.ln_Pri = MIXER_PRIORITY;
  task.tc_Node.ln_Name = (char *)NAME " mixer";
  task.tc_SPLower = stack;
  task.tc_SPUpper = task.tc_SPReg = stack + sizeof(stack) / sizeof(stack[0]);
  task.tc_MemEntry.lh_Head = (struct Node *)&task.tc_MemEntry.lh_Tail;
  task.tc_MemEntry.lh_TailPred = (struct Node *)&task.tc_MemEntry.lh_Head;
  p.mixer = &task;
  if (!AddTask(&task, (APTR)mixer_task, NULL)) return "Not enough memory.";
  Wait(p.done);
  old_priority = SetTaskPri(p.window, MIXER_PRIORITY + 1); /* Stop works however busy the mixer is */

  old_adkcon = cu.adkconr & 0xFF;
  cu.adkcon = 0xFF; /* no channel modulates another */
  Disable();
  old_filter = ciaa.ciapra & CIAF_LED;
  ciaa.ciapra |= CIAF_LED; /* the low-pass filter off */
  Enable();
  cu.dmacon = DMAF_AUDIO;
  cu.intena = INTF_AUD3;
  Delay(2); /* the channels see the DMA stop */
  cu.intreq = INTF_AUD3;
  handler.is_Node.ln_Type = NT_INTERRUPT;
  handler.is_Node.ln_Name = (char *)NAME;
  handler.is_Code = (void (*)())audio_interrupt;
  old_handler = SetIntVector(INTB_AUD3, &handler);
  for (c = 0; c < CHANNELS; c++) {
    cu.aud[c].ac_len = p.block / 2;
    cu.aud[c].ac_per = p.period;
  }
  paula_volume(0);
  paula_pointers(0);
  cu.intena = INTF_SETCLR | INTF_AUD3;
  cu.dmacon = DMAF_SETCLR | DMAF_AUDIO;

  why = run_window(lock);

  cu.intena = INTF_AUD3;
  cu.dmacon = DMAF_AUDIO;
  for (c = 0; c < CHANNELS; c++) cu.aud[c].ac_vol = 0;
  cu.intreq = INTF_AUD3;
  SetIntVector(INTB_AUD3, old_handler);
  cu.adkcon = ADKF_SETCLR | old_adkcon;
  Disable();
  ciaa.ciapra = (ciaa.ciapra & ~CIAF_LED) | old_filter;
  Enable();

  SetSignal(0, p.done);
  p.quit = TRUE;
  Signal(&task, p.wake);
  Wait(p.done);
  RemTask(&task);
  SetTaskPri(p.window, old_priority);
  return why;
}

/* The channels, locked while play() runs. */
static const char *play_on_channels(struct MsgPort *port) {
  static struct IOAudio audio, lock;
  static UBYTE all[] = {15};
  const char *why;
  audio.ioa_Request.io_Message.mn_ReplyPort = port;
  audio.ioa_Request.io_Message.mn_Node.ln_Pri = PRECEDENCE;
  audio.ioa_Request.io_Message.mn_Length = sizeof(audio);
  audio.ioa_Data = all;
  audio.ioa_Length = sizeof(all);
  if (OpenDevice((STRPTR)AUDIONAME, 0, (struct IORequest *)&audio, 0))
    return audio.ioa_Request.io_Error == ADIOERR_ALLOCFAILED ? "Another program is using the sound channels." : "Cannot open audio.device.";
  lock = audio;
  lock.ioa_Request.io_Command = ADCMD_LOCK;
  lock.ioa_Request.io_Flags = 0;
  SendIO((struct IORequest *)&lock);
  if (CheckIO((struct IORequest *)&lock)) {
    why = "Another program has taken the sound channels.";
  } else {
    why = play(&lock);
  }
  audio.ioa_Request.io_Command = ADCMD_FREE;
  audio.ioa_Request.io_Flags = IOF_QUICK;
  BeginIO((struct IORequest *)&audio);
  WaitIO((struct IORequest *)&audio);
  WaitIO((struct IORequest *)&lock); /* freeing the channels answers it */
  CloseDevice((struct IORequest *)&audio);
  return why;
}

static const char *play_song(void) {
  static struct timerequest timer;
  const char *why = "Not enough memory.";
  ULONG size = core_size(p.song), chip;
  BYTE report = AllocSignal(-1), done = AllocSignal(-1);
  struct MsgPort *port = CreateMsgPort();
  p.window = FindTask(NULL);
  p.report = 1UL << report;
  p.done = 1UL << done;
  p.period = *(UWORD *)(p.song + SONG_PERIOD);
  p.block = *(UWORD *)(p.song + SONG_BLOCK);
  p.four = *(UWORD *)(p.song + SONG_FLAGS) & FLAG_FOUR;
  chip = BUFFERS * CHANNELS * p.block;
  if (port && report >= 0 && done >= 0 && (p.work = allocate(size)) != NULL) {
    if ((p.chip = AllocMem(chip, MEMF_CHIP | MEMF_PUBLIC)) != NULL) {
      if (!OpenDevice((STRPTR)TIMERNAME, UNIT_MICROHZ, (struct IORequest *)&timer, 0)) {
        TimerBase = timer.tr_node.io_Device;
        core_init(p.song, p.work);
        p.state = core_state(p.work);
        show(ROW_LOAD, "%ld percent", 0);
        show(ROW_OVERRUNS, "%ld", 0);
        why = open_window() ? play_on_channels(port) : "Cannot open a window.";
        close_window();
        CloseDevice((struct IORequest *)&timer);
      }
      FreeMem(p.chip, chip);
    }
    FreeMem(p.work, size);
  }
  if (port) DeleteMsgPort(port);
  FreeSignal(report);
  FreeSignal(done);
  return why;
}

static const char *load_and_play(const char *name) {
  const char *why = "Cannot read the song.";
  BPTR file = Open((STRPTR)name, MODE_OLDFILE);
  LONG size;
  int i;
  if (!file) return "Cannot find the song.";
  Seek(file, 0, OFFSET_END);
  size = Seek(file, 0, OFFSET_BEGINNING);
  if (size > 0) {
    if (!(p.song = allocate(size))) {
      why = "Not enough memory.";
    } else if (Read(file, p.song, size) == size) {
      why = hy_validate(p.song, size);
    }
  }
  Close(file);
  if (!why) {
    const char *part = (const char *)FilePart((STRPTR)name);
    for (i = 0; i < (int)sizeof(texts[0]) - 1 && part[i]; i++) texts[ROW_SONG][i] = part[i];
    if (i > 4 && part[i - 4] == '.' && !part[i]) texts[ROW_SONG][i - 4] = 0;
    why = play_song();
  }
  if (p.song) FreeMem(p.song, size);
  return why;
}

/* The song of a Workbench start: the project's icon, else the tool type SONG of the player's own icon. */
static const char *start_from_workbench(struct WBStartup *start) {
  struct WBArg *arg = start->sm_ArgList;
  struct DiskObject *icon = NULL;
  const char *why, *song = NULL;
  BPTR old;
  if (start->sm_NumArgs > 1) song = (const char *)arg[1].wa_Name, arg++;
  old = CurrentDir(arg->wa_Lock);
  if (!song && IconBase && (icon = GetDiskObject(arg->wa_Name)) != NULL) song = (const char *)FindToolType((CONST_STRPTR *)icon->do_ToolTypes, (STRPTR)"SONG");
  why = song ? load_and_play(song) : "Open a song's icon, or name a song in the tool type SONG.";
  if (icon) FreeDiskObject(icon);
  CurrentDir(old);
  return why;
}

int main(int argc, char **argv) {
  const char *why;
  int result = RETURN_OK;
  SysBase = *(struct ExecBase **)4;
  from_workbench = !argc;
  IntuitionBase = (struct IntuitionBase *)OpenLibrary((STRPTR)"intuition.library", 37);
  GadToolsBase = OpenLibrary((STRPTR)"gadtools.library", 37);
  IconBase = OpenLibrary((STRPTR)"icon.library", 37);
  if (!(SysBase->AttnFlags & AFF_68020)) why = "This player needs a 68020 processor or better.";
  else if (!IntuitionBase || !GadToolsBase) why = "This player needs Kickstart 2.04 or better.";
  else if (from_workbench) why = start_from_workbench((struct WBStartup *)argv);
  else if (argc != 2) why = "Usage: " NAME " <song.hyb>";
  else why = load_and_play(argv[1]);
  if (!from_workbench && p.mixer) {
    ULONG values[] = {p.queued, p.overruns, p.seconds ? p.loads / p.seconds : 0, p.lowest};
    VPrintf((STRPTR)"Played %ld blocks, %ld overruns, processor load %ld percent, at least %ld blocks ready.\n", values);
  }
  if (why) result = refuse(why);
  if (IconBase) CloseLibrary(IconBase);
  if (GadToolsBase) CloseLibrary(GadToolsBase);
  if (IntuitionBase) CloseLibrary((struct Library *)IntuitionBase);
  return result;
}
