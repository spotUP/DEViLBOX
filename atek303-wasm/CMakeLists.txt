cmake_minimum_required(VERSION 3.13)
project(Atek303 LANGUAGES C)


add_executable(Atek303 src/atek303_shim.c upstream/atek_voice.c upstream/fx.c)

# upstream/: fm1-dock ATEK303 voice + fx (GPL-3.0-or-later, Open303 parts MIT), built beside the shim, see upstream/SOURCE.txt.
target_include_directories(Atek303 PRIVATE src upstream)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/atek303")
set_target_properties(Atek303 PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Atek303"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_atek303_create"
  "_atek303_destroy"
  "_atek303_process"
  "_atek303_note_on"
  "_atek303_note_off"
  "_atek303_all_notes_off"
  "_atek303_set_param"
  "_atek303_get_param"
  "_atek303_get_num_params"
  "_atek303_get_tele"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Atek303 PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createAtek303"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=16777216"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Atek303 PRIVATE -O2 -Wno-unused-const-variable -Wno-unused-function -DFX_HOST)
