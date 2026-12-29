cmake_minimum_required(VERSION 3.20)
project(Pedals VERSION 1.0.0)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
set(CMAKE_CXX_STANDARD 17)

add_executable(Pedals PedalsWASM.cpp)
set_target_properties(Pedals PROPERTIES
  OUTPUT_NAME "Pedals"
  SUFFIX ".js"
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/pedals"
)

target_link_options(Pedals PRIVATE
  "SHELL:-s WASM=1"
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,instantiateWasm,locateFile,onAbort,onRuntimeInitialized,print,printErr]"
  "SHELL:-s EXPORT_NAME='createPedals'"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s ENVIRONMENT='web,worker'"
  "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free','_pedals_create','_pedals_destroy','_pedals_set','_pedals_process']"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s STACK_SIZE=262144"
  "SHELL:-s NO_EXIT_RUNTIME=1"
  "SHELL:-s FILESYSTEM=0"
  -O2
)
