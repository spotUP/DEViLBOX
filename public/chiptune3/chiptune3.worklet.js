/*
	AudioWorklet: DrSnuggles
*/

import libopenmptPromise from './libopenmpt.worklet.js'

// consts
const OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT = 2
const OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH = 3

// vars
let libopenmpt

// init
// Suppress libopenmpt WASM stderr — "error loading file" is expected when OpenMPT
// tries Amiga/UADE formats before falling back, and floods the browser console.
libopenmptPromise({ print: () => {}, printErr: () => {} })
.then(res => {
	libopenmpt = res
	globalThis.__libopenmpt = res // tests read stackSave()

	if (!libopenmpt.stackSave) return
	// set libopenmpt version to display later
	let stack = libopenmpt.stackSave()
	libopenmpt.version = libopenmpt.UTF8ToString(libopenmpt._openmpt_get_string(asciiToStack('library_version')))
	libopenmpt.build = libopenmpt.UTF8ToString(libopenmpt._openmpt_get_string(asciiToStack('build')))
	libopenmpt.stackRestore(stack)

	warmUpLibopenmpt()
})
.catch(e => console.error(e))

//
// Helpers
//
function asciiToStack(str) {
	const stackStr = libopenmpt.stackAlloc(str.length + 1)			// DrS: needed to export in emscripten
	writeAsciiToMemory(str, stackStr)					// no longer in Emscripten, see below
	return stackStr
}
function writeAsciiToMemory(str,buffer,dontAddNull){for(let i=0;i<str.length;++i){libopenmpt.HEAP8[buffer++>>0]=str.charCodeAt(i)}if(!dontAddNull)libopenmpt.HEAP8[buffer>>0]=0}

// Set one libopenmpt ctl. Both strings live on the wasm stack only for the
// duration of the call: a stackAlloc without a matching stackRestore leaks
// stack space for the life of the wasm instance, and the pitch slider sends
// a setPitch + setTempo pair per input event, so a few thousand events
// overran the stack ("memory access out of bounds", 2026-10-19).
function ctlSet(modulePtr, key, value) {
	const stack = libopenmpt.stackSave()
	libopenmpt._openmpt_module_ctl_set(modulePtr, asciiToStack(key), asciiToStack(value))
	libopenmpt.stackRestore(stack)
}

/**
 * Seek a module to `frames` frames into a row. The count comes from
 * openmpt_module_get_row_frames, never from a difference of
 * position_seconds: that clock keeps growing when the song loops while a seek
 * returns the time of the row's first visit, so the difference was whole
 * passes of the song, rendered on the audio thread (sound died for minutes).
 */
function joinRowAt(modulePtr, order, row, frames, leftPtr, rightPtr) {
	libopenmpt._openmpt_module_set_position_order_row(modulePtr, order, row)
	if (!leftPtr || !rightPtr) return
	while (frames > 0) {
		const n = libopenmpt._openmpt_module_read_float_stereo(modulePtr, sampleRate, Math.min(RENDER_QUANTUM, frames), leftPtr, rightPtr)
		if (n <= 0) break
		frames -= n
	}
}

/**
 * Render one block, held inside the Play Pattern loop (order slots `loop.start`..`loop.end`, null = none).
 * The first row past the loop starts somewhere in the block: the block is cut there, on that sample, and goes on
 * with the first row of the loop. The main thread used to seek back when it heard of the wrong row, two or more
 * blocks late: every pass was that much too long and began with a blip of the next pattern.
 * `beforeTail` puts back what a seek resets (a slot's channel mask).
 */
function renderInLoop(modulePtr, frames, leftPtr, rightPtr, loop, beforeTail) {
	const got = libopenmpt._openmpt_module_read_float_stereo(modulePtr, sampleRate, frames, leftPtr, rightPtr)
	if (!loop || got <= 0) return got
	const order = libopenmpt._openmpt_module_get_current_order(modulePtr)
	if (order >= loop.start && order <= loop.end) return got
	const over = Math.min(got, libopenmpt._openmpt_module_get_row_frames(modulePtr))
	libopenmpt._openmpt_module_set_position_order_row(modulePtr, loop.start, 0)
	if (over <= 0) return got
	if (beforeTail) beforeTail()
	const at = (got - over) * 4
	return got - over + libopenmpt._openmpt_module_read_float_stereo(modulePtr, sampleRate, over, leftPtr + at, rightPtr + at)
}

// The selected order-list subsong's start: song end loops there, not to the restart position
// (-1 = the restart position). Every instance gets it so slots wrap with the main module.
function setLoopStart(modulePtr, order) {
	if (libopenmpt._openmpt_module_set_loop_start_order) libopenmpt._openmpt_module_set_loop_start_order(modulePtr, order)
}

// Tempo / pitch factor (typed BPM, pitch slider, scratch) on one instance. Every instance gets
// them: a slot left at 1 kept the audible song at the old tempo while the main module (which
// drives the grid) slowed down (BPM typed with the dub deck on, 2026-12-18).
function setPlayFactors(modulePtr, config) {
	if (!libopenmpt.stackSave) return
	ctlSet(modulePtr, 'play.tempo_factor', config.tempoFactor.toString())
	ctlSet(modulePtr, 'play.pitch_factor', config.pitchFactor.toString())
}

// Every module instance (main, isolation slot, dub slot, oscilloscope copy)
// renders through the A1200 resampler model.
function setAmigaResampler(modulePtr) {
	if (!libopenmpt.stackSave) return
	const stack = libopenmpt.stackSave()
	libopenmpt._openmpt_module_ctl_set(modulePtr, asciiToStack('render.resampler.emulate_amiga'), asciiToStack('1'))
	libopenmpt._openmpt_module_ctl_set(modulePtr, asciiToStack('render.resampler.emulate_amiga_type'), asciiToStack('a1200'))
	libopenmpt.stackRestore(stack)
}

// The empty one-pattern XM the tracker engine sends for a synth-only song
// (OpenMPT 1.33 writer, 187 bytes).
const WARMUP_XM_HEX =
	'457874656e646564204d6f64756c653a2020202020202020202020202020202020202020201a4f70656e4d505420312e33332e30302e3233202004011500000001000000040001000000000006007d00000900000000400000005354504d2e4250520400040000002e4d50520400100000002e4d4d500400040000002e5657430400230033015657534c0400230033012e415053040030000000565453560400300000002e46534d1100010702000001f8ffff1f40270400010022'

// The first module libopenmpt creates after the wasm loads costs ~41 ms
// (measured with the real wasm: later creates take ~4 ms), and its first
// render ~4 ms against 0.1 ms. That one-time cost used to land in the 'play'
// handler of the first song after a page load: the handler runs on the audio
// thread, so every processor missed its deadline and the first play dropped
// out (DX7 song, reported 2026-10-15). Pay it here instead, at boot, while
// nothing is audible: create, configure and render one module the same way
// play() does, then throw it away. An XM is used because that is what the
// engine sends; a MOD warm-up still left ~10 ms on the first XM create.
function warmUpLibopenmpt() {
	const t0 = Date.now()
	let frames = 0
	try {
		const bytes = new Uint8Array(WARMUP_XM_HEX.length / 2)
		for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(WARMUP_XM_HEX.substr(i * 2, 2), 16)
		const filePtr = libopenmpt._malloc(bytes.length)
		libopenmpt.HEAPU8.set(bytes, filePtr)
		let extPtr = 0
		let modulePtr = 0
		if (libopenmpt._openmpt_module_ext_create_from_memory) {
			extPtr = libopenmpt._openmpt_module_ext_create_from_memory(filePtr, bytes.length, 0, 0, 0, 0, 0, 0, 0)
			if (extPtr) modulePtr = libopenmpt._openmpt_module_ext_get_module(extPtr)
		}
		if (!modulePtr) modulePtr = libopenmpt._openmpt_module_create_from_memory(filePtr, bytes.length, 0, 0, 0)
		libopenmpt._free(filePtr)
		if (modulePtr) {
			setAmigaResampler(modulePtr)
			libopenmpt._openmpt_module_set_repeat_count(modulePtr, -1)
			const leftPtr = libopenmpt._malloc(4 * 128)
			const rightPtr = libopenmpt._malloc(4 * 128)
			for (let i = 0; i < 4; i++) {
				frames += libopenmpt._openmpt_module_read_float_stereo(modulePtr, sampleRate, 128, leftPtr, rightPtr)
			}
			libopenmpt._free(leftPtr)
			libopenmpt._free(rightPtr)
			if (extPtr) libopenmpt._openmpt_module_ext_destroy(extPtr)
			else libopenmpt._openmpt_module_destroy(modulePtr)
		}
	} catch (e) {
		console.warn('[libopenmpt] warm-up failed', e)
	}
	// Read by the regression test and handy in a worklet debugger.
	globalThis.__libopenmptWarmup = { frames, ms: Date.now() - t0 }
}


//
// Processor
//
/**
 * A copy of a MOD file with the data of every sample `plays` refuses set to zero, or null when the
 * bytes are not a plain MOD. libopenmpt's own instrument mute is exact for XM, IT and S3M, but in a
 * MOD it changes how the next sample on the channel is swapped in (micro15-goto80: 0.29 off the mix).
 */
const silenceModSamples = (buffer, plays) => {
	if (buffer.byteLength < 1084) return null
	const out = new Uint8Array(buffer.slice(0))
	const tag = String.fromCharCode(...out.subarray(1080, 1084))
	const channels = /^(M\.K\.|M!K!|M&K!|N\.T\.|FLT4)$/.test(tag) ? 4
		: tag === 'FLT8' || tag === 'OCTA' || tag === 'CD81' ? 8
		: Number(/^(\d)CHN$/.exec(tag)?.[1] ?? /^(\d\d)C[HN]$/.exec(tag)?.[1] ?? 0)
	if (!channels) return null
	let at = 1084 + (Math.max(...out.subarray(952, 1080)) + 1) * channels * 256
	const length = (id) => (out[id * 30 + 12] << 8 | out[id * 30 + 13]) * 2
	let total = 0
	for (let id = 1; id <= 31; id++) total += length(id)
	if (at + total > out.length) return null
	for (let id = 1; id <= 31; id++) {
		const end = at + length(id)
		if (!plays(id)) out.fill(0, at, end)
		at = end
	}
	return out.buffer
}

/**
 * Mute, in one module instance, every instrument `plays` refuses, and unmute the rest. libopenmpt reads the mute
 * when a note starts, so a note already ringing plays on. False when this build has no instrument mute.
 */
const muteInstruments = (extPtr, plays) => {
	const INTERACTIVE_STRUCT_SIZE = 64
	const ifacePtr = libopenmpt._malloc(INTERACTIVE_STRUCT_SIZE)
	libopenmpt.HEAPU8.fill(0, ifacePtr, ifacePtr + INTERACTIVE_STRUCT_SIZE)
	const stack = libopenmpt.stackSave()
	const ok = libopenmpt._openmpt_module_ext_get_interface(extPtr, asciiToStack('interactive'), ifacePtr, INTERACTIVE_STRUCT_SIZE)
	libopenmpt.stackRestore(stack)
	// set_instrument_mute_status (i32,i32,i32)->i32
	const func = ok ? new DataView(libopenmpt.HEAPU8.buffer).getUint32(ifacePtr + 48, true) : 0
	libopenmpt._free(ifacePtr)
	if (!func) return false
	const mute = libopenmpt.wasmTable.get(func)
	// The call answers 0 past the last instrument.
	for (let id = 1; mute(extPtr, id - 1, plays(id) ? 0 : 1); id++);
	return true
}

// Maximum number of isolation slots for per-channel effect routing.
// Output 0 = main mix, outputs 1..MAX = isolation slots.
const MAX_ISOLATION_SLOTS = 16
// A slot that sounds no instrument of the module rests (is not rendered) once its
// output has been exactly zero for this many quanta (1 s at 48 kHz): a hybrid song
// whose samples are all replaced by synths rendered 15 silent module copies,
// 98 ms of every audio-thread second.
// shortcut: a note of a just-replaced instrument still ringing at exactly zero for 1 s is taken as ended.
const SLOT_REST_AFTER_QUANTA = 375
// Modules owed to a playing song (buildOwedStep_) are parsed one per this many quanta (0.1 s), so the output
// buffer refills between two parses.
const OWED_BUILD_QUANTA = 40
// Per-channel dub sends — lazily allocated secondary instances that solo
// one channel each and render into output[DUB_OUTPUT_BASE + ch].
// Must match DUB_OUTPUT_BASE + MAX_DUB_CHANNELS in ChannelRoutedEffects.ts.
const DUB_OUTPUT_BASE = 1 + MAX_ISOLATION_SLOTS
const MAX_DUB_CHANNELS = 32
// Frames per render quantum: what the worklet hands process() and what the
// output lead is counted in.
const RENDER_QUANTUM = 128
/** Argument count per applyEdits opcode (see applyEdits_). */
const EDIT_OP_ARGS = { 1: 9, 2: 2, 3: 1, 4: 2, 5: 1, 6: 1, 7: 1 }
/**
 * Display gain that shows one libopenmpt voice at full height: 1 / the L+R level a full-scale sample at full volume
 * reaches. OpenMPT scales every voice by nMasterVol = 2 * samplePreAmp * 128 / PreAmpTable[channels / 2]
 * (Sndmix.cpp, global pre-amp 128), and that voice peaks at nMasterVol / 256 (measured: a full-scale square in a
 * 4-channel MOD sums to 0.685, nMasterVol 170.7). The pre-amp is per format: MOD 256 / channels clamped 32..128
 * (Load_med.cpp: MED 32), so an 8-channel MED voice peaks at 0.25 and drew at a quarter of a MOD voice's height.
 * shortcut: other formats take OpenMPT's default pre-amp 48 (IT/S3M header mix volume and MMD2 volAdjust are not
 * read); model them if their scopes read low.
 */
const OSC_PREAMP_TABLE = [0x60, 0x60, 0x60, 0x70, 0x80, 0x88, 0x90, 0x98, 0xA0, 0xA4, 0xA8, 0xAC, 0xB0, 0xB4, 0xB8, 0xBC]
function oscVoiceGain_(modulePtr, channels) {
	let type = ''
	if (libopenmpt.UTF8ToString && modulePtr) {
		const stack = libopenmpt.stackSave()
		type = libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_metadata(modulePtr, asciiToStack('type')))
		libopenmpt.stackRestore(stack)
	}
	const nch = Math.min(Math.max(channels, 1), 31)
	const preAmp = type === 'mod' ? Math.min(Math.max(Math.floor(256 / nch), 32), 128) : type === 'med' ? 32 : 48
	const masterVol = (2 * preAmp * 128) / OSC_PREAMP_TABLE[nch >> 1]
	return 256 / masterVol
}

// Per-channel oscilloscope instances: each is a full module copy rendered every quantum.
const MAX_OSC_CHANNELS = 32
const OSC_MEMORY_BUDGET = 96 * 1024 * 1024

/** How many channels get a scope instance: bounded by MAX_OSC_CHANNELS and the module copies' memory. */
function oscCount_(size, channels) {
	return Math.min(channels, MAX_OSC_CHANNELS, Math.max(1, Math.floor(OSC_MEMORY_BUDGET / Math.max(1, size))))
}

function sameBytes_(x, y) {
	const a = new Uint8Array(x), b = new Uint8Array(y)
	if (a.length !== b.length) return false
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
	return true
}

class MPT extends AudioWorkletProcessor {
	constructor(options) {
		super()
		this.port.onmessage = this.handleMessage_.bind(this)
		this.paused = false
		this.config = {
			repeatCount: -1,		// -1 = play endless, 0 = play once, do not repeat
			stereoSeparation: 100,	// percents
			interpolationFilter: 0,	// https://lib.openmpt.org/doc/group__openmpt__module__render__param.html
			loopStartOrder: -1,		// song end loops to this order (selected order-list subsong); -1 = restart position
			tempoFactor: 1,			// play.tempo_factor of every instance
			pitchFactor: 1,			// play.pitch_factor of every instance
		}
		this.patternLoop = null	// Play Pattern: { start, end } order slots, null = play the song
		this.channels = 0
		this.lastStateRow = -1
		this.lastStateOrder = -1
		// Per-channel effect isolation: secondary module instances that render
		// only specific channels. All share the same process() call for perfect sync.
		this.isolationSlots = new Array(MAX_ISOLATION_SLOTS).fill(null)
		// Per-channel dub sends — one secondary module instance per active dub
		// channel, soloing that channel and rendering into output[DUB_OUTPUT_BASE+ch].
		// Lazy: only populated for channels the UI has toggled on (amount > 0).
		this.dubSlots = new Array(MAX_DUB_CHANNELS).fill(null)
		this.moduleBuffer = null  // Cached ArrayBuffer for creating isolation instances
		// Module instruments a synth replaced: no instance sounds their sample (setSilentInstruments_).
		this.silentInstruments = []
		// Dual mute mask tracking: user mute/solo vs isolation exclusion.
		// The effective main mask = userMuteMask & ~isolatedBits.
		this.userMuteMask = 0xFFFFFFFF  // all channels active (no user mute)
		// Mixer fader per channel, on top of the song's own volumes; missing = 1.
		this.channelGains = []
		this.isolatedBits = 0            // no channels isolated
		this._diagCounter = 0
		// Output lead (see applyLead_): whole render quanta every output lags
		// behind the module, the same lag in seconds, one ring per output
		// index, and which outputs this render wrote.
		this._leadQuanta = 0
		this._leadSec = 0
		this._leadRings = {}
		this._leadScratch = null
		this._leadTouched = new Uint8Array(DUB_OUTPUT_BASE + MAX_DUB_CHANNELS)
		// Per-channel oscilloscope: one module instance per channel, soloed from creation
		this.oscModules = null  // [{ modulePtr, extPtr, leftPtr, rightPtr }] indexed by channel
		this.oscGain = 1        // display gain for one voice, set with the scope instances (oscVoiceGain_)
		this.oscEnabled = false
		this.oscSnapshots = null // Int16Array[] per channel, each 256 samples
		this.oscWritePos = null  // number[] per channel write cursor
		this.oscLastSendTime = 0
	}

	process(inputList, outputList, parameters) {
		// A processor lives until process() returns false: 'dispose' ends it.
		if (this.disposed) return false
		// Why-silent bookkeeping. A hard-zero master with the transport still
		// ticking has cost two debugging sessions: every gain downstream reads
		// sane, so the answer is in here, and there was no way to ask. One
		// integer per render, read back via 'diagState'.
		this._renderCount = (this._renderCount || 0) + 1
		if (!this.modulePtr) {
			this._silentReason = 'no-module'
			// Stopped, so nothing of this engine is audible: the one place a
			// scope parse (~39 ms, ~15 quanta for a 28-channel XM) may run.
			this.buildParkedOscStep_()
			return true
		}
		if (!this.leftPtr || !this.rightPtr) { this._silentReason = 'no-buffers'; return true }
		this.buildOwedStep_()
		if (this.paused) { this._silentReason = 'paused'; this.applyLead_(outputList); return true }

		const left = outputList[0][0]
		const right = outputList[0][1]

		const actualFramesPerChunk = renderInLoop(this.modulePtr, left.length, this.leftPtr, this.rightPtr, this.patternLoop)
		if (actualFramesPerChunk == 0) {
			//this.paused = true
			// modulePtr will be 0 on openmpt: error: openmpt_module_read_float_stereo: ERROR: module * not valid or other openmpt error
			const error = !this.modulePtr
			if (error) {
				this.port.postMessage({cmd:'err',val:'Process'})
			} else {
				this.port.postMessage({cmd:'end'})
			}
			this.applyLead_(outputList) // the last quanta of the song are still in the rings
			return true
		}

		left.set(libopenmpt.HEAPF32.subarray(this.leftPtr / 4, this.leftPtr / 4 + actualFramesPerChunk))
		right.set(libopenmpt.HEAPF32.subarray(this.rightPtr / 4, this.rightPtr / 4 + actualFramesPerChunk))
		this._leadTouched[0] = 1

		// Sampled RMS of what the module actually produced. Distinguishes
		// "rendering silence" (mask killed every channel at the source) from
		// "rendering audio that something downstream swallowed" — the two
		// cases look identical from the main thread. Every 16th render.
		if ((this._renderCount & 15) === 0) {
			let acc = 0
			for (let i = 0; i < left.length; i++) acc += left[i] * left[i]
			this._lastRenderRms = Math.sqrt(acc / left.length)
			this._silentReason = this._lastRenderRms > 1e-7 ? null : 'module-rendered-silence'
		}

		// post progress
		// 	openmpt_module_get_current_order

		let msg = {
			cmd: 'pos',
			pos: libopenmpt._openmpt_module_get_position_seconds(this.modulePtr),
			// pos in song
			order: libopenmpt._openmpt_module_get_current_order(this.modulePtr),
			pattern: libopenmpt._openmpt_module_get_current_pattern(this.modulePtr),
			row: libopenmpt._openmpt_module_get_current_row(this.modulePtr),
			// When this row's audio reaches the output: the lead rings hold
			// it back _leadSec after the module rendered it. A row that starts
			// inside this block is stamped with its own first sample.
			audioTime: currentTime + this._leadSec
				+ Math.max(0, actualFramesPerChunk - libopenmpt._openmpt_module_get_row_frames(this.modulePtr)) / sampleRate,
			// Speed/tempo for tick-level synth effect processing
			speed: libopenmpt._openmpt_module_get_current_speed(this.modulePtr),
			tempo: libopenmpt._openmpt_module_get_current_tempo(this.modulePtr),
		}

		// Per-channel VU levels (mono max of L/R)
		if (this.channels > 0) {
			const chLevels = new Float32Array(this.channels)
			for (let i = 0; i < this.channels; i++) {
				const l = libopenmpt._openmpt_module_get_current_channel_vu_left(this.modulePtr, i)
				const r = libopenmpt._openmpt_module_get_current_channel_vu_right(this.modulePtr, i)
				chLevels[i] = Math.max(l, r)
			}
			msg.chLevels = chLevels
		}

		// Per-channel state — sent once per row change
		// Layout per channel: [note, instrument, volcmd, vol, effect, param]
		const curRow = msg.row
		const curOrder = msg.order
		if (curRow !== this.lastStateRow || curOrder !== this.lastStateOrder) {
			this.lastStateRow = curRow
			this.lastStateOrder = curOrder

			// Extract per-channel pattern data at current position using existing API
			// get_pattern_row_channel_command(pattern, row, channel, command_index):
			//   0=note, 1=instrument, 2=volcmd, 3=vol, 4=effect, 5=param
			if (this.channels > 0 && libopenmpt._openmpt_module_get_pattern_row_channel_command) {
				const pat = msg.pattern
				const row = msg.row
				const chState = new Float64Array(this.channels * 6)
				for (let i = 0; i < this.channels; i++) {
					const base = i * 6
					chState[base + 0] = libopenmpt._openmpt_module_get_pattern_row_channel_command(this.modulePtr, pat, row, i, 0) // note
					chState[base + 1] = libopenmpt._openmpt_module_get_pattern_row_channel_command(this.modulePtr, pat, row, i, 1) // instrument
					chState[base + 2] = libopenmpt._openmpt_module_get_pattern_row_channel_command(this.modulePtr, pat, row, i, 2) // volcmd
					chState[base + 3] = libopenmpt._openmpt_module_get_pattern_row_channel_command(this.modulePtr, pat, row, i, 3) // vol
					chState[base + 4] = libopenmpt._openmpt_module_get_pattern_row_channel_command(this.modulePtr, pat, row, i, 4) // effect
					chState[base + 5] = libopenmpt._openmpt_module_get_pattern_row_channel_command(this.modulePtr, pat, row, i, 5) // param
				}
				msg.chState = chState
			}
		}

		this.port.postMessage( msg )

		// Render isolation slots directly to worklet outputs[1..4]
		for (let s = 0; s < MAX_ISOLATION_SLOTS; s++) {
			const slot = this.isolationSlots[s]
			if (!slot || !slot.modulePtr || !slot.leftPtr || !slot.rightPtr) continue
			if (slot.rest === 2) continue // sounds no instrument: its output stays zero
			const outSlot = outputList[s + 1]
			if (!outSlot || !outSlot[0] || !outSlot[1]) continue

			// Re-apply mute + volume EVERY render to guard against loop/seek resets
			const mask = () => this.applyChannelIsolation_(slot.extPtr, slot.muteFunc, slot.volumeFunc, slot.channelMask)
			mask()

			const bufLen = left.length // same size as main output
			const frames = renderInLoop(slot.modulePtr, bufLen, slot.leftPtr, slot.rightPtr, this.patternLoop, mask)
			if (frames > 0) {
				const sl = libopenmpt.HEAPF32.subarray(slot.leftPtr / 4, slot.leftPtr / 4 + frames)
				const sr = libopenmpt.HEAPF32.subarray(slot.rightPtr / 4, slot.rightPtr / 4 + frames)
				outSlot[0].set(sl)
				outSlot[1].set(sr)
				// The main module always renders every channel; what a slot produced is taken
				// out of the main output here. Main + slots is the full mix in every quantum by
				// construction, whatever state the slot's replayer is in: a slot made mid-song
				// lacks the notes struck earlier, and those simply stay in the main output until
				// the slot carries them (MASTERFX-RETARGET-DROPOUT). Masking the channels out of
				// the main replayer instead dropped them until both replayers agreed.
				for (let i = 0; i < frames; i++) { left[i] -= sl[i]; right[i] -= sr[i] }
				this._leadTouched[s + 1] = 1
				if (slot.rest === 1) {
					let zero = true
					for (let i = 0; i < frames; i++) if (sl[i] !== 0 || sr[i] !== 0) { zero = false; break }
					slot.quiet = zero ? slot.quiet + 1 : 0
					if (slot.quiet >= SLOT_REST_AFTER_QUANTA) slot.rest = 2
				}
			}
		}

		// Render per-channel dub sends into outputs[5..36]. Each dub slot is a
		// secondary module instance that solos one channel. Inactive slots leave
		// their output untouched — Web Audio guarantees zero-fill of unwritten
		// output buffers, so silent channels cost nothing in the render path.
		for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
			const slot = this.dubSlots[ch]
			if (!slot || !slot.modulePtr || !slot.leftPtr || !slot.rightPtr) continue
			const outIdx = DUB_OUTPUT_BASE + ch
			const outSlot = outputList[outIdx]
			if (!outSlot || !outSlot[0] || !outSlot[1]) continue

			// Solo channel `ch` — all other channels muted in this instance.
			// Re-apply every render in case a loop/seek reset cleared the mute.
			const soloMask = (1 << ch) & this.userMuteMask
			const mask = () => this.applyChannelIsolation_(slot.extPtr, slot.muteFunc, slot.volumeFunc, soloMask)
			mask()

			const bufLen = left.length
			const frames = renderInLoop(slot.modulePtr, bufLen, slot.leftPtr, slot.rightPtr, this.patternLoop, mask)
			if (frames > 0) {
				outSlot[0].set(libopenmpt.HEAPF32.subarray(slot.leftPtr / 4, slot.leftPtr / 4 + frames))
				outSlot[1].set(libopenmpt.HEAPF32.subarray(slot.rightPtr / 4, slot.rightPtr / 4 + frames))
				this._leadTouched[outIdx] = 1
			}
		}

		this.applyLead_(outputList)

		// Periodic diagnostic logging (every ~2 seconds at 48kHz/128 = 375 renders/sec)
		if (this.isolatedBits && ++this._diagCounter >= 750) {
			this._diagCounter = 0
			const numSlots = this.isolationSlots.filter(Boolean).length
			const effMainMask = this.userMuteMask & ~this.isolatedBits
			// Compute RMS of main output to verify it's not silent
			let mainRms = 0
			for (let i = 0; i < left.length; i++) mainRms += left[i] * left[i]
			mainRms = Math.sqrt(mainRms / left.length)
			this.port.postMessage({
				cmd: 'isolationDiag',
				isolatedBits: this.isolatedBits,
				userMuteMask: this.userMuteMask,
				effectiveMainMask: effMainMask,
				channels: this.channels,
				activeSlots: numSlots,
				slotMasks: this.isolationSlots.map(s => s ? s.channelMask : null),
				mainRms: mainRms.toFixed(6),
			})
		}

		// Per-channel oscilloscope capture (one single-channel instance per channel)
		if (this.oscEnabled && this.oscModules) {
			this.captureOscChannel_()
		}

		return true // def. needed for Chrome
	}

	// Output lead. Every output index lags _leadQuanta render quanta behind
	// the module: the 'pos' message of a row (stamped currentTime + _leadSec)
	// reaches the main thread before that row is heard, so a hybrid song's
	// synth notes are scheduled ahead of their time instead of at it (the
	// first note's main-thread hop and voice build ate its attack: a click).
	// Each output has its own ring, so isolation slots and dub sends stay
	// sample-aligned with the main mix. A ring is made when its output is
	// first written and dropped once it has flushed; an output not written
	// this render (a removed slot) pushes the silence Web Audio zero-filled.
	applyLead_(outputList) {
		const n = this._leadQuanta
		const touched = this._leadTouched
		if (!n) { touched.fill(0); return }
		for (let idx = 0; idx < outputList.length; idx++) {
			let ring = this._leadRings[idx]
			if (!ring && !touched[idx]) continue
			const out = outputList[idx]
			if (!out || !out[0] || !out[1]) continue
			const len = out[0].length
			if (!ring || ring.l.length !== n * len) {
				ring = this._leadRings[idx] = { i: 0, live: 0, l: new Float32Array(n * len), r: new Float32Array(n * len) }
			}
			if (!this._leadScratch || this._leadScratch.length !== len) this._leadScratch = new Float32Array(len)
			const scratch = this._leadScratch
			const off = ring.i * len
			scratch.set(ring.l.subarray(off, off + len)); ring.l.set(out[0], off); out[0].set(scratch)
			scratch.set(ring.r.subarray(off, off + len)); ring.r.set(out[1], off); out[1].set(scratch)
			ring.i = (ring.i + 1) % n
			if (touched[idx]) { ring.live = n; touched[idx] = 0 }
			else if (--ring.live <= 0) delete this._leadRings[idx]
		}
	}

	handleMessage_(msg) {
		//console.log('[Processor:Received]',msg.data)
		const v = msg.data.val
		switch (msg.data.cmd) {
			case 'config':
				Object.assign(this.config, v)
				// Apply stereo separation immediately to the running module
				if (v.stereoSeparation !== undefined && this.modulePtr) {
					libopenmpt._openmpt_module_set_render_param(this.modulePtr, OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT, v.stereoSeparation)
					this.forEachIsolationSlot_(s => {
						if (s.modulePtr) libopenmpt._openmpt_module_set_render_param(s.modulePtr, OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT, v.stereoSeparation)
					})
				}
				if (v.interpolationFilter !== undefined && this.modulePtr) {
					libopenmpt._openmpt_module_set_render_param(this.modulePtr, OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH, v.interpolationFilter)
					this.forEachIsolationSlot_(s => {
						if (s.modulePtr) libopenmpt._openmpt_module_set_render_param(s.modulePtr, OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH, v.interpolationFilter)
					})
				}
				if (v.loopStartOrder !== undefined && this.modulePtr) {
					setLoopStart(this.modulePtr, v.loopStartOrder)
					this.forEachIsolationSlot_(s => setLoopStart(s.modulePtr, v.loopStartOrder))
					this.seekOscModules_(m => setLoopStart(m, v.loopStartOrder))
				}
				break
			case 'play':
				this.play(v, false)
				break
			case 'load':
				// Create the module PAUSED. The main thread builds the channel
				// isolation slots and their effects, then sends 'unpause': the
				// first sample is rendered with every effect aimed at channels
				// already on its channels (2026-10-22, every Play distorted for
				// its first 1-3 rows). Slots added while paused inherit paused
				// and start with main from the same position.
				// 'loading' first: the main thread knows this build answers
				// 'load' and drops its old-build backstop, which raced a long
				// parse, re-created the module at order 0 and parsed it again.
				this.port.postMessage({ cmd: 'loading' })
				this.play(v, true, false)
				if (this.modulePtr) {
					this.channels = libopenmpt._openmpt_module_get_num_channels(this.modulePtr)
					this.meta(false)
					// The scopes cost one full module parse per channel (~21 ms
					// for a 4-channel sample XM). Built here, nothing of the song
					// is audible yet: the hybrid synth notes wait for this
					// module's positions, and main sits at 0, so no instance
					// renders to catch up. Built on an 'enableOsc' 150 ms into
					// the play, the parse blocked the audio thread over the
					// first notes of every Play (2026-10-23).
					// The scopes were built in the background after the song
					// opened ('prebuildOsc'), so this usually parses nothing. A
					// Play before that build finished parses only the rest here,
					// still silent: a channel without a scope instance stayed
					// dead for the whole play (owner 2026-12-18, channel 4 of a
					// 4-channel MOD), and no parse may run once the song sounds.
					this.createOscModule_()
				}
				this.port.postMessage({ cmd: 'playReady' })
				break
			case 'pause':
				this.paused = true
				this.forEachIsolationSlot_(s => { s.paused = true })
				break
			case 'unpause':
				this.paused = false
				this.forEachIsolationSlot_(s => { s.paused = false })
				break
			case 'togglePause':
				this.paused = !this.paused
				break
			case 'stop':
				this.teardownAllIsolation_()
				this.teardownAllDubSlots_()
				this.stop()
				break
			case 'dispose':
				this.teardownAllIsolation_()
				this.teardownAllDubSlots_()
				this.stop()
				this.destroyParkedOsc_()
				this.disposed = true
				break
			case 'meta':
				this.meta()
				break
			case 'repeatCount':
				this.config.repeatCount = v
				if (!this.modulePtr) return
				libopenmpt._openmpt_module_set_repeat_count(this.modulePtr, this.config.repeatCount)
				break
			case 'setPitch':
			case 'setTempo':
				this.config[msg.data.cmd === 'setTempo' ? 'tempoFactor' : 'pitchFactor'] = v
				if (!this.modulePtr) return
				setPlayFactors(this.modulePtr, this.config)
				this.forEachIsolationSlot_(sl => setPlayFactors(sl.modulePtr, this.config))
				this.seekOscModules_(m => setPlayFactors(m, this.config))
				break
			case 'selectSubsong':
				if (!this.modulePtr) return
				libopenmpt._openmpt_module_select_subsong(this.modulePtr, v)
				//this.meta()
				break
			case 'setPos':
				if (!this.modulePtr) return
				libopenmpt._openmpt_module_set_position_seconds(this.modulePtr, v)
				this.forEachIsolationSlot_(s => {
					libopenmpt._openmpt_module_set_position_seconds(s.modulePtr, v)
				})
				this.seekOscModules_(m => libopenmpt._openmpt_module_set_position_seconds(m, v))
				break
			case 'setLead':
				// Seconds of output lead, rounded up to whole render quanta.
				// Set per song by LibopenmptEngine.startWithCoordinator: the
				// hybrid lead, or 0 for a sample-only song.
				this._leadQuanta = v > 0 ? Math.ceil(v * sampleRate / RENDER_QUANTUM) : 0
				this._leadSec = this._leadQuanta * RENDER_QUANTUM / sampleRate
				this._leadRings = {}
				break
			case 'setPatternLoop':
				// v = { start, end } order slots, or null.
				this.patternLoop = v
				break
			case 'setOrderRow':
				if (!this.modulePtr) return
				libopenmpt._openmpt_module_set_position_order_row(this.modulePtr, v.o, v.r)
				this.forEachIsolationSlot_(s => {
					libopenmpt._openmpt_module_set_position_order_row(s.modulePtr, v.o, v.r)
				})
				this.seekOscModules_(m => libopenmpt._openmpt_module_set_position_order_row(m, v.o, v.r))
				break
			case 'hotReload':
				// Reload module data while preserving playback position.
				// If no module is loaded yet, load PAUSED so we don't accidentally
				// start playback (which would emit position=0 and steal the cursor).
				if (!this.modulePtr) { this.play(v, true); break }
				this.hotReload_(v)
				break
			case 'setSilentInstruments':
				// v = number[]: module instruments a synth plays instead of their sample.
				this.setSilentInstruments_(v)
				break
			case 'applyEdits':
				// Flat Int32 op list written into the running modules (no rebuild).
				if (!this.modulePtr) break
				this.applyEdits_(v)
				break
			case 'updateBuffer':
				// Edits were applied in place; keep only the stored song bytes current,
				// which slots and scope instances created later parse.
				if (!this.modulePtr) { this.play(v, true); break }
				this.moduleBuffer = v.slice ? v.slice(0) : new Int8Array(v).buffer
				break
			case 'setMuteMask':
				// User mute/solo mask — combine with isolation exclusion
				if (!this.modulePtr) break
				this.userMuteMask = v
				this.recomputeMainMask_()
				this.reapplyIsolationMasks_()
				break
			case 'setChannelGain':
				// Mixer fader. Main and slots take it alike: main is the full mix less what the slots rendered.
				this.channelGains[v.channel] = v.gain
				this.applyChannelGain_(this.modulePtr, v.channel)
				this.reapplyIsolationMasks_()
				this.dubSlots.forEach((slot) => { if (slot) this.applyChannelGain_(slot.modulePtr, v.channel) })
				break
			case 'addIsolation':
				// Create a secondary module instance for per-channel effect routing.
				// v = { slotIndex, channelMask, only?: number[], without?: number[] }: module
				// instrument numbers the slot plays, or leaves to an instrument slot.
				this.addIsolationSlot_(v.slotIndex, v.channelMask, v.only, v.without)
				break
			case 'removeIsolation':
				// Destroy an isolation slot. v = { slotIndex: number }
				this.removeIsolationSlot_(v.slotIndex)
				break
			case 'updateIsolationMask':
				// Change which channels an isolation slot renders.
				// v = { slotIndex: number, channelMask: number }
				this.updateIsolationMask_(v.slotIndex, v.channelMask)
				break
			case 'updateMainMask':
				// Update isolation bits from engine — v is the main mask (~isolatedBits)
				// Extract isolatedBits from the complement
				// 1 << 32 wraps to 1 in JS, so a 32-channel module needs the all-ones mask spelled out
				const n = Math.min(this.channels || 32, 32)
				this.isolatedBits = ~v & (n >= 32 ? -1 : (1 << n) - 1)
				this.recomputeMainMask_()
				break
			case 'dubChannelEnable':
				// Begin rendering channel `v.channel` into output[DUB_OUTPUT_BASE+channel].
				// Lazily allocates a secondary module instance soloing that channel.
				this.addDubSlot_(v.channel)
				break
			case 'dubChannelDisable':
				// Stop rendering channel `v.channel` — frees the secondary instance.
				this.removeDubSlot_(v.channel)
				break
			case 'dubChannelDisableAll':
				this.teardownAllDubSlots_()
				break
			case 'diagState':
				// On-demand answer to "why is the master silent?". The main
				// thread can read every gain in the graph but none of this.
				this.port.postMessage({
					cmd: 'diagState',
					hasModule: !!this.modulePtr,
					hasExt: !!this.extPtr,
					paused: !!this.paused,
					channels: this.channels,
					userMuteMask: this.userMuteMask,
					isolatedBits: this.isolatedBits,
					effectiveMainMask: this.userMuteMask & ~this.isolatedBits,
					activeIsolationSlots: this.isolationSlots.filter(Boolean).length,
					activeDubSlots: this.dubSlots.filter(Boolean).length,
					lastRenderRms: Number((this._lastRenderRms ?? 0).toFixed(6)),
					renderCount: this._renderCount ?? 0,
					silentReason: this._silentReason ?? null,
				})
				break
			case 'diagDub':
				// Diagnostic: report dub slot state. Mirrors diagIsolation's shape.
				this.port.postMessage({
					cmd: 'diagDub',
					channels: this.channels,
					hasModuleBuffer: !!this.moduleBuffer,
					mainMuteFunc: this.muteFunc,
					userMuteMask: this.userMuteMask,
					activeDubSlots: this.dubSlots.map((s, ch) => s ? {
						ch,
						hasModulePtr: !!s.modulePtr,
						hasExtPtr: !!s.extPtr,
						muteFunc: s.muteFunc,
						channelMask: s.channelMask,
					} : null).filter(Boolean),
					dubSlotCount: this.dubSlots.filter(Boolean).length,
				})
				break
			case 'diagIsolation':
				// Diagnostic: report current isolation state
				this.port.postMessage({
					cmd: 'diagIsolation',
					mainMuteFunc: this.muteFunc,
					userMuteMask: this.userMuteMask,
					isolatedBits: this.isolatedBits,
					effectiveMainMask: this.userMuteMask & ~this.isolatedBits,
					channels: this.channels,
					hasWasmTable: !!libopenmpt.wasmTable,
					hasModuleBuffer: !!this.moduleBuffer,
					hasExtCreate: !!libopenmpt._openmpt_module_ext_create_from_memory,
					hasExtGetInterface: !!libopenmpt._openmpt_module_ext_get_interface,
					slots: this.isolationSlots.map((s, i) => s ? {
						index: i,
						channelMask: s.channelMask,
						muteFunc: s.muteFunc,
						hasModulePtr: !!s.modulePtr,
						hasExtPtr: !!s.extPtr,
					} : null)
				})
				break
			case 'prebuildOsc':
				// The engine opened a song: build its scope instances one per
				// render quantum while stopped (buildParkedOscStep_), so the
				// first Play takes them ready instead of parsing them.
				this.queueOscBuild_(v)
				break
			case 'enableOsc':
				// The scopes of the module now loaded are already built (the
				// paused 'load' builds them; stop() destroys them with the
				// module). A rebuild parses the module once per channel on the
				// audio thread, 21-27 ms against a 2.67 ms render quantum: asked
				// for while the song plays, it stalls the output (2026-10-23).
				if (!this.oscModules) this.createOscModule_()
				break
			case 'disableOsc':
				this.destroyOscModule_()
				break
			case 'decodeAll':
				this.decodeAll(v)
				break
			default:
				console.log('Received unknown message',msg.data)
		}
	} // handleMessage_

	decodeAll(buffer) {
		this.play(buffer, true)
		
		// now build the full audioData
		const left = [], right = []
		const maxFramesPerChunk = 128
		let actualFramesPerChunk = libopenmpt._openmpt_module_read_float_stereo(this.modulePtr, sampleRate, maxFramesPerChunk, this.leftPtr, this.rightPtr)
		while (actualFramesPerChunk != 0) {
			left.push( ...libopenmpt.HEAPF32.subarray(this.leftPtr / 4, this.leftPtr / 4 + actualFramesPerChunk) )
			right.push( ...libopenmpt.HEAPF32.subarray(this.rightPtr / 4, this.rightPtr / 4 + actualFramesPerChunk) )
			actualFramesPerChunk = libopenmpt._openmpt_module_read_float_stereo(this.modulePtr, sampleRate, maxFramesPerChunk, this.leftPtr, this.rightPtr)
		}

		// post final data
		let msg = {
			cmd: 'fullAudioData',
			meta: this.getMeta(),
			data: [left,right]
		}
		this.port.postMessage( msg )

		this.stop()
	}

	/**
	 * Swap in the module rebuilt after an edit, keeping everything the song
	 * had around it.
	 *
	 * The edit bridge hot-reloads on every cell change. play() is the
	 * new-song path: it destroys the isolation slots, the dub slots and the
	 * oscilloscope instances, resets the user mute mask and announces
	 * 'playReady'. Run on every edit, that silently unmuted the channels the
	 * user had muted, froze the scopes (only the engine's play() asks for
	 * them again) and made the engine rebuild every insert effect and dub
	 * send per keystroke. Nothing about those changes when a cell does, so
	 * they are captured here and recreated at the restored position — the
	 * slots seek to the main module's position when they are created.
	 */
	hotReload_(buffer) {
		const stack = libopenmpt.stackSave ? libopenmpt.stackSave() : 0
		const curOrder = libopenmpt._openmpt_module_get_current_order(this.modulePtr)
		const curRow = libopenmpt._openmpt_module_get_current_row(this.modulePtr)
		const curFrames = libopenmpt._openmpt_module_get_row_frames(this.modulePtr)
		const kept = {
			userMuteMask: this.userMuteMask,
			channelGains: this.channelGains,
			isolatedBits: this.isolatedBits,
			isolation: this.isolationSlots.map(slot => slot && { mask: slot.channelMask, only: slot.only, without: slot.without }),
			dubChannels: this.dubSlots.map(slot => !!slot),
			osc: this.oscEnabled,
		}
		this.play(buffer, this.paused, false)
		if (this.modulePtr) {
			joinRowAt(this.modulePtr, curOrder, curRow, curFrames, this.leftPtr, this.rightPtr)
			// play() learns the channel count only through meta(), which a
			// paused load skips; the masks and the scopes need it.
			this.channels = libopenmpt._openmpt_module_get_num_channels(this.modulePtr)
			this.userMuteMask = kept.userMuteMask
			this.channelGains = kept.channelGains
			this.channelGains.forEach((_, ch) => this.applyChannelGain_(this.modulePtr, ch))
			this.isolatedBits = kept.isolatedBits
			kept.isolation.forEach((k, i) => { if (k) this.addIsolationSlot_(i, k.mask, k.only, k.without) })
			kept.dubChannels.forEach((on, ch) => { if (on) this.addDubSlot_(ch) })
			this.recomputeMainMask_()
			this.reapplyIsolationMasks_()
			if (kept.osc) this.createOscModule_()
		}
		if (stack) libopenmpt.stackRestore(stack)
	}

	/** Which instruments an instance plays, as id => boolean: its slot's own pick, less the replaced ones. Null = all of them. */
	playsOf_(only, without) {
		const silent = this.silentInstruments
		if (!only && !without && !silent.length) return null
		return (id) => !silent.includes(id) && (only ? only.includes(id) : !without || !without.includes(id))
	}

	/** Whether an instance with this pick (playsOf_) sounds no instrument of the module, so renders silence for ever. */
	playsNothing_(plays) {
		if (!this.modulePtr) return false
		const n = libopenmpt._openmpt_module_get_num_instruments(this.modulePtr) || libopenmpt._openmpt_module_get_num_samples(this.modulePtr)
		if (!plays) return n === 0
		for (let id = 1; id <= n; id++) if (plays(id)) return false
		return true
	}

	/**
	 * The instruments whose sample stays silent because a synth plays their notes. The song bytes are not touched, so
	 * a save keeps the samples and a shorter list brings them back. Every instance gets the same list: the main output
	 * is the full render minus the slots, and one that differed would leave its notes in the mix.
	 */
	setSilentInstruments_(ids) {
		if (ids.join() === this.silentInstruments.join()) return
		this.silentInstruments = ids
		if (!this.modulePtr) return
		if (!this.extPtr || silenceModSamples(this.moduleBuffer, () => true)) {
			// A MOD is silenced in its sample data, so it is built again.
			// shortcut: a cell edit of the last 150 ms is not in moduleBuffer yet and is heard at the next Play; flush the edit bridge first if that is ever noticed.
			this.hotReload_(this.moduleBuffer)
			return
		}
		const all = () => true
		muteInstruments(this.extPtr, this.playsOf_() || all)
		for (const s of this.isolationSlots) {
			if (!s) continue
			const plays = this.playsOf_(s.only, s.without)
			if (!s.modulePtr) { s.owed = !this.playsNothing_(plays); continue }
			muteInstruments(s.extPtr, plays || all)
			if (!this.playsNothing_(plays)) {
				// A rested slot stood still: put it on main's sample, as a slot made mid-song is.
				if (s.rest === 2) this.syncToMain_(s.modulePtr, s.leftPtr, s.rightPtr)
				s.rest = 0
			} else if (!s.rest) { s.rest = 1; s.quiet = 0 }
		}
		for (const s of this.dubSlots) if (s) muteInstruments(s.extPtr, this.playsOf_() || all)
		for (const m of this.oscModules || []) {
			muteInstruments(m.extPtr, this.playsOf_() || all)
			m.silent = ids.join()
		}
		this.oscOwed = !!this.oscModules && !this.playsNothing_(this.playsOf_())
	}

	/**
	 * A slot or scope that sounds no instrument has no module (addIsolationSlot_, createOscModule_). When an
	 * instrument sounds again its module is owed and parsed here, one at a time. Until a slot has its module its
	 * channels stay in the main output, so the mix is complete throughout.
	 */
	buildOwedStep_() {
		if (this._renderCount % OWED_BUILD_QUANTA) return
		const i = this.isolationSlots.findIndex(s => s && s.owed)
		if (i >= 0) {
			const s = this.isolationSlots[i]
			s.owed = false
			this.addIsolationSlot_(i, s.channelMask, s.only, s.without)
			return
		}
		if (!this.oscOwed) return
		const inst = this.oscModules && this.oscModules.length < this.oscCount && this.createOscInstance_(this.oscModules.length)
		if (inst) this.oscModules.push(inst)
		else { this.oscOwed = false; this.oscDone = true }
	}

	/**
	 * Write a flat Int32 op list into the main module and every other live
	 * instance (isolation slots, dub slots, scope instances), so an edit lands
	 * in all copies without rebuilding any of them. Op layout (opcode, args):
	 * 1 cell(pat,row,ch,note,instr,volcmd,vol,cmd,param), 2 order(order,pat),
	 * 3 numOrders(n), 4 resizePattern(pat,rows), 5 addPattern(rows),
	 * 6 initialSpeed(n), 7 initialTempo(n).
	 */
	applyEdits_(ops) {
		const mods = [this.modulePtr]
		this.forEachIsolationSlot_(s => mods.push(s.modulePtr))
		this.seekOscModules_(m => mods.push(m))
		const lib = libopenmpt
		for (let i = 0; i < ops.length;) {
			const op = ops[i]
			const n = EDIT_OP_ARGS[op]
			if (n === undefined) break
			const a = ops.subarray ? ops.subarray(i + 1, i + 1 + n) : ops.slice(i + 1, i + 1 + n)
			for (const m of mods) {
				switch (op) {
					case 1: lib._openmpt_module_set_pattern_cell(m, a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8]); break
					case 2: lib._openmpt_module_set_order_pattern(m, a[0], a[1]); break
					case 3: lib._openmpt_module_set_num_orders(m, a[0]); break
					case 4: lib._openmpt_module_resize_pattern(m, a[0], a[1]); break
					case 5: lib._openmpt_module_add_pattern(m, a[0]); break
					case 6: lib._openmpt_module_set_initial_speed(m, a[0]); break
					case 7: lib._openmpt_module_set_initial_tempo(m, a[0]); break
				}
			}
			i += 1 + n
		}
	}

	play(buffer, paused = false, announce = true) {
		this.teardownAllIsolation_()
		this.teardownAllDubSlots_()
		this.stop()
		this.lastStateRow = -1
		this.lastStateOrder = -1
		this.userMuteMask = 0xFFFFFFFF  // reset mute state for new song
		this.channelGains = []  // the mixer sends its faders before the first sample
		this.isolatedBits = 0

		// Cache the raw buffer so isolation slots can create their own module instances
		this.moduleBuffer = buffer.slice ? buffer.slice(0) : new Int8Array(buffer).buffer

		const maxFramesPerChunk = RENDER_QUANTUM
		const plays = this.playsOf_()
		const silenced = plays && silenceModSamples(this.moduleBuffer, plays)
		const byteArray = new Int8Array(silenced || buffer)
		const ptrToFile = libopenmpt._malloc(byteArray.byteLength)
		libopenmpt.HEAPU8.set(byteArray, ptrToFile)

		// Use ext module API for interactive features (channel mute/solo).
		// _openmpt_module_ext_create_from_memory returns an ext handle;
		// _openmpt_module_ext_get_module extracts the regular module ptr.
		this.extPtr = 0
		this.muteFunc = 0
		this.volumeFunc = 0
		if (libopenmpt._openmpt_module_ext_create_from_memory) {
			this.extPtr = libopenmpt._openmpt_module_ext_create_from_memory(ptrToFile, byteArray.byteLength, 0, 0, 0, 0, 0, 0, 0)
			if (this.extPtr) {
				this.modulePtr = libopenmpt._openmpt_module_ext_get_module(this.extPtr)
				// Get interactive interface — struct of 16 function pointers (64 bytes in WASM32)
				// set_channel_volume at index 8 (offset 32), set_channel_mute_status at index 10 (offset 40)
				if (libopenmpt._openmpt_module_ext_get_interface && libopenmpt.stackSave) {
					const INTERACTIVE_STRUCT_SIZE = 64 // 16 function pointers × 4 bytes
					const ifacePtr = libopenmpt._malloc(INTERACTIVE_STRUCT_SIZE)
					if (ifacePtr) {
						// Zero out the struct first
						for (let i = 0; i < INTERACTIVE_STRUCT_SIZE; i++) {
							libopenmpt.HEAPU8[ifacePtr + i] = 0
						}
						const stack = libopenmpt.stackSave()
						const ok = libopenmpt._openmpt_module_ext_get_interface(
							this.extPtr, asciiToStack('interactive'), ifacePtr, INTERACTIVE_STRUCT_SIZE
						)
						libopenmpt.stackRestore(stack)
						if (ok) {
							const read32 = libopenmpt.HEAPU32
								? (off) => libopenmpt.HEAPU32[(ifacePtr + off) >> 2]
								: (off) => new DataView(libopenmpt.HEAPU8.buffer).getUint32(ifacePtr + off, true)
							this.volumeFunc = read32(32) // set_channel_volume (i32,i32,f64)->i32
							this.muteFunc = read32(40)    // set_channel_mute_status (i32,i32,i32)->i32
						}
						libopenmpt._free(ifacePtr)
					}
				}
			}
		}
		// Fallback: if ext API unavailable, use regular module creation
		if (!this.modulePtr) {
			this.modulePtr = libopenmpt._openmpt_module_create_from_memory(ptrToFile, byteArray.byteLength, 0, 0, 0)
		}
		libopenmpt._free(ptrToFile)

		if(this.modulePtr === 0) {
			// could not create module
			this.port.postMessage({cmd:'err',val:'ptr'})
			return
		}

		if (plays && !silenced && this.extPtr) muteInstruments(this.extPtr, plays)
		setAmigaResampler(this.modulePtr)
		
		this.paused = paused
		this.leftPtr = libopenmpt._malloc(4 * maxFramesPerChunk)	// 4x = float
		this.rightPtr = libopenmpt._malloc(4 * maxFramesPerChunk)

		// set config options on module
		libopenmpt._openmpt_module_set_repeat_count(this.modulePtr, this.config.repeatCount)
		setLoopStart(this.modulePtr, this.config.loopStartOrder)
		this.config.tempoFactor = this.config.pitchFactor = 1 // a fresh module plays at factor 1
		libopenmpt._openmpt_module_set_render_param(this.modulePtr, OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT, this.config.stereoSeparation)
		libopenmpt._openmpt_module_set_render_param(this.modulePtr, OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH, this.config.interpolationFilter)

		// post back tracks metadata
		if (!paused) this.meta()

		// Tell the main thread the module EXISTS.
		//
		// `play()` begins by calling `teardownAllDubSlots_()`, so every
		// per-channel dub send is destroyed here. The engine used to restore
		// them on a blind `setTimeout(..., 100)` measured from when it POSTED
		// this message — and creating a 400 KB module takes longer than that,
		// so the teardown above wiped the slots the rebuild had just made.
		// The rebuild is single-shot, so nothing fed `bus.input` for the rest
		// of the song and every capture-and-play move (reverseEcho,
		// backwardReverb, delayTimeThrow) recorded silence. Reported
		// 2026-09-21 and again 2026-09-22.
		if (announce) this.port.postMessage({ cmd: 'playReady' })
	}
	stop() {
		this.parkOscModules_()
		if (!this.modulePtr && !this.extPtr) return
		if (this.extPtr) {
			libopenmpt._openmpt_module_ext_destroy(this.extPtr)
			this.extPtr = 0
			this.modulePtr = 0 // owned by ext, already destroyed
		} else if (this.modulePtr != 0) {
			libopenmpt._openmpt_module_destroy(this.modulePtr)
			this.modulePtr = 0
		}
		this.muteFunc = 0
		if (this.leftPtr) {
			libopenmpt._free(this.leftPtr)
			this.leftPtr = 0
		}
		if (this.rightPtr) {
			libopenmpt._free(this.rightPtr)
			this.rightPtr = 0
		}
		this.channels = 0
		this.lastStateRow = -1
		this.lastStateOrder = -1
		this._leadRings = {} // the old song's tail does not play into the next
	}
	/** `cells` false leaves the pattern cells out: reading them is one wasm call per value, a stall at every Play. */
	meta(cells = true) {
		this.port.postMessage({cmd: 'meta', meta: this.getMeta(cells)})
	}
	getSong(cells = true) {
		if (!libopenmpt.UTF8ToString || !this.modulePtr) return false

		// https://lib.openmpt.org/doc/
		let song = {
			channels: [],
			instruments: [],
			samples: [],
			orders: [],
			numSubsongs: libopenmpt._openmpt_module_get_num_subsongs(this.modulePtr),
			patterns: [],
		}
		// channels
		const chNum = libopenmpt._openmpt_module_get_num_channels(this.modulePtr)
		this.channels = chNum
		for (let i = 0; i < chNum; i++) {
			song.channels.push( libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_channel_name(this.modulePtr, i)) )
		}
		// instruments
		for (let i = 0, e = libopenmpt._openmpt_module_get_num_instruments(this.modulePtr); i < e; i++) {
			song.instruments.push( libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_instrument_name(this.modulePtr, i)) )
		}
		// samples
		for (let i = 0, e = libopenmpt._openmpt_module_get_num_samples(this.modulePtr); i < e; i++) {
			song.samples.push( libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_sample_name(this.modulePtr, i)) )
		}
		// orders
		for (let i = 0, e = libopenmpt._openmpt_module_get_num_orders(this.modulePtr); i < e; i++) {
			song.orders.push( {
				name: libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_order_name(this.modulePtr, i)),
				pat: libopenmpt._openmpt_module_get_order_pattern(this.modulePtr, i),
			})
		}
		// patterns
		for (let patIdx = 0, patNum = libopenmpt._openmpt_module_get_num_patterns(this.modulePtr); patIdx < patNum; patIdx++) {
			const pattern = {
				name: libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_pattern_name(this.modulePtr, patIdx)),
				rows: [],
			}
			// rows
			for(let rowIdx = 0, rowNum = cells ? libopenmpt._openmpt_module_get_pattern_num_rows(this.modulePtr, patIdx) : 0; rowIdx < rowNum; rowIdx++) {
				const row = []
				// channels
				for (let chIdx = 0; chIdx < chNum; chIdx++) {
					const channel = []
					for (let comIdx = 0; comIdx < 6; comIdx++) {
						/* commands
						OPENMPT_MODULE_COMMAND_NOTE = 0
						OPENMPT_MODULE_COMMAND_INSTRUMENT = 1
						OPENMPT_MODULE_COMMAND_VOLUMEEFFECT = 2
						OPENMPT_MODULE_COMMAND_EFFECT = 3
						OPENMPT_MODULE_COMMAND_VOLUME = 4
						OPENMPT_MODULE_COMMAND_PARAMETER = 5
						*/
						channel.push( libopenmpt._openmpt_module_get_pattern_row_channel_command(this.modulePtr, patIdx, rowIdx, chIdx, comIdx) )
					}
					row.push( channel )
				}
				pattern.rows.push( row )
			}
			song.patterns.push( pattern )
		}


		return song
	}
	getMeta(cells = true) {
		if (!libopenmpt.UTF8ToString || !this.modulePtr) return false

		const data = {}
		data.dur = libopenmpt._openmpt_module_get_duration_seconds(this.modulePtr)
		if (data.dur == 0) {
			// looks like an error occured reading the mod
			this.port.postMessage({cmd:'err',val:'dur'})
		}
		const keys = libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_metadata_keys(this.modulePtr)).split(';')
		for (let i = 0; i < keys.length; i++) {
			const keyNameBuffer = libopenmpt._malloc(keys[i].length + 1)
			writeAsciiToMemory(keys[i], keyNameBuffer)
			data[keys[i]] = libopenmpt.UTF8ToString(libopenmpt._openmpt_module_get_metadata(this.modulePtr, keyNameBuffer))
			libopenmpt._free(keyNameBuffer)
		}
		data.song = this.getSong(cells)
		data.totalOrders = data.song.orders.length	// libopenmpt._openmpt_module_get_num_orders(this.modulePtr)
		data.totalPatterns = data.song.patterns.length// libopenmpt._openmpt_module_get_num_patterns(this.modulePtr)
		data.songs = this.getSongs()
		data.libopenmptVersion = libopenmpt.version
		data.libopenmptBuild = libopenmpt.build
		return data
	}
	getSongs() {
		if (!libopenmpt.UTF8ToString) return ''	// todo: ?? why string here

		const subsongs = libopenmpt._openmpt_module_get_num_subsongs(this.modulePtr)
		const names = []
		for (let i = 0; i < subsongs; i++) {
			const namePtr = libopenmpt._openmpt_module_get_subsong_name(this.modulePtr, i)
			const name = libopenmpt.UTF8ToString(namePtr)
			if(name != "") {
				names.push(name)
			} else {
				names.push("Subsong " + (i + 1))
			}
			libopenmpt._openmpt_free_string(namePtr)
		}
		return names
	}

	// ============================================
	// ISOLATION SLOT MANAGEMENT (per-channel FX)
	// ============================================

	/**
	 * Apply a mute mask to an ext module via its interactive interface.
	 * Shared by main module and isolation modules.
	 */
	applyMuteMask_(extPtr, muteFunc, mask) {
		if (!muteFunc || !extPtr || !libopenmpt.wasmTable) return false
		const fn = libopenmpt.wasmTable.get(muteFunc)
		if (!fn) return false
		for (let ch = 0; ch < Math.min(this.channels, 32); ch++) {
			const muted = (mask & (1 << ch)) === 0
			try { fn(extPtr, ch, muted ? 1 : 0) } catch(e) { return false }
		}
		return true
	}

	/** Give one instance the mixer fader of a channel. */
	applyChannelGain_(modulePtr, ch) {
		if (modulePtr) libopenmpt._openmpt_module_set_channel_gain?.(modulePtr, ch, this.channelGains[ch] ?? 1)
	}

	/**
	 * Make a secondary instance (isolation or dub slot) render only the channels in mask.
	 * The user's mutes are applied as on the main module (applyMuteMask_), so main and slot
	 * agree on them sample for sample; the main module itself never goes through here.
	 */
	applyChannelIsolation_(extPtr, muteFunc, volumeFunc, mask) {
		if (!muteFunc || !extPtr || !libopenmpt.wasmTable) return false
		const muteFn = libopenmpt.wasmTable.get(muteFunc)
		if (!muteFn) return false
		const volFn = volumeFunc ? libopenmpt.wasmTable.get(volumeFunc) : null
		for (let ch = 0; ch < Math.min(this.channels, 32); ch++) {
			const active = (mask & (1 << ch)) !== 0
			try {
				// Leave a channel out by channel volume where we can: a libopenmpt mute stops the
				// channel's voice, so a channel retargeted into the slot had no held note until
				// the next one (MASTERFX-RETARGET-DROPOUT). Volume 0 keeps the voice running.
				const userOn = (this.userMuteMask & (1 << ch)) !== 0
				muteFn(extPtr, ch, userOn && (active || volFn) ? 0 : 1)
				if (volFn) volFn(extPtr, ch, active ? 1.0 : 0.0)
				this.applyChannelGain_(libopenmpt._openmpt_module_ext_get_module(extPtr), ch)
			} catch(e) { return false }
		}
		return true
	}

	/**
	 * Apply the user's mutes to the main module. Isolated channels are NOT masked out of
	 * it: process() subtracts what the slots rendered (see there).
	 */
	recomputeMainMask_() {
		this.applyMuteMask_(this.extPtr, this.muteFunc, this.userMuteMask)
	}

	/**
	 * Reapply user mute mask to all active isolation slots.
	 * If the user mutes a channel, it should be silent in isolation too.
	 */
	reapplyIsolationMasks_() {
		for (let s = 0; s < MAX_ISOLATION_SLOTS; s++) {
			const slot = this.isolationSlots[s]
			if (!slot) continue
			this.applyChannelIsolation_(slot.extPtr, slot.muteFunc, slot.volumeFunc, slot.channelMask)
		}
	}

	/**
	 * Create a secondary module instance in isolation slot N.
	 * The slot renders ONLY channels set in channelMask, and of those only the instruments
	 * in `only` (an instrument with effects), or all but the ones in `without`.
	 */
	addIsolationSlot_(slotIndex, channelMask, only, without) {
		if (slotIndex < 0 || slotIndex >= MAX_ISOLATION_SLOTS) return
		if (!this.moduleBuffer || !libopenmpt._openmpt_module_ext_create_from_memory) {
			this.port.postMessage({ cmd: 'isolationError', slotIndex, error: 'no moduleBuffer or ext API: buf=' + !!this.moduleBuffer + ' api=' + !!libopenmpt._openmpt_module_ext_create_from_memory })
			return
		}
		// Main module must have working mute, otherwise isolation can't exclude channels
		if (!this.muteFunc || !libopenmpt.wasmTable) {
			this.port.postMessage({ cmd: 'isolationError', slotIndex, error: 'no mute support' })
			return
		}

		// Tear down existing slot if any
		this.removeIsolationSlot_(slotIndex)

		const plays = this.playsOf_(only, without)
		if (this.playsNothing_(plays)) {
			// Silence needs no module. The parse cost ~9 ms of audio thread per slot, 15 slots at every Play of a
			// synth-only song, and the output lost its first rows (owner 2026-12-28).
			this.isolationSlots[slotIndex] = { modulePtr: 0, extPtr: 0, channelMask, only, without, paused: this.paused, rest: 2, quiet: 0, owed: false }
			this.syncIsolatedBits_()
			return
		}
		const silenced = plays && silenceModSamples(this.moduleBuffer, plays)
		const byteArray = new Int8Array(silenced || this.moduleBuffer)
		const ptrToFile = libopenmpt._malloc(byteArray.byteLength)
		libopenmpt.HEAPU8.set(byteArray, ptrToFile)

		let extPtr = libopenmpt._openmpt_module_ext_create_from_memory(
			ptrToFile, byteArray.byteLength, 0, 0, 0, 0, 0, 0, 0
		)
		libopenmpt._free(ptrToFile)
		if (!extPtr) {
			this.port.postMessage({ cmd: 'isolationError', slotIndex, error: 'ext create failed' })
			return
		}

		const modulePtr = libopenmpt._openmpt_module_ext_get_module(extPtr)
		if (!modulePtr) {
			libopenmpt._openmpt_module_ext_destroy(extPtr)
			this.port.postMessage({ cmd: 'isolationError', slotIndex, error: 'get module failed' })
			return
		}

		// Extract mute + volume function pointers from interactive interface
		let muteFunc = 0
		let volumeFunc = 0
		if (libopenmpt._openmpt_module_ext_get_interface && libopenmpt.stackSave) {
			const INTERACTIVE_STRUCT_SIZE = 64
			const ifacePtr = libopenmpt._malloc(INTERACTIVE_STRUCT_SIZE)
			if (ifacePtr) {
				for (let i = 0; i < INTERACTIVE_STRUCT_SIZE; i++) {
					libopenmpt.HEAPU8[ifacePtr + i] = 0
				}
				const stack = libopenmpt.stackSave()
				const ok = libopenmpt._openmpt_module_ext_get_interface(
					extPtr, asciiToStack('interactive'), ifacePtr, INTERACTIVE_STRUCT_SIZE
				)
				libopenmpt.stackRestore(stack)
				if (ok) {
					const read32 = libopenmpt.HEAPU32
						? (off) => libopenmpt.HEAPU32[(ifacePtr + off) >> 2]
						: (off) => new DataView(libopenmpt.HEAPU8.buffer).getUint32(ifacePtr + off, true)
					volumeFunc = read32(32) // set_channel_volume (i32,i32,f64)->i32
					muteFunc = read32(40)   // set_channel_mute_status (i32,i32,i32)->i32
				}
				libopenmpt._free(ifacePtr)
			}
		}

		if (plays && !silenced && !muteInstruments(extPtr, plays)) {
			libopenmpt._openmpt_module_ext_destroy(extPtr)
			this.port.postMessage({ cmd: 'isolationError', slotIndex, error: 'no instrument mute' })
			return
		}

		// CRITICAL: if mute function extraction failed, abort — otherwise the
		// isolation module would render ALL channels through the effect chain
		if (!muteFunc) {
			libopenmpt._openmpt_module_ext_destroy(extPtr)
			this.port.postMessage({ cmd: 'isolationError', slotIndex, error: 'muteFunc extraction failed' })
			return
		}

		// Apply config to match main module
		libopenmpt._openmpt_module_set_repeat_count(modulePtr, this.config.repeatCount)
		setLoopStart(modulePtr, this.config.loopStartOrder)
		setPlayFactors(modulePtr, this.config)
		libopenmpt._openmpt_module_set_render_param(modulePtr, OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT, this.config.stereoSeparation)
		libopenmpt._openmpt_module_set_render_param(modulePtr, OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH, this.config.interpolationFilter)

		setAmigaResampler(modulePtr)

		// Allocate render buffers
		const maxFramesPerChunk = 128
		const leftPtr = libopenmpt._malloc(4 * maxFramesPerChunk)
		const rightPtr = libopenmpt._malloc(4 * maxFramesPerChunk)

		this.syncToMain_(modulePtr, leftPtr, rightPtr)

		const slot = {
			modulePtr,
			extPtr,
			muteFunc,
			volumeFunc,
			leftPtr,
			rightPtr,
			channelMask,
			only,
			without,
			paused: this.paused,
			// 0 renders, 1 rests once silent, 2 rests (SLOT_REST_AFTER_QUANTA)
			rest: 0,
			quiet: 0,
		}

		// Apply mute AND volume — belt-and-suspenders for reliable channel isolation.
		// Mute alone can be reset by libopenmpt loop/seek; volume provides a backup.
		const maskOk = this.applyChannelIsolation_(extPtr, muteFunc, volumeFunc, channelMask)
		if (!maskOk) {
			// Muting failed — abort to prevent all channels going through effects
			libopenmpt._openmpt_module_ext_destroy(extPtr)
			if (leftPtr) libopenmpt._free(leftPtr)
			if (rightPtr) libopenmpt._free(rightPtr)
			this.port.postMessage({ cmd: 'isolationError', slotIndex, error: 'mute mask apply failed' })
			return
		}

		this.isolationSlots[slotIndex] = slot
		this.syncIsolatedBits_()
		this.port.postMessage({
			cmd: 'isolationReady', slotIndex,
			channelMask, muteFunc, volumeFunc,
			effectiveSlotMask: channelMask & this.userMuteMask,
			userMuteMask: this.userMuteMask,
			isolatedBits: this.isolatedBits,
			channels: this.channels,
		})
	}

	/**
	 * Destroy an isolation slot and free its resources.
	 */
	removeIsolationSlot_(slotIndex) {
		if (slotIndex < 0 || slotIndex >= MAX_ISOLATION_SLOTS) return
		const slot = this.isolationSlots[slotIndex]
		if (!slot) return

		if (slot.extPtr) {
			libopenmpt._openmpt_module_ext_destroy(slot.extPtr)
		} else if (slot.modulePtr) {
			libopenmpt._openmpt_module_destroy(slot.modulePtr)
		}
		if (slot.leftPtr) libopenmpt._free(slot.leftPtr)
		if (slot.rightPtr) libopenmpt._free(slot.rightPtr)

		this.isolationSlots[slotIndex] = null
		this.syncIsolatedBits_()
	}

	/** isolatedBits is bookkeeping for the diagnostics only; it follows the slots. */
	syncIsolatedBits_() {
		let bits = 0
		for (const slot of this.isolationSlots) if (slot) bits |= slot.channelMask
		this.isolatedBits = bits
	}

	/**
	 * Update which channels an isolation slot renders.
	 */
	updateIsolationMask_(slotIndex, channelMask) {
		if (slotIndex < 0 || slotIndex >= MAX_ISOLATION_SLOTS) return
		const slot = this.isolationSlots[slotIndex]
		if (!slot) return
		slot.channelMask = channelMask
		this.applyChannelIsolation_(slot.extPtr, slot.muteFunc, slot.volumeFunc, channelMask)
		this.syncIsolatedBits_()
	}

	/**
	 * Tear down all isolation slots.
	 */
	teardownAllIsolation_() {
		for (let i = 0; i < MAX_ISOLATION_SLOTS; i++) {
			this.removeIsolationSlot_(i)
		}
	}

	/**
	 * Apply a callback to each active isolation slot AND every active dub
	 * slot. Used by transport handlers (pause/unpause/setPos) so secondary
	 * instances stay in lockstep with the main module.
	 */
	forEachIsolationSlot_(fn) {
		for (let i = 0; i < MAX_ISOLATION_SLOTS; i++) {
			const slot = this.isolationSlots[i]
			if (slot && slot.modulePtr) fn(slot)
		}
		for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
			const slot = this.dubSlots[ch]
			if (slot && slot.modulePtr) fn(slot)
		}
	}

	// ============================================
	// DUB SLOT MANAGEMENT (per-channel solo render)
	// ============================================

	/**
	 * Allocate a dub slot for `channelIndex` — a secondary module instance
	 * soloing that channel, rendered into output[DUB_OUTPUT_BASE+channelIndex].
	 * No-op if the slot is already allocated. Structurally identical to an
	 * isolation slot with channelMask = 1<<channelIndex.
	 */
	addDubSlot_(channelIndex) {
		if (channelIndex < 0 || channelIndex >= MAX_DUB_CHANNELS) return
		if (this.dubSlots[channelIndex]) return  // already allocated
		// The all-sends fader opens all 16 mixer channels; skip those the song lacks.
		if (this.modulePtr && channelIndex >= libopenmpt._openmpt_module_get_num_channels(this.modulePtr)) return
		if (!this.moduleBuffer || !libopenmpt._openmpt_module_ext_create_from_memory) return
		if (!this.muteFunc || !libopenmpt.wasmTable) return

		const plays = this.playsOf_()
		const silenced = plays && silenceModSamples(this.moduleBuffer, plays)
		const byteArray = new Int8Array(silenced || this.moduleBuffer)
		const ptrToFile = libopenmpt._malloc(byteArray.byteLength)
		libopenmpt.HEAPU8.set(byteArray, ptrToFile)

		const extPtr = libopenmpt._openmpt_module_ext_create_from_memory(
			ptrToFile, byteArray.byteLength, 0, 0, 0, 0, 0, 0, 0
		)
		libopenmpt._free(ptrToFile)
		if (!extPtr) return

		const modulePtr = libopenmpt._openmpt_module_ext_get_module(extPtr)
		if (!modulePtr) { libopenmpt._openmpt_module_ext_destroy(extPtr); return }

		// Extract mute + volume function pointers from interactive interface.
		let muteFunc = 0, volumeFunc = 0
		if (libopenmpt._openmpt_module_ext_get_interface && libopenmpt.stackSave) {
			const INTERACTIVE_STRUCT_SIZE = 64
			const ifacePtr = libopenmpt._malloc(INTERACTIVE_STRUCT_SIZE)
			if (ifacePtr) {
				for (let i = 0; i < INTERACTIVE_STRUCT_SIZE; i++) libopenmpt.HEAPU8[ifacePtr + i] = 0
				const stack = libopenmpt.stackSave()
				const ok = libopenmpt._openmpt_module_ext_get_interface(
					extPtr, asciiToStack('interactive'), ifacePtr, INTERACTIVE_STRUCT_SIZE
				)
				libopenmpt.stackRestore(stack)
				if (ok) {
					const read32 = libopenmpt.HEAPU32
						? (off) => libopenmpt.HEAPU32[(ifacePtr + off) >> 2]
						: (off) => new DataView(libopenmpt.HEAPU8.buffer).getUint32(ifacePtr + off, true)
					volumeFunc = read32(32)  // set_channel_volume
					muteFunc = read32(40)    // set_channel_mute_status
				}
				libopenmpt._free(ifacePtr)
			}
		}
		if (!muteFunc) { libopenmpt._openmpt_module_ext_destroy(extPtr); return }
		if (plays && !silenced) muteInstruments(extPtr, plays)

		// Match main module config + Amiga resampler emulation.
		libopenmpt._openmpt_module_set_repeat_count(modulePtr, this.config.repeatCount)
		setLoopStart(modulePtr, this.config.loopStartOrder)
		setPlayFactors(modulePtr, this.config)
		libopenmpt._openmpt_module_set_render_param(modulePtr, OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT, this.config.stereoSeparation)
		libopenmpt._openmpt_module_set_render_param(modulePtr, OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH, this.config.interpolationFilter)
		setAmigaResampler(modulePtr)

		const maxFramesPerChunk = 128
		const leftPtr = libopenmpt._malloc(4 * maxFramesPerChunk)
		const rightPtr = libopenmpt._malloc(4 * maxFramesPerChunk)

		// Sync to main module's current sample so audio is in lockstep.
		this.syncToMain_(modulePtr, leftPtr, rightPtr)

		const soloMask = (1 << channelIndex) & this.userMuteMask
		this.applyChannelIsolation_(extPtr, muteFunc, volumeFunc, soloMask)

		this.dubSlots[channelIndex] = {
			modulePtr, extPtr, muteFunc, volumeFunc,
			leftPtr, rightPtr,
			channelMask: 1 << channelIndex,
			paused: this.paused,
		}
	}

	/**
	 * Free the dub slot for `channelIndex` — destroys the secondary module
	 * instance and frees its render buffers.
	 */
	removeDubSlot_(channelIndex) {
		if (channelIndex < 0 || channelIndex >= MAX_DUB_CHANNELS) return
		const slot = this.dubSlots[channelIndex]
		if (!slot) return
		if (slot.extPtr) libopenmpt._openmpt_module_ext_destroy(slot.extPtr)
		else if (slot.modulePtr) libopenmpt._openmpt_module_destroy(slot.modulePtr)
		if (slot.leftPtr) libopenmpt._free(slot.leftPtr)
		if (slot.rightPtr) libopenmpt._free(slot.rightPtr)
		this.dubSlots[channelIndex] = null
	}

	/** Free every dub slot (called on stop/dispose). */
	teardownAllDubSlots_() {
		for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) this.removeDubSlot_(ch)
	}

	/**
	 * Create the per-channel oscilloscope instances: one secondary module per
	 * channel, each with every OTHER channel muted from the moment it exists.
	 *
	 * libopenmpt applies a mute at the next tick, never mid-tick, and offers no
	 * per-channel audio output. The previous capture drove ONE instance and
	 * re-soloed a different channel every render quantum, so each 128-sample
	 * "solo" still held the previous channels' audio (silent channels peaked at
	 * 0.09 on ~35% of captures). A mute that is set before the first tick and
	 * never changes has no tick to wait for, so each instance renders its one
	 * channel exactly. All instances render in the same process() call, so the
	 * channels stay time-aligned with each other and with the main output.
	 *
	 * Cost is one extra module render per channel per quantum, so it is
	 * bounded: at most MAX_OSC_CHANNELS instances and OSC_MEMORY_BUDGET bytes
	 * of module copies. Channels past the bound send an empty waveform (no
	 * data) instead of a bleeding one.
	 */
	createOscModule_() {
		this.destroyOscModule_()
		if (!this.moduleBuffer || !this.channels || this.channels === 0) return
		if (!libopenmpt._openmpt_module_ext_create_from_memory) return
		if (!libopenmpt.wasmTable || !libopenmpt.stackSave) return

		const count = oscCount_(this.moduleBuffer.byteLength, this.channels)
		// Every sample replaced by a synth: the scopes are flat lines, which need no module.
		const silent = this.playsNothing_(this.playsOf_())
		// The background build's set (complete or not); only the channels it has not reached are parsed here.
		const parked = silent ? null : this.unparkOscModules_()
		const modules = parked ? parked.modules : []
		while (!silent && !(parked && parked.done) && modules.length < count) {
			const inst = this.createOscInstance_(modules.length)
			if (!inst) break // partial set is useless for the channels that failed, keep what exists
			modules.push(inst)
		}
		if (modules.length === 0 && !silent) return

		this.oscModules = modules
		this.oscCount = silent ? count : modules.length
		this.oscDone = !silent
		this.oscGain = oscVoiceGain_(this.modulePtr, this.channels)
		this.oscEnabled = true
		this.oscLastSendTime = 0
		this.oscSnapshots = new Array(this.channels)
		this.oscWritePos = new Array(this.channels)
		for (let i = 0; i < this.channels; i++) {
			this.oscSnapshots[i] = new Int16Array(256)
			this.oscWritePos[i] = 0
		}
	}

	/**
	 * One oscilloscope instance playing only channel `ch` (all others muted before its first tick). `plays` null = every
	 * instrument: a background build runs before Play has said which ones are replaced.
	 */
	createOscInstance_(ch, buffer = this.moduleBuffer, channels = this.channels, plays = this.playsOf_()) {
		const silenced = plays && silenceModSamples(buffer, plays)
		const byteArray = new Int8Array(silenced || buffer)
		const ptrToFile = libopenmpt._malloc(byteArray.byteLength)
		libopenmpt.HEAPU8.set(byteArray, ptrToFile)
		const extPtr = libopenmpt._openmpt_module_ext_create_from_memory(
			ptrToFile, byteArray.byteLength, 0, 0, 0, 0, 0, 0, 0
		)
		libopenmpt._free(ptrToFile)
		if (!extPtr) return null
		const modulePtr = libopenmpt._openmpt_module_ext_get_module(extPtr)
		let muteFunc = 0
		if (modulePtr && libopenmpt._openmpt_module_ext_get_interface) {
			const INTERACTIVE_STRUCT_SIZE = 64
			const ifacePtr = libopenmpt._malloc(INTERACTIVE_STRUCT_SIZE)
			if (ifacePtr) {
				for (let i = 0; i < INTERACTIVE_STRUCT_SIZE; i++) libopenmpt.HEAPU8[ifacePtr + i] = 0
				const stack = libopenmpt.stackSave()
				const ok = libopenmpt._openmpt_module_ext_get_interface(
					extPtr, asciiToStack('interactive'), ifacePtr, INTERACTIVE_STRUCT_SIZE
				)
				libopenmpt.stackRestore(stack)
				if (ok) muteFunc = libopenmpt.HEAPU32[(ifacePtr + 40) >> 2]
				libopenmpt._free(ifacePtr)
			}
		}
		if (!modulePtr || !muteFunc) {
			libopenmpt._openmpt_module_ext_destroy(extPtr)
			return null
		}

		if (plays && !silenced) muteInstruments(extPtr, plays)
		// Solo before anything renders. The mute lives in the channel settings,
		// so it survives seeks and song loops; it is never changed afterwards.
		const nc = channels || libopenmpt._openmpt_module_get_num_channels(modulePtr)
		for (let i = 0; i < nc; i++) {
			libopenmpt.wasmTable.get(muteFunc)(extPtr, i, i === ch ? 0 : 1)
		}

		libopenmpt._openmpt_module_set_repeat_count(modulePtr, this.config.repeatCount)
		setLoopStart(modulePtr, this.config.loopStartOrder)
		setPlayFactors(modulePtr, this.config)
		libopenmpt._openmpt_module_set_render_param(modulePtr, OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT, this.config.stereoSeparation)
		libopenmpt._openmpt_module_set_render_param(modulePtr, OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH, this.config.interpolationFilter)
		setAmigaResampler(modulePtr)

		const leftPtr = libopenmpt._malloc(4 * 128)
		const rightPtr = libopenmpt._malloc(4 * 128)
		this.syncToMain_(modulePtr, leftPtr, rightPtr)

		return { modulePtr, extPtr, leftPtr, rightPtr, silent: plays ? this.silentInstruments.join() : '' }
	}

	/**
	 * Put a secondary module (isolation slot, dub slot, scope instance) on the
	 * exact sample main renders next. A seek lands only on the start of a row,
	 * and main is usually part way through it: a slot made while the song
	 * plays (an effect retargeted mid-play) used to start its channel up to a
	 * row behind the rest of the mix. The frames main has rendered of its row
	 * are rendered into the slot's buffers and discarded.
	 */
	syncToMain_(modulePtr, leftPtr, rightPtr) {
		if (!this.modulePtr) return
		if (libopenmpt._openmpt_module_get_position_seconds(this.modulePtr) <= 0) return
		joinRowAt(
			modulePtr,
			libopenmpt._openmpt_module_get_current_order(this.modulePtr),
			libopenmpt._openmpt_module_get_current_row(this.modulePtr),
			libopenmpt._openmpt_module_get_row_frames(this.modulePtr),
			leftPtr, rightPtr,
		)
	}

	/**
	 * Keep the scope instances when the module stops. Each one is a full
	 * module parse (~37 ms for a 28-channel XM, 1.24 s for the set, all on the
	 * audio thread before the first sample): every Play Song of an unchanged
	 * song paid that again. The next load of the same bytes takes them back.
	 */
	parkOscModules_() {
		if (this.oscModules && this.oscModules.length && this.moduleBuffer) {
			this.destroyParkedOsc_()
			this.oscParked = { buffer: this.moduleBuffer, channels: this.channels, modules: this.oscModules, done: !!this.oscDone }
			this.oscModules = null
		}
		this.destroyOscModule_()
	}

	/** Start a background scope build for these bytes unless the parked set already is theirs. */
	queueOscBuild_(buffer) {
		if (!buffer || !libopenmpt._openmpt_module_ext_create_from_memory) return
		const parked = this.oscParked
		if (parked && sameBytes_(parked.buffer, buffer)) return
		this.destroyParkedOsc_()
		this.oscParked = { buffer: buffer.slice(0), channels: 0, modules: [], done: false }
	}

	/**
	 * One scope instance of the parked set per call: one module parse, called
	 * from process() only while no module renders. A Play arriving mid-build
	 * runs between two calls and takes the instances made so far.
	 */
	buildParkedOscStep_() {
		const parked = this.oscParked
		if (!parked || parked.done || !libopenmpt.wasmTable || !libopenmpt.stackSave) return
		const inst = this.createOscInstance_(parked.modules.length, parked.buffer, parked.channels, null)
		if (!inst) { parked.done = true; return }
		if (!parked.channels) parked.channels = libopenmpt._openmpt_module_get_num_channels(inst.modulePtr)
		parked.modules.push(inst)
		if (parked.modules.length >= oscCount_(parked.buffer.byteLength, parked.channels)) parked.done = true
	}

	/** The parked scope set (complete or not) when the loaded module has the same bytes and silent instruments, rewound to the start; else null. */
	unparkOscModules_() {
		const parked = this.oscParked
		this.oscParked = null
		if (!parked) return null
		const silent = this.silentInstruments.join()
		const same = (parked.channels === this.channels || parked.channels === 0) && sameBytes_(parked.buffer, this.moduleBuffer)
			&& (parked.modules.every(m => m.silent === silent) || !silenceModSamples(this.moduleBuffer, () => true))
		if (!same) {
			this.oscParked = parked
			this.destroyParkedOsc_()
			return null
		}
		for (const m of parked.modules) {
			// A background build does not know the replaced instruments: mute them now instead of parsing again.
			if (m.silent !== silent) { muteInstruments(m.extPtr, this.playsOf_() || (() => true)); m.silent = silent }
			libopenmpt._openmpt_module_set_repeat_count(m.modulePtr, this.config.repeatCount)
			setLoopStart(m.modulePtr, this.config.loopStartOrder)
			setPlayFactors(m.modulePtr, this.config)
			libopenmpt._openmpt_module_set_render_param(m.modulePtr, OPENMPT_MODULE_RENDER_STEREOSEPARATION_PERCENT, this.config.stereoSeparation)
			libopenmpt._openmpt_module_set_render_param(m.modulePtr, OPENMPT_MODULE_RENDER_INTERPOLATIONFILTER_LENGTH, this.config.interpolationFilter)
			libopenmpt._openmpt_module_set_position_order_row(m.modulePtr, 0, 0)
			this.syncToMain_(m.modulePtr, m.leftPtr, m.rightPtr)
		}
		parked.channels = this.channels
		return parked
	}

	destroyParkedOsc_() {
		if (!this.oscParked) return
		for (const m of this.oscParked.modules) {
			if (m.extPtr) libopenmpt._openmpt_module_ext_destroy(m.extPtr)
			if (m.leftPtr) libopenmpt._free(m.leftPtr)
			if (m.rightPtr) libopenmpt._free(m.rightPtr)
		}
		this.oscParked = null
	}

	/**
	 * Destroy the oscilloscope instances and free resources.
	 */
	destroyOscModule_() {
		if (this.oscModules) {
			for (const m of this.oscModules) {
				if (m.extPtr) libopenmpt._openmpt_module_ext_destroy(m.extPtr)
				if (m.leftPtr) libopenmpt._free(m.leftPtr)
				if (m.rightPtr) libopenmpt._free(m.rightPtr)
			}
			this.oscModules = null
		}
		this.oscEnabled = false
		this.oscOwed = false
		this.oscSnapshots = null
		this.oscWritePos = null
	}

	/** Seek every oscilloscope instance with the main module. */
	seekOscModules_(fn) {
		if (!this.oscModules) return
		for (const m of this.oscModules) fn(m.modulePtr)
	}

	/**
	 * Capture every channel's waveform for this render quantum (called each
	 * process()): each instance renders its own single channel, so a channel's
	 * waveform contains that channel only.
	 */
	captureOscChannel_() {
		const mods = this.oscModules
		if (!mods || !this.oscSnapshots || this.channels === 0) return

		for (let ch = 0; ch < mods.length; ch++) {
			const osc = mods[ch]
			const frames = renderInLoop(osc.modulePtr, 128, osc.leftPtr, osc.rightPtr, this.patternLoop)
			if (frames <= 0) continue
			const lBase = osc.leftPtr / 4
			const rBase = osc.rightPtr / 4
			const heap = libopenmpt.HEAPF32
			const snap = this.oscSnapshots[ch]
			let wp = this.oscWritePos[ch]
			for (let i = 0; i < frames; i++) {
				// libopenmpt's linear pan splits a voice as L+R = voice, so the sum is the voice at any pan
				const mono = (heap[lBase + i] + heap[rBase + i]) * this.oscGain
				snap[wp] = Math.max(-32768, Math.min(32767, (mono * 32767) | 0))
				wp = (wp + 1) & 255
			}
			this.oscWritePos[ch] = wp
		}

		// Send at ~30fps
		if (currentTime - this.oscLastSendTime > 0.033) {
			this.oscLastSendTime = currentTime
			const nc = this.channels
			const out = new Array(nc)
			for (let i = 0; i < nc; i++) {
				if (i >= this.oscCount) { out[i] = new Int16Array(0); continue } // past the capture bound: no data
				const snap = this.oscSnapshots[i]
				const wp = this.oscWritePos[i]
				const copy = new Int16Array(256)
				// Reorder from write position for contiguous waveform
				for (let j = 0; j < 256; j++) {
					copy[j] = snap[(wp + j) & 255]
				}
				out[i] = copy
			}
			this.port.postMessage({ cmd: 'oscData', channels: out }, out.map(a => a.buffer))
		}
	}

}

try { registerProcessor('libopenmpt-processor', MPT) } catch { /* already registered */ }