# Speech: what is left (29 December 2026)

Done on branch `worktree-speech` (goes into the next batch): b085533bc53 (heart, hearse, misheard, nighthawk and others; thole and Berthold have their TH back) and 4d797eff5e9 (VLM5030, S14001A and HC55516 sing typed words one syllable a note). Already right before: Sam, V2 Ronan, Votrax, MEA8000, SP0250, TMS5220, Pink Trombone.

1. **Sung words lose syllables** (measured, not repaired). `parsePhonemeString` in `src/engine/speech/Reciter.ts` does not know SAM's sounds UL, UM and UN and drops the vowel: "alone", "alive", "lion", "iron" get 1 note instead of 2, "tomorrow" 2 instead of 3.
   Steps: read UL, UM, UN as AX plus L, M, N; correct NOTHING in the exception list to `NAHTHIHNX`; letter rules for wanted, maybe, marriage, carriage, alive, lion and -eless; compare syllable counts with the CMU dictionary before and after (`syllable-count.ts.txt` here; `pip download cmudict`; 13,519 of 117,493 differ now, some a matter of taste); run the Duty Cycle and both Robots tests.
2. 27 dictionary words, mostly surnames, still say TH for T+H (github, lighthall, Westheimer).
3. NARRATOR-SINGS: the Amiga Narrator still speaks its whole text on every note and ignores the key up. DECtalk sings since 29 December (Sing, One Syllable a Note, vowel sequence; `src/engine/dectalk/DECtalkSinger.ts`) and is the ninth voice of "Robots Sing"; it is the model for a voice whose renders come from a worker.
4. SPEAK-SPELL-NEW-WORDS: not started.

Owner listening, files sent 29 December: is each word clear, does each note carry one syllable? In the app: "Robots Sing", the six words patterns.
