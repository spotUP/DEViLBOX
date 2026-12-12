#!/usr/bin/env bash
# Builds the General DigiMusic writer (src/gdm_export.cpp) to public/gdm/GdmEdit.{js,wasm}.
set -euo pipefail
cd "$(dirname "$0")"
em++ -O2 -std=c++17 src/gdm_export.cpp \
  -sEXPORTED_FUNCTIONS='["_gdm_export","_gdm_out","_gdm_out_size","_gdm_error","_gdm_dropped_effects","_gdm_unwritten_cells","_gdm_orders_ignored","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32","UTF8ToString"]' \
  -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_ES6=1 -sEXPORT_NAME=createGdmEdit \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -o ../public/gdm/GdmEdit.js
