/*
 * probe.c - the second program of the Workbench player's test (tools/amiga-hybrid-workbench.py). Not on the owner's disk.
 *   probe state                    free memory, ADKCON, light filter, handler of channel 3
 *   probe hold <precedence> <s>    allocates all four channels, or says who refused, and holds them
 *   probe break <task>             Control-C to a program that Workbench started
 *   probe wbstart <path>           opens an icon as Workbench does
 *   probe low <kb> <command>       runs a command with only that much memory left
 *   probe windows                  the titles of the windows on the front screen
 *   probe close|stop|drag <s> [title]  a window (the player's), by input events as from a mouse
 */
#include <devices/audio.h>
#include <devices/input.h>
#include <devices/inputevent.h>
#include <exec/execbase.h>
#include <exec/memory.h>
#include <hardware/cia.h>
#include <hardware/custom.h>
#include <hardware/intbits.h>
#include <intuition/intuitionbase.h>
#include <proto/dos.h>
#include <proto/exec.h>
#include <proto/intuition.h>
#include <proto/wb.h>
#include <stdlib.h>
#include <string.h>

#define cu (*(volatile struct Custom *)0xDFF000)
#define ciaa (*(volatile struct CIA *)0xBFE001)
#define TITLE "Softsynth Player"

struct IntuitionBase *IntuitionBase;
struct Library *WorkbenchBase;
static struct IOStdReq *input;
static struct Window *w;

static void event(int x, int y, UWORD code) {
  static struct IEPointerPixel at;
  static struct InputEvent e;
  at.iepp_Screen = w->WScreen;
  at.iepp_Position.X = x;
  at.iepp_Position.Y = y;
  memset(&e, 0, sizeof(e));
  e.ie_Class = IECLASS_NEWPOINTERPOS;
  e.ie_SubClass = IESUBCLASS_PIXEL;
  e.ie_Code = IECODE_NOBUTTON;
  e.ie_EventAddress = &at;
  input->io_Command = IND_WRITEEVENT;
  input->io_Flags = 0;
  input->io_Length = sizeof(e);
  input->io_Data = &e;
  DoIO((struct IORequest *)input);
  if (code == IECODE_NOBUTTON) return;
  memset(&e, 0, sizeof(e));
  e.ie_Class = IECLASS_RAWMOUSE;
  e.ie_Code = code;
  DoIO((struct IORequest *)input);
}

static int on_window(const char *what, int seconds, const char *title) {
  struct MsgPort *port = CreateMsgPort();
  int x, y, i, moved = 0, left;
  ULONG lock = LockIBase(0);
  struct Screen *s = IntuitionBase->ActiveScreen;
  for (w = s ? s->FirstWindow : NULL; w && (!w->Title || strcmp((char *)w->Title, title)); w = w->NextWindow) ;
  UnlockIBase(lock);
  if (!w) return PutStr((STRPTR)"no window\n"), 10;
  input = (struct IOStdReq *)CreateIORequest(port, sizeof(*input));
  if (OpenDevice((STRPTR)"input.device", 0, (struct IORequest *)input, 0)) return 10;
  x = w->LeftEdge + (*what == 'c' ? 8 : w->Width / 2);
  y = w->TopEdge + (*what == 's' ? w->Height - 12 : 5);
  event(x, y, IECODE_LBUTTON);
  Delay(5);
  left = w->LeftEdge;
  if (*what == 'd')
    for (i = 0; i < seconds * 25; i++) {
      int step = i % 100 < 50 ? i % 100 : 100 - i % 100;
      event(x + step * 4, y + step * 2, IECODE_NOBUTTON);
      Delay(2);
      if (i % 50 == 49) { /* drop it and take it again: every second a real move, with redrawing */
        event(x + step * 4, y + step * 2, IECODE_LBUTTON | IECODE_UP_PREFIX);
        Delay(5);
        moved += w->LeftEdge != left;
        left = w->LeftEdge;
        x = w->LeftEdge + w->Width / 2 - step * 4;
        y = w->TopEdge + 5 - step * 2;
        event(x + step * 4, y + step * 2, IECODE_LBUTTON);
      }
    }
  else
    event(x, y, IECODE_LBUTTON | IECODE_UP_PREFIX);
  if (*what == 'd') event(x, y, IECODE_LBUTTON | IECODE_UP_PREFIX);
  Printf((STRPTR)"%s at %ld %ld, window at %ld %ld, moved %ld times\n", (ULONG)what, x, y, w->LeftEdge, w->TopEdge, moved);
  CloseDevice((struct IORequest *)input);
  DeleteIORequest((struct IORequest *)input);
  DeleteMsgPort(port);
  return 0;
}

static int hold(int precedence, int seconds) {
  struct MsgPort *port = CreateMsgPort();
  struct IOAudio *a = (struct IOAudio *)CreateIORequest(port, sizeof(*a));
  static UBYTE all[] = {15};
  a->ioa_Request.io_Message.mn_Node.ln_Pri = precedence;
  a->ioa_Data = all;
  a->ioa_Length = 1;
  if (OpenDevice((STRPTR)AUDIONAME, 0, (struct IORequest *)a, 0)) {
    Printf((STRPTR)"hold: refused, error %ld\n", a->ioa_Request.io_Error);
  } else {
    Printf((STRPTR)"hold: got channels %ld\n", (ULONG)a->ioa_Request.io_Unit);
    Flush(Output());
    Delay(seconds * 50);
    CloseDevice((struct IORequest *)a);
  }
  DeleteIORequest((struct IORequest *)a);
  DeleteMsgPort(port);
  return 0;
}

static int low(ULONG keep, const char *command) {
  struct Eaten { struct Eaten *next; ULONG size; } *eaten = NULL, *e;
  ULONG size;
  while (AvailMem(MEMF_ANY) > keep && (size = AvailMem(MEMF_ANY | MEMF_LARGEST)) > 4096) {
    ULONG over = AvailMem(MEMF_ANY) - keep;
    if (over < size) size = over < 64 ? 64 : over;
    if (!(e = AllocMem(size, MEMF_ANY))) break;
    e->next = eaten, e->size = size, eaten = e;
  }
  Printf((STRPTR)"low: %ld bytes left\n", AvailMem(MEMF_ANY));
  Flush(Output());
  SystemTagList((STRPTR)command, NULL);
  while ((e = eaten) != NULL) eaten = e->next, FreeMem(e, e->size);
  return 0;
}

int main(int argc, char **argv) {
  const char *what = argc > 1 ? argv[1] : "state";
  int result = 0;
  IntuitionBase = (struct IntuitionBase *)OpenLibrary((STRPTR)"intuition.library", 37);
  if (!strcmp(what, "hold")) {
    result = hold(atoi(argv[2]), atoi(argv[3]));
  } else if (!strcmp(what, "break")) {
    struct Task *t;
    Forbid();
    if ((t = FindTask((STRPTR)argv[2])) != NULL) Signal(t, SIGBREAKF_CTRL_C);
    Permit();
    Printf((STRPTR)"break: %s\n", (ULONG)(t ? "sent" : "no such task"));
  } else if (!strcmp(what, "low")) {
    result = low(atoi(argv[2]) * 1024, argv[3]);
  } else if (!strcmp(what, "wbstart")) {
    if ((WorkbenchBase = OpenLibrary((STRPTR)"workbench.library", 44)) != NULL) {
      Printf((STRPTR)"wbstart: %ld\n", (LONG)OpenWorkbenchObjectA((STRPTR)argv[2], NULL));
      CloseLibrary(WorkbenchBase);
    }
  } else if (!strcmp(what, "windows")) {
    ULONG lock = LockIBase(0);
    struct Window *each = IntuitionBase->FirstScreen->FirstWindow;
    static char titles[400];
    for (; each; each = each->NextWindow)
      if (each->Title && strlen(titles) + strlen((char *)each->Title) < sizeof(titles) - 4) strcat(strcat(titles, (char *)each->Title), " | ");
    UnlockIBase(lock);
    Printf((STRPTR)"windows: %s\n", (ULONG)titles);
  } else if (!strcmp(what, "state")) {
    struct ExecBase *s = *(struct ExecBase **)4;
    Printf((STRPTR)"state: chip %ld fast %ld adkcon %ld filter %ld handler %lx dma %ld mixer %ld\n", AvailMem(MEMF_CHIP), AvailMem(MEMF_FAST), cu.adkconr & 0xFF,
           ciaa.ciapra & CIAF_LED, (ULONG)s->IntVects[INTB_AUD3].iv_Code, cu.dmaconr & 15, (ULONG)(FindTask((STRPTR) "SoftsynthPlayer mixer") != NULL));
  } else {
    result = on_window(what, argc > 2 ? atoi(argv[2]) : 0, argc > 3 ? argv[3] : TITLE);
  }
  CloseLibrary((struct Library *)IntuitionBase);
  return result;
}
