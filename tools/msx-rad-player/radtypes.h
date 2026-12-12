// The RADPlayer class declaration (vendored AdPlug rad2.cpp) as C: types, constants and the members as globals.
// Field order and widths are the vendored ones, except Name[2] (build.sh drops instrument names; they never reach the OPL)
// and the padding: CInstrument is 32 bytes and CChannel 64 so the Z80 indexes Instruments[]/Channels[] with shifts
// instead of a __mulint call per access.
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
#ifndef RAD_DETECT_REPEATS
#define RAD_DETECT_REPEATS 1
#endif

enum {
	kTracks = 100, kChannels = 9, kTrackLines = 64, kRiffTracks = 10, kInstruments = 127,
	cmPortamentoUp = 0x1, cmPortamentoDwn = 0x2, cmToneSlide = 0x3, cmToneVolSlide = 0x5, cmVolSlide = 0xA,
	cmSetVol = 0xC, cmJumpToLine = 0xD, cmSetSpeed = 0xF, cmIgnore = ('I' - 55), cmMultiplier = ('M' - 55),
	cmRiff = ('R' - 55), cmTranspose = ('T' - 55), cmFeedback = ('U' - 55), cmVolume = ('V' - 55),
};
typedef enum { SNone, SRiff, SIRiff } e_Source;
enum { fKeyOn = 1 << 0, fKeyOff = 1 << 1, fKeyedOn = 1 << 2 };

typedef struct {
	uint8_t Feedback[2]; uint8_t Panning[2]; uint8_t Algorithm; uint8_t Detune; uint8_t Volume; uint8_t RiffSpeed;
	uint8_t *Riff; uint8_t Operators[4][5]; char Name[2];
} CInstrument;
typedef struct {
	int8_t PortSlide; int8_t VolSlide; uint16_t ToneSlideFreq; uint8_t ToneSlideOct; uint8_t ToneSlideSpeed; int8_t ToneSlideDir;
} CEffects;
typedef struct {
	CEffects FX; uint8_t *Track; uint8_t *TrackStart; uint8_t Line; uint8_t Speed; uint8_t SpeedCnt;
	int8_t TransposeOctave; int8_t TransposeNote; uint8_t LastInstrument;
} CRiff;
typedef struct {
	uint8_t LastInstrument; CInstrument *Instrument; uint8_t Volume; uint8_t DetuneA; uint8_t DetuneB; uint8_t KeyFlags;
	uint16_t CurrFreq; int8_t CurrOctave; CEffects FX; CRiff Riff, IRiff; uint8_t Pad[13];
} CChannel;

static void(*OPL3)(void *, uint16_t, uint8_t);
static void *OPL3Arg;
static int Version;
static bool UseOPL3;
static const uint8_t *Description;
static CInstrument Instruments[kInstruments];
static int NumInstruments;
static CChannel Channels[kChannels];
static uint32_t PlayTime;
#if RAD_DETECT_REPEATS
static uint32_t OrderMap[4];
static bool Repeating;
#endif
static float Hertz;
static uint8_t *OrderList;
static uint8_t *Tracks[kTracks];
static int NumTracks;
static uint8_t *Riffs[kRiffTracks][kChannels];
static uint8_t *Track;
static bool Initialised;
static uint8_t Speed, OrderListSize, SpeedCnt, Order, Line;
static int8_t Entrances;
static uint8_t MasterVol;
// volatile: SDCC 4.6.0 keeps the -1 stored by PlayLine across the PlayNote call and drops the "LineJump >= 0"
// test, so Dxx line jumps never fire.
static volatile int8_t LineJump;
static uint8_t OPL3Regs[512];
static int8_t NoteNum, OctaveNum;
static uint8_t InstNum, EffectNum, Param;
static bool LastNote;

// The MSX build writes the Moonsound directly (oplSet in radplay.c, Z80 asm) instead of through the OPL3 callback pointer.
// Value first: SDCC passes it in A and the register in DE.
static void oplSet(uint8_t val, uint16_t reg);
#define SetOPL3(reg, val) oplSet((val), (reg))
static uint8_t GetOPL3(uint16_t reg) { return OPL3Regs[reg]; }

void Init(const void *tune, void(*opl3)(void *, uint16_t, uint8_t), void *arg);
void Stop(void);
bool Update(void);
#if RAD_DETECT_REPEATS
uint32_t ComputeTotalTime(void);
#endif
static bool UnpackNote(uint8_t **s_, uint8_t *li_);
static uint8_t *GetTrack(void);
static uint8_t *SkipToLine(uint8_t *trk, uint8_t linenum, bool chan_riff);
static void PlayLine(void);
static void PlayNote(int channum, int8_t notenum, int8_t octave, uint16_t instnum, uint8_t cmd, uint8_t param, e_Source src, int op);
static void LoadInstrumentOPL3(int channum);
static void PlayNoteOPL3(int channum, int8_t octave, int8_t note);
static void ResetFX(CEffects *fx);
static void TickRiff(int channum, CRiff *riff, bool chan_riff);
static void ContinueFX(int channum, CEffects *fx);
static void SetVolume(int channum, uint8_t vol);
static void GetSlideDir(int channum, CEffects *fx);
static void LoadInstMultiplierOPL3(int channum, int op, uint8_t mult);
static void LoadInstVolumeOPL3(int channum, int op, uint8_t vol);
static void LoadInstFeedbackOPL3(int channum, int which, uint8_t fb);
static void Portamento(uint16_t channum, CEffects *fx, int8_t amount, bool toneslide);
static void Transpose(int8_t note, int8_t octave);
