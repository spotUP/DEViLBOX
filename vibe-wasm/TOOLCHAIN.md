# VIBE firmware toolchain

The SDK's `tools/build.sh` uses zig 0.13 (`zig cc -target wasm32-freestanding`, then `zig wasm-ld`).
zig is not installed on the build machine and no extra binary is downloaded for it. The firmware build
(`tools/vibe-build-firmwares.ts`) runs the same flags through the LLVM that ships with emscripten
(`/opt/homebrew/opt/emscripten/libexec/llvm/bin`; override with `VIBE_LLVM_BIN`):

- compile: `clang --target=wasm32-unknown-unknown -O2 -ffast-math -fno-builtin-memset -matomics -mbulk-memory -nostdlib -Isdk/include -Isdk/src -Wall -Wno-unused-function -c`
  for every firmware `.c` plus `sdk/src/vibe_sdk.c` and `sdk/src/vibe_font.c`
- link: `wasm-ld --no-entry --export-dynamic --export=__heap_base --export=__data_end --shared-memory --max-memory=67108864 -z stack-size=262144`

`wasm32-unknown-unknown` is the clang name of zig's `wasm32-freestanding`. To use zig instead, install zig 0.13
and run the SDK's `tools/build.sh`; the output must pass `node vibe-wasm/sdk/tools/vibe-check.mjs`.
