/**
 * Three DX7 instances took 505 ms of every second and broke the sound up
 * (DX7-OVERLOAD, 2026-12-22): the C++ was compiled at -O0. An -O3 in
 * target_link_options never reaches the compiler, so the build file must set a
 * build type or a compile flag.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../..');

/** True when the sources themselves are compiled with optimisation. */
function optimises(cmake: string): boolean {
  // Brackets inside a quoted argument are text, not the end of the command.
  const code = cmake.replace(/#.*$/gm, '').replace(/"[^"]*"/g, (quoted) => quoted.replace(/[()]/g, ''));
  if (/CMAKE_BUILD_TYPE\s+"?(Release|RelWithDebInfo|MinSizeRel)/.test(code)) return true;
  return (code.match(/(target|add)_compile_options\s*\([^()]*\)|(CMAKE_C(XX)?_FLAGS\w*|COMPILE_(OPTIONS|FLAGS))[^()]*/g) ?? [])
    .some((block) => /-O[123sz]\b/.test(block));
}

describe('WASM modules are compiled with optimisation', () => {
  it('does not accept an -O flag that only the linker sees', () => {
    expect(optimises('add_executable(X x.cpp)\ntarget_link_options(X PRIVATE -O3)')).toBe(false);
    expect(optimises('target_compile_options(X PRIVATE -O3)')).toBe(true);
    expect(optimises('if(NOT CMAKE_BUILD_TYPE)\n set(CMAKE_BUILD_TYPE Release)\nendif()')).toBe(true);
  });

  it('reads past brackets inside a quoted flag', () => {
    expect(optimises('target_compile_options(X PRIVATE -O3 -w\n "-Dclear(a,b)=((void)0)")')).toBe(true);
    expect(optimises('target_compile_options(X PRIVATE -w\n "-Dclear(a,b)=((void)0)")\ntarget_link_options(X PRIVATE -O3)')).toBe(false);
  });

  it('every module build file asks for it', () => {
    const files = execFileSync('git', ['ls-files', '*-wasm/CMakeLists.txt', 'juce-wasm/*/CMakeLists.txt'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter((f) => f.split('/').length === (f.startsWith('juce-wasm/') ? 3 : 2));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => !optimises(readFileSync(resolve(ROOT, f), 'utf8')))).toEqual([]);
  });
});
