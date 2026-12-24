/**
 * FurnaceDispatch AudioWorklet Processor
 * Furnace chip dispatch emulation for DEViLBOX
 *
 * Manages MULTIPLE Furnace chip dispatch instances simultaneously
 * (following Furnace's disCont[] pattern), with:
 * - Tick-based command processing at engine rate (60Hz default)
 * - Audio rendering via per-chip acquire/render, mixed to output
 * - Oscilloscope buffer readback for visualization
 *
 * IMPORTANT: AudioWorklets don't support dynamic import().
 * The WASM module JS is passed as a string and executed via Function constructor.
 */

// Per-platform getPostAmp() — matches upstream Furnace exactly.
// Default is 1.0. Keys are DivSystem enum values from sysDef.h.
// Verified against tools/furnace-audit/render-devilbox.ts reference.
const POST_AMP = {
  4: 1.5,   // DIV_SYSTEM_SMS
  5: 1.5,   // DIV_SYSTEM_SMS_OPLL
  83: 1.5,  // DIV_SYSTEM_T6W28
  28: 1.5,  // DIV_SYSTEM_OPLL
  48: 1.5,  // DIV_SYSTEM_VRC7
  59: 1.5,  // DIV_SYSTEM_OPLL_DRUMS
  8: 2.0,   // DIV_SYSTEM_NES
  106: 2.0, // DIV_SYSTEM_5E01
  2: 2.0,   // DIV_SYSTEM_GENESIS
  3: 2.0,   // DIV_SYSTEM_GENESIS_EXT
  20: 2.0,  // DIV_SYSTEM_YM2612
  52: 2.0,  // DIV_SYSTEM_YM2612_EXT
  80: 2.0,  // DIV_SYSTEM_YM2612_DUALPCM
  81: 2.0,  // DIV_SYSTEM_YM2612_DUALPCM_EXT
  89: 2.0,  // DIV_SYSTEM_YM2612_CSM
  41: 2.0,  // DIV_SYSTEM_POKEY
  29: 2.0,  // DIV_SYSTEM_FDS
  11: 3.0,  // DIV_SYSTEM_C64_6581 (reSIDfp)
  12: 3.0,  // DIV_SYSTEM_C64_8580 (reSIDfp)
  98: 3.0,  // DIV_SYSTEM_C140
  99: 3.0,  // DIV_SYSTEM_C219
  74: 3.0,  // DIV_SYSTEM_MSM6295
  65: 4.0,  // DIV_SYSTEM_X1_010
  76: 4.0,  // DIV_SYSTEM_YMZ280B
  62: 4.0,  // DIV_SYSTEM_VERA
  47: 6.0,  // DIV_SYSTEM_VBOY
  30: 64.0, // DIV_SYSTEM_MMC5
  21: 0.5,  // DIV_SYSTEM_TIA
};

/** FurnaceDispatchPlatform.SFX_BEEPER_QUADTONE */
const QUADTONE_PLATFORM = 51;

class FurnaceDispatchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.initialized = false;
    // Chips that stand in for a platform that is not running, sent by the
    // engine on init (furnace-dispatch/synthPlatforms.ts STAND_INS).
    this.standIns = {};
    this.bufferSize = 128;
    this.lastHeapBuffer = null;

    // WASM memory pointers for audio output (shared scratch buffer)
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;

    // Multi-chip dispatch — Map<platformType, chipInfo>
    // Mirrors Furnace's disCont[DIV_MAX_CHIPS] array
    this.chips = new Map();

    // Tick accumulator: advance tick() at engine rate (shared across all chips)
    this.tickRate = 60.0;
    this.tickAccumulator = 0;
    this.samplesPerTick = 0;

    // Sequencer state
    this.sequencerActive = false;
    this._lastSeqOrder = 0;
    this._lastSeqRow = 0;
    this._postedSeqPos = -1; // last (order<<16|row) posted as seqPosition; -1 = post the next one

    // Oscilloscope readback
    this.oscSendCounter = 0;
    this.oscSendInterval = 12; // ~30fps at 128-sample frames (12 * 128/48000 ≈ 32ms)
    this.oscPtrOut = 0;
    this.oscBufferOut = null;

    // Pending messages queue (buffer before init completes)
    this.pendingMessages = [];

    // Scheduled command queue for sample-accurate timing
    // Commands with a 'time' field are queued here and applied at the correct
    // sample offset during process(), preventing up to 100ms of jitter from
    // the main-thread lookahead scheduler.
    this.scheduledCommands = [];

    // Per-channel effect isolation slots (max 4).
    // Each slot renders only channels in its channelMask to outputs[slotIndex+1].
    // The C++ side plays a slot's channels on a shadow chip that follows the
    // song (furnace_dispatch_set_iso_mask / render_iso), so every chip and
    // shadow renders once per block; a second render would advance the song.
    this.isolationSlots = [null, null, null, null];
    // Per-channel dub sends — array of 32 booleans. Lazy activation: the
    // channel is only included in the dub render loop when enabled. Must
    // match MAX_DUB_CHANNELS and DUB_OUTPUT_BASE in ChannelRoutedEffects.ts.
    this.dubChannelEnabled = new Array(32).fill(false);

    // Per-song mix volumes (matching upstream Furnace playback.cpp nextBuf).
    // Keyed by platformType to avoid chip-Map insertion-order issues.
    this.masterVol = 1.0;
    this.chipVolL = {};  // { [platformType]: volL }
    this.chipVolR = {};  // { [platformType]: volR }

    // Exported WASM functions (cwrap'd)
    this.wasm = null;

    this.port.onmessage = (event) => {
      // handleMessage is async: a throw would otherwise vanish and leave the caller waiting.
      this.handleMessage(event.data).catch((e) => {
        this.port.postMessage({ type: 'error', requestType: event.data && event.data.type, message: `${event.data && event.data.type} failed: ${(e && e.message) || e}`, stack: e && e.stack });
      });
    };
  }

  /**
   * Start/stop register-write capture. While on, every chip's register writes
   * are drained after each chip tick and posted as 'regCapture' batches
   * {platformType, sample, pairs, slot} (sample = samples since capture start, slot = chipKey >> 16).
   * Off: _regCapture is null and the audio path does one null check per tick.
   */
  setRegCapture(enable) {
    if (!this.wasm || !this.wasm.regDump) return;
    if (enable === (this._regCapture !== null)) return;
    if (enable) {
      const max = 8192;
      this._regCapture = { max, ptr: this.module._malloc(max * 8), samples: 0, pending: [] };
      for (const chip of this.chips.values()) this.wasm.regDump(chip.handle, 1);
    } else {
      this.flushRegCapture();
      for (const chip of this.chips.values()) this.wasm.regDump(chip.handle, 0);
      this.module._free(this._regCapture.ptr);
      this._regCapture = null;
      this.port.postMessage({ type: 'regCaptureStopped' });
    }
  }

  /** Drain one chip's writes (call right after its tick), stamped at `sample`. */
  drainRegWrites(chip, sample) {
    const cap = this._regCapture;
    if (chip.platformType === QUADTONE_PLATFORM && this.wasm.regPool && this.wasm.samplePos) {
      // QuadTone (beeper) has no register writes to log: snapshot its register pool, the drum sample and bit
      // position, and the tick rate after every tick, as pairs [i, reg i] + [0x100, sample, 0x101, pos, 0x102, hz]
      // (tools/furnace-audit/render-devilbox.ts --regpool does the same).
      const m = this.wasm.regPool(chip.handle, cap.ptr, 64);
      const heap = this.getHeapBuffer();
      if (m <= 0 || !heap) return;
      const regs = new Uint8Array(heap, cap.ptr, m).slice();
      this.wasm.samplePos(chip.handle, 4, cap.ptr);
      const sp = new Int32Array(heap, cap.ptr, 3).slice();
      const pairs = new Int32Array(m * 2 + 6);
      regs.forEach((v, i) => { pairs[i * 2] = i; pairs[i * 2 + 1] = v; });
      pairs.set([0x100, sp[0], 0x101, sp[1], 0x102, Math.round(this.tickRate)], m * 2);
      cap.pending.push({ platformType: chip.platformType, sample, pairs });
      return;
    }
    const n = this.wasm.regWrites(chip.handle, cap.ptr, cap.max);
    if (n <= 0) return;
    const heapBuf = this.getHeapBuffer();
    if (!heapBuf) return;
    const pairs = new Int32Array(heapBuf, cap.ptr, n * 2).slice();
    cap.pending.push({ platformType: chip.platformType, sample, pairs, slot: chip.key >>> 16 });
  }

  /** Post batches collected so far (at most once per process block). */
  flushRegCapture() {
    const cap = this._regCapture;
    if (!cap || cap.pending.length === 0) return;
    const batches = cap.pending;
    cap.pending = [];
    this.port.postMessage({ type: 'regCapture', batches }, batches.map(b => b.pairs.buffer));
  }

  /**
   * Post the command-log entries recorded since the last drain, then clear
   * them. Without the clear, every poll copied and re-posted the WHOLE log
   * from the start of playback — on the audio thread — about a million
   * entries per 30 s to the main thread, until the log hit its 500K cap and
   * stopped recording at all.
   */
  drainCmdLog() {
    const count = this.wasm.cmdLogCount();
    if (count <= 0) return;
    const ptr = this.wasm.cmdLogGet();
    const heapBuf = this.getHeapBuffer();
    if (heapBuf) {
      const heap32 = new Int32Array(heapBuf);
      const entries = [];
      for (let i = 0; i < count; i++) {
        const base = ptr / 4 + i * 6;
        entries.push({
          tick: heap32[base],
          cmd: heap32[base + 1],
          channel: heap32[base + 2],
          value1: heap32[base + 3],
          value2: heap32[base + 4],
        });
      }
      this.port.postMessage({ type: 'cmdLog', entries });
    }
    this.module._free(ptr);
    if (this.wasm.cmdLogClear) this.wasm.cmdLogClear();
  }

  /**
   * Get chip info for a given platformType.
   * Falls back to first chip if platformType not specified (backward compat).
   */
  /**
   * The chip that plays commands addressed to `platformType`: that chip, or,
   * when it is not running, the chip that stands in for it (standIns). A
   * synth instrument addresses the platform it was made for — FurnaceOPN
   * says Genesis (2) — while a loaded song runs the chips its file names —
   * a DefleMask Genesis song runs YM2612 (20) + SN76489 (4), and loading it
   * destroys chip 2. Its FM instruments still preview, on the song's YM2612.
   *
   * A message that names no platform goes to the first chip, as Furnace's
   * disCont[0]. One that names a platform with neither its chip nor a stand-in
   * running gets no chip. It used to fall back to whichever chip came first,
   * so a command for a chip that was not running played on an unrelated one
   * (FM on an SN76489), and destroyChip for a missing chip destroyed the first
   * chip's handle while leaving it in the map.
   */
  getChip(platformType) {
    if (platformType === undefined || platformType === null) {
      return this.chips.size > 0 ? this.chips.values().next().value : null;
    }
    const own = this.chips.get(platformType);
    if (own) return own;
    for (const standIn of this.standIns[platformType] || []) {
      const chip = this.chips.get(standIn);
      if (chip) return chip;
    }
    return null;
  }

  /**
   * The chip and its own channel index for a mute message, or null when the
   * channel does not exist. `seqChan` is the song-wide channel the sequencer
   * counts (chips in creation order, as the isolation offsets do).
   */
  resolveMuteTarget(platformType, chan) {
    if (!Number.isInteger(chan) || chan < 0) return null;
    if (platformType === undefined || platformType === null) {
      let offset = 0;
      for (const chip of this.chips.values()) {
        if (chan < offset + chip.numChannels) return { chip, local: chan - offset, seqChan: chan };
        offset += chip.numChannels;
      }
      return null;
    }
    const chip = this.getChip(platformType);
    if (!chip || chan >= chip.numChannels) return null;
    let offset = 0;
    for (const c of this.chips.values()) {
      if (c === chip) break;
      offset += c.numChannels;
    }
    return { chip, local: chan, seqChan: offset + chan };
  }

  async handleMessage(data) {
    switch (data.type) {
      case 'init':
        this.standIns = data.standIns || {};
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'createChip':
        if (!this.initialized) {
          this.pendingMessages.push(data);
          return;
        }
        try {
          this.createChip(data.platformType, data.sampleRate || sampleRate);
        } catch (e) {
          this.port.postMessage({ type: 'error', message: `createChip(${data.platformType}) crashed: ${e.message || e}` });
        }
        break;

      case 'orderChips': {
        // Song system order: channel offsets count chips in Map order.
        const ordered = new Map();
        for (const k of data.keys || []) { const c = this.chips.get(k); if (c) ordered.set(k, c); }
        for (const [k, c] of this.chips) if (!ordered.has(k)) ordered.set(k, c);
        this.chips = ordered;
        break;
      }

      case 'destroyChip': {
        const chip = this.chips.get(data.platformType);
        if (chip && this.wasm) {
          this.wasm.destroy(chip.handle);
          this.chips.delete(data.platformType);
          // Clear bad-chip flag so the platform can be retried if recreated
          if (this._badChips) this._badChips.delete(data.platformType);
        }
        break;
      }

      case 'cancelScheduled':
        this.scheduledCommands = this.scheduledCommands.filter((c) =>
          c.platformType !== data.platformType || (data.chan !== undefined && c.chan !== data.chan));
        break;

      case 'dispatch': {
        // If the command has a scheduled time, queue it for sample-accurate playback
        if (data.time !== undefined && data.time > currentTime) {
          this.scheduledCommands.push({
            time: data.time,
            platformType: data.platformType,
            cmd: data.cmd,
            chan: data.chan,
            val1: data.val1 || 0,
            val2: data.val2 || 0
          });
        } else {
          // No time or time is in the past — execute immediately
          const chip = this.getChip(data.platformType);
          if (chip && this.wasm) {
            this.wasm.cmd(chip.handle, data.cmd, data.chan, data.val1 || 0, data.val2 || 0);
          }
        }
        break;
      }

      case 'setInstrument': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          // DIV_CMD_INSTRUMENT = 4
          this.wasm.cmd(chip.handle, 4, data.chan || 0, data.instrument || 0, 0);
        }
        break;
      }

      case 'setVolume': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          // DIV_CMD_VOLUME = 5
          this.wasm.cmd(chip.handle, 5, data.chan || 0, data.volume || 0, 0);
        }
        break;
      }

      case 'setGBInstrument':
        if (this.initialized && this.module) {
          const chip = this.getChip(data.platformType);
          if (chip) this.setGBInstrument(chip.handle, data.insIndex, data.insData);
        }
        break;

      case 'setWavetable':
        if (this.initialized && this.module) {
          const chip = this.getChip(data.platformType);
          if (chip) this.setWavetable(chip.handle, data.waveIndex, data.waveData);
        }
        break;

      // Full instrument setters for all chip types
      case 'setFMInstrument':
      case 'setC64Instrument':
      case 'setNESInstrument':
      case 'setSNESInstrument':
      case 'setN163Instrument':
      case 'setFDSInstrument':
      case 'setAmigaInstrument':
      case 'setMultiPCMInstrument':
      case 'setES5506Instrument':
      case 'setESFMInstrument':
      case 'setWaveSynth':
      case 'setInstrumentFull':
        if (this.initialized && this.module) {
          const chip = this.getChip(data.platformType);
          if (chip) this.setInstrumentData(data.type, chip.handle, data.insIndex, data.insData);
        }
        break;

      case 'loadIns2':
        if (this.initialized && this.module && this.wasm?.loadIns2) {
          const insData = data.insData;
          if (insData && insData.length > 0) {
            const heapBuffer = this.getHeapBuffer();
            if (heapBuffer) {
              const dataPtr = this.module._malloc(insData.length);
              const heap = new Uint8Array(heapBuffer, dataPtr, insData.length);
              heap.set(insData);
              this.wasm.loadIns2(data.insIndex, dataPtr, insData.length);
              this.module._free(dataPtr);
              this.updateBufferViews(); // Heap may have grown
              console.log('[FurnaceDispatch Worklet] loadIns2 index:', data.insIndex, 'size:', insData.length);
            }
          }
        }
        break;

      case 'setMacro':
        if (this.initialized && this.module) {
          const chip = this.getChip(data.platformType);
          if (chip) this.setInstrumentData('setMacro', chip.handle, data.insIndex, data.macroData);
        }
        break;

      case 'setSample':
        if (this.initialized && this.module) {
          const chip = this.getChip(data.platformType);
          if (chip) {
            this.setInstrumentData('setSample', chip.handle, data.sampleIndex, data.sampleData);
            console.log('[FurnaceDispatch Worklet] setSample: index=', data.sampleIndex, 'size=', data.sampleData?.length, 'platform=', data.platformType);
          }
        } else {
          console.warn('[FurnaceDispatch Worklet] setSample SKIPPED: initialized=', this.initialized, 'module=', !!this.module);
        }
        break;

      case 'getSampleMem': {
        // The chip's sample ROMs (YM2610: index 0 ADPCM-A, 1 ADPCM-B) as Furnace's
        // VGM export reads them: used bytes, capacity, a copy of the used bytes.
        const chip = this.getChip(data.platformType);
        const blocks = [];
        if (chip && this.wasm && this.wasm.sampleMem) {
          for (const index of data.indices || [0, 1]) {
            const usage = this.wasm.sampleMem(chip.handle, index, 0);
            if (usage <= 0) continue;
            const capacity = this.wasm.sampleMem(chip.handle, index, 1);
            const ptr = this.wasm.sampleMem(chip.handle, index, 2);
            blocks.push({ index, capacity, bytes: new Uint8Array(new Uint8Array(this.getHeapBuffer(), ptr, usage)) });
          }
        }
        this.port.postMessage({ type: 'sampleMem', platformType: data.platformType, blocks }, blocks.map(b => b.bytes.buffer));
        break;
      }

      case 'getRegPool': {
        // The chip's register pool (DivDispatch::getRegisterPool) as bytes, for the Register View.
        const chip = this.getChip(data.platformType);
        let bytes = new Uint8Array(0);
        if (chip && this.wasm && this.wasm.regPool) {
          const max = 65536;
          const ptr = this.module._malloc(max);
          const size = this.wasm.regPool(chip.handle, ptr, max);
          if (size > 0) bytes = new Uint8Array(new Uint8Array(this.getHeapBuffer(), ptr, Math.min(size, max)));
          this.module._free(ptr);
        }
        this.port.postMessage({ type: 'regPool', platformType: data.platformType, bytes }, [bytes.buffer]);
        break;
      }

      case 'getMemCompo': {
        // Furnace's own DivDispatch::getMemCompo, as JSON (null when the chip reports none).
        const chip = this.getChip(data.platformType);
        let compo = null;
        if (chip && this.wasm && this.wasm.memCompo) {
          const ptr = this.wasm.memCompo(chip.handle, data.index || 0);
          if (ptr) {
            const heap = new Uint8Array(this.getHeapBuffer());
            // No TextDecoder in AudioWorkletGlobalScope: read bytes by hand, then UTF-8 decode.
            let raw = '';
            for (let i = ptr; heap[i] !== 0; i++) raw += String.fromCharCode(heap[i]);
            let text = raw;
            try { text = decodeURIComponent(escape(raw)); } catch (e) { /* not valid UTF-8: keep bytes as Latin-1 */ }
            compo = JSON.parse(text);
          }
        }
        this.port.postMessage({ type: 'memCompo', platformType: data.platformType, compo });
        break;
      }

      case 'renderSamples': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.renderSamples(chip.handle);
          // renderSamples may grow WASM heap (sample format conversion) — refresh views
          this.updateBufferViews();
          console.log('[FurnaceDispatch Worklet] renderSamples called for platform', data.platformType, 'handle', chip.handle);
        } else {
          console.warn('[FurnaceDispatch Worklet] renderSamples SKIPPED: chip=', !!chip, 'wasm=', !!this.wasm, 'platform=', data.platformType);
        }
        break;
      }

      // Macro control
      case 'setMacrosEnabled': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.setMacrosEnabled(chip.handle, data.enabled ? 1 : 0);
        }
        break;
      }

      case 'clearMacros': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.clearMacros(chip.handle, data.insIndex);
        }
        break;
      }

      case 'releaseMacros': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.releaseMacros(chip.handle, data.chan);
        }
        break;
      }

      // Compatibility flags — send to ALL chips when no platformType specified
      case 'setCompatFlags': {
        if (this.wasm && data.flags) {
          const heapBuffer = this.getHeapBuffer();
          if (heapBuffer) {
            const flags = data.flags instanceof Uint8Array ? data.flags : new Uint8Array(data.flags);
            const dataPtr = this.module._malloc(flags.length);
            const heap = new Uint8Array(heapBuffer, dataPtr, flags.length);
            heap.set(flags);
            if (data.platformType !== undefined) {
              // Send to specific chip
              const chip = this.getChip(data.platformType);
              if (chip) this.wasm.setCompatFlags(chip.handle, dataPtr, flags.length);
            } else {
              // Send to ALL chips
              for (const chip of this.chips.values()) {
                this.wasm.setCompatFlags(chip.handle, dataPtr, flags.length);
              }
            }
            this.module._free(dataPtr);
          }
        }
        break;
      }

      case 'setCompatFlag': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.setCompatFlag(chip.handle, data.flagIndex ?? data.flagId, data.value);
        }
        break;
      }

      case 'resetCompatFlags': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.resetCompatFlags(chip.handle);
        }
        break;
      }

      case 'setTickRate':
        this.tickRate = data.hz || 60.0;
        this.samplesPerTick = sampleRate / this.tickRate;
        // Update tick rate on all active chips
        for (const chip of this.chips.values()) {
          if (this.wasm) this.wasm.setTickRate(chip.handle, this.tickRate);
        }
        // Also update sequencer divider if active
        if (this.sequencerActive && this.wasm) {
          this.wasm.seqSetDivider(this.tickRate);
        }
        break;

      case 'setChipFlags': {
        const chip = this.getChip(data.platformType);
        // An empty string means the chip's defaults; only a chip that never had flags can skip it.
        if (chip && this.wasm && (data.flagsStr || chip.flagsStr)) {
          chip.flagsStr = data.flagsStr;
          const heapBuffer = this.getHeapBuffer();
          if (heapBuffer) {
            // Manual UTF-8 encode (TextEncoder not available in AudioWorkletGlobalScope)
            const str = data.flagsStr;
            const encoded = [];
            for (let ci = 0; ci < str.length; ci++) {
              let code = str.charCodeAt(ci);
              if (code < 0x80) { encoded.push(code); }
              else if (code < 0x800) { encoded.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F)); }
              else { encoded.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F)); }
            }
            const dataPtr = this.module._malloc(encoded.length + 1);
            const heap = new Uint8Array(heapBuffer, dataPtr, encoded.length + 1);
            heap.set(encoded);
            heap[encoded.length] = 0; // null terminate
            this.wasm.setFlags(chip.handle, dataPtr, encoded.length);
            this.module._free(dataPtr);
          }
        }
        break;
      }

      case 'setTuning': {
        if (this.wasm && data.tuning !== undefined) {
          if (data.platformType !== undefined) {
            const chip = this.getChip(data.platformType);
            if (chip) this.wasm.setTuning(chip.handle, data.tuning);
          } else {
            // Apply to all chips (tuning is a song-level setting)
            for (const chip of this.chips.values()) {
              this.wasm.setTuning(chip.handle, data.tuning);
            }
          }
        }
        break;
      }

      case 'setMixVolumes': {
        // Pre-compute per-chip L/R volumes from masterVol, systemVol[], systemPan[].
        // Matches upstream Furnace playback.cpp nextBuf() formula:
        //   vol = systemVol[chip] * postAmp * masterVol
        //   L *= min(1, 1 - pan) * min(1, 1 + panFR)
        //   R *= min(1, 1 + pan) * min(1, 1 + panFR)
        this.masterVol = data.masterVol ?? 1.0;
        this.chipVolL = {};
        this.chipVolR = {};
        const chipIds = data.chipIds || [];
        const sysVols = data.systemVol || [];
        const sysPans = data.systemPan || [];
        const sysPanFRs = data.systemPanFR || [];
        for (let i = 0; i < chipIds.length; i++) {
          const pType = chipIds[i];   // chip key
          const sysVol = sysVols[i] ?? 1.0;
          const postAmp = POST_AMP[pType & 0xffff] ?? 1.0;
          const baseVol = sysVol * postAmp * this.masterVol;
          const pan = sysPans[i] ?? 0.0;
          const panFR = sysPanFRs[i] ?? 0.0;
          this.chipVolL[pType] = baseVol * Math.min(1.0, 1.0 - pan) * Math.min(1.0, 1.0 + panFR);
          this.chipVolR[pType] = baseVol * Math.min(1.0, 1.0 + pan) * Math.min(1.0, 1.0 + panFR);
        }
        break;
      }

      case 'mute': {
        // A message with a platform names a channel of that chip; one without
        // (the mixer's) names a channel of the song, counted across its chips.
        // The chip's mute flags are sized to its own channel count (GB: bool
        // isMuted[4]), so a channel the chip does not have must never reach it:
        // the mixer sends all 16 of its channels, and the writes past the end
        // of a 4-channel chip's array silenced or garbled the song.
        const target = this.resolveMuteTarget(data.platformType, data.chan);
        if (target && this.wasm) {
          this.wasm.mute(target.chip.handle, target.local, data.mute ? 1 : 0);
          // Kept for the dub send: not every chip writes silence to a muted
          // channel's scope ring (GB mutes through NR51 panning only), and the send reads it.
          if (!target.chip.muted) target.chip.muted = new Uint8Array(target.chip.numChannels);
          target.chip.muted[target.local] = data.mute ? 1 : 0;
          // Also mute in sequencer to block NOTE_ON retriggering
          if (this.wasm.seqSetMute) {
            this.wasm.seqSetMute(target.seqChan, data.mute ? 1 : 0);
          }
        }
        break;
      }

      // --- Per-channel effect isolation ---
      case 'addIsolation': {
        const { slotIndex, channelMask, only, without } = data;
        if (slotIndex >= 0 && slotIndex < 4) {
          this.isolationSlots[slotIndex] = { channelMask, only: only ? new Set(only) : null, without: without ? new Set(without) : null };
          this.port.postMessage({ type: 'isolationReady', slotIndex, channelMask });
        }
        break;
      }

      case 'removeIsolation': {
        if (data.slotIndex >= 0 && data.slotIndex < 4) {
          this.isolationSlots[data.slotIndex] = null;
        }
        break;
      }

      case 'updateIsolationMask': {
        if (data.slotIndex >= 0 && data.slotIndex < 4 && this.isolationSlots[data.slotIndex]) {
          this.isolationSlots[data.slotIndex].channelMask = data.channelMask;
        }
        break;
      }

      case 'dubChannelEnable': {
        const ch = data.channel ?? data.val?.channel;
        if (typeof ch === 'number' && ch >= 0 && ch < 32) {
          this.dubChannelEnabled[ch] = true;
        }
        break;
      }
      case 'dubChannelDisable': {
        const ch = data.channel ?? data.val?.channel;
        if (typeof ch === 'number' && ch >= 0 && ch < 32) {
          this.dubChannelEnabled[ch] = false;
        }
        break;
      }
      case 'dubChannelDisableAll': {
        for (let i = 0; i < 32; i++) this.dubChannelEnabled[i] = false;
        break;
      }
      case 'diagDub': {
        const active = [];
        for (let i = 0; i < 32; i++) if (this.dubChannelEnabled[i]) active.push(i);
        this.port.postMessage({
          type: 'diagDub',
          activeChannels: active,
          activeCount: active.length,
          chipCount: this.chips.size,
          totalChannels: [...this.chips.values()].reduce((sum, c) => sum + c.numChannels, 0),
        });
        break;
      }

      case 'diagIsolation': {
        const activeSlots = this.isolationSlots
          .map((s, i) => s ? { slot: i, mask: '0x' + s.channelMask.toString(16) } : null)
          .filter(Boolean);
        this.port.postMessage({
          type: 'diagIsolation',
          slots: activeSlots,
          chipCount: this.chips.size,
          totalChannels: [...this.chips.values()].reduce((sum, c) => sum + c.numChannels, 0)
        });
        break;
      }

      case 'reset': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.reset(chip.handle);
        }
        break;
      }

      case 'forceIns': {
        const chip = this.getChip(data.platformType);
        if (chip && this.wasm) {
          this.wasm.forceIns(chip.handle);
        }
        break;
      }

      // ── Sequencer messages ──────────────────────────────
      case 'seqLoadSong': {
        if (!this.wasm) { this.port.postMessage({ type: 'seqLoaded', result: -1 }); break; }
        this._noteStarts = null; // meter note-start counts restart per song
        // Reset sequencer state before loading (avoids stale dispatch handle crashes)
        this.sequencerActive = false;
        this.wasm.seqLoadSong(data.numChannels, data.patLen, data.ordersLen);
        // Link sequencer to first chip's dispatch handle
        if (this.chips.size > 0) {
          const firstChip = this.chips.values().next().value;
          this.wasm.seqSetDispatchHandle(firstChip.handle);
        }
        this.wasm.seqSetSampleRate(sampleRate);
        this.wasm.seqSetDivider(this.tickRate);
        this.sequencerActive = true;
        this.port.postMessage({ type: 'seqLoaded', result: 0 });
        break;
      }
      case 'seqSetEffectCols': {
        if (this.wasm) this.wasm.seqSetEffectCols(data.ch, data.effectCols);
        break;
      }
      case 'seqPlay': {
        if (this.wasm) this.wasm.seqPlay(data.order || 0, data.row || 0);
        this._postedSeqPos = -1;
        break;
      }
      case 'seqStop': {
        if (this.wasm && this.sequencerActive) this.wasm.seqStop();
        this.sequencerActive = false;
        // Tell the main thread to wipe the per-channel scope store so the
        // visualizer draws clean channels immediately. Pairs with the
        // sequencerActive gate on the periodic send path.
        this.port.postMessage({ type: 'oscilloscopeClear' });
        this._oscStream?.discontinue();
        this._oscReadPos = null;
        break;
      }
      case 'enableCmdLog': {
        this._cmdLogEnabled = !!data.enable;
        if (this.wasm && this.wasm.cmdLogEnable) {
          this.wasm.cmdLogEnable(this._cmdLogEnabled ? 1 : 0);
        }
        break;
      }
      case 'setRegCapture': {
        this.setRegCapture(!!data.enable);
        break;
      }
      case 'seqSeek': {
        if (this.wasm) this.wasm.seqSeek(data.order, data.row);
        this._postedSeqPos = -1;
        break;
      }
      case 'seqSetExtClock': {
        if (this.wasm?.seqSetExtClock) this.wasm.seqSetExtClock(data.on ? 1 : 0);
        this.extRows = [];
        break;
      }
      case 'seqExtRow': {
        // Another player (libopenmpt) owns the clock. The row waits for its audio time `at`
        // (process() below), so the chip and the module's samples start it in the same block.
        (this.extRows ||= []).push(data);
        break;
      }
      case 'seqSetCell': {
        if (this.wasm) this.wasm.seqSetCell(data.ch, data.pat, data.row, data.col, data.val);
        break;
      }
      case 'seqSetOrder': {
        if (this.wasm) this.wasm.seqSetOrder(data.ch, data.pos, data.patIdx);
        break;
      }
      case 'seqSetSpeed': {
        if (this.wasm) this.wasm.seqSetSpeed(data.speed1, data.speed2);
        break;
      }
      case 'seqSetSpeedPattern': {
        if (this.wasm && this.module && data.values && data.values.length > 0) {
          const len = Math.min(data.values.length, 16);
          const ptr = this.module._malloc(len * 2); // uint16_t
          // Use getHeapBuffer() — HEAPU8 may be undefined after memory growth
          const heapBuf = this.getHeapBuffer();
          if (!heapBuf) break;
          const heap16 = new Uint16Array(heapBuf);
          for (let i = 0; i < len; i++) {
            heap16[(ptr >> 1) + i] = data.values[i];
          }
          this.wasm.seqSetSpeedPattern(ptr, len);
          this.module._free(ptr);
        }
        break;
      }
      case 'seqSetArpLen': {
        if (this.wasm) this.wasm.seqSetArpLen(data.arpLen || 1);
        break;
      }
      case 'seqSetTempo': {
        if (this.wasm) this.wasm.seqSetTempo(data.virtualN || 150, data.virtualD || 150);
        break;
      }
      case 'seqSetCompatFlags': {
        if (this.wasm) this.wasm.seqSetCompatFlags(data.flags || 0, data.flagsExt || 0, data.pitchSlideSpeed || 4);
        break;
      }
      case 'seqSetGrooveEntry': {
        if (this.wasm && this.module && data.values && data.values.length > 0) {
          // Allocate temp buffer in WASM memory for the groove values
          const len = Math.min(data.len || data.values.length, 16);
          const ptr = this.module._malloc(len * 2); // uint16_t
          // Use getHeapBuffer() — HEAPU8 may be undefined after memory growth
          const heapBuf = this.getHeapBuffer();
          if (!heapBuf) { this.module._free(ptr); break; }
          const heap16 = new Uint16Array(heapBuf);
          for (let i = 0; i < len; i++) {
            heap16[(ptr >> 1) + i] = data.values[i] || 6;
          }
          this.wasm.seqSetGrooveEntry(data.index || 0, ptr, len);
          this.module._free(ptr);
        }
        break;
      }
      case 'seqSetChannelChip': {
        if (this.wasm) {
          this.wasm.seqSetChannelChip(data.channel || 0, data.chipId || 0, data.subIdx || 0);
          // Set per-channel dispatch handle for multi-chip routing
          if (data.handle && this.wasm.seqSetChannelDispatch) {
            this.wasm.seqSetChannelDispatch(data.channel || 0, data.handle);
          }
        }
        break;
      }
      case 'seqSetRepeatPattern': {
        if (this.wasm) this.wasm.seqSetRepeatPattern(data.repeat ? 1 : 0);
        break;
      }

      case 'dispose':
        this.cleanup();
        break;
    }
  }

  async initModule(sr, wasmBinary, jsCode) {
    try {
      this.cleanup();

      // Load JS module via Function constructor
      if (jsCode && !globalThis.createFurnaceDispatch) {
        console.log('[FurnaceDispatch Worklet] Loading JS module...');

        if (typeof globalThis.URL === 'undefined') {
          globalThis.URL = class URL {
            constructor(path) { this.href = path; }
          };
        }

        const wrappedCode = jsCode + '\nreturn createFurnaceDispatch;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.createFurnaceDispatch = result;
          console.log('[FurnaceDispatch Worklet] JS module loaded');
        } else {
          throw new Error('Failed to load JS module: got ' + typeof result);
        }
      }

      if (typeof globalThis.createFurnaceDispatch !== 'function') {
        throw new Error('createFurnaceDispatch factory not available');
      }

      // Intercept WebAssembly.instantiate to capture WASM memory
      // (Emscripten doesn't export HEAPF32/wasmMemory on Module)
      let capturedMemory = null;
      const origInstantiate = WebAssembly.instantiate;
      WebAssembly.instantiate = async function(...args) {
        const result = await origInstantiate.apply(this, args);
        const instance = result.instance || result;
        if (instance.exports) {
          for (const value of Object.values(instance.exports)) {
            if (value instanceof WebAssembly.Memory) {
              capturedMemory = value;
              break;
            }
          }
        }
        return result;
      };

      // Initialize WASM module
      const config = {};
      if (wasmBinary) {
        config.wasmBinary = wasmBinary;
      }
      // Prevent Emscripten from using URL() to locate files (not available in WorkletGlobalScope)
      config.locateFile = (path) => path;
      // Capture printf output from WASM and forward to main thread
      const self = this;
      config.print = (text) => {
        self.port.postMessage({ type: 'debug', msg: `[WASM] ${text}` });
      };
      config.printErr = (text) => {
        self.port.postMessage({ type: 'debug', msg: `[WASM ERR] ${text}` });
      };

      try {
        this.module = await globalThis.createFurnaceDispatch(config);
      } finally {
        WebAssembly.instantiate = origInstantiate;
      }

      // Store captured WASM memory for HEAPF32 access
      if (!this.module.HEAPF32 && !this.module.wasmMemory && capturedMemory) {
        this.module.wasmMemory = capturedMemory;
      }

      console.log('[FurnaceDispatch Worklet] WASM loaded, HEAPF32:', !!this.module.HEAPF32,
        'wasmMemory:', !!this.module.wasmMemory, 'captured:', !!capturedMemory);

      // Call global init
      this.module._furnace_init(sr || sampleRate);

      // Wrap exported functions for convenience
      this.wasm = {
        create: this.module._furnace_dispatch_create,
        destroy: this.module._furnace_dispatch_destroy,
        reset: this.module._furnace_dispatch_reset,
        cmd: this.module._furnace_dispatch_cmd,
        tick: this.module._furnace_dispatch_tick,
        render: this.module._furnace_dispatch_render,
        setIsoMask: this.module._furnace_dispatch_set_iso_mask,
        renderIso: this.module._furnace_dispatch_render_iso,
        getNumChannels: this.module._furnace_dispatch_get_num_channels,
        getOscNeedle: this.module._furnace_dispatch_get_osc_needle,
        getOscData: this.module._furnace_dispatch_get_osc_data,
        readOsc: this.module._furnace_dispatch_read_osc,
        mute: this.module._furnace_dispatch_mute,
        setCompatFlag: this.module._furnace_dispatch_set_compat_flag,
        setTickRate: this.module._furnace_dispatch_set_tick_rate,
        setTuning: this.module._furnace_dispatch_set_tuning,
        setFlags: this.module._furnace_dispatch_set_flags,
        setGBInstrument: this.module._furnace_dispatch_set_gb_instrument,
        setWavetable: this.module._furnace_dispatch_set_wavetable,
        forceIns: this.module._furnace_dispatch_force_ins,
        poke: this.module._furnace_dispatch_poke,
        // Full instrument setters for all chip types
        setFMInstrument: this.module._furnace_dispatch_set_fm_instrument,
        setC64Instrument: this.module._furnace_dispatch_set_c64_instrument,
        setNESInstrument: this.module._furnace_dispatch_set_nes_instrument,
        setSNESInstrument: this.module._furnace_dispatch_set_snes_instrument,
        setN163Instrument: this.module._furnace_dispatch_set_n163_instrument,
        setFDSInstrument: this.module._furnace_dispatch_set_fds_instrument,
        setAmigaInstrument: this.module._furnace_dispatch_set_amiga_instrument,
        setMultiPCMInstrument: this.module._furnace_dispatch_set_multipcm_instrument,
        setES5506Instrument: this.module._furnace_dispatch_set_es5506_instrument,
        setESFMInstrument: this.module._furnace_dispatch_set_esfm_instrument,
        setWaveSynth: this.module._furnace_dispatch_set_wavesynth,
        setMacro: this.module._furnace_dispatch_set_macro,
        setInstrumentFull: this.module._furnace_dispatch_set_instrument_full,
        loadIns2: this.module._furnace_dispatch_load_ins2,
        setSample: this.module._furnace_dispatch_set_sample,
        renderSamples: this.module._furnace_dispatch_render_samples,
        sampleMem: this.module._furnace_dispatch_sample_mem,
        regPool: this.module._furnace_dispatch_reg_pool,
        samplePos: this.module._furnace_dispatch_sample_pos,
        memCompo: this.module._furnace_dispatch_mem_compo,
        // Macro control functions
        setMacrosEnabled: this.module._furnace_dispatch_set_macros_enabled,
        clearMacros: this.module._furnace_dispatch_clear_macros,
        releaseMacros: this.module._furnace_dispatch_release_macros,
        // Compatibility flags
        setCompatFlags: this.module._furnace_dispatch_set_compat_flags,
        resetCompatFlags: this.module._furnace_dispatch_reset_compat_flags,
        // Sequencer API
        seqLoadSong: this.module._furnace_seq_load_song,
        seqSetCell: this.module._furnace_seq_set_cell,
        seqSetOrder: this.module._furnace_seq_set_order,
        seqSetEffectCols: this.module._furnace_seq_set_effect_cols,
        seqPlay: this.module._furnace_seq_play,
        seqStop: this.module._furnace_seq_stop,
        seqSeek: this.module._furnace_seq_seek,
        seqSetSpeed: this.module._furnace_seq_set_speed,
        seqSetSpeedPattern: this.module._furnace_seq_set_speed_pattern,
        seqSetTempo: this.module._furnace_seq_set_tempo,
        seqSetArpLen: this.module._furnace_seq_set_arp_len,
        seqSetGroove: this.module._furnace_seq_set_groove,
        seqSetGrooveEntry: this.module._furnace_seq_set_groove_entry,
        seqSetRepeatPattern: this.module._furnace_seq_set_repeat_pattern,
        seqSetCompatFlags: this.module._furnace_seq_set_compat_flags,
        seqSetChannelChip: this.module._furnace_seq_set_channel_chip,
        seqSetChannelDispatch: this.module._furnace_seq_set_channel_dispatch,
        seqSetPatLen: this.module._furnace_seq_set_pat_len,
        seqSetDispatchHandle: this.module._furnace_seq_set_dispatch_handle,
        seqSetSampleRate: this.module._furnace_seq_set_sample_rate,
        seqSetDivider: this.module._furnace_seq_set_divider,
        seqGetDivider: this.module._furnace_seq_get_divider,
        seqSetMute: this.module._furnace_seq_set_mute,
        seqTick: this.module._furnace_seq_tick,
        seqGetKeyHit: this.module._furnace_seq_get_key_hit,
        seqGetChanLevel: this.module._furnace_seq_get_chan_level,
        seqGetChanIns: this.module._furnace_seq_get_chan_ins,
        seqSetExtClock: this.module._furnace_seq_set_ext_clock,
        seqExtRow: this.module._furnace_seq_ext_row,
        seqGetOrder: this.module._furnace_seq_get_order,
        seqGetRow: this.module._furnace_seq_get_row,
        seqIsPlaying: this.module._furnace_seq_is_playing,
        // Command log for automation capture
        cmdLogEnable: this.module._furnace_cmd_log_enable,
        cmdLogCount: this.module._furnace_cmd_log_count,
        cmdLogGet: this.module._furnace_cmd_log_get,
        cmdLogClear: this.module._furnace_cmd_log_clear,
        // Register-write capture (DivDispatch::getRegisterWrites; drains on read)
        regDump: this.module._furnace_dispatch_reg_dump,
        regWrites: this.module._furnace_dispatch_reg_writes,
      };
      this._regCapture = null;
      this._cmdLogEnabled = false;
      this._cmdLogPollCounter = 0;

      // Allocate audio output buffers in WASM memory (shared scratch for render)
      this.outputPtrL = this.module._malloc(this.bufferSize * 4);
      this.outputPtrR = this.module._malloc(this.bufferSize * 4);

      // Oscilloscope readback buffer (int16), big enough for one read of the
      // whole 65536-sample ring.
      this.oscPtrOut = this.module._malloc(65536 * 2);

      this.samplesPerTick = (sr || sampleRate) / this.tickRate;
      this.updateBufferViews();

      this.initialized = true;
      this.wasmCrashed = false;
      this.port.postMessage({ type: 'ready' });
      console.log('[FurnaceDispatch Worklet] Ready');

      // Process any pending messages
      const pending = this.pendingMessages;
      this.pendingMessages = [];
      for (const msg of pending) {
        this.handleMessage(msg);
      }
    } catch (error) {
      console.error('[FurnaceDispatch Worklet] Init error:', error);
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  // `chipKey` is the platform type for a song's first chip of that type and
  // platform + slot * 0x10000 for the second, third... (Furnace disCont[]: one
  // dispatch per system, so two AY-3-8910 systems are two chips).
  createChip(chipKey, sr) {
    const platformType = chipKey & 0xffff;
    if (this.wasmCrashed) {
      console.warn('[FurnaceDispatch Worklet] Ignoring createChip — WASM module crashed');
      this.port.postMessage({ type: 'error', message: 'Cannot create chip: WASM module crashed. Reload the page.' });
      return;
    }
    // If same platform chip already exists, reuse it (Furnace pattern: disCont[] reuse)
    if (this.chips.has(chipKey)) {
      const existing = this.chips.get(chipKey);
      // Reuse existing chip — no log (can happen 4-5x per song load)
      this.port.postMessage({
        type: 'chipCreated',
        handle: existing.handle,
        numChannels: existing.numChannels,
        platformType: chipKey
      });
      return;
    }

    // Create new chip dispatch instance
    const handle = this.wasm.create(platformType, sr);

    if (handle <= 0) {
      console.error('[FurnaceDispatch Worklet] Failed to create platform:', platformType);
      this.port.postMessage({ type: 'error', message: 'Failed to create dispatch for platform ' + platformType });
      return;
    }

    const numChannels = this.wasm.getNumChannels(handle);
    this.chips.set(chipKey, {
      handle,
      numChannels,
      platformType,
      key: chipKey,
    });

    this.tickAccumulator = 0;

    // A chip made while a register capture runs (the song was never played
    // before Record) is dumped from its first tick, like the chips that existed.
    if (this._regCapture && this.wasm.regDump) this.wasm.regDump(handle, 1);

    // Set tick rate
    this.wasm.setTickRate(handle, this.tickRate);

    // A new chip starts on Furnace's default compat flags (DivCompatFlags::setDefaults:
    // linear pitch, pitch slide speed 4, ...); a song's own flags replace them before it plays.

    console.log('[FurnaceDispatch Worklet] Created platform', platformType,
                'handle', handle, 'channels', numChannels,
                'total chips:', this.chips.size);

    this.port.postMessage({
      type: 'chipCreated',
      handle: handle,
      numChannels: numChannels,
      platformType: chipKey
    });
  }

  getHeapBuffer() {
    // Get WASM memory buffer from multiple sources
    if (this.module.HEAPU8) return this.module.HEAPU8.buffer;
    if (this.module.HEAPF32) return this.module.HEAPF32.buffer;
    if (this.module.wasmMemory) return this.module.wasmMemory.buffer;
    return null;
  }

  setGBInstrument(handle, insIndex, insData) {
    if (!insData || !this.module) return;

    const heapBuffer = this.getHeapBuffer();
    if (!heapBuffer) return;

    // insData is a Uint8Array from the main thread
    const dataLen = insData.length;
    const dataPtr = this.module._malloc(dataLen);
    const heap = new Uint8Array(heapBuffer, dataPtr, dataLen);
    heap.set(insData);

    this.wasm.setGBInstrument(handle, insIndex, dataPtr, dataLen);
    this.module._free(dataPtr);
  }

  setWavetable(handle, waveIndex, waveData) {
    if (!waveData || !this.module) return;

    const heapBuffer = this.getHeapBuffer();
    if (!heapBuffer) return;

    const dataLen = waveData.length;
    const dataPtr = this.module._malloc(dataLen);
    const heap = new Uint8Array(heapBuffer, dataPtr, dataLen);
    heap.set(waveData);

    this.wasm.setWavetable(handle, waveIndex, dataPtr, dataLen);
    this.module._free(dataPtr);
  }

  /**
   * Generic instrument data setter for all chip types.
   * @param {string} wasmFuncName - Name of the WASM function to call
   * @param {number} handle - Dispatch handle for the target chip
   * @param {number} index - Instrument or sample index
   * @param {Uint8Array} data - Binary data to send
   */
  setInstrumentData(wasmFuncName, handle, index, data) {
    if (!data || !this.module || !this.wasm[wasmFuncName]) {
      console.warn('[FurnaceDispatch Worklet] Missing:', wasmFuncName, 'or data');
      return;
    }

    const heapBuffer = this.getHeapBuffer();
    if (!heapBuffer) return;

    const dataLen = data.length;
    const dataPtr = this.module._malloc(dataLen);
    const heap = new Uint8Array(heapBuffer, dataPtr, dataLen);
    heap.set(data);

    this.wasm[wasmFuncName](handle, index, dataPtr, dataLen);
    this.module._free(dataPtr);
    // Heap may have grown during malloc/WASM call — refresh buffer views
    this.updateBufferViews();

    console.log('[FurnaceDispatch Worklet]', wasmFuncName, 'handle:', handle, 'index:', index, 'size:', dataLen);
  }

  /** Hand each isolation slot's channels of this chip to C++ (only on change). */
  syncIsoMasks(chip, chipOff) {
    if (!chip.isoMasks) { chip.isoMasks = [0, 0, 0, 0]; chip.isoSlots = [null, null, null, null]; }
    for (let s = 0; s < 4; s++) {
      const slot = this.isolationSlots[s];
      let mask = 0;
      if (slot) {
        for (let ch = 0; ch < chip.numChannels; ch++) {
          const g = chipOff + ch;
          if (g < 32 && (slot.channelMask & (1 << g))) mask |= 1 << ch;
        }
      }
      mask >>>= 0;
      if (mask === chip.isoMasks[s] && (mask === 0 || slot === chip.isoSlots[s])) continue;
      chip.isoMasks[s] = mask;
      chip.isoSlots[s] = slot;
      // A slot limited to instruments carries a channel while it plays one of them: C++ decides at each note.
      let carries = 0;
      if (mask !== 0 && (slot.only || slot.without)) {
        carries = this.module._malloc(257);
        const heap = new Uint8Array(this.getHeapBuffer(), carries, 257); // by instrument number + 1, -1 = no note yet
        for (let ins = -1; ins < 256; ins++) heap[ins + 1] = (!slot.only || slot.only.has(ins)) && !slot.without?.has(ins) ? 1 : 0;
      }
      this.wasm.setIsoMask(chip.handle, s, mask, carries);
      if (carries) this.module._free(carries);
    }
  }

  updateBufferViews() {
    if (!this.module || !this.outputPtrL) return;

    // Try multiple sources for WASM memory buffer
    const wasmMem = this.module.wasmMemory;
    const heapBuffer = this.module.HEAPF32
      ? this.module.HEAPF32.buffer
      : (wasmMem ? wasmMem.buffer : null);
    if (!heapBuffer) return;

    // Detect heap growth: buffer reference changes, OR existing views are detached
    const needsUpdate = this.lastHeapBuffer !== heapBuffer
      || !this.outputBufferL
      || (this.outputBufferL.buffer && this.outputBufferL.buffer.byteLength === 0);

    if (needsUpdate) {
      this.outputBufferL = new Float32Array(heapBuffer, this.outputPtrL, this.bufferSize);
      this.outputBufferR = new Float32Array(heapBuffer, this.outputPtrR, this.bufferSize);
      this.lastHeapBuffer = heapBuffer;
    }
  }

  /**
   * Stream every chip channel's oscilloscope samples since the last read
   * (worklets/channel-stream.js) — the scopes draw the newest of them, and
   * the per-channel role classifiers need them unbroken. The rings run at
   * 65536 samples per second whatever the chip; each read takes the samples
   * every channel has advanced by, from where it stopped last time.
   */
  /** Current scope-ring index of every channel of a chip (-1 = no scope). */
  readOscNeedles(chip) {
    if (!this.wasm.getOscNeedle) return null;
    const out = new Int32Array(chip.numChannels);
    for (let ch = 0; ch < chip.numChannels; ch++) out[ch] = this.wasm.getOscNeedle(chip.handle, ch);
    return out;
  }

  /**
   * Write one channel's output for this block into a send, from the scope
   * samples (65536 Hz) its single render produced, resampled to numSamples.
   * Never renders: the chip's clock must advance once per block.
   */
  readOscSend(chip, ch, outL, outR, volL, volR, numSamples) {
    const from = chip.dubNeedleFrom[ch];
    if (from < 0 || !this.wasm.readOsc) return;
    const to = this.wasm.getOscNeedle(chip.handle, ch);
    const n = (to - from) & 0xffff;
    if (n === 0 || n > 32768) return;
    this.wasm.readOsc(chip.handle, ch, to, this.oscPtrOut, n);
    const heapBuffer = this.getHeapBuffer();
    if (!heapBuffer) return;
    const src = new Int16Array(heapBuffer, this.oscPtrOut, n);
    const step = n / numSamples;
    for (let i = 0; i < numSamples; i++) {
      const v = src[Math.min(n - 1, Math.floor(i * step))] / 32768;
      outL[i] = v * volL;
      outR[i] = v * volR;
    }
  }

  readOscilloscopeData() {
    if (this.chips.size === 0 || !this.wasm || !this.module || !globalThis.DevilboxChannelStream) return;
    if (!this.wasm.readOsc) return;

    const chans = [];
    for (const chip of this.chips.values()) {
      for (let ch = 0; ch < chip.numChannels; ch++) chans.push({ handle: chip.handle, ch });
    }
    if (chans.length === 0) return;
    this._oscStream ||= new globalThis.DevilboxChannelStream(this.port, 65536);

    const now = chans.map((c) => this.wasm.getOscNeedle(c.handle, c.ch));
    const from = this._oscReadPos;
    if (!from || from.length !== chans.length) {
      this._oscReadPos = now;            // first read: start from here
      this._oscStream.discontinue();
      return;
    }
    // A needle of -1 is a channel the chip keeps no scope for (ZX beeper
    // channels 2-6, OPN extended-3 operators, ...): it never advances, so it
    // must not hold back the others; it streams silence.
    // A channel the chip does not render (an idle ES5506 voice, ...) keeps a frozen needle: same rule.
    const moved = now.map((v, i) => v >= 0 && ((v - from[i]) & 0xffff) > 0);
    let n = Infinity;
    for (let i = 0; i < chans.length; i++) if (moved[i]) n = Math.min(n, (now[i] - from[i]) & 0xffff);
    if (!(n > 0) || n === Infinity) return;
    if (n > 32768) {                     // more than half the ring: lost track
      this._oscReadPos = now;
      this._oscStream.discontinue();
      return;
    }

    const heapBuffer = this.getHeapBuffer();
    if (!heapBuffer) return;
    const views = [];
    for (let i = 0; i < chans.length; i++) {
      if (!moved[i]) { views.push(new Int16Array(n)); continue; }
      const end = (from[i] + n) & 0xffff;
      this.wasm.readOsc(chans[i].handle, chans[i].ch, end, this.oscPtrOut, n);
      views.push(new Int16Array(heapBuffer, this.oscPtrOut, n).slice());
      from[i] = end;
    }
    this._oscStream.writeInt16(views, n);
  }

  cleanup() {
    if (this.module) {
      // Destroy all chip dispatch instances
      for (const chip of this.chips.values()) {
        if (this.wasm) this.wasm.destroy(chip.handle);
      }
      this.chips.clear();

      const free = this.module._free;
      if (free) {
        if (this.outputPtrL) free(this.outputPtrL);
        if (this.outputPtrR) free(this.outputPtrR);
        if (this.oscPtrOut) free(this.oscPtrOut);
      }
    }

    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.oscPtrOut = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this.oscBufferOut = null;
    this.wasm = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
    this.scheduledCommands = [];
  }

  process(inputs, outputs, parameters) {
    if (!this.initialized || this.chips.size === 0 || !this.wasm || this.wasmCrashed) {
      return true;
    }

    const output = outputs[0];
    if (!output || output.length === 0) {
      return true;
    }

    const outputL = output[0];
    const outputR = output[1] || output[0];
    const numSamples = Math.min(outputL.length, this.bufferSize);

    // Check for WASM memory growth
    this.updateBufferViews();

    if (!this.outputBufferL || !this.outputBufferR) {
      return true;
    }

    // Zero output before mixing — outside try-block so a per-chip crash
    // doesn't silence all other chips (they still mix into a clean buffer).
    outputL.fill(0);
    outputR.fill(0);

    try {
      // --- Process scheduled commands at sample-accurate positions ---
      // Sort by time so earliest commands execute first
      if (this.scheduledCommands.length > 0) {
        this.scheduledCommands.sort((a, b) => a.time - b.time);
        const blockEnd = currentTime + numSamples / sampleRate;
        // Execute all commands scheduled for this audio block (or past-due)
        while (this.scheduledCommands.length > 0 && this.scheduledCommands[0].time <= blockEnd) {
          const sc = this.scheduledCommands.shift();
          const chip = this.getChip(sc.platformType);
          if (chip && this.wasm) {
            this.wasm.cmd(chip.handle, sc.cmd, sc.chan, sc.val1, sc.val2);
          }
        }
      }

      // Tick all chips in lock-step, then render the full block.
      // Ticking first ensures macro/envelope state is current before rendering.
      // (Furnace nextBuf pattern: tick → render samplesPerTick, but we tick per
      // process() block for stability — the 128-sample granularity is close enough
      // for most use cases without risking audio thread overload.)
      // External clock: start each named row in the block that holds its audio time.
      while (this.extRows?.length && this.wasm.seqExtRow && !(this.extRows[0].at > currentTime + numSamples / sampleRate)) {
        const r = this.extRows.shift();
        this.wasm.seqExtRow(r.order, r.row, r.ticks);
        if (r.tickRate > 0) {
          this.wasm.seqSetDivider(r.tickRate);
          this.tickRate = r.tickRate;
          this.samplesPerTick = sampleRate / this.tickRate;
        }
        this.tickAccumulator = this.samplesPerTick - numSamples; // first tick of the row: this block
      }
      this.tickAccumulator += numSamples;
      while (this.tickAccumulator >= this.samplesPerTick) {
        if (this.sequencerActive && this.wasm.seqIsPlaying && this.wasm.seqIsPlaying()) {
          try {
            const pos = this.wasm.seqTick();
            // Channel meters: count note starts (keyHit clears at each tick's start).
            if (this.wasm.seqGetKeyHit) {
              const ns = this._noteStarts || (this._noteStarts = new Array(64).fill(0));
              for (let c = 0; c < ns.length; c++) if (this.wasm.seqGetKeyHit(c)) ns[c]++;
            }
            // FF (stop song) or the last loop stopped the sequencer: the transport must stop too.
            if (!this.wasm.seqIsPlaying()) this.port.postMessage({ type: 'seqEnded' });
            this._lastSeqOrder = (pos >> 16) & 0xFFFF;
            this._lastSeqRow = pos & 0xFFFF;
            // Post the row in the block it starts: every tick of this block runs before the block
            // renders, so the row's audio enters the graph at block start (currentTime).
            // shortcut: a jump back onto the same order+row is not re-posted (seqTick has no row-start
            // flag); expose one from the C++ sequencer if a one-row loop ever needs its hybrid notes.
            if (pos !== this._postedSeqPos && this.wasm.seqIsPlaying()) {
              this._postedSeqPos = pos;
              this.port.postMessage({
                type: 'seqPosition',
                order: this._lastSeqOrder,
                row: this._lastSeqRow,
                audioTime: currentTime
              });
            }
            if (this.wasm.seqGetDivider) {
              const newDiv = this.wasm.seqGetDivider();
              if (newDiv > 0 && newDiv !== this.tickRate) {
                this.tickRate = newDiv;
                this.samplesPerTick = sampleRate / this.tickRate;
              }
            }
          } catch (e) {
            console.error('[FurnaceDispatch] seqTick WASM trap:', e);
            this.sequencerActive = false;
            this.wasmCrashed = true;
            for (const chip of this.chips.values()) {
              try { this.wasm.destroy(chip.handle); } catch { /* already broken */ }
            }
            this.chips.clear();
            this.port.postMessage({ type: 'error', message: 'WASM sequencer crashed: ' + (e.message || e) });
          }
        }
        // Tick position inside this block, relative to capture start
        const regCap = this._regCapture;
        const tickSample = regCap
          ? regCap.samples + Math.max(0, Math.round(numSamples - this.tickAccumulator + this.samplesPerTick))
          : 0;
        for (const chip of this.chips.values()) {
          try {
            this.wasm.tick(chip.handle);
            if (regCap) this.drainRegWrites(chip, tickSample);
          } catch { /* skip bad chip */ }
        }
        this.tickAccumulator -= this.samplesPerTick;
      }
      // ~47 Hz channel meter report: per-channel volume while a note holds, plus note-start counts.
      if (this.sequencerActive && this._noteStarts && this.wasm.seqGetChanLevel && (this._meterBlocks = (this._meterBlocks || 0) + 1) % 8 === 0) {
        const levels = new Array(this._noteStarts.length);
        for (let c = 0; c < levels.length; c++) levels[c] = this.wasm.seqGetChanLevel(c);
        this.port.postMessage({ type: 'chLevels', levels, noteStarts: this._noteStarts.slice(), audioTime: currentTime });
      }
      if (this._regCapture) {
        this._regCapture.samples += numSamples;
        this.flushRegCapture();
      }

      // Drain command log periodically and post to main thread
      if (this._cmdLogEnabled && this.wasm.cmdLogCount) {
        this._cmdLogPollCounter++;
        if (this._cmdLogPollCounter >= 10) {
          this._cmdLogPollCounter = 0;
          this.drainCmdLog();
        }
      }

      // Check if any isolation slots are active
      const hasIsolation = this.isolationSlots.some(s => s !== null);

      // Isolation slot outputs collect every chip's share of the slot below.
      if (hasIsolation) {
        for (let s = 0; s < 4; s++) {
          const slotOutput = outputs[s + 1];
          if (!slotOutput || slotOutput.length === 0) continue;
          slotOutput[0].fill(0);
          if (slotOutput[1]) slotOutput[1].fill(0);
        }
      }

      const DUB_OUTPUT_BASE = 5;  // must match ChannelRoutedEffects.ts
      const hasDub = this.dubChannelEnabled && this.dubChannelEnabled.some(Boolean);

      // Compute per-chip channel offsets (globalCh = chipOffset + localCh)
      const chipOffsets = new Map();
      let channelOffset = 0;
      for (const [pType, chip] of this.chips) {
        chipOffsets.set(pType, channelOffset);
        channelOffset += chip.numChannels;
      }

      // Render each chip and mix into main output with postAmp scaling.
      // Isolated channels play on the chip's isolation shadows (C++ mutes
      // them on the chip itself), each rendered once into its slot output.
      for (const chip of this.chips.values()) {
        const chipOff = chipOffsets.get(chip.key) || 0;
        try {
          if (this.wasm.setIsoMask) this.syncIsoMasks(chip, chipOff);

          // Dub sends read this block's slice of each channel's scope ring,
          // so note where every ring stands before the one render.
          if (hasDub) chip.dubNeedleFrom = this.readOscNeedles(chip);
          this.wasm.render(chip.handle, this.outputPtrL, this.outputPtrR, numSamples);
          this.updateBufferViews();
          const volL = this.chipVolL[chip.key] ?? (POST_AMP[chip.platformType] ?? 1.0);
          const volR = this.chipVolR[chip.key] ?? (POST_AMP[chip.platformType] ?? 1.0);
          for (let i = 0; i < numSamples; i++) {
            outputL[i] += this.outputBufferL[i] * volL;
            outputR[i] += this.outputBufferR[i] * volR;
          }

          if (hasIsolation && this.wasm.renderIso) {
            for (let s = 0; s < 4; s++) {
              const slotOutput = outputs[s + 1];
              if (!chip.isoMasks || !chip.isoMasks[s] || !slotOutput || slotOutput.length === 0) continue;
              const slotL = slotOutput[0];
              const slotR = slotOutput[1] || slotOutput[0];
              this.wasm.renderIso(chip.handle, s, this.outputPtrL, this.outputPtrR, numSamples);
              this.updateBufferViews();
              for (let i = 0; i < numSamples; i++) {
                slotL[i] += this.outputBufferL[i] * volL;
                slotR[i] += this.outputBufferR[i] * volR;
              }
            }
          }
        } catch (chipErr) {
          if (!this._badChips) this._badChips = new Set();
          if (!this._badChips.has(chip.platformType)) {
            this._badChips.add(chip.platformType);
            const msg = `WASM render error for platform ${chip.platformType}: ${chipErr.message || chipErr}`;
            this.port.postMessage({ type: 'error', message: msg });
          }
        }
      }

      // --- Per-channel dub sends ---
      // A chip renders exactly once per block: every render advances its
      // clock, so a second "solo" render played the song at double speed and
      // split the blocks between the main output and the send (heard as
      // time-stretch + flange, bruno_time.fur). The send instead reads the
      // channel's own output from the scope ring the one render just filled.
      if (hasDub) {
        for (let globalCh = 0; globalCh < 32; globalCh++) {
          if (!this.dubChannelEnabled[globalCh]) continue;

          const slotOutput = outputs[DUB_OUTPUT_BASE + globalCh];
          if (!slotOutput || slotOutput.length === 0) continue;
          const slotL = slotOutput[0];
          const slotR = slotOutput[1] || slotOutput[0];
          slotL.fill(0);
          slotR.fill(0);

          // Find the chip that owns globalCh and its local index
          let targetChip = null;
          let targetLocalCh = -1;
          for (const chip of this.chips.values()) {
            const chipOff = chipOffsets.get(chip.key) || 0;
            if (globalCh >= chipOff && globalCh < chipOff + chip.numChannels) {
              targetChip = chip;
              targetLocalCh = globalCh - chipOff;
              break;
            }
          }
          if (!targetChip || !targetChip.dubNeedleFrom) continue;
          // A user-muted (or not soloed) channel feeds no dub send: the dub bus reaches the mix.
          if (targetChip.muted && targetChip.muted[targetLocalCh]) continue;
          const dubVolL = this.chipVolL[targetChip.key] ?? (POST_AMP[targetChip.platformType] ?? 1.0);
          const dubVolR = this.chipVolR[targetChip.key] ?? (POST_AMP[targetChip.platformType] ?? 1.0);
          this.readOscSend(targetChip, targetLocalCh, slotL, slotR, dubVolL, dubVolR, numSamples);
        }
      }

      // Clamp main output to ±1.0 (matches upstream Furnace clampSamples)
      for (let i = 0; i < numSamples; i++) {
        if (outputL[i] > 1.0) outputL[i] = 1.0;
        else if (outputL[i] < -1.0) outputL[i] = -1.0;
        if (outputR[i] > 1.0) outputR[i] = 1.0;
        else if (outputR[i] < -1.0) outputR[i] = -1.0;
      }

    } catch (e) {
      if (!this._errorReported) {
        this._errorReported = true;
        const msg = `WASM error in process (chips=${this.chips.size}): ${e.message || e}`;
        this.port.postMessage({ type: 'error', message: msg });
        console.error('[FurnaceDispatch Worklet]', msg);
      }
    }

    // Non-audio-critical: oscilloscope + position reporting (isolated from render)
    try {
      // Periodically send oscilloscope data (~30fps) — but ONLY while the
      // sequencer is active. Without the gate, the worklet's process() loop
      // keeps scraping the chip's internal buffers forever (AudioWorklets
      // can't really stop), forwarding phantom boundary transients to the
      // visualizer after stop. That's what was showing up as the "audio
      // pollution" spikes on the stopped scopes.
      this.oscSendCounter++;
      if (this.sequencerActive && this.oscSendCounter >= this.oscSendInterval) {
        this.oscSendCounter = 0;
        this.readOscilloscopeData();
      }
    } catch (e) {
      // Non-critical — don't kill audio over oscilloscope/position errors
      if (!this._nonAudioErrLogged) {
        this._nonAudioErrLogged = true;
        console.warn('[FurnaceDispatch Worklet] Non-audio error:', e.message || e);
      }
    }

    return true;
  }
}

registerProcessor('furnace-dispatch-processor', FurnaceDispatchProcessor);
