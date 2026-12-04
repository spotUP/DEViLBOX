#!/bin/bash
# Build scsynth WASM (public/sc/SC.*) with the core ChaosUGens compiled in.
# Usage: sc-wasm/build.sh [fetch|configure|build|all]   (default: all)
# Every step skips when already done, so a re-run resumes. Sources and the build
# tree live in the gitignored sc-wasm/src/. Output is NOT copied to public/sc:
# diff exports and glue (Module.audioDriver / oscDriver) against public/sc/SC.js first.
#
# Recipe: thoughts/spot/2026-11-26_chaos-ugens-result.md, plan
# thoughts/shared/plans/2026-11-26_sc-chaos-ugens.md.
# Pins: today's public/sc/SC.wasm is byte-size identical to rd--/scsynth-wasm-builds
# ext/scsynth.wasm, last rebuilt at 56388b4 (2022-10-16; the README "2023-09-30" date
# belongs to a later ext.diff edit that added TrigAllocator, which our SC.wasm lacks).
# So ext.diff is taken from 56388b4 and each plugin repo is pinned to its last commit
# on or before 2022-10-16.
set -euo pipefail

STEP="${1:-all}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$HERE/src"
SC="$SRC/supercollider"
BUILD="$SRC/build"

EMSDK_SHA=d18346021965ececf2500a728fa45aaa1f6e6639
EMSDK_VERSION=3.1.40
SC_REPO=https://github.com/dylans/supercollider.git
SC_BRANCH=wasm-no-submodules
SC_SHA=64cabdb0a913814d57b2f14d8f0e86ada4154162
EXT_DIFF_URL=https://raw.githubusercontent.com/rd--/scsynth-wasm-builds/56388b4eb9e32b1ec01e75982ff28cfd0a69546c/patches/ext.diff
# name repo sha (last commit on or before 2022-10-16)
PLUGINS="
sc3-plugins   https://github.com/supercollider/sc3-plugins.git     bb4e7299d428a42cd67c7134fce80f6602b2e8ef
portedplugins https://github.com/madskjeldgaard/portedplugins.git  db9807909db5574cbb1a85660dd2fc5c7031bf15
vb_UGens      https://github.com/v7b1/vb_UGens.git                 141e306b704edd04defff3a1ecd9b3513b113d75
squinewave    https://github.com/required-field/squinewave.git     3f2fb1b5e160515eac21d84a5137a863d6f36426
sc3-rdu       https://github.com/rd--/sc3-rdu.git                  041211c2e0c628dbd1c97c40dbcdd9629722f239
"

clone_at() { # dir repo sha [branch]
  local dir=$1 repo=$2 sha=$3 branch=${4:-}
  if [ ! -d "$dir/.git" ]; then
    git clone -q --filter=blob:none ${branch:+-b "$branch"} "$repo" "$dir"
  fi
  if [ "$(git -C "$dir" rev-parse HEAD)" != "$sha" ]; then
    git -C "$dir" checkout -q "$sha"
  fi
}

fetch() {
  mkdir -p "$SRC"
  clone_at "$SRC/emsdk" https://github.com/emscripten-core/emsdk.git "$EMSDK_SHA"
  if ! grep -q "\"$EMSDK_VERSION\"" "$SRC/emsdk/upstream/emscripten/emscripten-version.txt" 2>/dev/null; then
    (cd "$SRC/emsdk" && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION")
  fi

  clone_at "$SC" "$SC_REPO" "$SC_SHA" "$SC_BRANCH"
  # Despite the branch name, these are still submodules (git:// URLs are dead upstream).
  if [ ! -f "$SC/external_libraries/nova-simd/vec.hpp" ]; then
    git -C "$SC" -c url."https://github.com/".insteadOf=git://github.com/ submodule update -q --init \
      external_libraries/nova-simd external_libraries/nova-tt external_libraries/yaml-cpp
  fi
  echo "$PLUGINS" | while read -r name repo sha; do
    if [ -n "$name" ]; then clone_at "$SC/server/plugins/$name" "$repo" "$sha"; fi
  done
  # sc3-rdu #includes "r-common/c/*.c" from its cpp/r-common submodule (gitlab.com/rd--/r-common,
  # pinned by the sc3-rdu gitlink at 4c1a419, 2022-06-13).
  local rdu="$SC/server/plugins/sc3-rdu"
  if [ ! -f "$rdu/cpp/r-common/c/byte-order.c" ]; then
    git -C "$rdu" submodule update -q --init cpp/r-common
  fi

  # rd-- ext.diff: extra plugin sources, 256 MB memory, 16 MB packet size.
  if [ ! -f "$SRC/.ext-applied" ]; then
    [ -f "$SRC/ext.diff" ] || curl -fsSL "$EXT_DIFF_URL" -o "$SRC/ext.diff"
    git -C "$SC" apply "$SRC/ext.diff"
    touch "$SRC/.ext-applied"
  fi

  # Core ChaosUGens (CuspN/L, FBSine*, Gbman*, Henon*, Latoocarfian*, LinCong*, LorenzL,
  # Quad*, StandardN/L): vendored in the SC tree but missing from the static plugin list.
  local cm="$SC/server/scsynth/CMakeLists.txt" ci="$SC/server/scsynth/SC_Lib_Cintf.cpp"
  if ! grep -qE '^[[:space:]]+ChaosUGens\.cpp$' "$cm"; then
    perl -0pi -e 's/(\n(\s*)PV_ThirdParty\.cpp\n)/$1$2ChaosUGens.cpp\n/' "$cm"
  fi
  if ! grep -qw 'Chaos_Load' "$ci"; then
    perl -0pi -e 's/(extern void FFT_UGens_Load\(InterfaceTable\* table\);\n)/$1extern void Chaos_Load(InterfaceTable* table);\n/; s/(\n    FFT_UGens_Load\(&gInterfaceTable\);\n)/$1    Chaos_Load(&gInterfaceTable);\n/' "$ci"
  fi
  # Emscripten 3.x dropped EXTRA_EXPORTED_RUNTIME_METHODS.
  perl -pi -e 's/EXTRA_EXPORTED_RUNTIME_METHODS/EXPORTED_RUNTIME_METHODS/g' "$cm"

  grep -qE '^[[:space:]]+ChaosUGens\.cpp$' "$cm" && [ "$(grep -cw 'Chaos_Load' "$ci")" = 2 ] \
    || { echo "[ERROR] ChaosUGens edits did not apply" >&2; exit 1; }
}

env_emsdk() { source "$SRC/emsdk/emsdk_env.sh" >/dev/null 2>&1; }

configure() {
  env_emsdk
  if [ ! -f "$BUILD/CMakeCache.txt" ]; then
    # Flags from wasm/configure.sh in the SC tree (as patched by ext.diff).
    emcmake cmake -S "$SC" -B "$BUILD" -DSC_EL=no -DSUPERNOVA=no -DSC_HIDAPI=no -DNO_LIBSNDFILE=yes \
      -DSC_QT=no -DNO_AVAHI=yes -DSC_ABLETON_LINK=no -DCMAKE_BUILD_TYPE=Release -Wno-dev \
      -DPTHREADS_LIBRARY=ignore -DSSE=no -DSSE2=no -DNO_X11=yes
  fi
}

build() {
  env_emsdk
  # Heavy build: run through the queue, e.g.
  # ~/.claude/bin/buildq --purpose "<session>: scsynth wasm" --result <file> -- sc-wasm/build.sh build
  nice -n 19 cmake --build "$BUILD" --target scsynth -- -j3
  ls -l "$BUILD/server/scsynth/scsynth."{js,wasm,worker.js}
}

case "$STEP" in
  fetch) fetch ;;
  configure) fetch; configure ;;
  build) build ;;
  all) fetch; configure; build ;;
  *) echo "usage: $0 [fetch|configure|build|all]" >&2; exit 2 ;;
esac
