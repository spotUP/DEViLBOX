#!/bin/sh
# Builds the Surge XT libraries that CMakeLists.txt links from build/.
# Run it again after every emscripten update (see ../juce-lib/RequireCurrentJuceLib.cmake).
set -e
cd "$(dirname "$0")"
# Current libc++ headers no longer bring in <cstdlib> and <algorithm>, which Surge sources need.
COMMON="-DPFFFT_SIMD_DISABLE -Wno-nontrivial-memcall"
emcmake cmake -S ../../third-party/surge-xt -B build --fresh \
  -DCMAKE_BUILD_TYPE=Release -DENABLE_LTO=ON \
  -DSURGE_BUILD_32BIT_LINUX=ON -DSURGE_SKIP_LUA=TRUE -DSURGE_SKIP_STANDALONE=TRUE -DSURGE_SKIP_WERROR=TRUE \
  -DFETCHCONTENT_FULLY_DISCONNECTED=ON \
  -DCMAKE_C_FLAGS="$COMMON" \
  -DCMAKE_CXX_FLAGS="$COMMON -DFMT_CONSTEVAL= -DFMT_HAS_CONSTEVAL=0 -fno-char8_t -include cstdlib -include algorithm"
cmake --build build --target surge-common surge-common-binary surge-xt-binary fmt pffft \
  libzstd_static airwindows eurorack binn sqlite sst-plugininfra tinyxml strnatcmp \
  oddsound-mts surge-lua-src -- -j3
