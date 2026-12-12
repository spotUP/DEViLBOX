/**
 * The build is -sENVIRONMENT=worker. Emscripten 7 detects the environment at run time (window / WorkerGlobalScope /
 * process) and asserts it is a worker, which fails in an AudioWorklet scope without the shim, in a test (node +
 * happy-dom window) and anywhere a window exists. Pin the detection to worker, as older emcc emitted it.
 */
export function forceUadeWorkerEnvironment(code: string): string {
  return code
    .replace(/((?:var |,)ENVIRONMENT_IS_(WEB|WORKER|NODE)\s*=\s*)[^;,\n]+/g, (_m, lhs: string, which: string) => lhs + (which === 'WORKER' ? 'true' : 'false'))
    // Its minimum-Node check keys on `process` alone, which a node-hosted worklet scope (tests) has and a browser's does not.
    .replace(/typeof process\s*!==?\s*"undefined"\s*&&\s*!process\.versions\?\.bun/g, 'false');
}

/** UADE strips ESM markers and pins the environment — no HEAP rewrites (the worklet handles memory views itself). */
export function uadeTransform(code: string): string {
  return forceUadeWorkerEnvironment(code)
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];');
}
