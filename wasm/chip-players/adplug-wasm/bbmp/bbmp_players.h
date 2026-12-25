// DEViLBOX adapter: bbmp's clean-room Ad Lib replayers as AdPlug players.
// See bbmp/PROVENANCE.md for where the vendored engines come from.
#pragma once

#include <string>
#include <vector>

class CPlayer;
class Copl;
class CFileProvider;

// Pixel Painters (.fmf, .ftf), Sound Images Generation 2 (.sig), Lemmings (.lem),
// Vibrants (.vib), FM Tracker (.fmt), Shadowlands (.cal): the engine runs once at load, its chip writes are replayed tick by tick.
CPlayer* bbmpAdlibFactory(Copl* opl);
// The same class plays FM Tracker (.fmt) and Shadowlands (.cal), whose patterns it also shows:
struct BbmpTrackerGrid {
  static constexpr int kChannels = 11;   // the most: 6 melodic and bass drum, snare, tom, cymbal, hihat
  struct Instrument {
    std::string name;
    unsigned char regs[11];              // 20 20 40 40 60 60 80 80 E0 E0 C0 (modulator, carrier)
  };
  int channels = 0;                      // 11: the last five are the chip's drums
  std::vector<unsigned int> cells;       // [(pattern * 64 + row) * kChannels + channel]: note, instrument, effect, argument from the low byte up
  std::vector<unsigned char> orders;
  std::vector<Instrument> instruments;
};
// The grid of the playing subsong, or nullptr when `p` shows none.
const BbmpTrackerGrid* bbmpTrackerGrid(CPlayer* p);
// EdLib D01 (.d01, Sound Blaster samples in the .s01 beside it), played live.
CPlayer* bbmpD01Factory(Copl* opl);
// EdLib packed song (.edl), unpacked and converted to D00 for AdPlug's D00 player.
CPlayer* bbmpEdlFactory(Copl* opl);
// The D00 file a loaded .edl is played as, or nullptr when `p` plays no .edl.
const std::vector<unsigned char>* bbmpEdlD00(CPlayer* p);

// The output sample rate the D01 samples are stepped at (set by adplug_init).
void bbmpSetRate(int rate);
// Adds the D01 samples of the player that ticked last to `frames` stereo frames.
void bbmpMixExtra(short* stereo, int frames);

// One event of an EdLib D01 subsong, for the pattern grid.
struct BbmpD01Event {
  long long tick;      // ticks done when it sounds (the first tick is 1)
  int track;           // 0-8 the Ad Lib voices, 9 the samples
  bool rest, tie;
  int typed, freq;     // note byte as written (no transpose); frequency word the replayer writes for it
  int instrument, volume, vibrato, slide;
  // D00 only: whether a word of this very event sets the instrument, the volume.
  bool setsInstrument = false, setsVolume = false;
};
// Runs the playing subsong of a D01 player dry, with its own replayer: every event and the ticks
// per grid row. False when `p` is no D01 player.
bool bbmpD01Events(CPlayer* p, std::vector<BbmpD01Event>& events, int& rowTicks);
// The same for a D00 song (`data` = the file as the D00 player holds it), run by AdPlug's own D00
// player. `stepTicks` gets every tick on which a track takes a step, in order, at most `maxSteps`.
// D00 step lengths differ between tracks and swing in v3/v4, so each step tick is one grid row.
bool bbmpD00Events(const char* data, size_t size, int subsong, size_t maxSteps,
                   std::vector<BbmpD01Event>& events, std::vector<long long>& stepTicks);
// The D01 instruments: their count, and the 16 bytes of one (nullptr when out of range or no D01).
int bbmpD01InstrumentCount(CPlayer* p);
const unsigned char* bbmpD01Instrument(CPlayer* p, int index);

// The whole of `name` from the provider; empty when it is not there.
std::vector<unsigned char> bbmpReadAll(const CFileProvider& fp, const std::string& name);
