/**
 * channel-outputs.js — per-channel dub sends and isolation slots for engines
 * that render each voice into its own buffer.
 *
 * Output contract (shared with libopenmpt, Hively, UADE, Furnace; see
 * src/engine/tone/ChannelRoutedEffects.ts):
 *   outputs[0]      main mix — the worklet mixes it, leaving out every voice
 *                   this helper reports as isolated
 *   outputs[1..4]   isolation slots: the voices in the slot's mask, summed by
 *                   side (the channel is REMOVED from the main mix)
 *   outputs[5..36]  dub sends: a COPY of voice ch, mono on both sides (the
 *                   channel stays in the main mix)
 *
 * Messages handled (engine → worklet), matching dubChannelMessage():
 *   { type|cmd: 'dubChannelEnable'|'dubChannelDisable', channel | val.channel }
 *   { type: 'dubChannelDisableAll' }
 *   { type: 'addIsolation', slotIndex, channelMask, only?, without? }   only / without: the player's instrument
 *                   numbers the slot carries / leaves out. Such a slot takes its share of a voice out of outputs[0]
 *                   sample by sample (write), so its voices stay in the worklet's own mix; needs write's `instruments`
 *   { type: 'removeIsolation', slotIndex }
 *   { type: 'seekFrames', frame }            start-at-position (not 'seek', which Nuade and Cinter4 own): the next play renders and discards `frame` frames
 *   { type: 'setVoiceMuteMask', mask }       bit ch set = voice ch audible (mixer mute/solo; not 'setMuteMask', which several worklets own)
 *   { type: 'setStereoSeparation', value }   value 0-100 (%), the app setting; narrowStereo() applies it
 *
 * Loaded before the engine worklet (WASMSingletonBase.loadWASMAssets), like
 * worklets/channel-stream.js, so the engine's processor finds it on the
 * global scope.
 */
if (!globalThis.DevilboxChannelOutputs) {
  const ISOLATION_SLOTS = 4;
  const DUB_OUTPUT_BASE = 5;
  const MAX_DUB_CHANNELS = 32;

  class DevilboxChannelOutputs {
    constructor() {
      this.dubEnabled = new Array(MAX_DUB_CHANNELS).fill(false);
      this.slotMasks = new Array(ISOLATION_SLOTS).fill(0);
      this.isolatedMask = 0;
      // Per slot, the instruments it is limited to: { only: Set | null, without: Set | null }, null for whole voices.
      this.slotInstruments = new Array(ISOLATION_SLOTS).fill(null);
      // Whether any slot is limited to instruments: only then does the worklet have to know what each voice plays.
      this.needsInstruments = false;
      // Set when the slots changed; fillTakenInstruments clears it.
      this.instrumentsChanged = false;
      // The worklet's own mix leaves the slots' instruments out already (fillTakenInstruments): nothing to subtract.
      this.mixLeavesInstrumentsOut = false;
      this.mutedMask = 0;
      // DEViLBOX stereo separation 0..1 (1 = full Amiga hard L/R, 0 = mono); the engine pushes the app setting.
      this.stereoSep = 1;
      // Start-at-position target in output frames, held until the next play (discardSeek).
      this.seekFrames = 0;
    }

    /**
     * Run on 'play': render and throw away the frames up to the seek target, so the song plays on from there. Silent
     * (the render buffers are discarded), shape of UADE.worklet.js's uade_wasm_skip_frames. renderBlock(n) renders n
     * frames and returns how many it produced (<= 0: song ended). The target is consumed.
     */
    discardSeek(renderBlock, blockSize) {
      let left = this.seekFrames;
      this.seekFrames = 0;
      while (left > 0) {
        const n = Math.min(left, blockSize);
        if (!(renderBlock(n) > 0)) break;
        left -= n;
      }
    }

    /** Handle a dub/isolation message; true when it was one. */
    handleMessage(data) {
      const kind = data && (data.type || data.cmd);
      switch (kind) {
        case 'dubChannelEnable':
        case 'dubChannelDisable': {
          const ch = data.channel ?? data.val?.channel;
          if (Number.isInteger(ch) && ch >= 0 && ch < MAX_DUB_CHANNELS) {
            this.dubEnabled[ch] = kind === 'dubChannelEnable';
          }
          return true;
        }
        case 'seekFrames':
          this.seekFrames = Math.max(0, Math.floor(+data.frame) || 0);
          return true;
        case 'setVoiceMuteMask':
          this.mutedMask = ~data.mask >>> 0;
          return true;
        case 'setStereoSeparation':
          this.stereoSep = Math.max(0, Math.min(1, (+data.value) / 100));
          return true;
        case 'dubChannelDisableAll':
          this.dubEnabled.fill(false);
          return true;
        case 'addIsolation': {
          const s = data.slotIndex;
          if (Number.isInteger(s) && s >= 0 && s < ISOLATION_SLOTS) {
            this.slotMasks[s] = data.channelMask >>> 0;
            this.slotInstruments[s] = data.only || data.without
              ? { only: data.only ? new Set(data.only) : null, without: data.without ? new Set(data.without) : null }
              : null;
            this._updateIsolated();
          }
          return true;
        }
        case 'removeIsolation': {
          const s = data.slotIndex;
          if (Number.isInteger(s) && s >= 0 && s < ISOLATION_SLOTS) {
            this.slotMasks[s] = 0;
            this.slotInstruments[s] = null;
            this._updateIsolated();
          }
          return true;
        }
        default:
          return false;
      }
    }

    /**
     * Narrow a hard-panned main mix toward mono per the stereo separation setting (mid/side):
     * side scaled by the setting, mid kept. Call right after the worklet's L/R mix, in place.
     */
    narrowStereo(outputL, outputR, n) {
      const sep = this.stereoSep;
      if (sep >= 1) return;
      for (let i = 0; i < n; i++) {
        const mid = (outputL[i] + outputR[i]) * 0.5;
        const side = (outputL[i] - outputR[i]) * 0.5 * sep;
        outputL[i] = mid + side;
        outputR[i] = mid - side;
      }
    }

    _updateIsolated() {
      let m = 0;
      this.slotMasks.forEach((mask, s) => { if (!this.slotInstruments[s]) m |= mask; });
      this.isolatedMask = m >>> 0;
      this.needsInstruments = this.slotInstruments.some((f) => f !== null);
      this.instrumentsChanged = true;
    }

    /**
     * For an engine whose mix cannot be subtracted from (it is filtered after the sum): flag, 256 per voice, the
     * instruments a slot took, so the engine leaves them out of its mix itself. Call when instrumentsChanged.
     */
    fillTakenInstruments(flags) {
      this.instrumentsChanged = false;
      this.mixLeavesInstrumentsOut = true;
      flags.fill(0);
      this.slotInstruments.forEach((filter, s) => {
        if (!filter) return;
        for (let at = 0; at < flags.length; at++) {
          if (!(this.slotMasks[s] & (1 << (at >> 8)))) continue;
          if (filter.only ? filter.only.has(at & 255) : !filter.without.has(at & 255)) flags[at] = 1;
        }
      });
    }

    /**
     * Move the stretches of one voice that a slot's instruments play from the main mix to the slot. `inst` holds the
     * instrument number of each frame; without it (a row clip) nothing is known, so `only` takes nothing and `without`
     * takes the whole voice.
     */
    _moveInstruments(filter, main, L, R, buf, inst, n, gl, gr) {
      for (let from = 0; from < n;) {
        const id = inst ? inst[from] : -1;
        let to = inst ? from + 1 : n;
        while (to < n && inst[to] === id) to++;
        if (filter.only ? filter.only.has(id) : !filter.without.has(id)) {
          for (let i = from; i < to; i++) {
            const l = buf[i] * gl, r = buf[i] * gr;
            L[i] += l; R[i] += r;
            if (!this.mixLeavesInstrumentsOut) { main[0][i] -= l; main[1][i] -= r; }
          }
        }
        from = to;
      }
    }

    /** Whether voice ch is taken out of the main mix (it is in an isolation slot, or muted). */
    isIsolated(ch) {
      return ch < 32 && ((this.isolatedMask | this.mutedMask) & (1 << ch)) !== 0;
    }

    /**
     * Fill the slot and dub outputs from this render's voice buffers.
     *
     * @param outputs   the processor's outputs array
     * @param voices    one Float32Array (or Int16-scaled Float32 view) per voice
     * @param n         frames rendered
     * @param sideOf    (ch) => 0 for left, 1 for right, 0.5 for centre
     * @param gain      scale applied to each voice to match its level in the main mix
     * @param dubGain   the same for the dub sends (mono on both sides); defaults to gain
     * @param instruments  per voice, the player's instrument number of each frame (an integer array); read only while
     *                  needsInstruments. outputs[0] must already hold the mix: slots limited to instruments subtract from
     *                  it, unless the worklet uses fillTakenInstruments
     */
    write(outputs, voices, n, sideOf, gain = 1, dubGain = gain, instruments = null) {
      // Isolation slots: the voices in each mask, placed on their side.
      for (let s = 0; s < ISOLATION_SLOTS; s++) {
        const mask = this.slotMasks[s] & ~this.mutedMask;
        if (!mask) continue;
        const out = outputs[1 + s];
        if (!out || out.length < 2) continue;
        const L = out[0], R = out[1];
        for (let ch = 0; ch < voices.length && ch < 32; ch++) {
          if (!(mask & (1 << ch))) continue;
          const buf = voices[ch];
          if (!buf) continue;
          const side = sideOf(ch);
          const gl = gain * (1 - side), gr = gain * side;
          const filter = this.slotInstruments[s];
          if (filter) { this._moveInstruments(filter, outputs[0], L, R, buf, instruments && instruments[ch], n, gl, gr); continue; }
          for (let i = 0; i < n; i++) { const v = buf[i]; L[i] += v * gl; R[i] += v * gr; }
        }
      }
      // Dub sends: a copy of each enabled voice, mono on both sides.
      for (let ch = 0; ch < voices.length && ch < MAX_DUB_CHANNELS; ch++) {
        if (!this.dubEnabled[ch] || (this.mutedMask & (1 << ch))) continue;
        const out = outputs[DUB_OUTPUT_BASE + ch];
        const buf = voices[ch];
        if (!out || out.length < 2 || !buf) continue;
        const L = out[0], R = out[1];
        for (let i = 0; i < n; i++) { const v = buf[i] * dubGain; L[i] = v; R[i] = v; }
      }
    }
  }

  globalThis.DevilboxChannelOutputs = DevilboxChannelOutputs;
}
