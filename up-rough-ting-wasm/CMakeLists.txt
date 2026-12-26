cmake_minimum_required(VERSION 3.13)
project(up-rough-ting-wasm C)

# Up Rough Ting in wasm: the portable C of up-rough-ting/core, the same files the Amiga program compiles.
# Page: up-rough-ting/README.md
#
#   emcmake cmake -S up-rough-ting-wasm -B up-rough-ting-wasm/build && cmake --build up-rough-ting-wasm/build
set(CMAKE_C_STANDARD 99)
set(CORE_DIR ${CMAKE_SOURCE_DIR}/../up-rough-ting/core)

add_executable(UpRoughTing src/up_rough_ting_wasm.c ${CORE_DIR}/ur_pack.c ${CORE_DIR}/tinfl.c)
target_include_directories(UpRoughTing PRIVATE ${CORE_DIR})
set_target_properties(UpRoughTing PROPERTIES
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/up-rough-ting"
)
target_compile_options(UpRoughTing PRIVATE -O2 -Wall)

set(EXPORTED_FUNCS "_malloc,_free,_ur_wasm_pack_open,_ur_wasm_pack_read,_ur_wasm_pack_close")

target_link_options(UpRoughTing PRIVATE
    "SHELL:-s MODULARIZE=1"
    # emcc 7 takes only what is named here from the caller
    "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,print,printErr]"
    "SHELL:-s EXPORT_NAME=createUpRoughTing"
    "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS}]"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPU8,UTF8ToString]"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s STACK_SIZE=131072"
    "SHELL:-s ENVIRONMENT=web,worker"
    "SHELL:-s FILESYSTEM=0"
    -O2
    --no-entry
)
