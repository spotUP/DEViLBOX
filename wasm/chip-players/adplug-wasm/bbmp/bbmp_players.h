// DEViLBOX adapter: bbmp's clean-room Ad Lib replayers as AdPlug players.
// See bbmp/PROVENANCE.md for where the vendored engines come from.
#pragma once

#include <string>
#include <vector>

class CPlayer;
class Copl;
class CFileProvider;

// Pixel Painters (.fmf, .ftf), Sound Images Generation 2 (.sig), Lemmings (.lem),
// Vibrants (.vib): the engine runs once at load, its chip writes are replayed tick by tick.
CPlayer* bbmpAdlibFactory(Copl* opl);
// EdLib D01 (.d01, Sound Blaster samples in the .s01 beside it), played live.
CPlayer* bbmpD01Factory(Copl* opl);
// EdLib packed song (.edl), unpacked and converted to D00 for AdPlug's D00 player.
CPlayer* bbmpEdlFactory(Copl* opl);

// The output sample rate the D01 samples are stepped at (set by adplug_init).
void bbmpSetRate(int rate);
// Adds the D01 samples of the player that ticked last to `frames` stereo frames.
void bbmpMixExtra(short* stereo, int frames);

// The whole of `name` from the provider; empty when it is not there.
std::vector<unsigned char> bbmpReadAll(const CFileProvider& fp, const std::string& name);
