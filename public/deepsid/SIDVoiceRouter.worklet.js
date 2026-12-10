/**
 * SID voice router: live channel isolation for the WebSID ScriptProcessor player.
 *
 * Input (one, discrete): channels 0/1 are the player's stereo mix, channels
 * 2 + 2v / 3 + 2v are voice v's stereo stem from the same emulation pass
 * (WebSID emu_enable_stems; chip c voice k is v = 3c + k).
 * Outputs follow worklets/channel-outputs.js: output 0 is the main mix minus
 * every isolated voice, outputs 1..4 are the isolation slots (the sum of the
 * slot's voices). Slot messages go to DevilboxChannelOutputs.handleMessage.
 *
 * The SID filter is shared by a chip's voices, but WebSID runs the filter on
 * each voice's signal before it mixes (and the external filter and master
 * volume are linear), so a voice's stem carries its own filtered sound and the
 * stems sum to the mix. Limit of the split: clipping is per stem, and digi
 * playback (samples through the volume register) is in no stem, so it stays
 * in the main mix whatever voice is isolated.
 */
function sidVoiceRoute(input, voices, slotMasks, outputs, n) {
  let isolated = 0;
  for (const m of slotMasks) isolated |= m;
  const main = outputs[0];
  for (let c = 0; c < main.length; c++) {
    const dst = main[c];
    const src = input && input[c];
    if (src) dst.set(src.subarray(0, n)); else dst.fill(0);
    for (let v = 0; v < voices; v++) {
      if (!(isolated & (1 << v))) continue;
      const s = input && input[2 + 2 * v + c];
      if (s) for (let i = 0; i < n; i++) dst[i] -= s[i];
    }
  }
  for (let slot = 0; slot < slotMasks.length; slot++) {
    const out = outputs[1 + slot];
    if (!out) continue;
    for (let c = 0; c < out.length; c++) {
      const dst = out[c];
      dst.fill(0);
      for (let v = 0; v < voices; v++) {
        if (!(slotMasks[slot] & (1 << v))) continue;
        const s = input && input[2 + 2 * v + c];
        if (s) for (let i = 0; i < n; i++) dst[i] += s[i];
      }
    }
  }
}
globalThis.sidVoiceRoute = sidVoiceRoute;

if (typeof registerProcessor === 'function') {
  registerProcessor('sid-voice-router', class extends AudioWorkletProcessor {
    constructor(options) {
      super();
      this.voices = options.processorOptions.voices;
      this.outputsState = new globalThis.DevilboxChannelOutputs();
      this.port.onmessage = (e) => this.outputsState.handleMessage(e.data);
    }
    process(inputs, outputs) {
      sidVoiceRoute(inputs[0], this.voices, this.outputsState.slotMasks, outputs, outputs[0][0].length);
      return true;
    }
  });
}
