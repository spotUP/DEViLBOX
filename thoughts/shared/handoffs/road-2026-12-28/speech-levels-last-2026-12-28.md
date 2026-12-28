# Level the last two speech voices (row SAM-STRIP-20DB-LOUDER)

Owner's decision: every speech synth has the same default loudness (-20 LUFS for a new instrument at volume -12), and the songs we ship keep the balance the owner passed.

1. V2 Speech's old SAM voice shares its registry offset with the Ronan voice and lands at -13.3 LUFS, 7 dB too loud. Give the SAM voice its own correction in src/engine/v2/V2SpeechSynth.ts (engine 'ronan' unchanged). "Sam Two" in Duty Cycle uses that voice: its loudness in the song stays as before.
2. The Plaits speech model stands at -33.5 LUFS; the Plaits offset serves 24 models. Give the speech model its own level step in the right layer (look first how other Plaits models are levelled) without moving any other model. "Kid" in Duty Cycle uses it: its loudness in the song stays as before.
3. tools/build-robots-sing-same-words.ts must use kept() from tools/speech-offset-step.ts like the other two song builders; then rebuild that song.

Extend src/engine/speech/__tests__/speechVoicesShareALevel.test.ts with both voices and prove it fails without the change.
Agent a29469d2 edits tools/build-electro-song.ts and rebuilds Duty Cycle.dbx at the same time: small edits, re-read right before each edit, keep its changes. Leave panels, presets and effect chain files alone.
Replace the commit command in the row by one that covers the whole levels work.
