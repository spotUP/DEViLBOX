cmake_minimum_required(VERSION 3.13)
project(Lace LANGUAGES C)

set(CMAKE_C_STANDARD 99)

set(TULLE ${CMAKE_SOURCE_DIR}/../tulle-wasm)
add_executable(Lace src/lace_synth.c ${TULLE}/upstream/dsp/fx.c ${TULLE}/upstream/dsp/efx.c)

# upstream/lace.h: LOOM-8's lace (MPL-2.0, Charles Vestal), see upstream/SOURCE.txt and upstream/LICENSE.
# braids_shim.h: the FM-1 note shim shared with braids-wasm.
# tulle-wasm/upstream/dsp/fx.c, efx.c: LOOM-8's send effects (FX I delay, FX II lush S reverb), vendored once in
# tulle-wasm (see tulle-wasm/upstream/SOURCE.txt); tulle-wasm/src/fastmath.h maps their fm_* to libm.
target_include_directories(Lace PRIVATE src upstream ${CMAKE_SOURCE_DIR}/../braids-wasm/src ${TULLE}/upstream/dsp ${TULLE}/src)

# Output to public/lace/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/lace")
set_target_properties(Lace PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Lace"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_lace_create"
  "_lace_destroy"
  "_lace_process"
  "_lace_note_on"
  "_lace_note_off"
  "_lace_all_notes_off"
  "_lace_set_param"
  "_lace_get_param"
  "_lace_get_num_params"
  "_lace_get_num_materials"
  "_lace_get_active_voices"
  "_lace_set_bend"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Lace PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createLace"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Lace PRIVATE -O2 -Wno-unused-const-variable -Wno-unused-function)
