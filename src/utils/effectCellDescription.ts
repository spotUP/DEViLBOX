/**
 * effectCellDescription.ts - single source of truth for "what does this effect cell do".
 *
 * effTyp is one global id space shared by every format (see the *EffectGlyphs.ts blocks), so the
 * lookup keys on effTyp exactly like the renderers' glyph selection and xmEffectToString do; no
 * separate format flag exists to drift. Standard effects (effTyp below 0x40: FT2/MOD/XM/IT, OPL)
 * go through ft2EffectDescriptions. Each private block gets its meanings from the table next to its
 * glyph table. Blocks without a table return null (listed as open in thoughts/spot/todos.md).
 */
import { xmEffectToString } from '@/lib/xmConversions';
import { isDubEffectTypeForDisplay } from '@/engine/dub/moveTable';
import { getFT2EffectDescription } from '@/utils/ft2EffectDescriptions';
import { TW_FX_BASE, TW_EFFECT_MEANINGS } from '@/lib/import/formats/tonyWilliamsEffectGlyphs';
import { jxsDescribe } from '@/lib/import/formats/jxsEffectGlyphs';
import { AMC_FX, JB_FX, SS_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { DL_FX_VOL_ENV, DL_FX_PORTAMENTO, DL_FX_VIBRATO, DL_FX_PORTAMENTO_OFF, DL_FX_VIBRATO_OFF, DL_FX_FILTER, DL_FX_FLAG } from '@/lib/import/formats/daveLoweEffectGlyphs';
import { STK_EFFECTS } from '@/lib/import/formats/synTrackerEffectGlyphs';
import { V8_EFFECTS } from '@/lib/import/formats/voices8EffectGlyphs';
import { scratchEffectSlot, SCRATCH_PATTERNS } from '@/engine/dj/DJScratchEngine';

const JASON_BROOKE: Record<number, [name: string, meaning: string]> = {
  [JB_FX.clearFlags]: ['Clear Flags', 'clears the slide, vibrato, note steps, tie and envelope flags of the voice'],
  [JB_FX.slideStep]: ['Slide Step', 'pitch slide: the signed step (version B), or the high byte of the 16-bit step (version A)'],
  [JB_FX.slideStepLow]: ['Slide Step, Low Byte', 'version A: the low byte of the 16-bit slide step'],
  [JB_FX.slideDelay]: ['Slide Delay', 'the delay of the pitch slide'],
  [JB_FX.noteDown]: ['Note Down', 'the note goes down one semitone per step of the row'],
  [JB_FX.noteUp]: ['Note Up', 'the note goes up one semitone per step of the row'],
  [JB_FX.vibratoSpeed]: ['Vibrato Speed', 'vibrato: the speed byte'],
  [JB_FX.vibratoDepth]: ['Vibrato Depth', 'vibrato: the depth byte'],
  [JB_FX.stop]: ['Stop', 'stops the song for all voices when this row has ended'],
  [JB_FX.transpose]: ['Transpose', 'transposes the voice'],
  [JB_FX.modulation]: ['Modulation', 'the Paula modulation bits (AdkCon); the player reads the byte and does nothing with it'],
  [JB_FX.tie]: ['Tie', 'ties the next note to the one before'],
  [JB_FX.tieNoEnvelope]: ['Tie, No Envelope', 'ties the next note and does not restart the envelope'],
  [JB_FX.noEnvelope]: ['No Envelope', 'the next note does not restart the envelope'],
  [JB_FX.pulseHigh]: ['Pulse High Level', 'pulse-width sample: the first level byte'],
  [JB_FX.pulseLow]: ['Pulse Low Level', 'pulse-width sample: the second level byte'],
  [JB_FX.pulseLength]: ['Pulse Length', 'pulse-width sample: its length byte'],
  [JB_FX.volume]: ['Volume', 'the volume of the voice'],
  [JB_FX.unusedByte]: ['Unused Byte', 'a byte the player skips'],
  [JB_FX.globalTranspose]: ['Global Transpose', 'transposes all voices'],
  [JB_FX.tempo]: ['Tempo', 'the tempo: a step lasts 256 / tempo ticks'],
  [JB_FX.sequenceProgram]: ['Arpeggio Program', 'selects the pitch sequence (arpeggio) program'],
  [JB_FX.loopStart]: ['Loop Start', 'starts a loop in the stream'],
  [JB_FX.loopTwice]: ['Loop Twice', 'starts a loop that plays twice'],
  [JB_FX.loopEnd]: ['Loop End', 'ends the loop'],
  [JB_FX.pitchSequence]: ['Pitch Sequence', 'selects the pitch sequence (arpeggio) by its number'],
  [JB_FX.envelope]: ['Envelope', 'selects the volume envelope'],
  [JB_FX.unknown]: ['Unknown Command', 'version B command 0x8A..0x8F: the player ignores it'],
};

export interface EffectCellDescription {
  /** Short command text as drawn in the grid, e.g. "D05". */
  command: string;
  name: string;
  meaning: string;
  /** The parameter byte in words. */
  value: string;
}

export function describeEffectCell(effTyp: number, eff: number): EffectCellDescription | null {
  if (!effTyp && !eff) return null;
  const command = xmEffectToString(effTyp, eff);

  const twIndex = effTyp - TW_FX_BASE;
  if (twIndex >= 0 && twIndex < TW_EFFECT_MEANINGS.length) {
    const m = TW_EFFECT_MEANINGS[twIndex];
    return { command, name: m.name, meaning: m.meaning, value: m.value(eff) };
  }

  const jx = jxsDescribe(effTyp, eff);
  if (jx) return { command, ...jx };

  if (effTyp === DL_FX_VOL_ENV) {
    return { command, name: 'Volume Envelope', meaning: 'Dave Lowe command 12: points the channel at a volume envelope table, which the replayer steps once per tick from the next note on.', value: `Envelope ${eff & 0xff} of the song (in order of first use)` };
  }

  if (effTyp === DL_FX_PORTAMENTO) return { command, name: 'Portamento', meaning: 'Dave Lowe command 16: slides the pitch toward a target period (mode, step, target and delay words, kept as the song wrote them).', value: `Step ${eff & 0xff}` };
  if (effTyp === DL_FX_VIBRATO) return { command, name: 'Vibrato', meaning: 'Dave Lowe command 20: starts vibrato (three long arguments, kept as the song wrote them).', value: '' };
  if (effTyp === DL_FX_PORTAMENTO_OFF) return { command, name: 'Portamento Off', meaning: 'Dave Lowe command 24: stops the portamento.', value: '' };
  if (effTyp === DL_FX_VIBRATO_OFF) return { command, name: 'Vibrato Off', meaning: 'Dave Lowe command 28: stops the vibrato.', value: '' };
  if (effTyp === DL_FX_FILTER) return { command, name: 'LED Filter', meaning: 'Dave Lowe commands 44 / 48: switch the Amiga low-pass filter.', value: (eff & 0xff) ? 'Off' : 'On' };
  if (effTyp === DL_FX_FLAG) return { command, name: 'Channel Flag', meaning: 'Dave Lowe command 52: sets a channel flag the replayer reads.', value: '' };

  if (effTyp === AMC_FX.arpeggio) {
    return { command, name: 'AM-Composer Arpeggio', meaning: 'Cycles the eight note periods stored in this arpeggio entry. Shown as J00 because the periods are not a plain 0xy chord (a zero or off-scale period); the entry is kept exactly as loaded. Type 0xy over it to replace it with a chord on the current note.', value: 'None (the periods live in the entry)' };
  }

  const byte = (eff & 0xff).toString(16).toUpperCase().padStart(2, '0');
  if (effTyp === SS_FX.delays) {
    return { command, name: 'Attack and Release Delay', meaning: 'Speedy System: the first digit sets the attack delay of the note, the second digit the release delay. FF starts no sound.', value: (eff & 0xff) === 0xff ? 'No sound' : `Attack ${(eff >> 4) & 15}, release ${eff & 15}` };
  }
  if (effTyp === SS_FX.amountHigh) return { command, name: 'Slide Amount, High Byte', meaning: 'Speedy System: the high byte of the 16-bit amount of the pitch slide beside it.', value: byte };
  if (effTyp === SS_FX.slideEnd) return { command, name: 'Slide End', meaning: 'Speedy System: ends the pitch slide.', value: '' };
  if (effTyp === SS_FX.noSample) return { command, name: 'No Sample', meaning: 'Speedy System: the sample byte of this note is above 30, so the player starts no sample.', value: byte };
  if (effTyp === SS_FX.unknownNote) return { command, name: 'Unknown Note', meaning: 'Speedy System: a note byte outside the period table of the player, kept as stored.', value: byte };

  const jb = JASON_BROOKE[effTyp];
  if (jb) return { command, name: jb[0], meaning: `Jason Brooke: ${jb[1]}.`, value: byte };

  const stk = STK_EFFECTS[effTyp];
  if (stk) return { command, name: stk.name, meaning: `SynTracker: ${stk.meaning}.`, value: byte };
  const v8 = V8_EFFECTS[effTyp];
  if (v8) return { command, name: v8.name, meaning: `8 Voices: ${v8.meaning}.`, value: byte };

  // X (0x21): the tracker scratch command (SCR-TRACKER P11.3); X1x/X2x are extra fine portamento in note-number songs.
  if (effTyp === 0x21) {
    const slot = scratchEffectSlot(eff);
    const porta = 'In an XM, IT or S3M song X1x and X2x are extra fine portamento instead; only X01 to X0F scratch there.';
    if (slot === 'stop') return { command, name: 'Scratch: Stop', meaning: 'Stops the running scratch pattern.', value: 'None' };
    if (slot) return { command, name: `Scratch: ${slot.name}`, meaning: `Plays the ${slot.name} scratch pattern on the song output, the same slot as the DJ deck. ${porta}`, value: `Slot ${SCRATCH_PATTERNS.indexOf(slot) + 1}` };
    return { command, name: 'Extra Fine Portamento', meaning: `Pitch slide by quarter fine steps (X1x up, X2x down). In a DJ deck X1x sets the fader rhythm; the tracker view ignores it.`, value: `Speed ${eff & 0x0f}` };
  }

  if (effTyp < 0x40 && !isDubEffectTypeForDisplay(effTyp)) {
    const d = getFT2EffectDescription(command);
    if (d) return { command, name: d.name, meaning: d.description, value: d.parameters };
  }
  return null;
}

/** The effect in slot `slot` (0-based) of a pattern cell, described; null when the slot is empty or unknown. */
export function describeEffectSlot(cell: object | undefined, slot: number): EffectCellDescription | null {
  if (!cell) return null;
  const fields = cell as Record<string, number | undefined>;
  const n = slot + 1;
  const typ = fields[n === 1 ? 'effTyp' : `effTyp${n}`] ?? 0;
  const val = fields[n === 1 ? 'eff' : `eff${n}`] ?? 0;
  return describeEffectCell(typ, val);
}
