// Single source for the "command-stream effects" help topic: the effTyp numbers that command-stream formats
// (per-channel command streams turned into a tick grid) use for their pattern commands, generated from
// commandStreamEffectGlyphs.ts, the table the grid renderer imports. Feeds the get_mcp_help topic
// "command-stream-effects" and docs/formats/command-stream-effects.md (kept equal by
// src/utils/__tests__/commandStreamEffects.test.ts). Gaps: thoughts/spot/2026-11-12_effect-mapping-gaps.md.
import { type EffectBlock, PARAM_NOT_DOCUMENTED, renderBlocks, rowsFromFx } from './effectBlockDoc';
import { AMC_FX, SBR_FX, CS_EFFECT_GLYPH, DSR_FX, HC_FX, HD_FX, HS_FX, JB_FX, JT_FX, MC_FX, MD_FX, MK2_FX, MM_FX, OKT_FX, TING_FX, PR_FX, PSA_FX, PS_FX, RK_FX, RR_FX, SC_FX, SS_FX, STRC_FX, ST_FX, THM_FX, SPL_FX as CS_SPL_FX } from '../../../src/lib/import/formats/commandStreamEffectGlyphs';

export const COMMAND_STREAM_TOPIC = 'command-stream-effects';

const SPEEDY_PARAMS: Record<number, string> = {
  [SS_FX.delays]: 'high nibble attack delay, low nibble release delay; FF starts no sound; only beside a note',
  [SS_FX.amountHigh]: 'high byte of the slide amount, second effect column beside 1xx or 2xx',
  [SS_FX.slideEnd]: 'the opcode byte, 0x52..0x8F, all alike',
  [SS_FX.noSample]: 'the stored sample byte, above 0x30; second effect column beside a note',
  [SS_FX.unknownNote]: 'the stored note byte, outside the period table',
};

const JASON_BROOKE_PARAMS: Record<number, string> = {
  [JB_FX.clearFlags]: 'none, eff 0',
  [JB_FX.slideStep]: 'signed step; in version A the high byte of it',
  [JB_FX.slideStepLow]: 'low byte of the step, version A only',
  [JB_FX.slideDelay]: 'delay before the slide',
  [JB_FX.noteDown]: 'none, eff 0',
  [JB_FX.noteUp]: 'none, eff 0',
  [JB_FX.vibratoSpeed]: 'speed',
  [JB_FX.vibratoDepth]: 'depth',
  [JB_FX.stop]: 'none, eff 0',
  [JB_FX.transpose]: 'signed semitones',
  [JB_FX.modulation]: 'modulation bits, not used',
  [JB_FX.tie]: 'none, eff 0',
  [JB_FX.tieNoEnvelope]: 'none, eff 0',
  [JB_FX.noEnvelope]: 'none, eff 0',
  [JB_FX.pulseHigh]: 'sample level',
  [JB_FX.pulseLow]: 'sample level',
  [JB_FX.pulseLength]: 'length less one',
  [JB_FX.volume]: 'volume',
  [JB_FX.unusedByte]: 'the skipped byte',
  [JB_FX.globalTranspose]: 'signed semitones',
  [JB_FX.tempo]: 'tempo',
  [JB_FX.sequenceProgram]: 'program number',
  [JB_FX.loopStart]: 'number of plays',
  [JB_FX.loopTwice]: 'none, eff 0',
  [JB_FX.loopEnd]: 'none, eff 0',
  [JB_FX.pitchSequence]: 'sequence number, 0..15',
  [JB_FX.envelope]: 'envelope number, 0..31 (version B 0..39)',
  [JB_FX.unknown]: 'the stored command byte',
};

const PAUL_SUMMERS_PARAMS: Record<number, string> = {
  [PS_FX.volume]: 'volume, 0..64',
  [PS_FX.slideSteps]: 'how many notes below the note played the slide starts, 0..64',
  [PS_FX.slideStep]: 'position of the slide, 0 = its start, 64 = the note played',
  [PS_FX.slideDelay]: 'ticks before that position is set',
};

const MARK_COOKSEY_PARAMS: Record<number, string> = {
  [MC_FX.volume]: 'volume of the voice, 0..255 where 256 would be full (old player: 0..16, 16 = full)',
  [MC_FX.portamento]: 'length of the slide to every next note, in ticks',
  [MC_FX.portamentoOff]: 'none, eff 0',
};

const MUSIC_MAKER_PARAMS: Record<number, string> = {
  [MM_FX.loop]: '1 = the note plays the loop of the sample; can be added and removed beside a note',
  [MM_FX.storedNote]: 'the stored note, 0..63; shown where it is a quarter tone the note column cannot name',
  [MM_FX.legato]: 'none, eff 0',
  [MM_FX.glide]: 'signed nibbles: high = volume per tick, low = period per tick',
  [MM_FX.glideDouble]: 'as G, with the period slide doubled',
  [MM_FX.glideTo]: 'the stored note, 0..63, the glide ends on',
  [MM_FX.glideLevel]: 'volume level, 0..16, the glide ends on; read-only',
  [MM_FX.mark]: 'none, eff 0; 8 voices only, instrument 37 plays on from the marked place',
  [MM_FX.volumeByNote]: '0 = off, else on',
  [MM_FX.bend]: 'signed speed, 0 = off',
  [MM_FX.pitchScale]: '0 = highest, else normal',
  [MM_FX.periodSlide]: 'signed period change per tick',
  [MM_FX.volumeSlide]: 'signed volume change per tick',
  [MM_FX.alternate]: 'signed; negative = volume, positive = period; the sign changes every second tick',
  [MM_FX.table]: 'high nibble instrument, low nibble table, 0 = none',
  [MM_FX.tableBank]: 'number added to the instrument of E',
  [MM_FX.tempoRatio]: 'song tempo times the high nibble over the low nibble',
  [MM_FX.nothing]: 'the stored byte; the player does nothing with it',
};

const DESIRE_PARAMS: Record<number, string> = {
  [DSR_FX.volume]: 'volume of the voice',
  [DSR_FX.slideSpeed]: 'speed of the slide from the last note to the next, 0 = none',
  [DSR_FX.pitchOffset]: 'signed pitch offset, 96 = one octave',
  [DSR_FX.modulationTable]: 'number of the modulation table, 0..15',
};

const SEAN_CONNOLLY_PARAMS: Record<number, string> = {
  [SC_FX.slideStart]: 'the stored note the slide starts from (the cell holds the note it goes to)',
  [SC_FX.slideRate]: 'period steps per tick',
  [SC_FX.arpeggioTable]: 'number of the arpeggio table',
  [SC_FX.sequenceTranspose]: 'semitones added to a wave sequence',
  [SC_FX.chunkHigh]: 'high byte of the length of a wave chunk',
  [SC_FX.chunkLow]: 'low byte of that length',
  [SC_FX.keepInstrument]: 'none, eff 0; later notes do not start the instrument again',
  [SC_FX.restartInstrument]: 'none, eff 0; later notes start it again',
  [SC_FX.fade]: 'ticks between two volume steps of the fade of all voices',
};

const MARK_II_PARAMS: Record<number, string> = {
  [MK2_FX.keep]: 'none, eff 0; the sample runs on instead of starting again',
  [MK2_FX.periodUp]: 'amount added to the last period, 0..0x7F',
  [MK2_FX.periodDown]: 'amount taken off the last period, 0..0x7F',
  [MK2_FX.hold]: 'none, eff 0; the last period stays',
  [MK2_FX.stepUp]: 'semitones up on the second tick of the step, 0..0x1F',
  [MK2_FX.stepDown]: 'semitones down on the second tick of the step, 0..0x1F',
  [MK2_FX.swap]: 'none, eff 0; the column changes Paula channels with the column to its right',
  [MK2_FX.fadeIn]: 'none, eff 0; first step of a song row, the volume ramps in',
  [MK2_FX.fadeOut]: 'none, eff 0; first step of a song row, the volume ramps out',
  [MK2_FX.noteByte]: 'the stored note byte, 0x60..0x7F',
};

const OKTALYZER_PARAMS: Record<number, string> = {
  [OKT_FX.arpeggio1]: 'high nibble semitones down, low nibble semitones up',
  [OKT_FX.arpeggio2]: 'high nibble semitones down, low nibble semitones up',
  [OKT_FX.arpeggio3]: 'high nibble semitones down, low nibble semitones up',
  [OKT_FX.noteDownTick]: 'semitones down per tick',
  [OKT_FX.noteUpTick]: 'semitones up per tick',
  [OKT_FX.noteDownLine]: 'semitones down on the first tick of the row',
  [OKT_FX.noteUpLine]: 'semitones up on the first tick of the row',
  [OKT_FX.release]: 'not used',
  [OKT_FX.oldVolume]: '0..0x40 volume, 0x41..0x4F down and 0x51..0x5F up per tick, 0x61..0x6F down and 0x71..0x7F up once per row',
  [OKT_FX.nothing]: 'the stored argument; the player ignores the command',
};

const JEROEN_TEL_PARAMS: Record<number, string> = {
  [JT_FX.arpeggio]: 'the arpeggio list the note plays',
  [JT_FX.slideSpeed]: 'period units per tick, from the note of the row to the slide target; beside slide target',
  [JT_FX.slideTarget]: 'the stored note the slide ends on, 0 = C-1; second effect column beside slide speed',
  [JT_FX.legato]: '1: the note does not start the instrument again',
  [JT_FX.vibrato]: "1: the note vibrates at once, without the instrument's vibrato delay",
};

export const COMMAND_STREAM_BLOCKS: readonly EffectBlock[] = [
  { formats: ['riffRaff'], title: 'Riff Raff', rows: rowsFromFx(RR_FX, CS_EFFECT_GLYPH) },
  { formats: ['howieDavies'], title: 'Howie Davies', rows: rowsFromFx(HD_FX, CS_EFFECT_GLYPH) },
  { formats: ['hippelCoso', 'mcmd'], title: 'Jochen Hippel CoSo and MCMD (note parameter: CoSo = the byte after the info byte, MCMD = the info byte of the row before)', rows: rowsFromFx(HC_FX, CS_EFFECT_GLYPH) },
  { formats: ['soundProgrammingLanguage'], title: 'Sound Programming Language', rows: rowsFromFx(CS_SPL_FX, CS_EFFECT_GLYPH) },
  { formats: ['ronKlaren'], title: 'Ron Klaren', rows: rowsFromFx(RK_FX, CS_EFFECT_GLYPH) },
  { formats: ['sawteeth'], title: 'Sawteeth (effect byte split: effTyp from the high nibble, eff the low nibble)', rows: rowsFromFx(ST_FX, CS_EFFECT_GLYPH) },
  { formats: ['jochenHippelST'], title: 'Jochen Hippel ST (note event with info bit 0x20: eff is the extra byte, the speed per tick)', rows: rowsFromFx(HS_FX, CS_EFFECT_GLYPH) },
  { formats: ['paulRobotham'], title: 'Paul Robotham (voice-stream command 0x80..0xff, effTyp = 0x580 + command index & 0x1f, eff = first operand byte; master fade also has a second operand; a parameter can change, a command cannot be added, removed or replaced)', rows: rowsFromFx(PR_FX, CS_EFFECT_GLYPH, (id) => ({ [PR_FX.loopStart]: 'times the part up to the loop end plays; read-only, it moves rows', [PR_FX.loopEnd]: 'none', [PR_FX.vibratoDepth]: '0 = off, higher is deeper', [PR_FX.vibratoSpeed]: 'vibrato table steps per tick', [PR_FX.portamento]: '0 = off, else the period step per tick, times 4', [PR_FX.vibratoTable]: 'table number from 0', [PR_FX.envelopeTable]: 'table number from 0', [PR_FX.volume]: '0..63', [PR_FX.tempo]: 'higher is slower; read-only, it moves rows', [PR_FX.options]: 'bit 0 legato, bit 1 the envelope runs on, bit 2 the vibrato runs on', [PR_FX.unused20]: 'the player ignores it', [PR_FX.unused21]: 'the player ignores it', [PR_FX.masterFade]: 'volume of the whole song to go to, 0..63', [PR_FX.fadeStart]: 'none; the voice fades out from here', [PR_FX.fadeStep]: 'volume steps of the fade-out', [PR_FX.ledOff]: 'none', [PR_FX.ledOn]: 'none', [PR_FX.masterFadeTicks]: 'ticks per step of the master fade, 0 = at once' } as Record<number, string>)[id]) },
  { formats: ['medley'], title: 'Medley (track-stream command 0x80 | command, effTyp = 0x5a0 + command number, eff = the parameter byte; Randomtrack picks its track at run time and ends the grid walk of that voice)', rows: rowsFromFx(MD_FX, CS_EFFECT_GLYPH) },
  { formats: ['amComposer'], title: 'AM-Composer (arpeggio entry whose eight periods are not a 0xy chord; the cell reads J00 and keeps the loaded periods, eff is 0; a plain chord shows as standard 0xy)', rows: rowsFromFx(AMC_FX, CS_EFFECT_GLYPH, () => 'none; the periods stay in the loaded entry') },
  { formats: ['steveBarrett'], title: 'Steve Barrett (note-event command byte 0x7a..0x7f, effTyp = 0x5c0 + its low nibble, eff = the parameter byte (0x7b, 0x7e and 0x7f have none, eff 0); envelope prefix 0xc0..0xdf, effTyp 0x5c0, eff = the envelope number; a 0x7d chord of two notes shows as standard 0xy; a command can change to one of the same length (0x7a/0x7c/0x7d or 0x7b/0x7e/0x7f), not be added or removed)', rows: rowsFromFx(SBR_FX, CS_EFFECT_GLYPH, (t) => ({ [SBR_FX.envelope]: 'envelope number 0..31', [SBR_FX.vibratoDelay]: 'ticks before the vibrato starts', [SBR_FX.chordHold]: 'chord table bit mask', [SBR_FX.chord]: 'chord table bit mask', [SBR_FX.slideB]: 'none, eff 0 (a slide or glide the nuade port does not play)', [SBR_FX.slideE]: 'none, eff 0 (a slide or glide the nuade port does not play)', [SBR_FX.slideF]: 'none, eff 0 (a slide or glide the nuade port does not play)' } as Record<number, string>)[t]) },
  { formats: ['speedySystem'], title: 'Speedy System (3-byte cell; the period slides are standard 1xx / 2xx with the low byte of the 16-bit amount, H in the second effect column is its high byte; a cell holds a note or a slide, never both)', rows: rowsFromFx(SS_FX, CS_EFFECT_GLYPH, (id) => SPEEDY_PARAMS[id]) },
  { formats: ['jasonBrooke'], title: 'Jason Brooke (commands read before a row, one effect column per argument byte; a parameter can change, a command cannot be added, removed or replaced)', rows: rowsFromFx(JB_FX, CS_EFFECT_GLYPH, (id) => JASON_BROOKE_PARAMS[id]) },
  { formats: ['paulSummers'], title: 'Paul Summers (commands read before a note, one effect column per argument byte; a parameter can change, a command cannot be added, removed or replaced)', rows: rowsFromFx(PS_FX, CS_EFFECT_GLYPH, (id) => PAUL_SUMMERS_PARAMS[id]) },
  { formats: ['desire'], title: 'Desire (commands read before a note or rest, one effect column each; a parameter can change, a command cannot be added, removed or replaced)', rows: rowsFromFx(DSR_FX, CS_EFFECT_GLYPH, (id) => DESIRE_PARAMS[id]) },
  { formats: ['thomasHermann'], title: 'Thomas Hermann (one of note, note off, R and X per row; S goes with a note or R)', rows: rowsFromFx(THM_FX, CS_EFFECT_GLYPH, (id) => ({ [THM_FX.start]: '1 = slide from the last pitch, 2 = the voice is not stopped the tick before, 3 = both', [THM_FX.retrigger]: 'none; starts the instrument of the row at its own pitch', [THM_FX.stop]: 'none' } as Record<number, string>)[id]) },
  { formats: ['musicMaker', 'musicMaker4V', 'musicMaker8V'], title: 'MusicMaker V8 (one stored event per row; a parameter can change, a command cannot be added, removed or replaced, except R)', rows: rowsFromFx(MM_FX, CS_EFFECT_GLYPH, (id) => MUSIC_MAKER_PARAMS[id]) },
  { formats: ['markCooksey'], title: 'Mark Cooksey (commands read before a note; a parameter can change, a command cannot be added, removed or replaced)', rows: rowsFromFx(MC_FX, CS_EFFECT_GLYPH, (id) => MARK_COOKSEY_PARAMS[id]) },
  { formats: ['seanConnolly'], title: 'Sean Connolly (commands read before a note, one effect column per argument byte; read-only, only the notes can change)', rows: rowsFromFx(SC_FX, CS_EFFECT_GLYPH, (id) => SEAN_CONNOLLY_PARAMS[id]) },
  { formats: ['markII'], title: 'Mark II (step and song row flags; read-only, only notes, instruments and volumes can change)', rows: rowsFromFx(MK2_FX, CS_EFFECT_GLYPH, (id) => MARK_II_PARAMS[id]) },
  { formats: ['psa'], title: 'Professional Sound Artists (amounts too large for the standard Fxx and Axy; every other effect is standard)', rows: rowsFromFx(PSA_FX, CS_EFFECT_GLYPH, (id) => ({ [PSA_FX.speed]: 'ticks per row, 32..129', [PSA_FX.volumeUp]: 'volume steps per tick, 16..127', [PSA_FX.volumeDown]: 'volume steps per tick, 16..127' } as Record<number, string>)[id]) },
  { formats: ['ayStructured'], title: 'ZX Spectrum AY, STRC (note played on the AY hardware envelope, effTyp = 0x550 + the envelope shape 7 to 14; read-only)', rows: rowsFromFx(STRC_FX, CS_EFFECT_GLYPH, () => 'envelope period, low byte') },
  { formats: ['jeroenTel'], title: 'Jeroen Tel', rows: rowsFromFx(JT_FX, CS_EFFECT_GLYPH, (id) => JEROEN_TEL_PARAMS[id]) },
  { formats: ['oktalyzer'], title: 'Oktalyzer (volume, speed 1..15, position jump, filter and period slides are standard Cxx, Axy, EAx, EBx, Fxx, Bxx, E0x, 1xx and 2xx)', rows: rowsFromFx(OKT_FX, CS_EFFECT_GLYPH, (id) => OKTALYZER_PARAMS[id]) },
  { formats: ['upRoughTing'], title: 'Up Rough Ting (our own instrument, any song: the note of the cell is the pad, K is the key the pad plays at)', rows: rowsFromFx(TING_FX, CS_EFFECT_GLYPH, () => 'MIDI note 0..127 read against the root note of the pad (60 = the sound as it is); written by Keys mode in record') },
];

export const COMMAND_STREAM_DOC = `# Command-stream format effects (Riff Raff, Howie Davies, Hippel CoSo, Sound Programming Language, Ron Klaren, AM-Composer, Steve Barrett, Speedy System, Jason Brooke, Paul Summers)

Source: src/lib/import/formats/commandStreamEffectGlyphs.ts, the table the grid renderer imports. These formats store compiled per-channel command streams; the editor shows them as a tick grid. None of their commands is a standard effect: a cell stores the effTyp below and the one-byte eff operand verbatim (the stream's argument byte). effTyp is one global id space, so write exactly these numbers with set_cells; the standard table (topic pc-tracker-composing) does not apply.

Cell example: {"note":60,"instrument":1,"effTyp":${RR_FX.setVolume},"eff":64} writes the Riff Raff set volume command with operand 64.

Where a row says "${PARAM_NOT_DOCUMENTED}", no machine-readable table states it; do not guess it. Background on the grid recipe: docs/FORMAT_COMMAND_STREAM_GRID.md.

${renderBlocks(COMMAND_STREAM_BLOCKS)}
## Not verified

- Names are the table's own identifiers; glyphs are what the grid shows. Playback was not checked per command.
- Other command-stream formats (SidMon 2, Face The Music, IFF SMUS, KT, David Hanney, EMS v6, Dynamic Synthesizer, Synth Dream, Tim Follin) have no command-stream table in the repo: see thoughts/spot/2026-11-12_effect-mapping-gaps.md.
`;
