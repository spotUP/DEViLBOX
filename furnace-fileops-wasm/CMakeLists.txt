cmake_minimum_required(VERSION 3.20)
project(FurnaceFileOps VERSION 1.0.0)

# Built directly, without a build type, the sources would be compiled at -O0.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 11)

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "Must build with Emscripten: emcmake cmake ..")
endif()

# Furnace source tree location
set(FURNACE_ROOT "${CMAKE_SOURCE_DIR}/../third-party/furnace-master")
set(FURNACE_SRC "${FURNACE_ROOT}/src")
set(FURNACE_ENGINE "${FURNACE_SRC}/engine")
set(FURNACE_EXTERN "${FURNACE_ROOT}/extern")

# ============================================================
# zlib (from Furnace extern); zlib 1.3.x gz*.c need unistd.h declared
# ============================================================
add_compile_definitions(Z_HAVE_UNISTD_H)
set(ZLIB_SOURCES
  ${FURNACE_EXTERN}/zlib/adler32.c
  ${FURNACE_EXTERN}/zlib/compress.c
  ${FURNACE_EXTERN}/zlib/crc32.c
  ${FURNACE_EXTERN}/zlib/deflate.c
  ${FURNACE_EXTERN}/zlib/gzclose.c
  ${FURNACE_EXTERN}/zlib/gzlib.c
  ${FURNACE_EXTERN}/zlib/gzread.c
  ${FURNACE_EXTERN}/zlib/gzwrite.c
  ${FURNACE_EXTERN}/zlib/infback.c
  ${FURNACE_EXTERN}/zlib/inffast.c
  ${FURNACE_EXTERN}/zlib/inflate.c
  ${FURNACE_EXTERN}/zlib/inftrees.c
  ${FURNACE_EXTERN}/zlib/trees.c
  ${FURNACE_EXTERN}/zlib/uncompr.c
  ${FURNACE_EXTERN}/zlib/zutil.c
)

# ============================================================
# Furnace engine sources needed for file ops
# ============================================================
set(FILEOPS_SOURCES
  # File operations
  ${FURNACE_ENGINE}/fileOps/fur.cpp
  ${FURNACE_ENGINE}/fileOps/dmf.cpp
  ${FURNACE_ENGINE}/fileOps/ftm.cpp
  ${FURNACE_ENGINE}/fileOpsIns.cpp
  ${FURNACE_SRC}/fileutils.cpp
  src/fileOpsCommon_patched.cpp
  src/dmfSampleRepair.cpp
  src/waveFromFile_furnace.cpp
  src/noteToSplitNote_furnace.cpp
  ${FURNACE_ENGINE}/fileOps/text.cpp
  src/dmfInflate.c

  # I/O
  ${FURNACE_ENGINE}/safeReader.cpp
  ${FURNACE_ENGINE}/safeWriter.cpp

  # Data structures
  ${FURNACE_ENGINE}/song.cpp
  ${FURNACE_ENGINE}/instrument.cpp
  ${FURNACE_ENGINE}/sample.cpp
  ${FURNACE_ENGINE}/wavetable.cpp
  ${FURNACE_ENGINE}/pattern.cpp
  ${FURNACE_ENGINE}/assetDir.cpp

  # System definitions (getSystemDef, getSystemName, convertOldFlags)
  ${FURNACE_ENGINE}/sysDef.cpp

  # Legacy sample conversion
  ${FURNACE_ENGINE}/legacySample.cpp

  # Config
  ${FURNACE_ENGINE}/config.cpp

  # Macro interpolator (needed by instrument.h → macroInt.h)
  ${FURNACE_ENGINE}/macroInt.cpp

  # blip_buf (needed by dispatch.h)
  ${FURNACE_EXTERN}/blip_buf/blip_buf.c

  # Our stubs and wrapper
  src/FurnaceFileOps.cpp
  src/nsfToFur.cpp
  src/nedToFur.cpp
  stubs/engine_stubs.cpp
  stubs/dispatch_stub.cpp
)

# ============================================================
# Include paths
# ============================================================
include_directories(
  # Our stubs FIRST — override problematic headers (fmt/, sfWrapper.h, ta-log.h)
  ${CMAKE_SOURCE_DIR}/stubs
  # dmfSampleRepair.h, included by the patched dmf.cpp
  ${CMAKE_SOURCE_DIR}/src

  # Furnace headers
  ${FURNACE_ENGINE}
  ${FURNACE_ENGINE}/fileOps
  ${FURNACE_ENGINE}/platform
  ${FURNACE_ENGINE}/platform/sound
  ${FURNACE_SRC}

  # External libraries
  ${FURNACE_EXTERN}/zlib
  ${FURNACE_EXTERN}/blip_buf
  ${FURNACE_EXTERN}/adpcm
)

# ============================================================
# game-music-emu NSF core for nsf_to_fur (own target: C++11, no preempt header)
# ============================================================
set(GME ${CMAKE_SOURCE_DIR}/../third-party/game-music-emu/gme)
add_library(gme_nsf STATIC
  ${GME}/Blip_Buffer.cpp ${GME}/Classic_Emu.cpp ${GME}/Data_Reader.cpp ${GME}/Gme_File.cpp
  ${GME}/M3u_Playlist.cpp ${GME}/Multi_Buffer.cpp ${GME}/Music_Emu.cpp ${GME}/Nes_Apu.cpp
  ${GME}/Nes_Cpu.cpp ${GME}/Nes_Fds_Apu.cpp ${GME}/Nes_Fme7_Apu.cpp ${GME}/Nes_Namco_Apu.cpp
  ${GME}/Nes_Oscs.cpp ${GME}/Nes_Vrc6_Apu.cpp ${GME}/Nes_Vrc7_Apu.cpp ${GME}/Nsf_Emu.cpp ${GME}/Nsfe_Emu.cpp
  ${GME}/ext/emu2413.c
)
target_include_directories(gme_nsf PRIVATE ${GME} ${CMAKE_SOURCE_DIR}/../wasm/chip-players/game-music-emu-wasm/src)
target_compile_definitions(gme_nsf PRIVATE GEN_TYPES_H BLARGG_LITTLE_ENDIAN=1 NDEBUG)
set_target_properties(gme_nsf PROPERTIES CXX_STANDARD 11)
set_source_files_properties(src/nsfToFur.cpp PROPERTIES
  INCLUDE_DIRECTORIES "${GME};${CMAKE_SOURCE_DIR}/../wasm/chip-players/game-music-emu-wasm/src"
  COMPILE_DEFINITIONS "GEN_TYPES_H;BLARGG_LITTLE_ENDIAN=1")

# ============================================================
# Build WASM executable
# ============================================================
add_executable(FurnaceFileOps
  ${ZLIB_SOURCES}
  ${FILEOPS_SOURCES}
)

# Force-include our preempt header to stub ta-log.h, sfWrapper.h, etc.
target_compile_options(FurnaceFileOps PRIVATE
  -include "${CMAKE_SOURCE_DIR}/stubs/fileops_preempt.h"
)

# Enable C++ exception handling (required for NotZlibException catch in load())
target_compile_options(FurnaceFileOps PRIVATE -fexceptions)

# Suppress warnings from Furnace source
target_compile_options(FurnaceFileOps PRIVATE
  -Wno-unused-variable
  -Wno-unused-but-set-variable
  -Wno-sign-compare
  -Wno-missing-field-initializers
  -Wno-deprecated-declarations
  -Wno-unused-parameter
  -Wno-unused-function
  -Wno-implicit-fallthrough
)

target_link_libraries(FurnaceFileOps PRIVATE gme_nsf)

# Output configuration
set_target_properties(FurnaceFileOps PROPERTIES
  OUTPUT_NAME "FurnaceFileOps"
  SUFFIX ".js"
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/furnace-fileops"
)

# Emscripten link flags
target_link_options(FurnaceFileOps PRIVATE
  "SHELL:-s WASM=1"
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME='createFurnaceFileOps'"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s ENVIRONMENT='web,worker'"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','setValue','getValue','HEAPU8']"
  "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free','_fur_load','_fur_save','_fur_save_dmf','_nsf_to_fur','_ned_to_fur','_ned_save','_nsf_get_stat','_fur_free_buffer','_fur_get_error','_fur_get_num_subsongs','_fur_get_num_channels','_fur_get_num_instruments','_fur_get_num_samples','_fur_get_num_wavetables','_fur_get_pat_len','_fur_get_orders_len','_fur_get_cell','_fur_get_order','_fur_get_effect_cols','_fur_get_system_id','_fur_get_system_len','_fur_get_system_channels','_fur_get_system_name','_fur_get_ins_system','_fur_get_ins_chip_channel','_fur_get_system_flags','_fur_get_song_name','_fur_get_song_author','_fur_get_speed','_fur_get_tempo','_fur_get_hz','_fur_get_virtual_tempo','_fur_get_arp_len','_fur_get_groove','_fur_get_ins_data','_fur_get_sample_data','_fur_set_sample','_fur_get_sample_info','_fur_get_sample_name','_fur_get_wave_data','_fur_set_wave','_fur_truncate_waves','_fur_remap_waves','_fur_get_wave_info','_fur_get_channel_name','_fur_get_channel_type','_fur_set_cell','_fur_set_order','_fur_set_orders_len','_fur_set_ins_data','_fur_get_subsong_name','_fur_get_tuning','_fur_get_packed_compat_flags','_fur_get_speed_len','_fur_get_dispatch_compat_flags','_fur_get_dispatch_compat_flags_size','_fur_get_master_vol','_fur_get_system_vol','_fur_get_system_pan','_fur_get_system_pan_fr','_fur_ins_load_file','_fur_ins_get_name','_fur_ins_get_type','_fur_ins_to_fui','_fur_ins_to_dmp','_fur_ins_from_ins2','_fur_ins_add_wave','_fur_wave_load','_fur_wave_set','_fur_wave_get_max','_fur_wave_get_value','_fur_wave_to_file','_fur_save_text']"
  "SHELL:-s INITIAL_MEMORY=67108864"
  "SHELL:-s STACK_SIZE=2097152"
  "SHELL:-s NO_EXIT_RUNTIME=1"
  "SHELL:-s DISABLE_EXCEPTION_CATCHING=0"
  -O2
)
