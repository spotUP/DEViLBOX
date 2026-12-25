# Stops a configure that would link libjuce-wasm.a from another compiler than the one in use.
# The C++ library's memory layout changes between emscripten releases (LLVM 22 to 23: std::vector holds a size
# where it held an end pointer), so a mixed module links and then crashes in its first JUCE constructor.
set(JUCE_LIB_STAMP "${CMAKE_CURRENT_LIST_DIR}/build/libjuce-wasm.compiler")
set(JUCE_LIB_COMPILER "none")
if(EXISTS "${JUCE_LIB_STAMP}")
    file(STRINGS "${JUCE_LIB_STAMP}" JUCE_LIB_COMPILER)
endif()
if(NOT JUCE_LIB_COMPILER STREQUAL "${EMSCRIPTEN_VERSION}")
    message(FATAL_ERROR "libjuce-wasm.a was built by emscripten '${JUCE_LIB_COMPILER}', this build uses '${EMSCRIPTEN_VERSION}'. Build juce-wasm/juce-lib/build again first.")
endif()
