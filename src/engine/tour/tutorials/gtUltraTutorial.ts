/**
 * GT Ultra (GoatTracker, SID) tutorial: one song from an empty file to export.
 *
 * Text and pure checks only. Store access is in gtUltraTutorialRuntime.ts.
 * Name scheme keys (play, stop, record) with `{key:command=fallback}` (tutorialKeys.ts), never as fixed key names:
 * the user may run GT Ultra on its original GoatTracker keys or on the global scheme.
 * Facts come from public/data/format-docs/goattracker/GoatTracker-2.77-readme.txt and
 * the GT Ultra code under src/components/gtultra; do not add behaviour that is not there.
 *
 * Steps that ask for an action have a gate read from store state and a Show Me. Reading steps
 * (chapter 3, 9 and 10, the table explanations, the SID model) have neither: there is no
 * store state that shows the reader is done. See
 * thoughts/shared/plans/2026-12-16-format-tutorial-pilot.md, section Progress.
 */
import { GT_FIRSTNOTE, GT_LASTNOTE } from '@/components/gtultra/gtuAdapter';
import type { Tutorial } from '../tutorial';

/** Selectors for `data-tutorial-target` values, first on screen wins (see TutorialStep.spotlight). */
const at = (...targets: string[]): string[] => targets.map((t) => `[data-tutorial-target="${t}"]`);

export interface GTTutorialInstrument {
  ad: number;
  sr: number;
  firstwave: number;
  gatetimer: number;
  vibdelay: number;
  wavePtr: number;
  pulsePtr: number;
  filterPtr: number;
  speedPtr: number;
}

interface GTTutorialTable { left: ArrayLike<number>; right: ArrayLike<number> }

/** The part of GT Ultra state the checks read. */
export interface GTTutorialSnapshot {
  editorMode: string;
  viewMode: 'pro' | 'studio' | 'daw';
  recordMode: boolean;
  playing: boolean;
  currentInstrument: number;
  /** 0 wave, 1 pulse, 2 filter, 3 speed */
  activeTable: number;
  instruments: ReadonlyArray<GTTutorialInstrument>;
  tables: Readonly<Record<string, GTTutorialTable>>;
  /** Per channel: order list bytes. */
  orders: ReadonlyArray<ArrayLike<number>>;
  /** 4 bytes per row: note, instrument, command, data. */
  patterns: ReadonlyMap<number, { length: number; data: ArrayLike<number> }>;
}

export type GTTutorialPanel = 'pattern' | 'orders' | 'instrument' | 'tables' | 'song';

export type GTShowMe =
  | 'newSong' | 'recordOn' | 'leadNotes' | 'play' | 'stop'
  | 'studioView' | 'selectBass' | 'bassEnvelope' | 'bassWave' | 'bassPulse' | 'bassNotes'
  | 'snare' | 'chord' | 'leadVibrato' | 'bassFilter' | 'newPattern' | 'transpose' | 'tempo' | 'funkTempo';

/** Instrument slot the tutorial builds the bass in. Slot 1 is the template's Sawtooth. */
export const GT_TUTORIAL_BASS = 2;
export const GT_TUTORIAL_MIN_NOTES = 4;
/** Slots of the later chapters: lead (template sawtooth), snare, chord. */
export const GT_TUTORIAL_LEAD = 1;
export const GT_TUTORIAL_SNARE = 3;
export const GT_TUTORIAL_CHORD = 4;
/** Pattern commands the tempo chapter checks. */
export const GT_CMD_FUNKTEMPO = 0x0E;
export const GT_CMD_TEMPO = 0x0F;

/** Order bytes from here up are commands (repeat, transpose, end), not pattern numbers. */
const ORDER_COMMAND = 0xD0;
const ORDER_END = 0xFF;

/** Order bytes of a channel before its end mark. */
function orderEntries(s: GTTutorialSnapshot, channel: number): number[] {
  const o = s.orders[channel];
  const out: number[] = [];
  for (let i = 0; o && i < o.length && o[i] !== ORDER_END; i++) out.push(o[i]);
  return out;
}

/** Highest pattern number in any order list, -1 when there is none. */
export function highestOrderPattern(s: GTTutorialSnapshot): number {
  let max = -1;
  s.orders.forEach((_, ch) => { for (const b of orderEntries(s, ch)) if (b < ORDER_COMMAND) max = Math.max(max, b); });
  return max;
}

/** Wave program rows of an instrument, through its FF row. */
function waveProgram(s: GTTutorialSnapshot, instrument: number): Array<[number, number]> {
  const ptr = s.instruments[instrument]?.wavePtr ?? 0;
  const t = s.tables.wave;
  const rows: Array<[number, number]> = [];
  for (let i = ptr - 1; ptr > 0 && t && i < t.left.length; i++) {
    if (t.left[i] === 0xFF) break;
    rows.push([t.left[i], t.right[i]]);
  }
  return rows;
}

/** True when some pattern in use has a row with this command and data that passes `ok`. */
function hasCommand(s: GTTutorialSnapshot, command: number, ok: (data: number) => boolean): boolean {
  for (const [, p] of s.patterns) {
    for (let row = 0; row < p.length; row++) {
      if (p.data[row * 4 + 2] === command && ok(p.data[row * 4 + 3])) return true;
    }
  }
  return false;
}

/** Pattern at the first order position of a channel, -1 when it is a command. */
export function firstPatternOf(s: GTTutorialSnapshot, channel: number): number {
  const p = s.orders[channel]?.[0];
  return p === undefined || p >= ORDER_COMMAND ? -1 : p;
}

/** Notes in the first pattern of a channel; with `instrument`, only notes that use it. */
export function countNotes(s: GTTutorialSnapshot, channel: number, instrument?: number): number {
  const pattern = s.patterns.get(firstPatternOf(s, channel));
  if (!pattern) return 0;
  let n = 0;
  for (let row = 0; row < pattern.length; row++) {
    const note = pattern.data[row * 4];
    if (note >= GT_FIRSTNOTE && note <= GT_LASTNOTE && (instrument === undefined || pattern.data[row * 4 + 1] === instrument)) n++;
  }
  return n;
}

const isGT = (s: GTTutorialSnapshot) => s.editorMode === 'goattracker';
const bass = (s: GTTutorialSnapshot) => s.instruments[GT_TUTORIAL_BASS];
const selected = (s: GTTutorialSnapshot) => s.instruments[s.currentInstrument];
const PULSE_BIT = 0x40;
const NOISE_BIT = 0x80;
/** Wave table right byte from here up is an absolute note. */
const WAVE_ABSOLUTE = 0x81;

export const GT_ULTRA_TUTORIAL: Tutorial<GTTutorialSnapshot, GTShowMe> = {
  id: 'gt-ultra',
  title: 'GT Ultra: write a SID song',
  chapters: [
    // ── 1 ── wired ────────────────────────────────────────────────────────────
    {
      id: 'gt-first-notes',
      title: '1. First notes',
      steps: [
        {
          id: 'gt-1-new-song',
          title: 'Start an empty song',
          narration:
            'GT Ultra is the GoatTracker editor for the SID chip of the Commodore 64. We write one song, from an empty file to an exported player. Start a new GoatTracker song. It opens in a new tab, so the song you have open stays where it is.',
          tips: [
            'The empty song has three channels, one per SID voice, and one instrument: a sawtooth.',
            'Each channel has its own order list and its own patterns. Channel 1 starts on pattern 00, channel 2 on 01, channel 3 on 02.',
          ],
          goal: 'Open a GoatTracker song.',
          done: isGT,
          showMe: 'newSong',
        },
        {
          id: 'gt-1-record',
          title: 'Switch Record on',
          spotlight: at('gt-record'),
          narration:
            'The note keys always play. They write into the pattern only when Record is on. Press {key:toggle_record_mode|toggle_edit_mode=the Record button}, or use the Record button in the toolbar.',
          tips: [
            'With Record off you can try a melody on the keyboard without changing the pattern.',
          ],
          goal: 'Record is on.',
          panel: 'pattern',
          onScreen: (s) => !s.recordMode,
          done: (s) => s.recordMode,
          showMe: 'recordOn',
        },
        {
          id: 'gt-1-notes',
          title: 'Enter a melody on channel 1',
          spotlight: at('gt-pattern'),
          narration:
            'Click the note column of channel 1 on row 00. The keys Z to M play the lower octave and Q to P the upper one. F9 and F10 change the octave. Press F8 to set the edit step to 4, so every note lands on a beat. Enter at least four notes.',
          tips: [
            'A note keeps sounding until the next note or a key off. A key off row ends it early and lets the release run.',
            'Each note stores the selected instrument number beside it. Plus and minus select the instrument.',
            'The row has four fields: note, instrument, command, command data. Digits go in with the hex keys 0 to 9 and A to F.',
            'Delete clears a cell. Control Z is undo.',
          ],
          goal: 'Four notes or more in the first pattern of channel 1.',
          panel: 'pattern',
          onScreen: (s) => s.recordMode,
          done: (s) => countNotes(s, 0) >= GT_TUTORIAL_MIN_NOTES,
          showMe: 'leadNotes',
        },
        {
          id: 'gt-1-play',
          title: 'Play the pattern',
          spotlight: at('gt-pattern'),
          narration:
            'Press {key:play_song_start|play_song|play_stop_toggle=the Play button} to play from the start of the song, or {key:play_pattern_start|play_from_cursor|play_pattern=the Play button} from the current order position. Record switches on and off with {key:toggle_record_mode|toggle_edit_mode=the Record button}.',
          tips: [
            'Follow in the toolbar makes the view scroll with playback.',
          ],
          goal: 'The song is playing.',
          done: (s) => s.playing,
          showMe: 'play',
        },
        {
          id: 'gt-1-stop',
          title: 'Stop',
          spotlight: at('gt-pattern'),
          narration:
            'Press {key:stop|play_stop_toggle=the Stop button} to stop. A playing song keeps the SID engine busy, so stop it when you edit sounds.',
          goal: 'Playback is stopped.',
          done: (s) => !s.playing,
          showMe: 'stop',
        },
      ],
    },

    // ── 2 ── wired ────────────────────────────────────────────────────────────
    {
      id: 'gt-bass',
      title: '2. A bass instrument',
      steps: [
        {
          id: 'gt-2-studio',
          title: 'Open the Studio view',
          spotlight: at('gt-view-studio'),
          narration:
            'A SID instrument is an envelope plus pointers into four shared tables. The Studio view shows all of that as knobs and curves. Switch from PRO to Studio in the toolbar.',
          tips: [
            'PRO is the hex tracker. Studio is the sound designer with the table editor beside it. Both edit the same song data.',
          ],
          goal: 'The Studio view is open.',
          done: (s) => s.viewMode === 'studio',
          showMe: 'studioView',
        },
        {
          id: 'gt-2-select',
          title: 'Select instrument 2',
          spotlight: at('gt-instrument'),
          narration:
            'Instrument 1 is the sawtooth we used for the melody. We build the bass in instrument 2. Press plus to select it.',
          tips: [
            'A song has 63 instruments. The pattern stores the instrument number, so changing an instrument changes every note that uses it.',
          ],
          goal: 'Instrument 2 is selected.',
          done: (s) => s.currentInstrument === GT_TUTORIAL_BASS,
          showMe: 'selectBass',
        },
        {
          id: 'gt-2-envelope',
          title: 'Shape the envelope',
          spotlight: at('gt-section-Envelope'),
          narration:
            'The envelope has four values from 0 to 15: attack, decay, sustain, release. For attack, decay and release, 0 is the fastest and 15 the slowest. Sustain is a level: 0 is silent and 15 is the loudest. A bass needs a hard start and a body that holds. Set Attack to 2 or lower and Sustain to 8 or higher.',
          tips: [
            'The SID has no volume per voice. The sustain level is your channel fader, so set it per instrument with the mix in mind.',
            'Attack 0 can make the first wave table row come out quiet. If the start of a note is weak, try Attack 1.',
            'A plucked sound is Attack 0, Decay 9, Sustain 0, Release 0: the note dies by itself, no key off needed.',
          ],
          goal: 'Instrument 2: Attack 2 or lower, Sustain 8 or higher.',
          panel: 'instrument',
          done: (s) => { const i = bass(s); return !!i && (i.ad >> 4) <= 2 && (i.sr >> 4) >= 8; },
          showMe: 'bassEnvelope',
        },
        {
          id: 'gt-2-wave',
          title: 'Give it a pulse waveform',
          spotlight: at('gt-section-Start Waveform'),
          narration:
            'An instrument makes sound through its wave program: a list of steps in the wave table, one step per tick. Under Start Waveform switch Pulse and Gate on. Then press Add Step under Wave Program. The instrument now points at a wave table row with a gated pulse wave.',
          tips: [
            'An instrument with wave pointer 00 has no wave program and stays silent.',
            'Waveform bits: 10 triangle, 20 sawtooth, 40 pulse, 80 noise. Bit 01 is the gate: on starts attack, off starts release.',
            'Bit 08 is the test bit. It silences the oscillator and resets it. That is why a first frame of 09, gate plus test, makes every note start from the same point of the wave.',
            'Two waveforms at once give a combined waveform. They sound different on a 6581 and an 8580 and can be very quiet.',
          ],
          goal: 'Instrument 2 has a wave program that starts with a pulse wave.',
          panel: 'instrument',
          onScreen: (s) => selected(s)?.wavePtr === 0,
          done: (s) => {
            const i = bass(s);
            return !!i && i.wavePtr > 0 && ((s.tables.wave?.left[i.wavePtr - 1] ?? 0) & PULSE_BIT) !== 0;
          },
          showMe: 'bassWave',
        },
        {
          id: 'gt-2-pulse',
          title: 'Set the pulse width',
          spotlight: at('gt-section-Pulse Width'),
          narration:
            'A pulse wave has a width, and the width is the tone: half is a hollow square, narrow is thin and nasal. Draw a curve in the Pulse Width box. A slow sweep keeps a long bass note alive.',
          tips: [
            'With no pulse program the voice keeps the pulse width it had before. In a fresh song that can be zero, and a pulse wave of width zero is silent.',
            'Pulse width is 12 bits, 000 to FFF. 800 is the square. Values the same distance above and below 800 sound the same.',
            'Slow pulse sweeps are the cheapest way to make three voices sound like more.',
          ],
          goal: 'Instrument 2 has a pulse program.',
          panel: 'instrument',
          onScreen: (s) => { const i = selected(s); return !!i && i.wavePtr !== 0 && i.pulsePtr === 0; },
          done: (s) => (bass(s)?.pulsePtr ?? 0) > 0,
          showMe: 'bassPulse',
        },
        {
          id: 'gt-2-pulse-bytes',
          title: 'Read the pulse table',
          spotlight: at('gt-table-pulse'),
          narration:
            'The curve you drew is stored as rows in the pulse table. Each row has a left and a right byte. Left 80 to FF sets the width: the low digit of the left byte and the right byte together are the 12 bit width. Left 01 to 7F is a sweep: the left byte is the time in ticks and the right byte is the signed speed. Left FF is a jump to the row in the right byte, and FF 00 stops.',
          tips: [
            'Example: 88 00 then FF 00 sets width 800 and stops.',
            'Example: 88 00, 40 20, 40 E0, then a jump back to the second row. Width starts at 800, rises for 64 ticks, falls for 64 ticks, and repeats.',
            'All instruments share the one pulse table. Never point a jump at a row that holds FF.',
            'Pattern command 9 with data 00 stops the pulse program of a voice.',
          ],
          panel: 'tables',
          onScreen: (s) => s.activeTable === 1,
        },
        {
          id: 'gt-2-timing',
          title: 'Gate timer and hard restart',
          spotlight: at('gt-section-Timing'),
          narration:
            'Look at the Timing box. The SID envelope has a flaw: when a new note starts while the old envelope is still running, the attack can come late or not at all. GoatTracker works around it. A few ticks before the next note it gates the voice off and resets the envelope. That is hard restart, and Gate Timer is the number of ticks. The default of 2 is right for most sounds.',
          tips: [
            'Gate Timer must be lower than the tempo. With gate timer 2 the tempo must be 3 or higher. An illegal value stops playback.',
            'Hard restart cuts the end of every note by the gate timer. At a fast tempo that gap is audible: use long release values sparingly on fast lines.',
            'For legato lines switch hard restart and the gate off before the note both off in the Timing box. The envelope then runs on from note to note.',
            'Pattern command 3 with data 00 ties a note: the pitch changes, the envelope and the tables do not restart.',
          ],
          panel: 'instrument',
          onScreen: (s) => { const i = selected(s); return !!i && i.wavePtr !== 0 && i.pulsePtr !== 0; },
        },
        {
          id: 'gt-2-bassline',
          title: 'Write the bass line on channel 2',
          spotlight: at('gt-pattern', 'gt-view-pro'),
          narration:
            'Go back to the PRO view. Press Tab to move to channel 2. Keep instrument 2 selected and lower the octave with F9. Enter at least four bass notes.',
          tips: [
            'Keep the bass on one voice for the whole song when you can. The listener hears a voice change as a drop out.',
            'Bass notes one or two octaves under the melody leave room: three voices that share an octave blur into one.',
          ],
          goal: 'Four notes or more with instrument 2 in the first pattern of channel 2.',
          done: (s) => countNotes(s, 1, GT_TUTORIAL_BASS) >= GT_TUTORIAL_MIN_NOTES,
          showMe: 'bassNotes',
        },
      ],
    },

    // ── 3 to 10 ── action steps wired; reading steps have no gate ─────────────
    {
      id: 'gt-voice-plan',
      title: '3. Plan the three voices',
      steps: [
        {
          id: 'gt-3-plan',
          title: 'Three voices, three jobs',
          narration:
            'The SID has three voices and no more. Every sound in the song takes one of them for as long as it plays. Decide now what each voice does. The classic plan: channel 1 is the lead, channel 2 is the bass, channel 3 is drums and everything else.',
          tips: [
            'A voice plays one instrument at a time, but it can change instrument on every row. One channel can carry kick, snare and a short chord stab in turn.',
            'Sync and ring modulation use the neighbour voice as their source: voice 1 uses voice 3, voice 2 uses voice 1, voice 3 uses voice 2. Plan a sync lead next to a voice that is free to be its source.',
          ],
        },
        {
          id: 'gt-3-share',
          title: 'Share a voice',
          narration:
            'To sound bigger than three voices, share. Let the drums interrupt the bass: a kick on the beat replaces the bass note for a few rows, and the ear fills in the missing bass. Play chords as fast arpeggios on one voice. Put echo notes of the lead into gaps of another channel.',
          tips: [
            'Drums on the bass channel work best with short drums and a bass note that restarts right after.',
            'Leave rows empty on purpose. A voice that is free for a moment is room for a fill.',
          ],
        },
      ],
    },
    {
      id: 'gt-drums',
      title: '4. Drums from the wave table',
      steps: [
        {
          id: 'gt-4-wavetable',
          title: 'How a wave table row works',
          spotlight: at('gt-table-wave'),
          narration:
            'Open the Wave tab of the table editor. A wave program runs one row per tick. The left byte is the waveform: 10 to DF sets the waveform register, 00 keeps it, 01 to 0F waits that many ticks, FF jumps to the row in the right byte. The right byte is the pitch: 00 to 5F is semitones above the pattern note, 60 to 7F is below it, 80 keeps the pitch, and 81 to DF is an absolute note that ignores the pattern note.',
          tips: [
            'The first row of a wave program cannot be a wait or a keep. It must set a waveform.',
            'FF 00 ends the program and holds the last waveform. Never jump onto a row that holds FF.',
            'The jump target is an absolute row number of the shared table. When you move a program, fix its jump.',
          ],
          panel: 'tables',
          onScreen: (s) => s.activeTable === 0,
        },
        {
          id: 'gt-4-snare',
          title: 'A snare',
          spotlight: at('gt-section-Wave Program'),
          narration:
            'A drum is a wave program with absolute notes, so it sounds the same on every pattern note. Build it in instrument 3. This snare is from the GoatTracker manual: 81 D0, 41 AA, 41 A4, 80 D4, 80 D1, then FF 00. One tick of noise for the hit, two ticks of pulse for the body, two ticks of noise with the gate off for the tail. Give the instrument a pulse width of 800.',
          tips: [
            'Left 81 is noise with the gate on. Left 80 is noise with the gate off: the release runs while the noise still sounds.',
            'A kick uses the same idea: one bright first tick, then a pulse or triangle on absolute notes that fall quickly.',
            'Drums want a fast envelope: Attack 0 and a short decay or release. Sustain sets how loud the drum is in the mix.',
            'After noise, the test bit matters. A first frame of 09 resets the oscillator so the noise generator cannot lock up silent.',
          ],
          goal: 'Instrument 3 has a wave program that starts with noise on an absolute note.',
          panel: 'instrument',
          done: (s) => {
            const first = waveProgram(s, GT_TUTORIAL_SNARE)[0];
            return !!first && (first[0] & NOISE_BIT) !== 0 && first[1] >= WAVE_ABSOLUTE;
          },
          showMe: 'snare',
        },
      ],
    },
    {
      id: 'gt-lead',
      title: '5. Lead, arpeggio and vibrato',
      steps: [
        {
          id: 'gt-5-arpeggio',
          title: 'Chords on one voice',
          spotlight: at('gt-section-Wave Program'),
          narration:
            'An arpeggio plays the notes of a chord one after the other, fast enough to hear a chord. In GoatTracker it is a wave program. Build it in instrument 4. The chord buttons under Wave Program build one for you. By hand, a major chord is: 41 00, 00 04, 00 07, 00 0C, 00 00, then a jump back to the second row. The left byte 00 keeps the waveform, the right byte steps through the chord.',
          tips: [
            'A minor chord with two ticks per note: 21 00, 02 03, 02 07, 02 00, then a jump to the second row. The 02 rows wait.',
            'One instrument is one chord shape. Make a major and a minor instrument, or change the wave program from the pattern with command 8 and the table row as data.',
            'Fast arpeggios sound like a chord, slow ones like a melody. One tick per note is the classic C64 sound.',
          ],
          goal: 'Instrument 4 has a wave program with three different notes.',
          panel: 'instrument',
          done: (s) => new Set(waveProgram(s, GT_TUTORIAL_CHORD).map(([, r]) => r).filter((r) => r < 0x80)).size >= 3,
          showMe: 'chord',
        },
        {
          id: 'gt-5-vibrato',
          title: 'Vibrato from the speed table',
          spotlight: at('gt-table-speed', 'gt-view-studio'),
          narration:
            'Open the Speed tab. For vibrato a speed table row is two bytes: left is the speed, right is the depth. A lead vibrato is 03 40. The speed pointer of the instrument holds the row number: switch Show bytes on in the sound designer to see it. Vibrato Delay in the Timing box is the number of ticks before the vibrato starts, so the note can settle first. Give instrument 1, the lead, a vibrato row and a vibrato delay.',
          tips: [
            'Vibrato Delay 0 switches instrument vibrato off.',
            'Pattern command 4 with a speed table row as data adds vibrato to single notes.',
            'The speed table is shared by vibrato, portamento and funk tempo. It has no jumps: every row stands alone.',
            'Commands 1 and 2 slide the pitch up and down, command 3 slides to the note on the row. Their data is a speed table row too, read as one 16 bit speed.',
          ],
          goal: 'Instrument 1 has a speed pointer and a vibrato delay.',
          panel: 'tables',
          onScreen: (s) => s.activeTable === 3,
          done: (s) => { const i = s.instruments[GT_TUTORIAL_LEAD]; return !!i && i.speedPtr > 0 && i.vibdelay > 0; },
          showMe: 'leadVibrato',
        },
      ],
    },
    {
      id: 'gt-filter',
      title: '6. The filter',
      steps: [
        {
          id: 'gt-6-shared',
          title: 'One filter for the whole chip',
          spotlight: at('gt-section-Filter'),
          narration:
            'The SID has one filter. Each voice is either routed through it or not, and all routed voices get the same cutoff, the same resonance and the same mode. So the filter is a song decision, not an instrument decision. Give it to one voice at a time: usually the bass, sometimes the lead. Give instrument 2, the bass, a filter program.',
          tips: [
            'In the Filter box of the sound designer choose the mode, set Resonance, switch the voices on, and draw the cutoff curve.',
            'An instrument with filter pointer 00 leaves the filter alone. Only one channel at a time should play instruments that drive the filter, or they fight over it.',
            'From the pattern: command B sets resonance in the first digit and the voice mask in the second, command C sets the cutoff, command A starts a filter table program.',
          ],
          goal: 'Instrument 2 has a filter program.',
          panel: 'instrument',
          onScreen: (s) => (selected(s)?.filterPtr ?? 0) !== 0,
          done: (s) => (bass(s)?.filterPtr ?? 0) > 0,
          showMe: 'bassFilter',
        },
        {
          id: 'gt-6-table',
          title: 'Read the filter table',
          spotlight: at('gt-table-filter'),
          narration:
            'Open the Filter tab. Left 80 to F0 sets the filter: the first digit is the mode, 9 for low pass, A for band pass, C for high pass, and the right byte is resonance in the first digit and the voice mask in the second. Left 00 sets the cutoff to the right byte. Left 01 to 7F sweeps the cutoff: time in ticks, then signed speed. Left FF jumps.',
          tips: [
            'Example: 90 F1, 00 40, then FF 00. Low pass, full resonance, voice 1, cutoff 40.',
            'Voice mask: 1 is voice 1, 2 is voice 2, 4 is voice 3. Add them to route more than one.',
            'The filter program runs every tick, also on ticks where the pattern does nothing.',
          ],
          panel: 'tables',
          onScreen: (s) => s.activeTable === 2,
        },
        {
          id: 'gt-6-model',
          title: '6581 or 8580',
          spotlight: at('gt-sid-model'),
          narration:
            'The toolbar has the SID model. The 6581 is the older chip: its filter is dark and gritty and differs from one chip to the next. The 8580 is cleaner and its cutoff moves more evenly. Choose the model before you tune the filter, because a cutoff curve made for one sounds wrong on the other.',
          tips: [
            'Combined waveforms also differ between the two models. Check them on the model you choose.',
            'If the song must work on both, keep the filter moves gentle and test on both settings.',
          ],
          panel: 'song',
        },
      ],
    },
    {
      id: 'gt-arrange',
      title: '7. Arrange with the order list',
      steps: [
        {
          id: 'gt-7-orders',
          title: 'One order list per channel',
          spotlight: at('gt-orders'),
          narration:
            'The Orders matrix above the pattern editor is the arrangement. Each channel has its own list of pattern numbers, and the channels do not have to change pattern at the same time. Write a new pattern, then put its number in the order list of the channel that plays it.',
          tips: [
            'Patterns can have different lengths. Shift O and Shift P shrink and expand the pattern under the cursor.',
            'Shift F5 and Shift F6 copy and paste an order entry.',
            'An order list holds at most 254 entries before its end mark.',
          ],
          goal: 'One channel plays two patterns or more.',
          panel: 'orders',
          done: (s) => s.orders.some((_, ch) => orderEntries(s, ch).filter((b) => b < ORDER_COMMAND).length >= 2),
          showMe: 'newPattern',
        },
        {
          id: 'gt-7-reuse',
          title: 'Reuse patterns',
          spotlight: at('gt-orders'),
          narration:
            'An order list can also hold two commands: transpose and repeat. Transpose shifts every pattern after it up or down by semitones, so one bass pattern can follow the chords of the whole song. Repeat plays the next pattern up to 16 times. Both save memory, and memory is what a C64 song is short of. Put a transpose or a repeat in an order list.',
          tips: [
            'Drums use absolute notes in the wave table, so a transpose on their channel does not detune them.',
            'Build the song in blocks of patterns of the same length per channel. It keeps the three order lists easy to read.',
          ],
          goal: 'An order list holds a transpose or a repeat.',
          panel: 'orders',
          done: (s) => s.orders.some((_, ch) => orderEntries(s, ch).some((b) => b >= ORDER_COMMAND)),
          showMe: 'transpose',
        },
      ],
    },
    {
      id: 'gt-tempo',
      title: '8. Tempo and funk tempo',
      steps: [
        {
          id: 'gt-8-tempo',
          title: 'Tempo is ticks per row',
          spotlight: at('gt-pattern', 'gt-view-pro'),
          narration:
            'The tempo is the number of ticks one row lasts. A lower number is faster. Pattern command F sets it. Data 03 to 7F sets the tempo of all channels. Data 83 to FF sets only the current channel, to the value minus 80. The toolbar shows the tempo that is in effect. Enter F06 on row 00 of channel 1: command F, data 06.',
          tips: [
            'On a PAL machine a tick is one fiftieth of a second. Tempo 6 with four rows per beat is 125 beats per minute.',
            'Tempo 3 is the fastest that works with the default gate timer of 2. The gate timer must stay below the tempo.',
            'The tables run per tick, not per row. A faster tempo does not speed up arpeggios or sweeps.',
          ],
          goal: 'A pattern sets a tempo with command F.',
          panel: 'song',
          onScreen: (s) => isGT(s) && s.viewMode === 'pro',
          done: (s) => hasCommand(s, GT_CMD_TEMPO, (d) => (d & 0x7F) >= 3),
          showMe: 'tempo',
        },
        {
          id: 'gt-8-funk',
          title: 'Funk tempo',
          spotlight: at('gt-pattern', 'gt-view-pro'),
          narration:
            'Funk tempo alternates two tempos row by row, which gives swing. Put the two tempos in a speed table row, for example 09 06, and start it with pattern command E and that row number. Command F with data 00 or 01 goes back to the funk tempo after a normal tempo.',
          tips: [
            'The two values add up to the length of a pair of rows. 09 06 has the same overall speed as tempo 7 and a half.',
            'Keep the gate timer below the smaller of the two tempos.',
          ],
          goal: 'A pattern starts funk tempo with command E on a filled speed table row.',
          done: (s) => hasCommand(s, GT_CMD_FUNKTEMPO, (d) => d > 0 && (s.tables.speed?.left[d - 1] ?? 0) !== 0),
          showMe: 'funkTempo',
        },
      ],
    },
    {
      id: 'gt-mix',
      title: '9. Mix with three voices',
      steps: [
        {
          id: 'gt-9-levels',
          title: 'Levels',
          narration:
            'There is no mixer on a SID. The level of a voice is the sustain value of its instrument, plus the waveform: pulse and sawtooth are loud, triangle is soft. Pattern command D sets the master volume of the chip. Balance the song by editing sustain values, starting with the bass.',
          tips: [
            'Listen to each pair of voices alone: clear nothing, mute a channel instead.',
            'Commands 5 and 6 set attack and decay, and sustain and release, from the pattern. Use them for accents and fades instead of extra instruments.',
          ],
        },
        {
          id: 'gt-9-space',
          title: 'Room for each voice',
          narration:
            'Separate the voices by octave, by waveform and by time. Bass low on pulse, lead high on sawtooth or a narrow pulse, drums short. Short decays leave gaps, and gaps are where the other voices are heard. Route only one voice through the filter, so the filtered sound stands apart from the two dry ones.',
          tips: [
            'A long release on the lead overlaps the next note only in the envelope, not in pitch: the voice still plays one note. Use it for tails at phrase ends.',
            'If the lead and bass mask each other, change the pulse width of one before you change its level.',
          ],
        },
      ],
    },
    {
      id: 'gt-export',
      title: '10. Save and export',
      steps: [
        {
          id: 'gt-10-save',
          title: 'Save the song',
          narration:
            'Load, save and export are in the main menu. Export writes a .sng file: the editable GoatTracker song, with all patterns, instruments and tables. Keep it. The player formats in the next step cannot be loaded back for editing.',
          tips: [
            'Use Stop before you export, so the engine is idle.',
          ],
        },
        {
          id: 'gt-10-player',
          title: 'Export a player',
          narration:
            'The export dialog has GoatTracker Player. It packs the song with a replay routine in one of three forms: a SID music file for players and collections, a Commodore 64 program with a load address header, or a raw binary. Set the load address, in hex and page aligned, at 0400 or above and outside D000 to DFFF. Set the zero page address the player may use, 02 to FE.',
          tips: [
            'The Commodore 64 program export needs a single SID song. A song switched to two SIDs cannot be exported that way.',
            'If the song plays on the SID3 or DevilSID core here, the exported player runs on a real SID: filter, resonance and drive sound different. Check the song on the 6581 or 8580 setting before export.',
            'For a demo or game, ask the coder for the load address and the free zero page bytes before you export.',
          ],
        },
      ],
    },
  ],
};
