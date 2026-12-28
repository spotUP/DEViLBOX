// Prints every event the shipped V2M player sends to the synth, one per line: time channel status byte byte.
// Oracle for src/lib/import/__tests__/v2mGridMatchesPlayer.test.ts. The synth is replaced by a tap, nothing is rendered.
// Build: clang++ -std=c++17 -DNDEBUG -I third-party/v2redux/src tools/v2m-player-events.cpp -o <scratch>/v2m-player-events
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#define private public
#include "../third-party/v2redux/src/v2seq.cpp"
#undef private

static V2MPlayer player;
static bool playing = false; // Open measures the song by running it once

extern "C" {
unsigned int synthGetSize() { return 16; }
void synthInit(void *, const void *, int) {}
void synthRender(void *, void *, int, void *, int) {}
void synthSetGlobals(void *, const void *) {}
void synthSetEra(void *, int, uint64_t, uint64_t) {}
void synthSetHostFpu(void *, int) {}
void synthSetRenderFpu(void *, int) {}
void synthSetRonanShape(void *, int) {}
void synthSetChanScopeCallback(void *, V2ChanScopeCallback, void *) {}
void synthSetSeed(void *, unsigned long long) {}
void synthSetChanMute(void *, unsigned int) {}
void synthSetChanGain(void *, int, float) {}
void synthGetPoly(void *, void *) {}
void synthGetChannelPeaks(void *, float *) {}
void synthSetLyrics(void *, const char **) {}
void synthProcessMIDI(void *, const void *data) {
  if (!playing) return;
  const unsigned char *p = (const unsigned char *)data;
  unsigned char status = 0;
  while (*p != 0xfd) {
    if (*p & 0x80) status = *p++;
    int a = *p++, b = (status >> 4) == 0xc ? 0 : *p++;
    printf("%lu %d %x %d %d\n", (unsigned long)player.m_state.time, status & 15, status >> 4, a, b);
  }
}
}

int main(int argc, char **argv) {
  FILE *f = argc > 1 ? fopen(argv[1], "rb") : nullptr;
  if (!f) return 1;
  std::vector<unsigned char> song(1 << 22);
  song.resize(fread(song.data(), 1, song.size(), f));
  fclose(f);
  player.Init();
  if (!player.Open(song.data())) return 2;
  playing = true;
  player.Play();
  std::vector<float> buffer(2 * 4096);
  while (player.IsPlaying()) player.Render(buffer.data(), 4096);
  return 0;
}
