cmake_minimum_required(VERSION 3.20)
project(Exciter VERSION 1.0.0)
set(CMAKE_CXX_STANDARD 17)
add_executable(Exciter ExciterWASM.cpp)
target_include_directories(Exciter PRIVATE ${CMAKE_SOURCE_DIR}/../wasm-common)
set_target_properties(Exciter PROPERTIES OUTPUT_NAME "Exciter" SUFFIX ".js" RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/exciter")
target_link_options(Exciter PRIVATE
  "SHELL:-s WASM=1" "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,locateFile,print,printErr,instantiateWasm,onRuntimeInitialized,preRun,postRun,onAbort,noInitialRun,arguments]" "SHELL:-s EXPORT_NAME='createExciter'"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1" "SHELL:-s ENVIRONMENT='web,worker'"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap']"
  "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free','_exciter_create','_exciter_destroy','_exciter_process','_exciter_set_frequency','_exciter_set_amount','_exciter_set_blend','_exciter_set_ceil','_exciter_set_mix']"
  "SHELL:-s INITIAL_MEMORY=4194304" "SHELL:-s STACK_SIZE=262144" "SHELL:-s NO_EXIT_RUNTIME=1" "SHELL:-s FILESYSTEM=0" -O2)
