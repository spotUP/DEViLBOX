/**
 * What the default offset (volumeOffsetDb) of each speech synth moved on 2026-12-28, in dB, new minus old, when all of
 * them got one default loudness. A song balanced on the old offsets takes the step back in its instrument volumes.
 * Two voices moved on their own, inside their synth: 'V2Speech SAM' is the SAM voice of V2 Speech (15 dB of offset less the
 * 7 dB of V2SpeechSynth.ts), and Plaits counts for its speech model only (plaits_synth.cc), the one model our songs hold.
 * A file without imports: the level tests must load Web Audio before anything loads Tone.
 */
export const OFFSET_STEP: Readonly<Record<string, number>> = {
  Sam: -8, V2Speech: 15, 'V2Speech SAM': 8, Plaits: 13.5, Narrator: 2, DECtalk: -7, PinkTrombone: 8, FormantSynth: -2,
  MAMEVotrax: -9, MAMESP0250: -10, MAMETMS5220: 5, MAMES14001A: -4, MAMEVLM5030: -15, MAMEHC55516: 5,
};
/** The entry of an instrument in OFFSET_STEP. */
export const stepKey = ({ synthType, v2Speech }: { synthType?: unknown; v2Speech?: unknown }): string =>
  synthType === 'V2Speech' && (v2Speech as { engine?: string } | undefined)?.engine !== 'ronan' ? 'V2Speech SAM' : String(synthType);
/** The instrument volume that keeps a voice as loud as `volume` was before the offsets moved. */
export const kept = (key: string, volume: number): number => Math.round((volume - (OFFSET_STEP[key] ?? 0)) * 10) / 10;
