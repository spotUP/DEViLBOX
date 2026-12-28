// Prints the globals and patches of a .v2m as the shipped loader hands them to the synth: "version N", "globals <hex>", one "patch <hex>" per patch.
// Oracle for src/lib/import/__tests__/v2mInstrumentsMatchLoader.test.ts.
// Build: clang++ -std=c++17 -DNDEBUG -I third-party/v2redux/src tools/v2m-canonical-patches.cpp third-party/v2redux/src/v2load.cpp -o <scratch>/v2m-canonical-patches
#include <cstdio>
#include <vector>
#include "v2load.h"

static unsigned u32(const unsigned char *p) { return p[0] | p[1] << 8 | p[2] << 16 | (unsigned)p[3] << 24; }

static void hex(const char *name, const unsigned char *p, size_t n) {
  printf("%s ", name);
  while (n--) printf("%02x", *p++);
  printf("\n");
}

int main(int argc, char **argv) {
  FILE *f = argc > 1 ? fopen(argv[1], "rb") : nullptr;
  if (!f) return 1;
  std::vector<unsigned char> song(1 << 22);
  song.resize(fread(song.data(), 1, song.size(), f));
  fclose(f);
  v2redux::V2LoadResult r = v2redux::v2loadCanonicalize(song.data(), song.size());
  if (r.result != v2redux::Result::OK) return 2;
  const unsigned char *p = r.data;
  p += 12 + 10 * u32(p + 8);
  for (int ch = 0; ch < 16; ch++) {
    unsigned n = u32(p);
    p += 4;
    if (!n) continue;
    p += 5 * n;
    p += 4 + 4 * u32(p);
    p += 4 + 5 * u32(p);
    for (int cc = 0; cc < 7; cc++) p += 4 + 4 * u32(p);
  }
  printf("version %d\n", r.version);
  hex("globals", p + 4, u32(p));
  p += 4 + u32(p) + 4;
  for (unsigned i = 0; i < u32(p) / 4; i++) {
    const unsigned char *patch = p + u32(p + 4 * i);
    hex("patch", patch, 90 + 3 * patch[89]);
  }
  return 0;
}
