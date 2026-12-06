#!/usr/bin/env bash
# Builds the DSMI AMF writer (src/amf_export.cpp) to public/amf/AmfEdit.js + AmfEdit.wasm.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p ../public/amf
em++ -O2 -std=c++17 src/amf_export.cpp \
  -sEXPORTED_FUNCTIONS='["_amf_export","_amf_out","_amf_out_size","_amf_error","_amf_dropped_effects","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32","UTF8ToString"]' \
  -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_ES6=1 -sEXPORT_NAME=createAmfEdit \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 \
  -o ../public/amf/AmfEdit.js
echo "[OK] public/amf/AmfEdit.js"
