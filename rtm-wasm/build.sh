#!/usr/bin/env bash
# Builds the Real Tracker writer (src/rtm_export.cpp) to public/rtm/RtmEdit.{js,wasm}.
set -euo pipefail
cd "$(dirname "$0")"
em++ -O2 -std=c++17 src/rtm_export.cpp \
  -sEXPORTED_FUNCTIONS='["_rtm_export","_rtm_out","_rtm_out_size","_rtm_error","_rtm_dropped_effects","_rtm_unwritten_volumes","_rtm_orders_ignored","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32","UTF8ToString"]' \
  -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_ES6=1 -sEXPORT_NAME=createRtmEdit \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -o ../public/rtm/RtmEdit.js
