// The worker behind /virus-check.html. It runs the Virus firmware of the user's own ROM in an interpreter and counts
// what the plan could not know without a ROM (virus-check-wasm/src/bridge.cpp). The file never leaves this browser:
// nothing here opens a network connection.
//
// in:  { rom: Uint8Array, model: 0|1|2, seconds: number }
// out: { type: 'progress', phase, sound, instructions } | { type: 'done', stats: number[], measureMs, totalMs }
//      | { type: 'failed', message }
// To stop, the page ends the worker.
importScripts('VirusCheck.js');

const STATS = 28;

self.onmessage = async (e) => {
  const { rom, model, seconds } = e.data;
  try {
    // upstream logs every register write of the start-up; the page shows numbers, not a log
    const m = await createVirusCheck({ print: () => {}, printErr: () => {} });
    const at = m._malloc(rom.length);
    m.HEAPU8.set(rom, at);
    let phase = m._vc_create(at, rom.length, model, seconds);
    m._free(at);

    const started = Date.now();
    let measureStart = 0;
    let told = 0;
    while (phase >= 0 && phase < 4) {
      phase = m._vc_run(2000000);
      const now = Date.now();
      if (phase === 3 && !measureStart) measureStart = now;
      if (now - told >= 200) {
        told = now;
        self.postMessage({ type: 'progress', phase, sound: m._vc_stat(2) / m._vc_stat(24), instructions: m._vc_stat(0) });
      }
    }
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
