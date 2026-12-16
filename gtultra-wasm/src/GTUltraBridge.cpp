/*
 * GTUltraBridge.cpp — WASM bridge API for DEViLBOX integration
 *
 * This file:
 * 1. Defines all extern globals from goattrk2.h (normally in goattrk2.c)
 * 2. Provides the C API for JavaScript (EMSCRIPTEN_KEEPALIVE functions)
 * 3. Routes ASID register writes via EM_JS callback
 */

#include <emscripten.h>
#include <string.h>
#include <stdlib.h>
#include <math.h>

/* Define GOATTRK2_C before including header so externs become definitions */
#define GOATTRK2_C

extern "C" {
#include "goattrk2.h"
#include "greloc.h"
extern unsigned framerate;  /* defined in gsound.c, no header declaration */
}
#include "gsid.h"
#include "sid3host.h"

/* ========================================================================
 * Global variable definitions (normally in goattrk2.c which is the main app)
 * ======================================================================== */

char packedsongname[MAX_FILENAME] = {0};
int SIDTracker64ForIPadIsAmazing = 0;
int autoNextPattern = 1;
char appFileName[MAX_PATHNAME] = {0};
int menu = 0;
int recordmode = 0;
int followplay = 0;
int hexnybble = -1;
int stepsize = 1;
int autoadvance = 0;
int defaultpatternlength = 0x3F;
int cursorflash = 0;
int cursorcolortable[2] = {0};
int exitprogram = 0;
int eamode = 0;
unsigned keypreset = 0;
unsigned playerversion = 0;
int fileformat = 0;
int zeropageadr = 0xfe;
int playeradr = 0x1000;
int debugEnabled = 0;
unsigned patterndispmode = 0;
unsigned sidaddress = 0xD400;
unsigned b = 0;
unsigned mr = 0;
unsigned writer = 0;
unsigned hardsid = 0;
unsigned catweasel = 0;
unsigned usbsid = 0;
unsigned interpolate = 1;
/* Last model / clock given to sid_init, so a clock change keeps the model and vice versa. */
static int gt_sid_model = 0;
static int gt_sid_ntsc = 0;
unsigned hardsidbufinteractive = 0;
unsigned hardsidbufplayback = 0;
unsigned monomode = 0;
unsigned stereoMode = 0;
float basepitch = 0.0f;
char configbuf[MAX_PATHNAME] = {0};
char loadedsongfilename[MAX_PATHNAME] = {0};
char wavfilename[MAX_PATHNAME] = {0};
char songfilename[MAX_PATHNAME] = {0};
char songfilter[MAX_FILENAME] = {0};
char wavfilter[MAX_FILENAME] = {0};
char songpath[MAX_PATHNAME] = {0};
char instrfilename[MAX_FILENAME] = {0};
char instrfilter[MAX_FILENAME] = {0};
char instrpath[MAX_PATHNAME] = {0};
char packedpath[MAX_PATHNAME] = {0};
char *programname = (char*)"GTUltra-WASM";
char textbuffer[MAX_PATHNAME] = {0};
char debugTextbuffer[MAX_PATHNAME] = {0};
unsigned char hexkeytbl[16] = {
    '0','1','2','3','4','5','6','7','8','9','a','b','c','d','e','f'
};
char charsetFilename[MAX_PATHNAME] = {0};
int jdebug[16] = {0};
char palettefilter[MAX_FILENAME] = {0};
char palettepath[MAX_FILENAME] = {0};
char paletteFileName[MAX_FILENAME] = {0};
char backupFolderName[MAX_PATHNAME] = {0};
char backupSngFilename[MAX_PATHNAME] = {0};
char fkeysFilename[MAX_PATHNAME] = {0};
int patternOrderArray[256] = {0};
int patternOrderList[256] = {0};
int patternRemapOrderIndex = 0;
char sourceBackupFolderName[MAX_FILENAME] = {0};
char destBackupFolderName[MAX_FILENAME] = {0};
int debugTicks = 0;
int forceSave3ChannelSng = 0;
int normalizeWAV = 0;
float masterVolume = 1.0f;
unsigned int lmanMode = 0;
unsigned int editPaletteMode = 0;
int currentPalettePreset = 0;
short tableBackgroundColors[MAX_TABLES][MAX_TABLELEN] = {{0}};
unsigned char paletteR[256] = {0};
unsigned char paletteG[256] = {0};
unsigned char paletteB[256] = {0};
char infoTextBuffer[256] = {0};
int SID_StereoPanPositions[4][4] = {{0}};
char editPan = 0;
char transportPolySIDEnabled[4] = {0};
char transportLoopPattern = 0;
char transportLoopPatternSelectArea = 0;
char transportRecord = 0;
char transportPlay = 0;
char transportFollowPlay = 0;
char transportShowKeyboard = 0;
unsigned int enablekeyrepeat = 1;
char paletteChanged = 0;
WAVEFORM_INFO waveformDisplayInfo = {0};
int selectedMIDIPort = 0;
unsigned int enableAntiAlias = 0;
int useOriginalGTFunctionKeys = 0;
float detuneCent = 0.0f;
int displayingPanel = 0;
int displayStopped = 0;
int useRepeatsWhenCompressing = 1;
int songExported = 0;
int songExportSuccessFlag = 0;
int sidAddr1 = 0xD400;
int sidAddr2 = 0xD420;
int sidAddr3 = 0xD440;
int sidAddr4 = 0xD460;

/* Globals from ginfo.c — already defined in ginfo.c, just externs needed */
/* (ginfo.c is compiled separately, no need to redefine here) */

/* residdelay — defined in gt2reloc.c/gt2stereo.c which we don't compile */
unsigned residdelay = 0;

/* Globals from gconsole.c (keyboard/mouse input state) */
#define GCONSOLE_C
int key = 0;
int rawkey = 0;
int shiftpressed = 0;
int cursorflashdelay = 0;
int ctrlpressed = 0;
int bothShiftAndCtrlPressed = 0;
int shiftOrCtrlPressed = 0;
int mouseb = 0;
int prevmouseb = 0;
int mouseheld = 0;
int mousex = 0;
int mousey = 0;
int mousebDoubleClick = 0;
unsigned bigwindow = 0;
int keyDownCount = 0;
unsigned char *chardata = NULL;

/* Note names */
static char *noteNames[] = {
    (char*)"C-", (char*)"C#", (char*)"D-", (char*)"D#",
    (char*)"E-", (char*)"F-", (char*)"F#", (char*)"G-",
    (char*)"G#", (char*)"A-", (char*)"A#", (char*)"B-"
};
char *notename[12];
char *notenameTableView[12];

/* Palette data (UI only, stub with zeros) */
unsigned char paletteLoadRGB[MAX_PALETTE_PRESETS][3][64] = {{{0}}};
unsigned char paletteRGB[MAX_PALETTE_PRESETS][3][MAX_PALETTE_ENTRIES] = {{{0}}};

/* datafile placeholder - goatdata.c should provide this */
/* unsigned char datafile[] provided by goatdata.c */

/* ========================================================================
 * ASID hardware callback (EM_JS — calls into JavaScript)
 * ======================================================================== */

EM_JS(void, js_asid_write, (int chip, int reg, int value), {
    if (typeof Module._asidCallback === 'function') {
        Module._asidCallback(chip, reg, value);
    }
});

static int asid_enabled = 0;

/* ========================================================================
 * Internal state
 * ======================================================================== */

static int gt_sample_rate = 44100;
static void gt_apply_mute_mask(void);
static int gt_sid_count = 1;  /* 1 = single SID (3ch), 2 = dual SID (6ch) */
static int gt_initialized = 0;
static int gt_playroutine_accumulator = 0; /* sample counter for playroutine tick */

/* ========================================================================
 * Stub functions for UI-only code referenced by engine
 * ======================================================================== */

/* BME window system */
int win_quitted = 0;
unsigned char win_keystate[512] = {0};

/* gdisplay.c globals */
#define GDISPLAY_C
char debugtext[256] = {0};
char* paletteText[] = { NULL };
int displayOriginal3Channel = 0;
int timemin = 0;
int timesec = 0;
int timeframe = 0;
int lastDisplayChanCount = 3;
int getFreeMem = 0;
int UIUnderline = 0;

/* gdisplay.c function stubs (all no-op — UI is handled in JS) */
void displayTransportBar(GTOBJECT *gt) { (void)gt; }
void displayPattern(GTOBJECT *gt) { (void)gt; }
void displayPattern3Chn(GTOBJECT *gt) { (void)gt; }
void displayPattern6Chn(GTOBJECT *gt) { (void)gt; }
void printmainscreen(GTOBJECT *gt) { (void)gt; }
void displayupdate(GTOBJECT *gt) { (void)gt; }
void printstatus(GTOBJECT *gt) { (void)gt; }
void resettime(GTOBJECT *gt) { (void)gt; }
void incrementtime(GTOBJECT *gt) { (void)gt; }
void displayOrderList(GTOBJECT *gt, int cc, int OX, int OY) { (void)gt; (void)cc; (void)OX; (void)OY; }
void displayPaletteInfo(int cc) { (void)cc; }
void clearOrderListDisplay(void) {}
int getPaletteTextArraySize(void) { return 0; }
void setSongLengthTime(GTOBJECT *gt) { (void)gt; }
void displayInstrument(GTOBJECT *gt, int cc, int OX, int OY) { (void)gt; (void)cc; (void)OX; (void)OY; }
void displaySongInfo(int cc, int OX, int OY) { (void)cc; (void)OX; (void)OY; }
void updateDisplayWhenFollowingAndPlaying(GTOBJECT *gt) { (void)gt; }
void displayTopBar(int menu, int cc) { (void)menu; (void)cc; }
void displayExpandedOrderList(GTOBJECT *gt, int cc, int OX, int OY) { (void)gt; (void)cc; (void)OX; (void)OY; }
void displayKeyboard(void) {}
void setNote(int noteNumber) { (void)noteNumber; }
void resetKeyboardDisplay(void) {}
void displayNotes(GTOBJECT *gt) { (void)gt; }
void displayTables(int OX, int OY) { (void)OX; (void)OY; }
void displayTable(int c, int OX, int OY) { (void)c; (void)OX; (void)OY; }
void displayWaveformInfo(int x, int y) { (void)x; (void)y; }
int getWaveforumColour(int bit, int value) { (void)bit; (void)value; return 0; }
void updateDisplayWhenFollowingAndPlaying_Expanded(GTOBJECT *gt) { (void)gt; }
void updateDisplayWhenFollowingAndPlaying_Compressed(GTOBJECT *gt) { (void)gt; }
void setSIDTracker64KeyOnStyle(void) {}
int doDisplay(void *gt) { (void)gt; return 0; }
int FreeMem(void) { return 0; }
void displayTransportBarLoopPattern(int x, int y) { (void)x; (void)y; }
void displayTransportBarFollow(int x, int y) { (void)x; (void)y; }
void displayTransportBarRecord(int x, int y) { (void)x; (void)y; }
void displayTransportBarPlaying(GTOBJECT *gt, int x, int y) { (void)gt; (void)x; (void)y; }
void displayTransportBarPolyChannels(int x, int y) { (void)x; (void)y; }
void displayTransportBarFastForward(int x, int y) { (void)x; (void)y; }
void displayTransportBarRewind(int x, int y) { (void)x; (void)y; }
void displayTransportBarOctave(int x, int y) { (void)x; (void)y; }
void displayTransportBarSkinning(int x, int y) { (void)x; (void)y; }
void displayTransportBarSIDCount(int x, int y) { (void)x; (void)y; }
void displayTransportBarKeyboard(int x, int y) { (void)x; (void)y; }
void displayTransportBarMasterVolume(int x, int y) { (void)x; (void)y; }
void displayTransportBarDetune(int x, int y) { (void)x; (void)y; }
void displayTransportBarMonoStereo(int x, int y) { (void)x; (void)y; }
int getTableTitleColour(int c) { (void)c; return 0; }
void displayOriginalTableView(int cc, int OX, int OY) { (void)cc; (void)OX; (void)OY; }
void displayDetailedWaveTable(int cc, int OX, int OY) { (void)cc; (void)OX; (void)OY; }
void displayDetailedFilterTable(int cc, int OX, int OY) { (void)cc; (void)OX; (void)OY; }
void displayDetailedPulseTable(int cc, int OX, int OY) { (void)cc; (void)OX; (void)OY; }

/* Stub for functions declared in goattrk2.h but defined in UI-only .c files */
void setSkin(int p) { (void)p; }
int isMatchingRGB(int p, int c) { (void)p; (void)c; return 0; }
void setTableColour(int a, int b, int c, int d, int e) {
    (void)a; (void)b; (void)c; (void)d; (void)e;
}
void setTableBackgroundColours(int i) { (void)i; }
void highlightInstrument(int t, int p) { (void)t; (void)p; }
int quickSave(void) { return 0; }
/* The relocator (greloc.c) numbers the exported patterns through these two arrays. GTUltra fills them by playing
 * every subsong (playUntilEnd2 on the editor object); here the orderlists are walked instead, which gives the same
 * set of used patterns (in orderlist order rather than play order). Left at their zero initialisers they mapped
 * every pattern to pattern 0 and exported pattern 0 for all of them. */
void initRemapArrays(void) {
    for (int i = 0; i < 256; i++) { patternOrderArray[i] = -1; patternOrderList[i] = -1; }
}
int mouseTransportBar(GTOBJECT *gt) { (void)gt; return 0; }
int checkMouseRange(int x, int y, int w, int h) {
    (void)x; (void)y; (void)w; (void)h; return 0;
}
void handleSIDChannelCountChange(GTOBJECT *gt) { (void)gt; }
int mouseTrackModify(int e) { (void)e; return 0; }
void mouseTrack(void) {}
void ModifyTrackGetOriginalValue(void) {}
int checkForMouseInTable(int c, int x, int y) { (void)c; (void)x; (void)y; return 0; }
int checkForMouseInDetailedWaveTable(int x, int y) { (void)x; (void)y; return 0; }
int checkForMouseInDetailedFilterTable(int x, int y) { (void)x; (void)y; return 0; }
int checkForMouseInDetailedPulseTable(int x, int y) { (void)x; (void)y; return 0; }
void detailedWaveTableChangeRelativeNote(int x, int y) { (void)x; (void)y; }
void detailedWaveTableChangeData(int x, int y) { (void)x; (void)y; }
void detailedWaveTableChangeCommand(int x, int y) { (void)x; (void)y; }
void detailedFilterTableChangeCommand(int x, int y) { (void)x; (void)y; }
void detailedFilterTableChangeSign(int x, int y) { (void)x; (void)y; }
void detailedFilterTableChangeFilterType(int x, int y) { (void)x; (void)y; }
void detailedPulseTableChangeSign(int x, int y) { (void)x; (void)y; }
void detailedPulseTableChangeCommand(int x, int y) { (void)x; (void)y; }
void checkForMouseInOrderList(GTOBJECT *gt, int m) { (void)gt; (void)m; }
void checkForMouseInExtendedOrderList(GTOBJECT *gt, int m) { (void)gt; (void)m; }
int checkMouseInWaveformInfo(void) { return 0; }
int HzToSIDFreq(float hz) { (void)hz; return 0; }
float noteToHz(int n) { (void)n; return 440.0f; }
float centToHz(int c) { (void)c; return 0.0f; }
void detunePitchTable(void) {}
void swapPalettes(int a, int b) { (void)a; (void)b; }
void handlePressRewind(int d, GTOBJECT *gt) { (void)d; (void)gt; }
void createFilename(char *a, char *b, char *c) { (void)a; (void)b; (void)c; }
void backupPatternDisplayInfo(GTOBJECT *gt) { (void)gt; }
void restorePatternDisplayInfo(GTOBJECT *gt) { (void)gt; }
void validateStereoMode(void) {}
void editSIDPan(GTOBJECT *gt) { (void)gt; }
void convertInsToPans(int s) { (void)s; }
void convertPansToInts(int s) { (void)s; }
void saveBackupSong(void) {}
int createBackupFolder(void) { return 0; }
int copyBackupFile(char *a, char *b) { (void)a; (void)b; return 0; }
int replacechar(char *s, char o, char r) { (void)s; (void)o; (void)r; return 0; }
void stopScreenDisplay(void) {}
void restartScreenDisplay(void) {}
void ExportAsPCM(int s, int n, GTOBJECT *gt) { (void)s; (void)n; (void)gt; }
void playUntilEnd(int s) { (void)s; }
void playUntilEnd2(int s) {
    if (!songlen[s][0] || !songlen[s][1] || !songlen[s][2]) return;  /* greloc.c skips such songs too */
    for (int d = 0; d < MAX_CHN && d < editorInfo.maxSIDChannels; d++) {
        if (editorInfo.maxSIDChannels == 9 && (s & 1) && d >= 3) break;
        for (int e = 0; e < songlen[s][d]; e++) {
            int pat = songorder[s][d][e];
            if (pat < REPEAT && patternOrderArray[pat] == -1) {
                patternOrderList[patternRemapOrderIndex] = pat;
                patternOrderArray[pat] = patternRemapOrderIndex++;
            }
        }
    }
}
void displayPatternInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displayInstrumentInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displayTableInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displayWaveTableInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displayPulseTableInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displayFilterTableInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displaySpeedTableInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displayOrderTableInfo(GTOBJECT *gt); /* defined in ginfo.c */
void displayWaveTableLeft(GTOBJECT *gt, char *lr); /* defined in ginfo.c */
void displayWaveTableRight(GTOBJECT *gt); /* defined in ginfo.c */
void nextSongPos(GTOBJECT *gt) { (void)gt; }
void previousSongPos(GTOBJECT *gt, int o) { (void)gt; (void)o; }
void setSongToBeginning(GTOBJECT *gt) { (void)gt; }
void playFromCurrentPosition(GTOBJECT *gt, int p) { (void)gt; (void)p; }
void handleLoad(GTOBJECT *gt, char *f) { (void)gt; (void)f; }
void waitkey(GTOBJECT *gt) { (void)gt; }
void waitkeymouse(GTOBJECT *gt) { (void)gt; }
void waitkeynoupdate(void) {}
void waitkeymousenoupdate(void) {}
void onlinehelp(int s, int c, GTOBJECT *gt) { (void)s; (void)c; (void)gt; }
void reInitSID(void) {}

/* ========================================================================
 * WASM Bridge API — exported to JavaScript
 * ======================================================================== */

#ifdef __cplusplus
extern "C" {
#endif

/* --- Lifecycle --- */

/* A song's playback settings come from the 0x1f block of a GTUltra .sng. A
 * GoatTracker 2 .sng has no such block (its speed multiplier is a pack option
 * of the exporter), so a song without one plays at 1x PAL with the default
 * hard restart - never at what the previous song left behind. multiplier 0
 * is GoatTracker's own value for 25 Hz, so it is not a missing value. */
static void resetLiveFilterOffsets(void);
static void rebuildCutoffMaps(void);
static void applyLiveFilter(int sid);
void gt_set_engine(int engine);
static void gt_default_song_settings(void) {
    editorInfo.multiplier = 1;
    editorInfo.ntsc = 0;
    editorInfo.adparam = 0;
    sid_engine = 0;
    sid3host_patch_clear();   /* a song without the 0x9d engine block is a SID song */
    /* SID 303 voice knobs belong to the session's song: a new song / load / init starts at center */
    resetLiveFilterOffsets();
}

EMSCRIPTEN_KEEPALIVE
void gt_init(int sampleRate, int model) {
    gt_default_song_settings();
    gt_sample_rate = sampleRate;
    gt_initialized = 1;

    /* Initialize note name tables */
    for (int i = 0; i < 12; i++) {
        notename[i] = noteNames[i];
        notenameTableView[i] = noteNames[i];
    }

    /* Initialize reSID */
    gt_sid_model = model; gtEnvSidModel = model ? 1 : 0;
    gt_sid_ntsc = 0;
    sid_init(sampleRate, model, 0, interpolate, 0, 0);
    rebuildCutoffMaps();   /* the cutoff curve needs the chip model, built after sid_init */

    /* Initialize song data */
    clearsong(1, 1, 1, 1, 1, &gtObject);

    /* Initialize the GT objects */
    initSID(&gtObject);
    initSID(&gtEditorObject);
}

EMSCRIPTEN_KEEPALIVE
void gt_shutdown(void) {
    gt_initialized = 0;
}

/* --- Song I/O --- */

EMSCRIPTEN_KEEPALIVE
int gt_load_sng(const unsigned char* data, int len) {
    /* Write data to a temp in-memory "file" and load via gsong.c */
    FILE *f = fopen("/tmp/temp.sng", "wb");
    if (!f) return 0;
    fwrite(data, 1, len, f);
    fclose(f);
    strcpy(songfilename, "/tmp/temp.sng");
    gt_default_song_settings();
    int ok = loadsong(&gtObject, 0);
    gt_set_engine(sid_engine);   /* loadsong read the song's engine: bring the live filter state in line */
    gt_apply_mute_mask();

    /* Sync gt_sid_count from loaded song metadata so gt_get_channel_count()
     * returns the correct value immediately (before gt_play is called). */
    if (ok && editorInfo.maxSIDChannels > 0) {
        gt_sid_count = (editorInfo.maxSIDChannels + 2) / 3;
        if (gt_sid_count < 1) gt_sid_count = 1;
        if (gt_sid_count > 4) gt_sid_count = 4;
    }
    return ok;
}

EMSCRIPTEN_KEEPALIVE
int gt_save_sng(unsigned char* outBuf, int maxLen) {
    strcpy(songfilename, "/tmp/temp_save.sng");
    if (savesong() == 0) return 0;
    FILE *f = fopen("/tmp/temp_save.sng", "rb");
    if (!f) return 0;
    fseek(f, 0, SEEK_END);
    int size = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (size > maxLen) { fclose(f); return 0; }
    fread(outBuf, 1, size, f);
    fclose(f);
    return size;
}

/* --- Export PRG/SID --- */

/* The player's note table is gplay.c's PAL one (A-4 = 440 Hz at 985248 Hz). An NTSC song
 * (editorInfo.ntsc) runs on a 1022727 Hz SID, so the exported table is recomputed for that
 * clock for the relocation only; the editor's own playback keeps the PAL table. */
static void relocateForClock(void) {
    unsigned char lo[96], hi[96];
    memcpy(lo, freqtbllo, 96); memcpy(hi, freqtblhi, 96);
    if (editorInfo.ntsc) {
        for (int c = 0; c < 96; c++) {
            int f = (int)(440.0 * pow(2.0, (c - 57) / 12.0) * 16777216.0 / 1022727.0 + 0.5);
            if (f > 0xffff) f = 0xffff;
            freqtbllo[c] = f & 0xff; freqtblhi[c] = f >> 8;
        }
    }
    relocator(&gtObject, 0, 1);
    memcpy(freqtbllo, lo, 96); memcpy(freqtblhi, hi, 96);
}

/* format: FORMAT_SID / FORMAT_PRG / FORMAT_BIN. loadAddr is page aligned (the
 * relocator works in pages); validation of ranges lives in TS (gtExportOptions.ts). */
EMSCRIPTEN_KEEPALIVE
int gt_export_ex(int format, int loadAddr, int zeroPage, unsigned char* outBuf, int maxLen) {
    if (editorInfo.maxSIDChannels == 0) editorInfo.maxSIDChannels = 3;
    if (editorInfo.adparam == 0) editorInfo.adparam = 0x0f00;
    /* The header names the chip the song plays on here: the toolbar / "8580" tag choice never reached editorInfo,
     * so every export said 6581. */
    editorInfo.sidmodel = gt_sid_model ? 1 : 0;
    /* Pulse and realtime optimization stay the song's own (settings block, or off): gplay.c honours the same
     * flags, so forcing them on here made the .sid hold vibrato and skip pulse on tick 0 where the editor
     * does not, and left the editor playing that way after the export. */
    editorInfo.finevibrato = 1;
    fileformat = format;
    playerversion = PLAYER_BUFFERED | (format == FORMAT_SID ? PLAYER_AUTHORINFO : 0);
    zeropageadr = zeroPage & 0xff;
    playeradr = loadAddr & 0xff00;
    const char* path = format == FORMAT_SID ? "/tmp/temp_export.sid"
                     : format == FORMAT_BIN ? "/tmp/temp_export.bin" : "/tmp/temp_export.prg";
    strcpy(packedsongname, path);

    songExported = 0;
    songExportSuccessFlag = 0;
    relocateForClock();

    if (!songExported) return 0;

    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    fseek(f, 0, SEEK_END);
    int size = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (size > maxLen) { fclose(f); return 0; }
    fread(outBuf, 1, size, f);
    fclose(f);
    return size;
}

EMSCRIPTEN_KEEPALIVE
int gt_export_prg(unsigned char* outBuf, int maxLen) { return gt_export_ex(FORMAT_PRG, 0x1000, 0xfc, outBuf, maxLen); }

EMSCRIPTEN_KEEPALIVE
int gt_export_sid(unsigned char* outBuf, int maxLen) { return gt_export_ex(FORMAT_SID, 0x1000, 0xfc, outBuf, maxLen); }

EMSCRIPTEN_KEEPALIVE
int gt_export_bin(unsigned char* outBuf, int maxLen, int loadAddr, int zeroPage) { return gt_export_ex(FORMAT_BIN, loadAddr, zeroPage, outBuf, maxLen); }

EMSCRIPTEN_KEEPALIVE
void gt_new_song(void) {
    gt_default_song_settings();
    clearsong(1, 1, 1, 1, 1, &gtObject);
    gt_apply_mute_mask();
}

/* --- Playback --- */

/* Player calls per second: frame rate x speed multiplier (0 = 25 Hz), as gsound.c sound_init. */
static void gt_update_framerate(void) {
    if (editorInfo.multiplier)
        framerate = (editorInfo.ntsc ? NTSCFRAMERATE : PALFRAMERATE) * editorInfo.multiplier;
    else
        framerate = (editorInfo.ntsc ? NTSCFRAMERATE : PALFRAMERATE) / 2;
}

EMSCRIPTEN_KEEPALIVE
void gt_play(int songNum, int fromPos, int fromRow) {
    (void)fromRow;
    /* Safety: ensure critical editorInfo fields are initialized.
     * loadsong() sets these from the ID=0x1f block, but older .sng files
     * may lack it, leaving all fields at zero. Match the export-path defaults. */
    if (editorInfo.maxSIDChannels == 0) editorInfo.maxSIDChannels = 3;
    if (editorInfo.adparam == 0) editorInfo.adparam = 0x0f00;

    /* Update framerate from multiplier + PAL/NTSC — sound_init() is never called
     * from the WASM bridge, so framerate stays at its static initializer (50).
     * Songs with multiplier > 1 need proportionally higher tick rates, and
     * multiplier 0 is the half-speed (25 Hz) setting (gsound.c sound_init). */
    gt_update_framerate();

    /* Sync SID count from song metadata (6ch = dual SID, 9ch = triple, etc.) */
    gt_sid_count = (editorInfo.maxSIDChannels + 2) / 3;
    if (gt_sid_count < 1) gt_sid_count = 1;
    if (gt_sid_count > 4) gt_sid_count = 4;

    gt_playroutine_accumulator = 0;
    gtObject.psnum = songNum;
    gtObject.startpattpos = fromPos;
    /* Play from an order position: GoatTracker's own PLAY_POS starts every channel at its espos
     * (gplay.c). PLAY_BEGINNING ignores the position, so a seek always restarted the song. */
    if (fromPos > 0) {
        for (int c = 0; c < MAX_PLAY_CH; c++) gtObject.editorUndoInfo.editorInfo[c].espos = fromPos;
        gtObject.songinit = PLAY_POS;
    } else {
        gtObject.songinit = PLAY_BEGINNING;
    }
}

/* --- Per-channel mute mask (bit c = channel c muted, c = chip*3 + voice) ---
 * Drives GoatTracker's own chn[].mute (gplay.c writes wave 0x08 for a muted
 * channel). clearsong() zeroes chn[].mute on load/new, so the mask is kept here
 * and re-applied by gt_load_sng / gt_new_song. */
static int gt_mute_mask = 0;

static void gt_apply_mute_mask(void) {
    for (int c = 0; c < MAX_PLAY_CH; c++) gtObject.chn[c].mute = (gt_mute_mask >> c) & 1;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_mute_mask(int mask) {
    gt_mute_mask = mask & 0xfff;
    gt_apply_mute_mask();
}

EMSCRIPTEN_KEEPALIVE
void gt_stop(void) {
    stopsong(&gtObject);
}

/* Per-voice output of the last gt_render_audio call, for the scopes and the
 * channel meters: voice = chip*3 + voice-in-chip, Int16, DC removed. */
#define GT_TAP_CAP 32768
static short gt_voice_tap[12][GT_TAP_CAP];

EMSCRIPTEN_KEEPALIVE
short* gt_get_voice_tap(int voice) {
    if (voice < 0 || voice >= 12) return 0;
    return gt_voice_tap[voice];
}

/* Samples the last render wrote into each voice's tap. */
EMSCRIPTEN_KEEPALIVE
int gt_get_voice_tap_count(int voice) {
    if (voice < 0 || voice >= 12) return 0;
    return sid_voice_tap_count(voice / 3);
}

/* Sound engine for the song's chips: 0 = reSID, 1 = SID3 core, 2 = DevilSID core. */
EMSCRIPTEN_KEEPALIVE
void gt_set_engine(int engine) {
    sid_engine = (engine == 1 || engine == 2) ? engine : 0;
    for (int s = 0; s < 4; s++) applyLiveFilter(s);   /* the knobs mean different things per engine */
}

EMSCRIPTEN_KEEPALIVE
int gt_get_engine(void) {
    return sid_engine;
}

/* DevilSID 303 hardware (engine 2): song patch of extension writes and per-instrument note flags, saved in .sng
 * block 0x9e. */
EMSCRIPTEN_KEEPALIVE void gt_devilsid_patch_clear(void) { sid3host_patch_clear(); }
EMSCRIPTEN_KEEPALIVE int gt_devilsid_patch_set(int addr, int value) { return sid3host_patch_set(addr, value); }
EMSCRIPTEN_KEEPALIVE int gt_devilsid_patch_count(void) { return sid3host_patch_count(); }
EMSCRIPTEN_KEEPALIVE void gt_devilsid_set_instr_flags(int instr, int flags) { sid3host_set_instr_flags(instr, flags); }
EMSCRIPTEN_KEEPALIVE int gt_devilsid_get_instr_flags(int instr) { return sid3host_get_instr_flags(instr); }
/* Engine 2 extension pages on (1, default) or off (0 = SID3-identical output): lets a test hear DevilSID as SID3. */
EMSCRIPTEN_KEEPALIVE void gt_devilsid_set_extensions(int on) { sid3host_set_extensions(on); }

/* Per-voice filtered stems for channel isolation: off until the worklet
 * isolates a voice. Voice v's stem goes to the side its chip is mixed to in
 * gt_render_audio, so the stems sum to the mix (minus mixer DC / digi). */
static short gt_voice_stem[12][GT_TAP_CAP];
static float gt_stem_out[12][2][GT_TAP_CAP];
static int gt_stems_enabled = 0;

EMSCRIPTEN_KEEPALIVE
void gt_enable_stems(int on) { gt_stems_enabled = on ? 1 : 0; }

/* Stereo float stem of voice v from the last render: [0] left, [1] right. */
EMSCRIPTEN_KEEPALIVE
float* gt_get_stem(int voice, int side) {
    if (voice < 0 || voice >= 12 || side < 0 || side > 1) return 0;
    return gt_stem_out[voice][side];
}

EMSCRIPTEN_KEEPALIVE
void gt_render_audio(float* outL, float* outR, int frames) {
    /* Render audio via reSID into temp buffers then convert to float */
    static Sint16 sid0buf[65536];
    static Sint16 sid1buf[65536];
    static Sint16 sid2buf[65536];
    static Sint16 sid3buf[65536];
    int samplesToRender = frames;
    if (samplesToRender > 32768) samplesToRender = 32768;

    /* Tick the playroutine (sequencer) at the correct rate.
     * Desktop GT calls playroutine() from a timer at `framerate` Hz (50 PAL / 60 NTSC).
     * In WASM we must interleave it with audio rendering.
     * samplesPerTick = samplerate / framerate (e.g. 44100/50 = 882). */
    int samplesPerTick = gt_sample_rate / (framerate > 0 ? framerate : 50);
    if (samplesPerTick < 1) samplesPerTick = 1;

    gt_playroutine_accumulator += samplesToRender;
    while (gt_playroutine_accumulator >= samplesPerTick) {
        gt_playroutine_accumulator -= samplesPerTick;
        playroutine(&gtObject);
    }

    /* Per-voice scope taps: the chips write each voice's output beside the mix */
    sid_set_voice_taps(&gt_voice_tap[0][0], GT_TAP_CAP);
    sid_set_voice_stems(gt_stems_enabled ? &gt_voice_stem[0][0] : 0, GT_TAP_CAP);

    /* Run play routine + fill SID buffer */
    sid_fillbuffer(sid0buf, sid1buf, sid2buf, sid3buf, samplesToRender, samplesToRender, editorInfo.adparam);

    /* ASID: send register writes to JavaScript callback */
    if (asid_enabled) {
        for (int r = 0; r < NUMSIDREGS; r++) {
            js_asid_write(0, r, sidreg[r]);
        }
        if (gt_sid_count >= 2) {
            for (int r = 0; r < NUMSIDREGS; r++) {
                js_asid_write(1, r, sidreg2[r]);
            }
        }
    }

    /* Convert Sint16 buffers to float L/R. Only the song's own chips are
     * mixed: SID0 (+SID2) left, SID1 (+SID3) right. A one-chip song is mono
     * on both sides - mixing the idle second chip put the music on the left
     * only and the idle chip's DC offset on the right. */
    /* The SID 303 self-oscillation tone on a chip outside the song (gtSelfOscFrame) goes to both sides. */
    Sint16 *bufs[4] = {sid0buf, sid1buf, sid2buf, sid3buf};
    const Sint16 *spare = gtSelfOscSpareChip >= gt_sid_count && gtSelfOscSpareChip < 4 ? bufs[gtSelfOscSpareChip] : 0;
    for (int i = 0; i < samplesToRender; i++) {
        int l = sid0buf[i] + (gt_sid_count >= 3 ? sid2buf[i] : 0) + (spare ? spare[i] : 0);
        int r = (gt_sid_count >= 2 ? sid1buf[i] : sid0buf[i]) + (gt_sid_count >= 4 ? sid3buf[i] : 0) + (spare ? spare[i] : 0);
        outL[i] = l / 32768.0f;
        outR[i] = r / 32768.0f;
    }

    /* Same chip-to-side mixing as above, per voice. */
    if (gt_stems_enabled) {
        for (int v = 0; v < gt_sid_count * 3 && v < 12; v++) {
            int chip = v / 3;
            float onL = (chip == 0 || chip == 2) ? 1.0f : 0.0f;
            float onR = (chip == 1 || chip == 3 || (chip == 0 && gt_sid_count < 2)) ? 1.0f : 0.0f;
            for (int i = 0; i < samplesToRender; i++) {
                float x = gt_voice_stem[v][i] / 32768.0f;
                gt_stem_out[v][0][i] = x * onL;
                gt_stem_out[v][1][i] = x * onR;
            }
        }
    }
}

EMSCRIPTEN_KEEPALIVE
int gt_get_current_row(void) {
    int ptr = gtObject.chn[0].pattptr;
    if (ptr == 0x7fffffff) return 0; // ENDPATT sentinel
    return ptr / 4; // pattptr is a byte offset; 4 bytes per row
}

EMSCRIPTEN_KEEPALIVE
int gt_get_current_pos(void) {
    return gtObject.chn[0].songptr;
}

EMSCRIPTEN_KEEPALIVE
int gt_is_playing(void) {
    return gtObject.songinit || (gtObject.chn[0].gate != 0);
}

/* Table execution position tracking — returns current position in each table
 * for live scrolling in the instrument editor during playback.
 * channel: 0-11 (voice index). Returns 0 if inactive. */
EMSCRIPTEN_KEEPALIVE
int gt_get_wave_table_pos(int channel) {
    if (channel < 0 || channel >= MAX_PLAY_CH) return 0;
    return gtObject.chn[channel].ptr[WTBL];
}

EMSCRIPTEN_KEEPALIVE
int gt_get_pulse_table_pos(int channel) {
    if (channel < 0 || channel >= MAX_PLAY_CH) return 0;
    return gtObject.chn[channel].ptr[PTBL];
}

/* Filter table position is per-SID chip (0-3), not per-channel */
EMSCRIPTEN_KEEPALIVE
int gt_get_filter_table_pos(int sidIndex) {
    if (sidIndex < 0 || sidIndex >= 4) return 0;
    return gtObject.filterInfo[sidIndex].filterptr;
}

/* Flat SID 303 knob commands (command B) per SID chip, for the knob panel to follow during playback:
 * 4 blocks of 10 ints, [0] = instrument whose live envelope runs on that chip (-1 none), [1..9] = gtKnobCmd
 * (-1 = the set's own knob). Returns a pointer to a static buffer refreshed on each call. */
EMSCRIPTEN_KEEPALIVE
int* gt_get_knob_commands(void) {
    static int buf[4 * (1 + GT_KNOB_COUNT)];
    for (int s = 0; s < 4; s++) {
        buf[s * (1 + GT_KNOB_COUNT)] = gtEnvInstr[s];
        for (int k = 0; k < GT_KNOB_COUNT; k++) buf[s * (1 + GT_KNOB_COUNT) + 1 + k] = gtKnobCmd[s][k];
    }
    return buf;
}

/* Pack all 4 table positions for the current instrument's voice into one call.
 * Returns: wave | (pulse << 8) | (filter << 16). Speed has no position. */
EMSCRIPTEN_KEEPALIVE
int gt_get_table_positions(int channel) {
    if (channel < 0 || channel >= MAX_PLAY_CH) return 0;
    int wave = gtObject.chn[channel].ptr[WTBL];
    int pulse = gtObject.chn[channel].ptr[PTBL];
    int sidIdx = channel / 3;
    int filter = (sidIdx < 4) ? gtObject.filterInfo[sidIdx].filterptr : 0;
    return wave | (pulse << 8) | (filter << 16);
}

/* Debug: return packed state info for diagnosing silent playback */
EMSCRIPTEN_KEEPALIVE
int gt_debug_songinit(void) { return gtObject.songinit; }

EMSCRIPTEN_KEEPALIVE
int gt_debug_maxchannels(void) { return editorInfo.maxSIDChannels; }

EMSCRIPTEN_KEEPALIVE
int gt_debug_framerate(void) { return (int)framerate; }

EMSCRIPTEN_KEEPALIVE
int gt_debug_adparam(void) { return (int)editorInfo.adparam; }

EMSCRIPTEN_KEEPALIVE
int gt_debug_multiplier(void) { return (int)editorInfo.multiplier; }

EMSCRIPTEN_KEEPALIVE
int gt_debug_tempo_ch0(void) { return (int)gtObject.chn[0].tempo; }

EMSCRIPTEN_KEEPALIVE
int gt_debug_sidreg_sum(void) {
    int sum = 0;
    for (int i = 0; i < NUMSIDREGS; i++) sum += sidreg[i];
    return sum;
}

/* --- Direct memory access (zero-copy reads) --- */

EMSCRIPTEN_KEEPALIVE
unsigned char* gt_get_pattern_ptr(int patNum) {
    if (patNum < 0 || patNum >= MAX_PATT) return NULL;
    return (unsigned char*)&pattern[patNum][0];
}

EMSCRIPTEN_KEEPALIVE
unsigned char* gt_get_instrument_ptr(int instNum) {
    if (instNum < 0 || instNum >= MAX_INSTR) return NULL;
    return (unsigned char*)&instr[instNum];
}

EMSCRIPTEN_KEEPALIVE
unsigned char* gt_get_ltable_ptr(int tableType) {
    if (tableType < 0 || tableType >= MAX_TABLES) return NULL;
    return &ltable[tableType][0];
}

EMSCRIPTEN_KEEPALIVE
unsigned char* gt_get_rtable_ptr(int tableType) {
    if (tableType < 0 || tableType >= MAX_TABLES) return NULL;
    return &rtable[tableType][0];
}

EMSCRIPTEN_KEEPALIVE
unsigned char* gt_get_order_ptr(int song, int ch) {
    if (song < 0 || song >= MAX_SONGS || ch < 0 || ch >= MAX_CHN) return NULL;
    return &songorder[song][ch][0];
}

EMSCRIPTEN_KEEPALIVE
unsigned char* gt_get_sid_registers(int chip) {
    switch (chip) {
        case 0: return sidreg;
        case 1: return sidreg2;
        case 2: return sidreg3;
        case 3: return sidreg4;
        default: return NULL;
    }
}

/* --- Editing --- */

EMSCRIPTEN_KEEPALIVE
void gt_set_pattern_cell(int pat, int row, int note, int instr_val,
                          int cmd, int data) {
    if (pat < 0 || pat >= MAX_PATT || row < 0 || row >= MAX_PATTROWS) return;
    undoAreaSetCheckForChange(UNDO_AREA_PATTERN, pat, 1);
    pattern[pat][row * 4 + 0] = note;
    pattern[pat][row * 4 + 1] = instr_val;
    pattern[pat][row * 4 + 2] = cmd;
    pattern[pat][row * 4 + 3] = data;
}

EMSCRIPTEN_KEEPALIVE
int gt_get_pattern_length(int patNum) {
    if (patNum < 0 || patNum >= MAX_PATT) return 0;
    return pattlen[patNum];
}

EMSCRIPTEN_KEEPALIVE
void gt_set_pattern_length(int patNum, int len) {
    if (patNum < 0 || patNum >= MAX_PATT) return;
    if (len < 1) len = 1;
    if (len > MAX_PATTROWS) len = MAX_PATTROWS;
    undoAreaSetCheckForChange(UNDO_AREA_PATTERN_LEN, patNum, 1);
    pattlen[patNum] = len;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_instrument_ad(int inst, int attack, int decay) {
    if (inst < 0 || inst >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst, 1);
    instr[inst].ad = ((attack & 0xF) << 4) | (decay & 0xF);
}

EMSCRIPTEN_KEEPALIVE
void gt_set_instrument_sr(int inst, int sustain, int release) {
    if (inst < 0 || inst >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst, 1);
    instr[inst].sr = ((sustain & 0xF) << 4) | (release & 0xF);
}

EMSCRIPTEN_KEEPALIVE
void gt_set_instrument_table_ptr(int inst, int table, int ptr) {
    if (inst < 0 || inst >= MAX_INSTR || table < 0 || table >= MAX_TABLES) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst, 1);
    instr[inst].ptr[table] = ptr;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_instrument_vibdelay(int inst, int val) {
    if (inst < 0 || inst >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst, 1);
    instr[inst].vibdelay = val;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_instrument_gatetimer(int inst, int val) {
    if (inst < 0 || inst >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst, 1);
    instr[inst].gatetimer = val;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_instrument_firstwave(int inst, int val) {
    if (inst < 0 || inst >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst, 1);
    instr[inst].firstwave = val;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_instrument_name(int inst, const char* name) {
    if (inst < 0 || inst >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst, 1);
    strncpy(instr[inst].name, name, MAX_INSTRNAMELEN);
    instr[inst].name[MAX_INSTRNAMELEN - 1] = 0;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_table_entry(int type, int row, int left, int right) {
    if (type < 0 || type >= MAX_TABLES || row < 0 || row >= MAX_TABLELEN) return;
    undoAreaSetCheckForChange(UNDO_AREA_TABLES + type, 0, 1);
    ltable[type][row] = left;
    rtable[type][row] = right;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_order_entry(int song, int ch, int pos, int val) {
    if (song < 0 || song >= MAX_SONGS || ch < 0 || ch >= MAX_CHN
        || pos < 0 || pos >= MAX_SONGLEN) return;
    undoAreaSetCheckForChange(UNDO_AREA_ORDERLIST, ch, 1);
    songorder[song][ch][pos] = val;
}

/* --- Order List Structure Operations --- */

EMSCRIPTEN_KEEPALIVE
void gt_insert_order(int song, int ch, int pos, unsigned char val) {
    if (song < 0 || song >= MAX_SONGS || ch < 0 || ch >= MAX_CHN || pos < 0) return;
    undoAreaSetCheckForChange(UNDO_AREA_ORDERLIST, ch, 1);
    // Set editor state so insertorder() uses the right context
    int prevSong = editorInfo.esnum, prevChn = editorInfo.eschn, prevPos = editorInfo.eseditpos;
    editorInfo.esnum = song;
    editorInfo.eschn = ch;
    editorInfo.eseditpos = pos;
    insertorder(val, &gtObject);
    editorInfo.esnum = prevSong;
    editorInfo.eschn = prevChn;
    editorInfo.eseditpos = prevPos;
}

EMSCRIPTEN_KEEPALIVE
void gt_delete_order(int song, int ch, int pos) {
    if (song < 0 || song >= MAX_SONGS || ch < 0 || ch >= MAX_CHN || pos < 0) return;
    undoAreaSetCheckForChange(UNDO_AREA_ORDERLIST, ch, 1);
    int prevSong = editorInfo.esnum, prevChn = editorInfo.eschn, prevPos = editorInfo.eseditpos;
    editorInfo.esnum = song;
    editorInfo.eschn = ch;
    editorInfo.eseditpos = pos;
    deleteorder(&gtObject);
    editorInfo.esnum = prevSong;
    editorInfo.eschn = prevChn;
    editorInfo.eseditpos = prevPos;
}

EMSCRIPTEN_KEEPALIVE
int gt_get_order_length(int song, int ch) {
    if (song < 0 || song >= MAX_SONGS || ch < 0 || ch >= MAX_CHN) return 0;
    return songlen[song][ch];
}

/* --- Table Structure Operations --- */

EMSCRIPTEN_KEEPALIVE
void gt_insert_table_row(int type, int pos) {
    if (type < 0 || type >= MAX_TABLES || pos < 0 || pos >= MAX_TABLELEN) return;
    undoAreaSetCheckForChange(UNDO_AREA_TABLES + type, 0, 1);
    inserttable(type, pos, 0);
}

EMSCRIPTEN_KEEPALIVE
void gt_delete_table_row(int type, int pos) {
    if (type < 0 || type >= MAX_TABLES || pos < 0 || pos >= MAX_TABLELEN) return;
    undoAreaSetCheckForChange(UNDO_AREA_TABLES + type, 0, 1);
    deletetable(type, pos);
}

/* --- Pattern Structure Operations --- */

EMSCRIPTEN_KEEPALIVE
void gt_expand_pattern(int pat) {
    if (pat < 0 || pat >= MAX_PATT) return;
    int oldLen = pattlen[pat];
    if (oldLen * 2 > MAX_PATTROWS) return;
    undoAreaSetCheckForChange(UNDO_AREA_PATTERN, pat, 1);
    undoAreaSetCheckForChange(UNDO_AREA_PATTERN_LEN, pat, 1);
    // Double pattern: duplicate each row
    for (int r = oldLen - 1; r >= 0; r--) {
        int dst = r * 2;
        for (int c = 0; c < 4; c++) {
            pattern[pat][dst * 4 + c] = pattern[pat][r * 4 + c];
            pattern[pat][(dst + 1) * 4 + c] = 0; // Empty row between
        }
    }
    pattlen[pat] = oldLen * 2;
}

EMSCRIPTEN_KEEPALIVE
void gt_shrink_pattern(int pat) {
    if (pat < 0 || pat >= MAX_PATT) return;
    int oldLen = pattlen[pat];
    if (oldLen < 2) return;
    undoAreaSetCheckForChange(UNDO_AREA_PATTERN, pat, 1);
    undoAreaSetCheckForChange(UNDO_AREA_PATTERN_LEN, pat, 1);
    // Halve pattern: keep every other row
    int newLen = oldLen / 2;
    for (int r = 0; r < newLen; r++) {
        for (int c = 0; c < 4; c++) {
            pattern[pat][r * 4 + c] = pattern[pat][r * 2 * 4 + c];
        }
    }
    // Clear remainder
    for (int r = newLen; r < oldLen; r++) {
        for (int c = 0; c < 4; c++) pattern[pat][r * 4 + c] = 0;
    }
    pattlen[pat] = newLen;
}

/* --- Instrument Operations --- */

EMSCRIPTEN_KEEPALIVE
void gt_copy_instrument(int src, int dst) {
    if (src < 0 || src >= MAX_INSTR || dst < 0 || dst >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, dst, 1);
    memcpy(&instr[dst], &instr[src], sizeof(INSTR));
}

EMSCRIPTEN_KEEPALIVE
void gt_swap_instruments(int a, int b) {
    if (a < 0 || a >= MAX_INSTR || b < 0 || b >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, a, 1);
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, b, 1);
    INSTR tmp;
    memcpy(&tmp, &instr[a], sizeof(INSTR));
    memcpy(&instr[a], &instr[b], sizeof(INSTR));
    memcpy(&instr[b], &tmp, sizeof(INSTR));
}

EMSCRIPTEN_KEEPALIVE
void gt_clear_instrument(int inst_idx) {
    if (inst_idx < 0 || inst_idx >= MAX_INSTR) return;
    undoAreaSetCheckForChange(UNDO_AREA_INSTRUMENTS, inst_idx, 1);
    clearinstr(inst_idx);
}

/* --- Configuration --- */

EMSCRIPTEN_KEEPALIVE
void gt_set_sid_model(int chip, int model) {
    (void)chip;
    /* Reinit reSID with new model; keep the clock */
    gt_sid_model = model; gtEnvSidModel = model ? 1 : 0;
    sid_init(gt_sample_rate, gt_sid_model, gt_sid_ntsc, interpolate, 0, 0);
    rebuildCutoffMaps();
}

EMSCRIPTEN_KEEPALIVE
void gt_set_clock(int ntsc) {
    /* Reinit reSID with new clock; keep the model */
    gt_sid_ntsc = ntsc;
    sid_init(gt_sample_rate, gt_sid_model, gt_sid_ntsc, interpolate, 0, 0);
}

EMSCRIPTEN_KEEPALIVE
void gt_set_sid_count(int count) {
    if (count < 1) count = 1;
    if (count > 2) count = 2;
    gt_sid_count = count;
}

EMSCRIPTEN_KEEPALIVE
int gt_get_sid_count(void) {
    return gt_sid_count;
}

EMSCRIPTEN_KEEPALIVE
int gt_get_channel_count(void) {
    return gt_sid_count * 3;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_tempo(int tempo) {
    if (tempo < 1) tempo = 1;
    if (tempo > 255) tempo = 255;
    /* Set tempo for all channels */
    for (int c = 0; c < MAX_CHN; c++) {
        gtObject.chn[c].tempo = tempo;
    }
}

EMSCRIPTEN_KEEPALIVE
void gt_set_multiplier(int mul) {
    if (mul < 0 || mul > 16) return;
    unsigned was = editorInfo.multiplier ? editorInfo.multiplier * 2 : 1, now = mul ? (unsigned)mul * 2 : 1; /* half-steps: 0 = 25 Hz */
    editorInfo.multiplier = (unsigned)mul;
    gt_update_framerate();
    /* A running song keeps its tempo in rows per second: ticks per row (tempo + 1) scale with the player rate.
     * Tempo 0/1 is funktempo, which reads the funk table. */
    for (int c = 0; c < MAX_CHN; c++) {
        unsigned char *t = &gtObject.chn[c].tempo;
        if (*t >= 2) { unsigned v = ((*t + 1u) * now + was / 2) / was; *t = (unsigned char)(v > 128 ? 127 : v < 3 ? 2 : v - 1); }
    }
    for (int i = 0; i < 2; i++) {
        unsigned v = ((gtObject.funktable[i] + 1u) * now + was / 2) / was;
        gtObject.funktable[i] = (unsigned char)(v > 128 ? 127 : v < 1 ? 0 : v - 1);
    }
}

/* --- Jam mode --- */

EMSCRIPTEN_KEEPALIVE
void gt_jam_note_on(int channel, int note, int instrNum) {
    if (channel < 0 || channel >= MAX_CHN) return;
    gtObject.chn[channel].newnote = note;
    gtObject.chn[channel].instr = instrNum;
}

EMSCRIPTEN_KEEPALIVE
void gt_jam_note_off(int channel) {
    if (channel < 0 || channel >= MAX_CHN) return;
    // GoatTracker's key-off (gate 0xfe): the ADSR release plays out. gate = 0 also masked
    // the waveform bits, cutting the note dead instead of letting it fade.
    // Same as releasenote() on the raw channel gt_jam_note_on wrote (releasenote remaps by song).
    CHN *c = &gtObject.chn[channel];
    c->jamHeld = 0;
    if (c->newnote) { c->releasePending = 1; return; }
    c->gate = 0xfe;
    c->requestKeyOff = 0xfe;
}

/* --- SID 303 live filter knobs ---
 * A SID 303 patch is 4 instruments (firstInstr..firstInstr+3) whose filter
 * table program is the 303 envelope. A knob move recompiles those programs,
 * which only reaches the next note. This applies the move to the sounding
 * note too, on the next playroutine frame:
 *   cutoffDelta  added to filterInfo[sid].filtercutoff (a delta, so a running
 *                envelope keeps its shape and just moves by the knob step);
 *   resonance    0..15 replaces the resonance nibble of filterctrl, -1 = keep.
 * With record set and the song playing, the result is also written into the
 * channel's current pattern row as GoatTracker command C (cutoff) or B (filter
 * control), so it saves in .sng and exports in .sid. A row whose command
 * column holds another command (slide, A, ...) is left alone, channels whose
 * voice is not routed through the filter are skipped, and note rows
 * are skipped: the note's own filter program resets cutoff/ctrl on its first
 * frame, so a command there would be dead.
 * Returns the recorded pattern number, or -1 when nothing was written. */
/* Write a filter command (C cutoff / B control) into channel c's current
 * pattern row while the song plays. Skips channels not routed through the
 * filter, note rows (the note's filter program resets on its first frame),
 * rows holding another command, and B00 (it would stop the filter program).
 * Returns the pattern written, or -1. */
static int recordFilterCommand(int c, int cmd, int data) {
    CHN *cptr = &gtObject.chn[c];
    if (gtObject.songinit != PLAY_PLAYING || cptr->lastpattptr == 0x7fffffff) return -1;
    if (!(gtObject.filterInfo[c / 3].filterctrl & (1 << (c % 3)))) return -1;
    int pat = cptr->lastpattnum;
    int row = cptr->lastpattptr / 4;
    if (pat < 0 || pat >= MAX_PATT || row < 0 || row >= MAX_PATTROWS) return -1;
    unsigned char *cell = &pattern[pat][row * 4];
    if (cell[0] >= FIRSTNOTE && cell[0] <= LASTNOTE) return -1;
    if (cmd == CMD_SETFILTERCTRL && data == 0) return -1;
    if (cell[2] != 0 && cell[2] != cmd) return -1;
    undoAreaSetCheckForChange(UNDO_AREA_PATTERN, pat, 1);
    cell[2] = (unsigned char)cmd;
    cell[3] = (unsigned char)data;
    return pat;
}

EMSCRIPTEN_KEEPALIVE
int gt_live_filter(int firstInstr, int cutoffDelta, int resonance, int record) {
    int recordedPattern = -1;
    int sidDone = 0;
    for (int c = 0; c < MAX_PLAY_CH; c++) {
        CHN *cptr = &gtObject.chn[c];
        if (cptr->instr < firstInstr || cptr->instr > firstInstr + 3) continue;
        int sid = c / 3;
        FILTERINFO *f = &gtObject.filterInfo[sid];
        if (!(sidDone & (1 << sid))) {
            sidDone |= 1 << sid;
            int cut = f->filtercutoff + cutoffDelta;
            f->filtercutoff = (unsigned char)(cut < 0 ? 0 : cut > 255 ? 255 : cut);
            if (resonance >= 0)
                f->filterctrl = (unsigned char)(((resonance & 15) << 4) | (f->filterctrl & 0x0f));
        }
        if (!record || gtEnvInstr[sid] >= 0) continue;   /* flat SID 303 set: no absolute filter commands, they would fight the knob */
        if (resonance >= 0) { int p = recordFilterCommand(c, CMD_SETFILTERCTRL, f->filterctrl); if (p >= 0) recordedPattern = p; }
        else { int p = recordFilterCommand(c, CMD_SETFILTERCUTOFF, f->filtercutoff); if (p >= 0) recordedPattern = p; }
    }
    return recordedPattern;
}

/* SID 303 voice knobs: a persistent shift over the song's own filter on one
 * SID chip (gplay.c applies it at the $D416/$D417/$D418 write), so every SID
 * 303 set playing there keeps its baked sweep and shifts with the knob.
 * cutoffKnob is an octave shift in centi-octaves (-300..300): like a real 303
 * the knob and the envelope sum in octaves, so the sweep keeps its size in
 * octaves wherever the knob is. Applied through a 256-entry register map per
 * chip built from reSID's own FC -> Hz curve for the active model; below
 * center a frame is never pushed under the 303's floor (~314 Hz) unless the
 * song itself wrote it lower, so the knob bottom stays audible.
 * resonanceKnob: -15..15 = resonance nibble offset; 16 = nibble forced to 15
 * plus low pass + band pass ("squelch"), 17 = nibble 15 + band pass only
 * ("scream"). The filter mode is live only, never recorded.
 * Record (song playing): a turn that lands in a row goes into the song, not
 * into the shift. The song's own value moves by the turn (cutoff through the
 * same curve), is written to the filtered channel's current row as command
 * C / B, and the recorded change is kept as a shift so the applied shift
 * (knob - shift) does not move. The row then plays back exactly as heard
 * while recording, never shifted twice. A turn no row can take stays live.
 * Under SID3 every voice has its own filter (sid3host), so voice 0..2 addresses one voice of the chip; the
 * song's filter table stays per chip, so a recorded turn lands there and is heard on every routed voice
 * (plan D3). Under SID, or voice -1, the call sets all three voices of the chip.
 * Returns the recorded pattern, or -1. */
/* Knob state per channel (sid*3+voice). Under SID the three voices of a chip always hold the same values. */
static int gtKnobCut[12], gtKnobRes[12], gtShiftCut[12], gtShiftRes[12];
/* Resonance knob as sent: SID 16 = squelch, 17 = scream; SID3 16 + 0..510 = resonance 64..255, then drive. */
static int gtKnobZone[12];
static float gtCutHz[256];       /* register (FC hi byte) -> Hz for the active model */
static int gtCutFloor;           /* lowest register at or above the 303 floor */
#define SID303_FLOOR_HZ 314.0f
/* Scream (band pass only) top: a band pass far above a bass note passes almost nothing of it (-15 dB at 3 kHz
 * for C-2), so in scream mode the cutoff range above the floor is squeezed into floor..this, octave for octave. */
#define SID303_SCREAM_CEIL_HZ 800.0f

static void buildCutoffCurve(void) {
    const int (*pts)[2] = 0;
    int n = sid_fc_points(&pts);
    for (int r = 0; r < 256; r++) {
        int fc = r << 3;
        float hz = n ? (float)pts[n - 1][1] : (float)(r * 49);
        for (int k = 1; k < n; k++) {
            if (fc <= pts[k][0]) {
                int x0 = pts[k - 1][0], x1 = pts[k][0];
                float y0 = (float)pts[k - 1][1], y1 = (float)pts[k][1];
                hz = x1 > x0 ? y0 + (y1 - y0) * (float)(fc - x0) / (float)(x1 - x0) : y1;
                break;
            }
        }
        gtCutHz[r] = hz;
    }
    if (gtCutHz[0] <= 0) gtCutHz[0] = gtCutHz[1] > 0 ? gtCutHz[1] * 0.5f : 1.0f; /* 8580 reg 0 = 0 Hz */
    gtCutFloor = 255;
    for (int r = 0; r < 256; r++) if (gtCutHz[r] >= SID303_FLOOR_HZ) { gtCutFloor = r; break; }
    sid3host_set_cutoff_curve(gtCutHz); /* SID3 cutoff follows the same chip-model curve */
}

/* Register for song register r shifted by centiOct: smallest register at or
 * above the target Hz (handles the 6581 drop at 0x7f/0x80), clamped to 255. */
static int shiftCutoffRegister(int r, int centiOct) {
    if (!centiOct) return r;
    float target = gtCutHz[r] * powf(2.0f, (float)centiOct / 100.0f);
    for (int t = 0; t < 256; t++) if (gtCutHz[t] >= target) return t;
    return 255;
}

static void buildCutoffMap(int sid) {
    int oct = gtKnobCut[sid * 3] - gtShiftCut[sid * 3];
    for (int r = 0; r < 256; r++) {
        if (sid_engine) { gtLiveCutoffMap[sid][r] = (unsigned char)r; continue; }   /* SID3 shifts in Hz (sid3host) */
        int m = shiftCutoffRegister(r, oct);
        if (oct < 0) { int fl = r < gtCutFloor ? r : gtCutFloor; if (m < fl) m = fl; }
        if (gtLiveFilterType[sid] == 0x20 && gtCutHz[m] > SID303_FLOOR_HZ) {
            float span = logf(gtCutHz[255] / SID303_FLOOR_HZ), t = logf(gtCutHz[m] / SID303_FLOOR_HZ) / (span > 0 ? span : 1);
            float target = SID303_FLOOR_HZ * powf(SID303_SCREAM_CEIL_HZ / SID303_FLOOR_HZ, t);
            int c = m;
            for (int k = 0; k <= m; k++) if (gtCutHz[k] >= target) { c = k; break; }
            m = c;
        }
        gtLiveCutoffMap[sid][r] = (unsigned char)m;
    }
}

static void rebuildCutoffMaps(void) {
    buildCutoffCurve();
    for (int s = 0; s < 4; s++) buildCutoffMap(s);
}

static void resetLiveFilterOffsets(void) {
    memset(gtKnobCut, 0, sizeof gtKnobCut); memset(gtKnobRes, 0, sizeof gtKnobRes);
    memset(gtShiftCut, 0, sizeof gtShiftCut); memset(gtShiftRes, 0, sizeof gtShiftRes);
    memset(gtLiveResonanceOffset, 0, sizeof gtLiveResonanceOffset);
    memset(gtLiveFilterType, 0, sizeof gtLiveFilterType);
    memset(gtKnobZone, 0, sizeof gtKnobZone);
    for (int i = 0; i < MAX_PLAY_CH; i++) gtVoiceBendMul[i] = 65536;
    for (int i = 0; i < 4; i++) { gtLiveTuneMul[i] = 65536; gtEnvInstr[i] = -1; gtEnvFrame[i] = 0; gtEnvChain[i] = gtEnvChainPrev[i] = 0; }
    rebuildCutoffMaps();
    for (int i = 0; i < 6; i++) sid3host_set_live_filter(i, 0, 0, -1, 0);
}

/* Push the knob state to the active engine. SID: cutoff through the register map, the top of the resonance
 * knob switches the filter type (squelch LP+BP, scream BP). SID3: continuous Hz shift, resonance 0..255 and
 * drive go to the SID3 filter; the register map stays identity and the song's filter type is kept. */
static void applyLiveFilter(int sid) {
    int c = sid * 3;
    if (sid_engine) {
        gtLiveFilterType[sid] = 0;
        gtLiveResonanceOffset[sid] = 0;   /* resonance offset is per voice in sid3host */
        for (int ch = c; ch < c + 3 && sid < 2; ch++) {
            int zone = gtKnobZone[ch] > 15 ? gtKnobZone[ch] - 16 : -1;
            int res = zone < 0 ? -1 : zone >= 255 ? 255 : 64 + zone * 191 / 255;
            sid3host_set_live_filter(ch, gtKnobCut[ch] - gtShiftCut[ch], gtKnobRes[ch] - gtShiftRes[ch], res, zone > 255 ? zone - 255 : 0);
        }
    } else {
        int zone = gtKnobZone[c] > 15 ? gtKnobZone[c] - 16 : -1;
        gtLiveFilterType[sid] = zone == 0 ? 0x30 : zone == 1 ? 0x20 : 0;
        gtLiveResonanceOffset[sid] = gtKnobRes[c] - gtShiftRes[c];
    }
    buildCutoffMap(sid);   /* after the mode: scream squeezes the cutoff range */
}

EMSCRIPTEN_KEEPALIVE
int gt_set_live_filter_offset(int sid, int cutoffKnob, int resonanceKnob, int record, int voice) {
    if (sid < 0 || sid > 3) return -1;
    if (!sid_engine || voice < 0 || voice > 2) voice = -1;   /* SID: one filter per chip */
    int ch0 = sid * 3 + (voice < 0 ? 0 : voice), ch1 = voice < 0 ? sid * 3 + 2 : ch0;
    int zone = resonanceKnob;
    if (resonanceKnob > 15) resonanceKnob = 15;
    int cutDelta = cutoffKnob - gtKnobCut[ch0];
    int resDelta = resonanceKnob - gtKnobRes[ch0];
    int oldCut[3], oldRes[3];
    for (int ch = ch0; ch <= ch1; ch++) {
        oldCut[ch - ch0] = gtKnobCut[ch]; oldRes[ch - ch0] = gtKnobRes[ch];
        gtKnobZone[ch] = zone; gtKnobCut[ch] = cutoffKnob; gtKnobRes[ch] = resonanceKnob;
    }
    int recordedPattern = -1;
    /* A flat SID 303 set plays its base from the one-row filter program at every note: an absolute C/B command
     * would fight the knob, so knob moves on a flat set are not written as filter commands. */
    if (record && gtObject.songinit == PLAY_PLAYING && (cutDelta || resDelta) && gtEnvInstr[sid] < 0) {
        FILTERINFO *f = &gtObject.filterInfo[sid];
        int res = (f->filterctrl >> 4) + resDelta;
        unsigned char newCut = (unsigned char)shiftCutoffRegister(f->filtercutoff, cutDelta);
        unsigned char newCtrl = (unsigned char)(((res < 0 ? 0 : res > 15 ? 15 : res) << 4) | (f->filterctrl & 0x0f));
        for (int c = sid * 3; c < sid * 3 + 3 && c < MAX_PLAY_CH; c++) {
            int p = cutDelta ? recordFilterCommand(c, CMD_SETFILTERCUTOFF, newCut)
                             : recordFilterCommand(c, CMD_SETFILTERCTRL, newCtrl);
            if (p >= 0) recordedPattern = p;
        }
        if (recordedPattern >= 0) {
            if (cutDelta) f->filtercutoff = newCut; else f->filterctrl = newCtrl;
            /* keep knob - shift where it was for the turned voices, so the recorded row plays back as heard */
            for (int ch = ch0; ch <= ch1; ch++) {
                if (cutDelta) gtShiftCut[ch] += cutoffKnob - oldCut[ch - ch0];
                else gtShiftRes[ch] += resonanceKnob - oldRes[ch - ch0];
            }
        }
    }
    applyLiveFilter(sid);
    return recordedPattern;
}

/* SID 303 Tone knob: offset every voice on SID chip `sid` by `cents` (-100..100) at the frequency register write. */
EMSCRIPTEN_KEEPALIVE
void gt_set_live_tune(int sid, int cents) {
    if (sid < 0 || sid > 3) return;
    if (cents < -100) cents = -100; else if (cents > 100) cents = 100;
    gtLiveTuneMul[sid] = (int)(65536.0 * pow(2.0, cents / 1200.0) + 0.5);
}

/* Tracker pitch effects on a jam voice (GTUltraSynth.setFrequency): voice `channel`'s frequency register at `mul`
 * times what the player computes, no retrigger, until set back to 1. */
EMSCRIPTEN_KEEPALIVE
void gt_set_voice_bend(int channel, float mul) {
    if (channel < 0 || channel >= MAX_PLAY_CH || !(mul > 0.0f)) return;
    double m = 65536.0 * mul + 0.5;
    gtVoiceBendMul[channel] = m > 2147483647.0 ? 2147483647 : (int)m;
}

EMSCRIPTEN_KEEPALIVE
void gt_play_test_note(int channel, int note, int instrNum) {
    // If song is in PLAY_STOP state, force transition to PLAY_STOPPED first
    // so the playroutine init block doesn't clear our test note
    if (gtObject.songinit == PLAY_STOP) {
        playroutine(&gtObject);  // Process the stop → PLAY_STOPPED
    }
    playtestnote(note, instrNum, channel, &gtObject);
}

/* Jam key pressed while the channel's jam key is still held: slide to it (TD-3 legato); otherwise a normal test note. */
EMSCRIPTEN_KEEPALIVE
void gt_play_test_note_slide(int channel, int note, int instrNum) {
    if (gtObject.songinit == PLAY_STOP) {
        playroutine(&gtObject);
    }
    playtestnoteslide(note, instrNum, channel, &gtObject);
}

EMSCRIPTEN_KEEPALIVE
void gt_release_note(int channel) {
    releasenote(channel, &gtObject);
}

/* --- Undo / Redo --- */

static GTUNDO_OBJECT *undoEditorBackup = NULL;

/* Simple redo stack: save snapshots of undo entries before they're consumed.
 * Each redo entry = { dest pointer, offset, size, saved data }.
 * Grouped by counter (negative = editor info). */
#define MAX_REDO_ENTRIES 4096
#define MAX_REDO_STEPS 20

struct RedoEntry {
    char *dest;
    int offset;
    int size;
    char *data;  /* malloc'd copy of current state before undo */
    int counter;
    GTUNDO_AREA *parentArea;
};

static struct RedoEntry redoStack[MAX_REDO_ENTRIES];
static int redoStepBounds[MAX_REDO_STEPS]; /* end index of each step in redoStack */
static int redoStepCount = 0;
static int redoEntryCount = 0;

static void redoClear(void) {
    for (int i = 0; i < redoEntryCount; i++) {
        free(redoStack[i].data);
        redoStack[i].data = NULL;
    }
    redoEntryCount = 0;
    redoStepCount = 0;
}

/* Capture current state of undo entries before undoPerform consumes them */
static void redoCaptureBeforeUndo(void) {
    if (currentUndoPosition == 0) return;
    if (redoStepCount >= MAX_REDO_STEPS) {
        /* Evict oldest redo step */
        int oldest = redoStepCount > 0 ? 0 : -1;
        if (oldest >= 0) {
            int end = redoStepBounds[0];
            for (int i = 0; i < end; i++) { free(redoStack[i].data); }
            memmove(redoStack, redoStack + end, (redoEntryCount - end) * sizeof(struct RedoEntry));
            redoEntryCount -= end;
            memmove(redoStepBounds, redoStepBounds + 1, (redoStepCount - 1) * sizeof(int));
            redoStepCount--;
            for (int i = 0; i < redoStepCount; i++) redoStepBounds[i] -= end;
        }
    }

    /* Walk the undo list the same way undoPerform does, but save current state */
    int pos = currentUndoPosition - 1;
    GTUNDO_OBJECT *gu = &undoList[pos];
    int counter;
    do {
        gu = &undoList[pos];
        counter = gu->counter;

        if (redoEntryCount < MAX_REDO_ENTRIES) {
            struct RedoEntry *re = &redoStack[redoEntryCount];
            re->dest = gu->dest;
            re->offset = gu->offset;
            re->size = gu->size;
            re->counter = gu->counter;
            re->parentArea = gu->parentArea;
            re->data = (char*)malloc(gu->size);
            if (re->data) {
                /* Save CURRENT state of the memory that undo will overwrite */
                memcpy(re->data, gu->dest + gu->offset, gu->size);
            }
            redoEntryCount++;
        }
        pos--;
    } while (counter > 0 && pos >= 0);

    redoStepBounds[redoStepCount++] = redoEntryCount;
}

EMSCRIPTEN_KEEPALIVE
void gt_undo(void) {
    redoCaptureBeforeUndo();
    undoPerform(&gtObject);
}

EMSCRIPTEN_KEEPALIVE
void gt_redo(void) {
    if (redoStepCount == 0) return;

    /* Replay the most recent redo step (in reverse order to match undo symmetry) */
    int stepEnd = redoStepBounds[redoStepCount - 1];
    int stepStart = redoStepCount >= 2 ? redoStepBounds[redoStepCount - 2] : 0;

    for (int i = stepEnd - 1; i >= stepStart; i--) {
        struct RedoEntry *re = &redoStack[i];
        if (re->data && re->dest) {
            /* Before redo-overwrite, push current state back onto the GT undo list
             * so that the next Ctrl+Z can undo this redo */
            char *destPtr = re->dest + re->offset;

            /* Restore the redo snapshot */
            memcpy(destPtr, re->data, re->size);

            /* Also update the undo area's baseline copy if applicable */
            if (re->parentArea && re->parentArea->undoObject) {
                char *areaPtr = re->parentArea->undoObject->dest + re->offset;
                memcpy(areaPtr, re->data, re->size);
            }
        }
        free(re->data);
        re->data = NULL;
    }

    redoEntryCount = stepStart;
    redoStepCount--;

    refreshVariables();
}

EMSCRIPTEN_KEEPALIVE
int gt_can_undo(void) {
    return currentUndoPosition > 0 ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
int gt_can_redo(void) {
    return redoStepCount > 0 ? 1 : 0;
}

/** Call after each edit to mark an area dirty and checkpoint undo state.
 *  areaType: 0=pattern, 1=instrument, 2=order, 3=table
 *  areaIndex: which pattern/instrument/channel/table */
EMSCRIPTEN_KEEPALIVE
void gt_mark_edited(int areaType, int areaIndex) {
    undoAreaSetCheckForChange(areaType, areaIndex, 1);
}

/** Finalize pending edits into one undo step (call after a batch of edits). */
EMSCRIPTEN_KEEPALIVE
void gt_checkpoint_undo(void) {
    if (!undoEditorBackup) {
        undoEditorBackup = undoCreateEditorInfo();
    }
    undoValidateUndoAreas(undoEditorBackup);
    undoFinalizeUndoPackage(undoEditorBackup);
    undoCreateEditorInfoBackup();
    /* New edit invalidates redo history (standard undo/redo behavior) */
    redoClear();
}

/* --- ASID hardware --- */

EMSCRIPTEN_KEEPALIVE
void gt_enable_asid(int enabled) {
    asid_enabled = enabled;
}

/* --- Song metadata --- */

EMSCRIPTEN_KEEPALIVE
const char* gt_get_song_name(void) {
    return songname;
}

EMSCRIPTEN_KEEPALIVE
const char* gt_get_author_name(void) {
    return authorname;
}

EMSCRIPTEN_KEEPALIVE
const char* gt_get_copyright(void) {
    return copyrightname;
}

EMSCRIPTEN_KEEPALIVE
void gt_set_song_name(const char* name) {
    strncpy(songname, name, MAX_STR);
}

EMSCRIPTEN_KEEPALIVE
void gt_set_author_name(const char* name) {
    strncpy(authorname, name, MAX_STR);
}

EMSCRIPTEN_KEEPALIVE
void gt_set_copyright(const char* name) {
    strncpy(copyrightname, name, MAX_STR);
}

EMSCRIPTEN_KEEPALIVE
int gt_get_num_songs(void) {
    return MAX_SONGS;
}

EMSCRIPTEN_KEEPALIVE
int gt_get_num_instruments(void) {
    return MAX_INSTR;
}

EMSCRIPTEN_KEEPALIVE
int gt_get_num_patterns(void) {
    return MAX_PATT;
}

#ifdef __cplusplus
}
#endif
