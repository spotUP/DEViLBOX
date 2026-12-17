---
date: 2026-12-17
topic: VIBE host requests, audio input, media files and MIDI in the VibeHost
---
# VIBE host requests: design and state

Built with the VIBE FM SDK. ABI read from vibe-wasm/sdk/sdk/include/vibe.h and src/vibe_sdk.c; nothing copied from the SDK emulator.

## Request kinds (vibe_host_request(int what), id only)
| id | name | host |
|----|------|------|
| 1 | FIRMWARE_MENU | forwarded to VibeHostSynth listeners only (the firmware picker is the app's) |
| 2 | AUDIO_INPUT | VibeCore.inputOn = true: IN 1 / IN 2 get the worklet's input 0; the IO bar shows the source select |
| 3 | RESTART | forwarded only |
| 4 | SPOTIFY | forwarded only (player asks for it; not offered) |
| 5 | STREAM_OFF | forwarded only |

File loading is NOT a host request: it is the media ops 6-15 of vibe_host_store. The firmware reads the raw bytes and decodes
MP3/WAV itself, so the host serves bytes, not PCM.

## Media (ops 6-15)
- 6 sources: one source `files` ("Loaded files"). The first call marks the firmware as a media firmware (`request 'media'`).
- 7 list, 8 stat, 9 read: over the files the user loaded (VibeCore.addMedia, names sanitised). Adding a file sends VIBE_EV_MEDIA (12) id 0 down 1.
- 15 media_add: len 1 (the firmware's own "add" row) opens the IO bar's file picker (`request 'media-add'`).
- 10-12 (write), 13 (drops), 14 (device), 16-18 (scale/keys) answer -1.
- shortcut: loaded files live in VibeHostSynth._media (resent after a firmware reload) but are not saved with the instrument or song; persist them in the instrument config when owners ask.

## Audio input sources (VibeHostIoBar, shown only after AUDIO_INPUT)
Off (default), Microphone (AudioInputManager.selectDevice: getUserMedia only when picked, so the prompt comes on first use),
Audio file (decoded, looped into the input), Tracker channel N (ToneEngine.getChannelOutputByIndex(n).channel). Level meter on
VibeHostSynth.input. The worklet has one stereo input; VibeCore resamples context rate to 48 kHz through a 16k ring, 384 frames behind.

## MIDI (hub page forwards raw Web MIDI as VIBE_EV_MIDI)
- Notes: triggerAttack/Release -> worklet noteOn/noteOff -> VibeCore.midi(0x90/0x80): already wired.
- Pitch bend: useMIDIStore routeTrackerPitchWheel -> pitchWheel.applyPitchWheel -> VibeHostSynth.pitchBend(-1..1) -> 0xE0.
- CC: useMIDIStore forwards every CC of the MIDI target instrument to synths with midiIn() (VibeHostSynth) before the knob-bank routing.
- Aftertouch (poly A0, channel D0) and program change go raw as VIBE_EV_MIDI (vibe.h: "other MIDI - bend,
  aftertouch, CCs - still comes as VIBE_EV_MIDI"); useMIDIStore forwards them to raw-MIDI synths only.
- MIDI clock / START / CONTINUE / STOP: VibeCore.realtime turns them into VIBE_EV_TRANSPORT (PLAY id 0, TEMPO id 1,
  tempo before play) and fills the vibe_wasm_transport table every block (has, playing, bpm, 4/4, beat, bar start).
  No clock for a second: tempo 0 and stop, so the firmware's own tempo and clock out come back (SDK 27 rule).
  VIBE_EV_CLOCK (7) is the CLK IN jack, not MIDI clock; not used.
- Tracker play / stop / BPM is the host transport too (VibeHostSynth subscribes to useTransportStore, one
  subscription, also covers patch 1 of vibe-silent-firmwares-2026-12-17.md). Stop sends tempo 0.
  Shortcut: a play from mid-song starts the firmware beat at 0.
- Proof: monodrone (silent on notes alone) renders RMS 0.0499 after a tracker play through VibeCore.transport, in node.

## Check (tools/vibe-hub-check.ts)
Input firmwares get a 220 Hz sine; every firmware sees test.wav in `files`. vox and valve pass. sampler (input on, needs record)
and player (lists test.wav: op 7 returns the line, but needs the user to pick and play it) stay silent headless: UI flow, not host.
Manifest kind: `--sync-kinds <hub index.json>` fills `kind` from https://play.thefirmwarehub.com/firmware/index.json.
