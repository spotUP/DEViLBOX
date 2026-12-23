/**
 * Lines the status field shows once when the app has started, before it goes
 * back to "All Right" (startupSequence.ts, showStartPunchLine). The field has
 * no width of its own: it gets what is left of the controls row, and a line
 * that does not fit wraps and makes the bar taller. So every line stays within
 * START_PUNCH_LINE_MAX characters (the field shows them in capitals).
 */
export const START_PUNCH_LINE_MAX = 32;

export const START_PUNCH_LINES: readonly string[] = [
  // Acid
  "Resonance is at three o'clock.",
  'Cutoff is shut. It gets worse.',
  'Env mod full. Hide the tweeters.',
  // Techno
  'The 909 does not take requests.',
  'The kick came to collect.',
  '138 BPM and not negotiating.',
  'Your warm-up is my soundcheck.',
  'This loop outlived the club.',
  'Open hats at 06:00. Still here.',
  'Four on the floor. Floor lost.',
  // Electro
  '808 cowbell. Final warning.',
  '808 decay long. Neighbours gone.',
  'Vocoder on. Humans off.',
  'Robots do not sweat. They sync.',
  // Jungle, drum and bass
  'Amen break, cut at 170. Duck.',
  'Reese bass below the fire code.',
  'At 170 the break takes hostages.',
  'Rewind. The selector insists.',
  'Time-stretched until it talked.',
  'Sub at 40 Hz. Chest optional.',
  // Dub, sound systems
  'Tape echo ate the snare. Good.',
  'Kicked the spring tank. Twice.',
  'Eight scoops. One bassline.',
  'The siren means it.',
  'Feedback up. Engineer smiling.',
  'Bass you sign a waiver for.',
  // Gabber
  '190 BPM. Rotterdam says hello.',
  'Clip the 909 kick. Then again.',
  'Distortion is the melody now.',
  'Mixer in the red since 1992.',
  // Industrial
  'We sampled the factory closing.',
  'The snare: a slammed fire door.',
  'EBM bassline. Boots required.',
  'Sequenced like an assembly line.',
  // Chiptune, SID
  'Three SID voices. Two to spare.',
  'No two 6581 filters agree. Fine.',
  'Chords cost voices. Arpeggiate.',
  'Pulse width swept until it begs.',
  'Our drummer is a noise channel.',
  'A Game Boy ran this PA once.',
  'Ring mod on voice 3. Brace.',
  // Amiga, trackers, demoscene
  'Four channels. Every one armed.',
  'Eight bits is enough violence.',
  'FFF: 255 BPM. Hold on.',
  'E93 on the snare. Take cover.',
  'D00. This pattern is over.',
  'A Guru Meditation is a drop too.',
  'One 880 K floppy. Whole album.',
  '64 K of code outplayed your DAW.',
  'Greetings to nobody this time.',
  'Samples stolen fair and square.',
  'Vblank is our only deadline.',
  'The cracktro beat the game.',
  'LED filter off. Mercy off.',
  'Ripped at 8363 Hz, and proud.',
  'Raster time left: none. Ship it.',
  'Party deadline: an hour ago.',
  'Copper list set to hostile.',
  'Tick 0 belongs to the kick.',
  'The breakdown is a trap.',
  // Drum machines
  'Swing at 66 percent. Limp home.',
  'A rimshot at 04:00 is a verdict.',
  'Sixteen pads, one bad attitude.',
  'Your fillings hum in F.',
  'The clap is late. On purpose.',
  'Snare roll, 32 bars. Suffer.',
  // Modular
  'Forty patch cables. One note.',
  'Unpatch that and lose a finger.',
  'Self-oscillating since Tuesday.',
  'The LFO knows where you live.',
  'No presets. No witnesses.',
  // DJ culture
  'Pitch fader at plus eight. Pray.',
  'Red lights mean it is working.',
  'Beatmatched by ear, in the dark.',
  'White label. Nobody gets the ID.',
  'Requests go in the bin. Thanks.',
  'Slipmats older than the booker.',
  'Low EQ killed. Wait for it.',
  'Monitors off. I know this one.',
  'Cue burn on every record I own.',
  // Club life
  'Do not lean on the bass bin.',
  'The ceiling is sweating again.',
  'Sunday afternoon. Same kick.',
  'The limiter filed a complaint.',
  'Blue lights outside. One more.',
  'Lights up at 07:00. We object.',
  'The fog machine has seniority.',
  'No encore. The fuse blew.',
  'Gaffer tape holds this set up.',
  'Ground loop hum is the intro.',
  // Studio
  '0 dB was a suggestion.',
  'Downsampled until it grew teeth.',
  'We send clock. You follow.',
  '24 pulses a beat. Keep up.',
  'Twelve bits on an S950. Enough.',
  'Ratio at infinity. Attack: now.',
  'Mono below 120 Hz. That is law.',
  'Powered on in 1988. Still hot.',
  'Operator six is feeding back.',
  'The sub found a loose screw.',
];
