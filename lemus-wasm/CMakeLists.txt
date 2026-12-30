cmake_minimum_required(VERSION 3.13)
project(Lemus LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# upstream/: lemus (AGPL-3.0), copied unchanged, see upstream/COMMIT. One module per machine: public/lemus/<id>.js + .wasm.
# After a build of tr808, tr909 or tr606 run `npx tsx tools/render-lemus-hits.ts`: public/lemus/hits belongs to that very wasm.
# -ffp-contract=off in both builds, so the native reference and the wasm run the same arithmetic.
add_compile_options(-O3 -ffp-contract=off)
# decimator.cpp uses std::fill without <algorithm>; Emscripten's library does not bring it in by the way
add_compile_options("$<$<COMPILE_LANGUAGE:CXX>:SHELL:-include algorithm>")
set(UP "${CMAKE_SOURCE_DIR}/upstream/machines")

file(GLOB PROONE_CORE CONFIGURE_DEPENDS "${UP}/proone/core/*.cpp")
file(GLOB BBE362_CORE CONFIGURE_DEPENDS "${UP}/bbe362/core/*.cpp")
file(GLOB RAT_CORE CONFIGURE_DEPENDS "${UP}/rat/core/*.cpp")
file(GLOB A3630_CORE CONFIGURE_DEPENDS "${UP}/a3630/core/*.cpp")
file(GLOB SH101_CORE CONFIGURE_DEPENDS "${UP}/sh101/core/*.cpp")
file(GLOB TB303_CORE CONFIGURE_DEPENDS "${UP}/tb303/core/*.cpp")
file(GLOB MS20_CORE CONFIGURE_DEPENDS "${UP}/ms20/core/*.cpp")
file(GLOB MINIMOOG_CORE CONFIGURE_DEPENDS "${UP}/minimoog/core/*.cpp")

# The wasm computes exp, sin and the rest with musl, macOS with its own library: the last bit differs, and a circuit solver
# carries that on. -DLEMUS_MUSL_DIR=<emscripten>/system/lib/libc/musl gives the native reference the same functions.
if(LEMUS_MUSL_DIR AND NOT EMSCRIPTEN)
  set(MUSL_MATH)
  foreach(f exp exp_data log log_data pow pow_data __math_oflow __math_uflow __math_xflow __math_divzero __math_invalid
      sin cos tan __sin __cos __tan __rem_pio2 __rem_pio2_large tanh expm1 log1p sinh asinh __expo2 exp2 log10 atan cbrt log2 log2_data)
    list(APPEND MUSL_MATH "${LEMUS_MUSL_DIR}/src/math/${f}.c")
  endforeach()
  file(WRITE "${CMAKE_BINARY_DIR}/musl/endian.h" "#define __BYTE_ORDER 1234\n#define __LITTLE_ENDIAN 1234\n#define __BIG_ENDIAN 4321\n")
  if(APPLE)
    file(WRITE "${CMAKE_BINARY_DIR}/musl/features.h" "")
  endif()
  add_library(muslmath OBJECT ${MUSL_MATH})
  target_include_directories(muslmath PRIVATE "${CMAKE_BINARY_DIR}/musl" "${LEMUS_MUSL_DIR}/src/internal"
    "${LEMUS_MUSL_DIR}/arch/generic" "${LEMUS_MUSL_DIR}/arch/emscripten")
  target_compile_options(muslmath PRIVATE -w -fno-builtin "-Dhidden=" "-Dweak_alias(a,b)=")
  if(NOT APPLE)
    # glibc's math.h declares a __sin of its own, so here musl brings its own headers too
    target_compile_options(muslmath PRIVATE -nostdinc)
    target_include_directories(muslmath PRIVATE "${LEMUS_MUSL_DIR}/include")
  endif()
  # Compilers turn a sin and cos of one angle into one library call (Apple's __sincos_stret, glibc's sincos)
  add_compile_options(-fno-builtin-sin -fno-builtin-cos)
endif()

function(lemus_machine id)
  if(EMSCRIPTEN)
    add_executable(${id} src/machines/${id}.cpp ${ARGN})
    set_target_properties(${id} PROPERTIES
      RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/lemus"
      SUFFIX ".js")
    # The ABI functions are EMSCRIPTEN_KEEPALIVE in lemus_abi.h
    target_link_options(${id} PRIVATE
      -O3
      "SHELL:-s MODULARIZE=1"
      "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
      "SHELL:-s EXPORT_NAME=createLemus"
      "SHELL:-s EXPORTED_FUNCTIONS=[_malloc,_free]"
      "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPF32,HEAPU8,wasmMemory,UTF8ToString]"
      "SHELL:-s FILESYSTEM=0"
      "SHELL:-s ALLOW_MEMORY_GROWTH=1"
      "SHELL:-s INITIAL_MEMORY=8388608"
      "SHELL:-s STACK_SIZE=262144"
      "SHELL:-s ENVIRONMENT=web,worker"
      "SHELL:-s SINGLE_FILE=0"
      "SHELL:-s WASM=1"
      --no-entry)
  else()
    # Native reference for tools/compare.mjs
    add_executable(${id}-reference tools/reference.cpp src/machines/${id}.cpp ${ARGN})
    set_target_properties(${id}-reference PROPERTIES OUTPUT_NAME ${id}-reference)
    target_include_directories(${id}-reference PRIVATE src)
    if(TARGET muslmath)
      target_sources(${id}-reference PRIVATE $<TARGET_OBJECTS:muslmath>)
    endif()
  endif()
endfunction()

include_directories("${UP}")
lemus_machine(proone ${PROONE_CORE})
lemus_machine(bbe362 ${BBE362_CORE})
lemus_machine(rat ${RAT_CORE})
lemus_machine(a3630 ${A3630_CORE})
lemus_machine(sh101 ${SH101_CORE})
lemus_machine(tb303 ${TB303_CORE})

# The machines that run their circuits from netlists: the netlists become a header (upstream machine.cmake)
function(lemus_netlist_machine id)
  file(GLOB NETLISTS CONFIGURE_DEPENDS "${UP}/${id}/core/netlists/*.cir")
  set(NAMES)
  foreach(f ${NETLISTS})
    get_filename_component(name ${f} NAME_WE)
    list(APPEND NAMES ${name})
  endforeach()
  string(REPLACE ";" "," NAMES "${NAMES}")
  set(HEADER "${CMAKE_BINARY_DIR}/generated/${id}/netlists.h")
  file(MAKE_DIRECTORY "${CMAKE_BINARY_DIR}/generated/${id}")
  add_custom_command(OUTPUT ${HEADER}
    COMMAND ${CMAKE_COMMAND} "-DDIR=${UP}/${id}/core/netlists" "-DOUT=${HEADER}" "-DNAMES=${NAMES}" -P "${UP}/${id}/tools/cmake/netlists.cmake"
    DEPENDS ${NETLISTS} "${UP}/${id}/tools/cmake/netlists.cmake" VERBATIM)
  lemus_machine(${id} ${ARGN} ${HEADER})
  # As upstream: small copies must not become library calls
  set_source_files_properties("${UP}/${id}/core/circuit.cpp" PROPERTIES COMPILE_OPTIONS "-fno-builtin-memcpy;-fno-builtin-memmove")
  if(EMSCRIPTEN)
    # The solver has an SSE2 path, which Emscripten turns into wasm SIMD, and it throws on a bad netlist
    set(TARGET ${id})
    target_compile_options(${id} PRIVATE -fwasm-exceptions -msimd128 -msse2)
    target_link_options(${id} PRIVATE -fwasm-exceptions)
  else()
    set(TARGET ${id}-reference)
  endif()
  target_include_directories(${TARGET} PRIVATE "${CMAKE_BINARY_DIR}/generated")
endfunction()
lemus_netlist_machine(ms20 ${MS20_CORE})
lemus_netlist_machine(minimoog ${MINIMOOG_CORE})

# The drum machines whose voices are circuits: too heavy to run in the audio thread, so the app renders their hits ahead
# (src/hit_player.h; src/packages/lemus-shared/hits)
file(GLOB TR808_CORE CONFIGURE_DEPENDS "${UP}/tr808/core/*.cpp")
lemus_netlist_machine(tr808 ${TR808_CORE})
file(GLOB TR909_CORE CONFIGURE_DEPENDS "${UP}/tr909/core/*.cpp" "${UP}/tr909/core/upd7810/*.cpp")
lemus_netlist_machine(tr909 ${TR909_CORE})
file(GLOB TR606_CORE CONFIGURE_DEPENDS "${UP}/tr606/core/*.cpp")
lemus_netlist_machine(tr606 ${TR606_CORE})
file(GLOB TR707_CORE CONFIGURE_DEPENDS "${UP}/tr707/core/*.cpp")
lemus_machine(tr707 ${TR707_CORE})
file(GLOB DRUMULATOR_CORE CONFIGURE_DEPENDS "${UP}/drumulator/core/*.cpp" "${UP}/drumulator/core/z80/*.cpp")
lemus_machine(drumulator ${DRUMULATOR_CORE})
file(GLOB SP12_CORE CONFIGURE_DEPENDS "${UP}/sp12/core/*.cpp" "${UP}/sp12/core/z80/*.cpp")
lemus_machine(sp12 ${SP12_CORE})
file(GLOB HR16_CORE CONFIGURE_DEPENDS "${UP}/hr16/core/*.cpp")
lemus_machine(hr16 ${HR16_CORE})
file(GLOB RY30_CORE CONFIGURE_DEPENDS "${UP}/ry30/core/*.cpp")
lemus_machine(ry30 ${RY30_CORE})
file(GLOB R100_CORE CONFIGURE_DEPENDS "${UP}/r100/core/*.cpp")
lemus_machine(r100 ${R100_CORE})
