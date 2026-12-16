// SPDX-License-Identifier: GPL-3.0-only
// "How to play it" from upstream web/emu/index.html (sbegueria/fm1-dub d6a40fdb), text unchanged; generated once.
export type Fm1DubHelpBlock =
  | { kind: 'heading' | 'para' | 'item'; text: string }
  | { kind: 'term'; term: string; text: string };

export const FM1DUB_HELP: Fm1DubHelpBlock[] = [
 {
  "kind": "heading",
  "text": "Pages and knobs"
 },
 {
  "kind": "para",
  "text": "One page a layer, each on its own button. The levels are on OCT− / OCT+ (on a layer's page: 5 a press, held on; both together, quickly: the layer muted or back) and on the Arrangement page's channel strips (SEL, a part's white key held: its Level), whose meters show every part's level. SELECT is the DJ filter, on every page (each piece keeps its own: it is saved with the piece and comes back when you choose it). The pages, as their buttons sit on the panel: Dub (FX), Chord (ENV), Bass (LFO), Setup (GLO), Form (HOME), Noise (SAVE), Pings (ARP), Drums (SEQ); the page's name is on the line above the knobs, at its left (with its place, 2/4), the voice at its right; the header shows where you are: the section and the phrase's eight bars, and in a song a hairline that is the whole song. A button with one page stays on it pressed again; one with several steps through them. Each layer's first page is its part (what it plays, and its Vary: a trim on the Form page's Vary, 0 following it, the far left Hold); its button pressed again opens its voice page: four knobs that shape its sound, most 0 in the middle (the voice as it is), −50 to +50 (the chord's Attack and the pings' Bend 0 to 100, from the voice's own); the drums have two, Kick and Hats. A third press opens its FM page: the algorithm (drawn on the screen), the upper operators' ratio, the feedback (on an FM voice); the chord's has its Colour too and the bass's its Bite, on every voice. The chord's five pages: Chord (Density, Throws, Change, Vary), Chord voice (Attack, Decay), Chord filter (Cutoff, Reso, Env: how far each stab opens the filter, Env decay: how quickly it closes; the screen draws the sweep), Chord FM (Algo, Ratio, Feedback, Colour) and Chord LFO, its slow movement: a wave in time with the music and a slow random wander with it, like a hand riding the filter, as much as the Form page's Drift says (Drift: more or less than Form's Drift, 0 as Form's, the far left still; Wave: the wave's share against the wander, 0 the wander alone, 50 half each, 100 the wave alone, a sine; Rate, 1 to 32 bars; Target, where it goes: Cutoff, Reso or Colour, the knob it moves showing it, also on ALGORITHM; the screen draws it across: the past at the left, what's heard bold, the wave a thin white line and the wander a thin pink one, now in the middle, the wave ahead at the right, its reach in its Target's units at the edge, at one scale: it grows and shrinks in height with Form's Drift and the page's). The noise has one too (SAVE a third time); the bass and the pings have none. A knob centred on 0 stops there on its way through (three clicks, within 3 s of each other, to leave it). On a layer's page, ALGORITHM changes its voice (the chord: Saws, Keys, Organ, Pad, Bell, Tonewheel, Noise; the pings: Blip, Marimba, Glass, Wood, Drop; the bass: Sub, Punch, Rubber, Pluck, Growl; the drums' kit: Tight, Deep, Punch, Soft, Dusty). Each piece remembers its own settings."
 },
 {
  "kind": "heading",
  "text": "Form HOME"
 },
 {
  "kind": "term",
  "term": "Energy",
  "text": "Busier or sparser, now: down, sparser and drier; up, busier and brighter; 0 in the middle. It leans the sections, never locks them (far down a Groove comes as a Thin, far up a Break as a Groove). For playing: not saved. (The DJ filter is on SELECT, on every page.)"
 },
 {
  "kind": "term",
  "term": "Vary",
  "text": "How much the loop changes, held to restless, every step heard: the stab and shaker patterns turn, bars go without a stab, ping notes change, the drums' and the bass's phrase plan (A A A B) changes more often, the kick's shape wanders; at 0 the loop held, at 50 the classic records' middle (0 to 50 a straight line to it, then each step about 5% more than the last), at 100 the most restless. Each layer's Vary trims it (its part page). Hold SEL to lock the groove."
 },
 {
  "kind": "term",
  "term": "Motion",
  "text": "The arrangement, in three zones (marked on the ring, the zone named as it turns): Breathes (0 to 39), parts ridden out and back (the pings, hats or noise right out, the chord or the bass 12 dB down), echoes swelled, the kick out a bar or two, off the 8-bar grid; at 0 nothing ever leaves; Sections (40 to 69), Thin and Groove phrases join, rarely at first, then often; Breaks (70 to 100), Breaks join, the kick and the bass out a phrase. Only the arrangement: how far the sound moves is Drift's."
 },
 {
  "kind": "term",
  "term": "Drift",
  "text": "How much the sound moves, still to restless, every step heard: the chord's and the noise's LFOs (each its wave and its random wander, their pages' Wave the share; their pages' Drift more or less of it), how far the filter's long sweeps go (a new place every 6 to 20 bars, Basic's 4 to 14, off the phrase line), the echo's heads wandering and its feedback leaning, the dub mixer's slow rides of the parts' levels and sends. 0 still; 50 about an octave of filter movement, the levels a few dB; 100 restless."
 },
 {
  "kind": "heading",
  "text": "Chord ENV"
 },
 {
  "kind": "term",
  "term": "Density, Throws",
  "text": "One to six stabs a bar, off the beat, then three written figures, Quadrant (two bars, A and B), Loop (thirteen semicorcheas a bar) and Skank (the chord on two and four, reggae's chop); how often a stab is thrown into the echo (50: about one in eight; 100: one in three; 0: none but a fill's last)."
 },
 {
  "kind": "term",
  "term": "Change, Vary",
  "text": "How long a chord lasts, 2 to 64 bars, or Hold (the Walk page's dots fill on the way to the next; EDIT moves on at the next bar); the stabs' turns, a trim on the Form page's Vary (0 as Form's, the far left Hold: still, +50 more)."
 },
 {
  "kind": "term",
  "term": "ENV again: Chord voice",
  "text": "Attack, Decay. ENV a third time: Chord filter: Cutoff (the resonant low-pass, darker or brighter than the piece's own: 0 in the middle), Reso, Env (how far each stab opens it), Env decay (how quickly it closes). A fourth: Chord FM (Algo, Ratio, Feedback; Colour on every voice); a fifth: Chord LFO; a sixth: Chord glide (one knob, Cutoff, Reso, Colour, Decay or Level, moved one way across a song's main, from the piece's own: Target, Amount, Fall or Rise, Span; in Song and Set only; or Wander, a slow drift around the piece's value, KNOB 4 its Period, 8 to 64 bars, Endless too)."
 },
 {
  "kind": "heading",
  "text": "Pings ARP"
 },
 {
  "kind": "term",
  "term": "Density, Vary",
  "text": "How many notes each of the four loops (13, 17, 23, 29 eighths) holds; how often the loops change, a trim on Form's Vary (0 as Form's, Hold still, +50 more)."
 },
 {
  "kind": "term",
  "term": "ARP again: Pings voice",
  "text": "Octave (two down to two up), Tone, Length, Bend. ARP a third time: Pings FM (Algo, Ratio, Feedback, Upper)."
 },
 {
  "kind": "heading",
  "text": "Bass LFO"
 },
 {
  "kind": "term",
  "term": "Groove, Vary",
  "text": "Drone, Offbeat, Dotted, Sync or Roller, sparse to busy, then Quadrant (x...|..x.|x...|..x., its fifths on the \"ands\" when Fifth is up), then the reggae ones: Steppers (a note on every beat) and the riffs Nile, Zion and Satta (lines after the records, in the key on any root and mode); how often its phrase's figure is drawn anew, a trim on Form's Vary (0 as Form's, Hold kept, +50 more)."
 },
 {
  "kind": "term",
  "term": "Density, Fifth",
  "text": "How many of the groove's notes play, from the bar's first alone (0) to all (100), the last one fading in, in two zones (marked on the ring): Sparse (0 to 29) and Pickups (from 30: a busy bar adds a pickup into the next); how often it leans on the fifth."
 },
 {
  "kind": "term",
  "term": "LFO again: Bass voice",
  "text": "Octave, Shape, Gate, Glide. LFO a third time: Bass FM (Algo, Ratio, Feedback; Bite on every voice)."
 },
 {
  "kind": "heading",
  "text": "Drums SEQ"
 },
 {
  "kind": "term",
  "term": "Kick, Hits",
  "text": "The kick's shape, a switch, from the next bar: Four (four on the floor), Ghost (two and four ghosted), Half (one and three), Drop (three alone, the reggae one drop; the Rim zone's rim on three with it), One (the downbeat); Vary has it wander from there a phrase at a time. How busy the hats are, in four zones (marked on the ring): Shaker (0 to 14, a step more as it turns; 0 no hats), Open hat (from 15, on one and three's offbeat), Offbeats (from 40, on every offbeat), Rim (from 70, on two and four)."
 },
 {
  "kind": "term",
  "term": "Vary",
  "text": "How often the drums change: the kick's shape, the shaker's steps, the clap. (Duck is on the Arrangement page.)"
 },
 {
  "kind": "term",
  "term": "SEQ again: Kick; again: Hats",
  "text": "The kick's Tune, Length, Punch (left of −50, Soft: the kick swells in over 1 to 40 ms, no click) and Rumble (a dark roar under it); the hats' Level (about ±12 dB against the kick), Tone and Length. SEQ a fourth time: the Pattern page: five lanes of sixteen steps on the white keys (a short tap on or off, a black key held + a white: accented); a step's key held, the knobs are that step's own (Accent, Pitch in semitones, Chance, Sound; a hold never turns the step on or off); ALGORITHM there, the lane's sound (a kit's)."
 },
 {
  "kind": "heading",
  "text": "Noise SAVE"
 },
 {
  "kind": "term",
  "term": "Density, Vary",
  "text": "A crackle groove ringing on the chord: how many hits in two bars; how often the groove is drawn anew."
 },
 {
  "kind": "term",
  "term": "SAVE again: Noise voice",
  "text": "Air (the quiet hiss under it), Tone (the rings darker or brighter), Decay (how long each hit rings), Width (mono to wide). Its level on OCT− / OCT+; its plate and echo its channel strip's (the Arrangement page, white 6 held). ALGORITHM its character: Vinyl, Tape, Dust, Room, Machine."
 },
 {
  "kind": "term",
  "term": "SAVE a third time: Noise LFO",
  "text": "The noise moving, as the Chord LFO: Drift (on the Form page's Drift), Wave (0 the wander alone, 100 the wave alone), Rate (also 1/2 and 1/4, a round a negra), Target: Filter (a low-pass on the whole noise), Tone, Air or Pan (the noise left and right: a ping-pong) (ALGORITHM too)."
 },
 {
  "kind": "term",
  "term": "SAVE a fourth time: Noise glide",
  "text": "As the Chord glide: its Filter, Tone, Air, Level or Width moved one way across a song's main (the noise rising, say), in Song and Set only, or wandering around it. Width: the noise's spread and, with the Noise LFO on Pan, its ping-pong's reach, from the middle (0) to the sides (100)."
 },
 {
  "kind": "heading",
  "text": "Dub FX"
 },
 {
  "kind": "term",
  "term": "Echo, Echo time",
  "text": "The tape echo's send; its time, an eighth to a bar (dotted eighth the classic)."
 },
 {
  "kind": "term",
  "term": "Feedback, Reverb",
  "text": "How long the echo's tail lasts, 1.5 to 15 s (each repeat blurrier and darker than the last); the plate's send. FX again: the Echo page, Blur, Tone, Size and Cloud (how much of the reverb goes through the granular cloud)."
 },
 {
  "kind": "heading",
  "text": "Setup GLO"
 },
 {
  "kind": "term",
  "term": "Tune",
  "text": "Fine tuning in cents, for every piece."
 },
 {
  "kind": "term",
  "term": "MIDI out, Lights, Values",
  "text": "MIDI out over USB; the key lights and the buttons' glow; the knobs' numbers a moment as a page opens (Peek), or Always. The audio load shows in the header, at its right."
 },
 {
  "kind": "term",
  "term": "Set GLO again",
  "text": "The eight pieces by name, the one playing lit (in Set mode the next marked, those past a set's end dimmed), the loaded set's name beside the page's. Mode (KNOB 1): Endless (as ever), Song (PLAY: an intro, the main, an outro, then silence) or Set (the songs in turn, from this piece to the last), for every piece. Transition (KNOB 2, Set mode alone), how one piece hands over to the next: LP (a pause, then the next from its intro), Segue (no stop: the next intro under the old echo held) or Mix (the tempo glides, the next kick in under the echo). Store (KNOB 3): your pieces as they are now kept as a set (the set loaded, else the first empty; a click a set number); rest on one and the FM-1 asks STORE SET n? (GLO yes); only while stopped. Load (KNOB 4): a set stored here, a click a set; rest on one and the FM-1 asks LOAD SET n? (GLO yes), as a load from the Sets page; only while stopped."
 },
 {
  "kind": "heading",
  "text": "Song HOME again"
 },
 {
  "kind": "term",
  "term": "Intro, Main, Outro",
  "text": "The piece's song in bars, a phrase a click (32, 160, 32): the parts coming in one by one, the piece, the parts leaving. HOME held + PLAY: the outro from the next phrase, in any mode; again, back to the main."
 },
 {
  "kind": "term",
  "term": "Kind",
  "text": "Ambient first (the noise and the chord's wash) or Pulse first (the kick and the bass)."
 },
 {
  "kind": "heading",
  "text": "Key HOME a third time"
 },
 {
  "kind": "term",
  "term": "Tempo, Root",
  "text": "40 to 160 (under about 43 the echo's bar stays at the tape's 5.6 s); the key's root."
 },
 {
  "kind": "term",
  "term": "Mode, Swing",
  "text": "The scale (as ALGORITHM sets it off the Form page; with five Japanese scales: Hirajoshi, In, Iwato, Yo, Insen); the off sixteenths late."
 },
 {
  "kind": "heading",
  "text": "Buttons"
 },
 {
  "kind": "item",
  "text": "Keys are the scale: each one adds or removes its note. The root stays. A lit key (a pressed one, to a screen reader) is in the scale."
 },
 {
  "kind": "item",
  "text": "PLAY plays / rests. REC tapped: dub hold, the echo and the cloud repeat what they hold; held: the effects grid, sixteen effects on the white keys (echo: Throw, Time x2, Tape stop, Swell; filter: Low-pass, High-pass, Wah, Phone; space: Verb, Crash, Freeze, Wash; rhythm: Stutter, Gate, Siren, Riser). EDIT a tap: the Chords page (again: the Walk page, the circle of fifths: the walk and Change); held: the next chord, on the next bar; held on: new chords. Every long press says what it did on a card in the middle."
 },
 {
  "kind": "item",
  "text": "SELECT the DJ filter, on every page (left shut, right open, Off in the middle; the piece's own, saved with it). ALGORITHM on a layer's page its voice, on the LFO pages their Target (Cutoff, Reso, Colour; Filter, Tone, Air, Pan), on the Chords page the walk (Home, Wander, Free), elsewhere the screen (ripples, scope, spectrum, tape); the mode is on the Key page (HOME a third time); PRESETS the piece (each remembers how you left it)."
 },
 {
  "kind": "item",
  "text": "SEL the Arrangement page: the screen a desk's meters, a row a part (the chord, the pings, the bass, the kick, the hats, the noise) and the master, each its level's notch on it, a mute dark, a solo dimming the rest, the duck's gain reduction under the master (a red ! in the header, on any page, while the master clips); the knobs Width (how far the echoes spread, each repeat wider than the last, the dry in the middle; the piece's), the second free (the dub mixer, the desk riding itself, the parts' levels and sends, the chord's filter and the echo's feedback moving slowly, off the phrase lines, is the Form page's Drift; a part ridden out and back or its echo swelled is Motion's; the notches and a held strip's knobs show the rides), Wet (the whole music dry, or drowned in the echo; 0 in the middle), and Duck (how far each beat pushes the rest down, the piece's own). The white keys 1–6, a tap, mute and bring back the chord, pings, bass, kick, hats and noise (their levels kept: the same mutes as OCT− + OCT+); held, they are a part's channel strip (as the meters' rows): Level, Echo send, Plate send (50 as the piece sends, 0 none, 100 twice; the kick's from 0) and Filter (before the sends, centred: left a low-pass darkening the part, right a high-pass thinning it, off in the middle), and the black keys 1–5 are the chord, pings, bass, hats with the rim and the clap (each the white key on its left) and the kick (D♯4; the noise none): a tap solos that part, held throws it into the echo, slammed in 6 dB under its own level whatever its sends, the feedback climbing so the repeats stack (the chord every stab, the bass driven), its tails left to ring; white 7–8 are dark, the gap; white 9–12, held, push the filter open, shut it, drop the floor (the kick and the bass), push the echo; white 13–16, held, four of the grid's effects: Time x2, Freeze, Tape stop, Stutter; black 8–11 are four dub sirens, Wail, Whoop, Hi-lo and Laser, into the echo (a tap, a short one, about a bar; held past a third of a second, the slow one till you let go, its own page on the knobs: Pitch, Rate, Depth, Echo, kept for its next tap; Whoop out of tune on purpose, the others on the piece's key). The keys that do something are lit. A page's button leaves it: the keys are the scale again (the mutes and solos stay). Hold SEL: Lock, each phrase keeping the kick, the drums' and the bass's plan and the noise's groove (hold again: off)."
 },
 {
  "kind": "item",
  "text": "OCT− / OCT+ on a layer's page (Chord, Pings, Bass, Drums, Noise, and their other pages) its level, 5 a press (held: on); both together and let go within a second, the layer muted or back, its level kept (as the Arrangement page's white 1–6; held 5 s on the FM-1: the update mode). Elsewhere they do nothing. SAVE the Noise page (again: Noise voice; again: Noise LFO; again: Noise glide; held: a nudge to the noise); GLO held saves (held on: the piece back to its recipe)."
 },
 {
  "kind": "item",
  "text": "Hold a layer's button (ENV, ARP, LFO, SEQ; FX the space, SAVE the noise) for half a second: a nudge, its sound a small step somewhere new, pulled back to the piece's; held on (1.5 s), a shake, another voice, every value a big step. With a mouse, Shift-click to hold it, click again to let go."
 },
 {
  "kind": "heading",
  "text": "Mouse and touch"
 },
 {
  "kind": "item",
  "text": "Drag a knob up or down, or use the scroll wheel over it."
 },
 {
  "kind": "item",
  "text": "Click or touch buttons and keys. Several fingers at once work on a touch screen."
 },
 {
  "kind": "item",
  "text": "Combinations with a mouse: Shift-click (or right-click) a button to hold it down, click again to let go."
 },
 {
  "kind": "heading",
  "text": "Keyboard"
 },
 {
  "kind": "item",
  "text": "Tab goes through the knobs, the buttons and the keys. A knob turns with ↑ ↓ (or ← →), faster with Page Up Page Down."
 },
 {
  "kind": "item",
  "text": "A button or key: Space or Enter presses it, as long as you hold it. Shift+Space keeps a button held (REC, to play the effects grid on the keys) until you press it again."
 },
 {
  "kind": "item",
  "text": "The keys are one stop: ← → move between them."
 },
 {
  "kind": "para",
  "text": "Shortcuts, while the FM-1 has the focus (switch them off above if they get in the way of your screen reader's own):"
 },
 {
  "kind": "item",
  "text": "White keys 1–8: Q–I, 9–16: A–K. Black keys 1–11: 1–0, -."
 },
 {
  "kind": "item",
  "text": "Space PLAY, Enter REC (dub hold), V ENV (the Chord page), Esc HOME, Z / X OCT− / OCT+ (when no button or key has the focus)."
 },
 {
  "kind": "item",
  "text": "↑ ↓ turn SELECT (when no knob has the focus)."
 },
 {
  "kind": "heading",
  "text": "Saving"
 },
 {
  "kind": "para",
  "text": "Saving (GLO held) keeps your scale and sound in this browser, as the FM-1 keeps them in its memory. Factory reset forgets them. It is the firmware, not a recording: what you hear is DUB-1 running, at the FM-1's 44.1 kHz. The idea of running FM-1 firmware in the browser comes from Groove OS's emulator."
 }
];
