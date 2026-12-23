cmake_minimum_required(VERSION 3.13)
project(CloudsWarps LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 11)

file(GLOB CW_UPSTREAM_SOURCES
  upstream/clouds/dsp/*.cc
  upstream/clouds/dsp/pvoc/*.cc
  upstream/clouds/resources.cc
  upstream/warps/dsp/*.cc
  upstream/warps/resources.cc
  upstream/stmlib/dsp/*.cc
  upstream/stmlib/utils/*.cc
)
add_executable(CloudsWarps src/shim.cc src/clouds_unit.cc src/warps_unit.cc ${CW_UPSTREAM_SOURCES})
# TEST: upstream drivers/debug_pin.h compiles to no-ops, as in the upstream desktop test build
target_compile_definitions(CloudsWarps PRIVATE TEST)
# Force <cstdio> as Plaits does; upstream stays unmodified.

# upstream/: Mutable Instruments Clouds, Warps + stmlib (MIT, Emilie Gillet), see upstream/SOURCE.txt and upstream/LICENSE
target_include_directories(CloudsWarps PRIVATE src upstream)

# Output to public/clouds-warps/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/clouds-warps")
set_target_properties(CloudsWarps PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "CloudsWarps"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_mi_create"
  "_mi_destroy"
  "_mi_set_param"
  "_mi_process"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(CloudsWarps PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createCloudsWarps"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(CloudsWarps PRIVATE -O2 -include cstdio -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-private-field)
