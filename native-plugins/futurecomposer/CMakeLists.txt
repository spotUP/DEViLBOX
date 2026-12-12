# DEViLBOX Future Composer instrument: CLAP, plus VST3 and AUv2 through clap-wrapper.
# Voice core = fc-wasm/src/fc_synth.c (public/fc/FC.wasm), module loader = futurecomposer-wasm/src/futurecomposer.c
# (public/futurecomposer/FutureComposer.wasm). One source for WASM and plugin; never copy them here.
cmake_minimum_required(VERSION 3.21)
set(CMAKE_OSX_DEPLOYMENT_TARGET 11.0 CACHE STRING "")
project(devilbox_fc_plugin VERSION 0.1.0 LANGUAGES C CXX)
if(APPLE)
  enable_language(OBJC OBJCXX)  # clap-wrapper AUv2 sources
endif()
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_C_STANDARD 11)

set(REPO ${CMAKE_CURRENT_SOURCE_DIR}/../..)

include(FetchContent)
FetchContent_Declare(clap GIT_REPOSITORY https://github.com/free-audio/clap.git GIT_TAG 1.2.11 GIT_SHALLOW TRUE)
set(CLAP_WRAPPER_DOWNLOAD_DEPENDENCIES TRUE CACHE BOOL "" FORCE)
set(CLAP_WRAPPER_DONT_ADD_TARGETS TRUE CACHE BOOL "" FORCE)
FetchContent_Declare(clap-wrapper GIT_REPOSITORY https://github.com/free-audio/clap-wrapper.git GIT_TAG v0.18.0 GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(clap clap-wrapper)

# Default module, embedded so the plugin plays with no file chosen.
# The blank template has no instruments (fc_create rejects it), so the default is a real song.
file(READ ${REPO}/public/data/songs/future-composer-1.4/starglide1.fc FC_HEX HEX)
string(REGEX REPLACE "([0-9a-f][0-9a-f])" "0x\\1," FC_BYTES "${FC_HEX}")
file(WRITE ${CMAKE_BINARY_DIR}/gen/default_module.h
  "static const unsigned char kDefaultModule[] = {${FC_BYTES}};\n")

# The core, shared with the WASM builds. The song replayer's fc_render is renamed: fc_synth.c owns that name.
add_library(fc-core STATIC
  ${REPO}/fc-wasm/src/fc_synth.c
  ${REPO}/futurecomposer-wasm/src/futurecomposer.c)
set_source_files_properties(${REPO}/futurecomposer-wasm/src/futurecomposer.c PROPERTIES COMPILE_DEFINITIONS fc_render=fc_song_render)
target_include_directories(fc-core PUBLIC ${REPO}/fc-wasm/src ${REPO}/futurecomposer-wasm/src)
set_target_properties(fc-core PROPERTIES POSITION_INDEPENDENT_CODE ON)

add_library(fc-plugin-impl STATIC src/fc_plugin.cpp)
target_include_directories(fc-plugin-impl PRIVATE ${CMAKE_BINARY_DIR}/gen)
target_link_libraries(fc-plugin-impl PUBLIC clap fc-core)
set_target_properties(fc-plugin-impl PROPERTIES POSITION_INDEPENDENT_CODE ON)

make_clapfirst_plugins(
  TARGET_NAME DEViLBOX-FutureComposer
  IMPL_TARGET fc-plugin-impl
  OUTPUT_NAME "DEViLBOX Future Composer"
  ENTRY_SOURCE src/fc_entry.cpp
  BUNDLE_IDENTIFIER "net.uprough.devilbox.futurecomposer"
  BUNDLE_VERSION ${PROJECT_VERSION}
  COPY_AFTER_BUILD FALSE
  PLUGIN_FORMATS CLAP VST3 AUV2
  ASSET_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/plugins
  AUV2_MANUFACTURER_NAME "Up Rough"
  AUV2_MANUFACTURER_CODE "UpRf"
  AUV2_SUBTYPE_CODE "FCmp"
  AUV2_INSTRUMENT_TYPE "aumu"
)

# Offline proof: render an instrument through the core, compare with FC.wasm (test/compare-wasm.mjs).
add_executable(fc-render-test test/render_test.c)
target_link_libraries(fc-render-test PRIVATE fc-core)
