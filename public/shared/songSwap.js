/**
 * An edited song takes the place of the playing one while the playing one sounds (the 'engine-swap' route).
 *
 * The replayers cannot jump to a position: the edited song is opened beside the playing one and rendered silently up to
 * the frame the listener is at. That work grows with the time played (Sonix: 5 ms per second), so it is never done
 * inside one message or one render quantum: each quantum pays a bounded slice, the old song plays on until the edited
 * one stands at the same frame, and only then do the two change places.
 *
 * The edited song is run by a "spare": an object that inherits every field and method of the live processor, and keeps
 * for itself what is written on it (handle, module, pointers, framesPlayed ...). The takeover exchanges those fields.
 *
 * The processor calls note(data) first in handleMessage, swap(data) for the swap message and step() first in process().
 *
 * opts:
 *   own()        fields the spare never shares with the live processor, with their empty values: the module or handle,
 *                and every pointer or buffer that belongs to it
 *   instance     true when the wasm module holds one song (global state): the spare gets a wasm instance of its own
 *   open(p, d)   open the edited song of message `d` on `p`, with the listener's mix; false when it does not open
 *   render(p, n) render n frames on `p` that nobody hears; the frames it made
 *   close(p)     free the song of `p` (engines with handles)
 *   replay       message types that change the playing song: those that come during a catch-up are repeated on the
 *                edited song, as they would have been had it been in place already
 */
const CATCH_UP_MS_PER_QUANTUM = 0.75; // of the 2.67 ms a quantum has at 48 kHz
const FIRST_GUESS_FRAMES = 1024;
const MIN_FRAMES = 256;
const MAX_FRAMES = 48000;
const MEASURED_MS = 5; // Date.now() counts whole ms: a speed is known after this many

export class SongSwap {
  constructor(proc, opts) {
    this.proc = proc;
    this.opts = opts;
    this.spare = null;
    this.instanceKeys = [];
    this.next = null;      // the edited song on its way: { data, after, opened }
    this.waiting = null;   // the newest edit that came meanwhile
    this.creating = false; // the spare's wasm instance is being made
    this.replaying = false;
    this.wasm = null;
    this.frames = 0;
    this.ms = 0;
  }

  note(data) {
    if (data.type === 'init') {
      this.wasm = { sampleRate: data.sampleRate, wasmBinary: data.wasmBinary };
      this.forget();
    } else if (data.type === 'dispose') {
      this.forget();
    } else if (data.type === 'loadModule' || data.type === 'loadTune') {
      this.cancel();
    } else if (!this.replaying && this.opts.replay.includes(data.type)) {
      if (this.next) this.next.after.push(data);
      if (this.waiting) this.waiting.after.push(data);
    }
  }

  cancel() {
    this.next = this.waiting = null;
    if (this.spare && this.opts.close) this.opts.close(this.spare);
  }

  forget() {
    this.cancel();
    this.spare = null;
  }

  swap(data) {
    const item = { data, after: [], opened: false };
    // A song that is already catching up arrives first, or steady edits would never be heard.
    if (this.next && this.next.opened) this.waiting = item;
    else this.begin(item);
  }

  begin(item) {
    this.next = item;
    if (this.creating) return;
    if (!this.spare) {
      this.spare = Object.create(this.proc);
      const post = (m) => { if (m.type === 'error') this.proc.port.postMessage(m); };
      Object.defineProperty(this.spare, 'port', { value: { postMessage: post } });
      Object.assign(this.spare, this.opts.own());
      this.instanceKeys = Object.keys(this.spare);
      if (this.opts.instance) {
        this.createInstance(this.spare);
        return;
      }
    }
    this.step();
  }

  async createInstance(spare) {
    this.creating = true;
    await spare.initModule(this.wasm.sampleRate, this.wasm.wasmBinary);
    this.creating = false;
    if (this.spare !== spare) { // disposed or initialised anew meanwhile
      if (this.next) this.begin(this.next);
      return;
    }
    if (!spare.initialized) { // initModule has posted the error
      this.forget();
      return;
    }
    this.instanceKeys = Object.keys(spare);
    this.step();
  }

  open() {
    const { spare, next, opts } = this;
    if (opts.close) opts.close(spare);
    // What an earlier song left on the spare gives way to the live processor's present state (mix, mutes).
    for (const key of Object.keys(spare)) if (!this.instanceKeys.includes(key)) delete spare[key];
    next.opened = opts.open(spare, next.data);
    spare.framesPlayed = 0;
    return next.opened;
  }

  /** One slice of the catch-up. */
  step() {
    if (!this.next || this.creating) return;
    try {
      const { proc, spare, opts } = this;
      // A stop, a restart or a seek back leaves the edited song ahead of the playing one: start it over.
      if ((!this.next.opened || spare.framesPlayed > proc.framesPlayed) && !this.open()) {
        this.follow();
        return;
      }
      let slice = this.sliceFrames();
      const started = Date.now();
      let ended = false;
      while (!ended && slice > 0 && spare.framesPlayed < proc.framesPlayed) {
        const got = opts.render(spare, Math.min(proc.bufferSize, proc.framesPlayed - spare.framesPlayed));
        ended = !(got > 0);
        if (ended) break;
        spare.framesPlayed += got;
        slice -= got;
        this.frames += got;
      }
      this.ms += Date.now() - started;
      if (ended || spare.framesPlayed >= proc.framesPlayed) this.takeOver();
    } catch (error) {
      this.proc.port.postMessage({ type: 'error', message: `swap failed: ${error.message}` });
      this.spare = null; // its wasm may be broken; the playing song is not touched
      this.follow();
    }
  }

  sliceFrames() {
    if (this.ms < MEASURED_MS) return FIRST_GUESS_FRAMES;
    return Math.max(MIN_FRAMES, Math.min(MAX_FRAMES, Math.floor(CATCH_UP_MS_PER_QUANTUM * this.frames / this.ms)));
  }

  takeOver() {
    const { proc, spare, opts } = this;
    for (const key of Object.keys(spare)) {
      const old = proc[key];
      proc[key] = spare[key];
      spare[key] = old;
    }
    if (opts.close) opts.close(spare);
    const { after } = this.next;
    this.next = null;
    proc.port.postMessage({ type: 'moduleSwapped', frames: proc.framesPlayed });
    this.replaying = true;
    for (const data of after) proc.handleMessage(data);
    this.replaying = false;
    this.follow();
  }

  /** The edit that came during the catch-up is next; it opens in the following quantum. */
  follow() {
    this.next = null;
    const item = this.waiting;
    this.waiting = null;
    if (!item) return;
    this.next = item;
    if (!this.spare) this.begin(item);
  }
}
