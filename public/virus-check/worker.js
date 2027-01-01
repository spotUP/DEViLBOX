// The worker behind /virus-check.html. It runs the Virus firmware of the user's own ROM in an interpreter and counts
// what the plan could not know without a ROM (virus-check-wasm/src/bridge.cpp). The file never leaves this browser:
// nothing here opens a network connection.
//
// in:  { rom: Uint8Array, model: 0|1|2, seconds: number }
// out: { type: 'progress', phase, sound, instructions } | { type: 'done', stats: number[], measureMs, totalMs }
//      | { type: 'failed', message }
//
// The second test (virus-check-wasm/src/compare.cpp) runs the firmware in the interpreter and then translated to
// WebAssembly, on the same notes, and compares the two:
// in:  { test: 'translator', rom, model, seconds }
// out: { type: 'progress', stage: 0|1, phase, sound, instructions }
//      | { type: 'done', stats: number[], report: string, totalMs } | { type: 'failed', message }
// To stop, the page ends the worker.
//
// The page asks for worker.js?v=N (runCheck.ts); the same N goes on the program's two files, so that a browser that
// kept the files of an earlier version does not run a mix.
const version = self.location?.search ?? '';
importScripts(`VirusCheck.js${version}`);

const STATS = 28;

self.onmessage = async (e) => {
  const { rom, model, seconds } = e.data;
  if (e.data.test === 'translator') {
    await translatorTest(rom, model, seconds, e.data.fault || 0);
    return;
  }
  try {
    // upstream logs every register write of the start-up; the page shows numbers, not a log
    const m = await createVirusCheck({
      print: () => {},
      printErr: () => {},
      locateFile: (file, dir) => `${dir}${file}${version}`,
    });
    const at = m._malloc(rom.length);
    m.HEAPU8.set(rom, at);
    let phase = m._vc_create(at, rom.length, model, seconds);
    m._free(at);

    // The firmware may stay in one loop for the whole run: _vc_run then returns only at the end, and the program
    // calls `tell` meanwhile.
    const started = Date.now();
    let measureStart = 0;
    let told = 0;
    const rate = m._vc_stat(24);
    m.tell = (at, samples, instructions) => {
      const now = Date.now();
      if (at === 3 && !measureStart) measureStart = now;
      if (now - told < 200) return;
      told = now;
      self.postMessage({ type: 'progress', phase: at, sound: samples / rate, instructions });
    };
    while (phase >= 0 && phase < 4) phase = m._vc_run(2000000);
    if (phase < 0) {
      self.postMessage({ type: 'failed', message: m.UTF8ToString(m._vc_error()) });
      return;
    }
    const stats = [];
    for (let i = 0; i < STATS; i++) stats.push(m._vc_stat(i));
    const end = Date.now();
    self.postMessage({ type: 'done', stats, measureMs: end - measureStart, totalMs: end - started });
  } catch (err) {
    self.postMessage({ type: 'failed', message: `The emulator stopped with an error: ${err && err.message ? err.message : err}` });
  }
};

// ROMFile::getSamplerate of a Virus A, B and C
const RATE = 46875;

// fault: for the tests of this test only, see vc2_create
async function translatorTest(rom, model, seconds, fault) {
  try {
    const m = await createVirusCheck({
      print: () => {},
      printErr: () => {},
      locateFile: (file, dir) => `${dir}${file}${version}`,
    });
    const at = m._malloc(rom.length);
    m.HEAPU8.set(rom, at);
    let phase = m._vc2_create(at, rom.length, model, seconds, fault);
    m._free(at);

    const started = Date.now();
    let told = 0;
    // the program reports 0 to 3 while the interpreter runs and 10 to 13 while the translated run does
    m.tell = (where, samples, instructions) => {
      const now = Date.now();
      if (now - told < 200) return;
      told = now;
      self.postMessage({ type: 'progress', stage: where >= 10 ? 1 : 0, phase: where % 10, sound: samples / RATE, instructions });
    };
    while (phase >= 0 && phase < 100) phase = m._vc2_run();
    if (phase < 0) {
      self.postMessage({ type: 'failed', message: m.UTF8ToString(m._vc2_error()) });
      return;
    }
    const stats = [];
    const count = m._vc2_stats();
    for (let i = 0; i < count; i++) stats.push(m._vc2_stat(i));
    self.postMessage({ type: 'done', stats, report: m.UTF8ToString(m._vc2_report()), totalMs: Date.now() - started });
  } catch (err) {
    self.postMessage({ type: 'failed', message: `The emulator stopped with an error: ${err && err.message ? err.message : err}` });
  }
}
