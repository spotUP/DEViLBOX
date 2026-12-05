/**
 * Preset progressions as roman numerals. Adding a style or a progression = adding rows here.
 * Numerals are relative to `mode` (major or minor); upper case = major chord, lower = minor.
 */
import { parseRoman, type Progression } from './theory';

export interface ProgressionPreset {
  id: string;
  name: string;
  /** Free-text group shown as a section heading. */
  style: string;
  mode: 'major' | 'minor';
  /** Space-separated roman numerals, e.g. "I V vi IV". */
  numerals: string;
}

export const PROGRESSION_PRESETS: ProgressionPreset[] = [
  // Pop / rock
  { id: 'pop-axis', name: 'Axis (I V vi IV)', style: 'Pop / rock', mode: 'major', numerals: 'I V vi IV' },
  { id: 'pop-fifties', name: 'Fifties Doo-Wop', style: 'Pop / rock', mode: 'major', numerals: 'I vi IV V' },
  { id: 'pop-pachelbel', name: 'Pachelbel Canon', style: 'Pop / rock', mode: 'major', numerals: 'I V vi iii IV I IV V' },
  { id: 'pop-mixolydian', name: 'Mixolydian Rock', style: 'Pop / rock', mode: 'major', numerals: 'I bVII IV I' },
  { id: 'pop-twelve-bar', name: 'Twelve-Bar Blues', style: 'Pop / rock', mode: 'major', numerals: 'I7 I7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7' },
  { id: 'pop-sensitive', name: 'Sensitive Female', style: 'Pop / rock', mode: 'major', numerals: 'vi IV I V' },
  { id: 'pop-andalusian', name: 'Andalusian Cadence', style: 'Pop / rock', mode: 'minor', numerals: 'i VII VI V' },
  { id: 'pop-power-riff', name: 'Power Chord Riff', style: 'Pop / rock', mode: 'major', numerals: 'I5 bVII5 IV5 I5' },
  // Chiptune / game / demoscene
  { id: 'chip-aeolian', name: 'Aeolian Loop', style: 'Chiptune / game / demoscene', mode: 'minor', numerals: 'i VI VII i' },
  { id: 'chip-mario-cadence', name: 'Mario Cadence', style: 'Chiptune / game / demoscene', mode: 'major', numerals: 'I bVI bVII I' },
  { id: 'chip-heroic', name: 'Heroic Minor', style: 'Chiptune / game / demoscene', mode: 'minor', numerals: 'i VI III VII' },
  { id: 'chip-dorian', name: 'Dorian Vamp', style: 'Chiptune / game / demoscene', mode: 'minor', numerals: 'i IV i IV' },
  { id: 'chip-demoscene', name: 'Demoscene Minor', style: 'Chiptune / game / demoscene', mode: 'minor', numerals: 'i VII VI VII' },
  { id: 'chip-royal-road', name: 'Royal Road', style: 'Chiptune / game / demoscene', mode: 'major', numerals: 'IVmaj7 V7 iii7 vi' },
  // Electronic / dub / reggae
  { id: 'dub-one-drop', name: 'One Drop', style: 'Electronic / dub / reggae', mode: 'major', numerals: 'I IV I IV' },
  { id: 'dub-rockers', name: 'Rockers', style: 'Electronic / dub / reggae', mode: 'major', numerals: 'I IV V IV' },
  { id: 'dub-minor', name: 'Minor Dub', style: 'Electronic / dub / reggae', mode: 'minor', numerals: 'i VII i VII' },
  { id: 'dub-minor-skank', name: 'Minor Skank', style: 'Electronic / dub / reggae', mode: 'minor', numerals: 'i iv i iv' },
  { id: 'edm-deep-house', name: 'Deep House Minor', style: 'Electronic / dub / reggae', mode: 'minor', numerals: 'i7 iv7 i7 iv7' },
  { id: 'edm-phrygian', name: 'Phrygian Techno', style: 'Electronic / dub / reggae', mode: 'minor', numerals: 'i bII i bII' },
  // Jazz / soul
  { id: 'jazz-two-five-one', name: 'Two-Five-One', style: 'Jazz / soul', mode: 'major', numerals: 'ii7 V7 Imaj7 Imaj7' },
  { id: 'jazz-minor-two-five', name: 'Minor Two-Five-One', style: 'Jazz / soul', mode: 'minor', numerals: 'ii° V7 i i' },
  { id: 'jazz-turnaround', name: 'Turnaround', style: 'Jazz / soul', mode: 'major', numerals: 'Imaj7 vi7 ii7 V7' },
  { id: 'soul-neo', name: 'Neo-Soul Descent', style: 'Jazz / soul', mode: 'major', numerals: 'IVmaj7 iii7 ii7 Imaj7' },
  { id: 'soul-two-of-us', name: 'Just the Two of Us', style: 'Jazz / soul', mode: 'major', numerals: 'IVmaj7 III7 vi7 v7 I7' },
  { id: 'jazz-minor-blues', name: 'Minor Blues', style: 'Jazz / soul', mode: 'minor', numerals: 'i7 iv7 i7 V7' },
  { id: 'jazz-backdoor', name: 'Backdoor Cadence', style: 'Jazz / soul', mode: 'major', numerals: 'iv7 bVII7 Imaj7 Imaj7' },
  // House / techno / trance
  { id: 'house-minor-seven-vamp', name: 'Minor Seventh Vamp', style: 'House / techno / trance', mode: 'minor', numerals: 'i7 v7 i7 v7' },
  { id: 'house-organ-house', name: 'Organ House', style: 'House / techno / trance', mode: 'major', numerals: 'I IV vi V' },
  { id: 'house-techno-two-chord', name: 'Techno Two-Chord', style: 'House / techno / trance', mode: 'minor', numerals: 'i VI i VI' },
  { id: 'house-epic-trance', name: 'Epic Trance', style: 'House / techno / trance', mode: 'minor', numerals: 'i VI III VII' },
  { id: 'house-trance-lift', name: 'Trance Minor Lift', style: 'House / techno / trance', mode: 'minor', numerals: 'i iv VI VII' },
  { id: 'house-piano-house', name: 'Piano House', style: 'House / techno / trance', mode: 'major', numerals: 'vi IV I V' },
  // Drum and bass / jungle / garage
  { id: 'dnb-liquid', name: 'Liquid Two-Five', style: 'Drum and bass / jungle / garage', mode: 'major', numerals: 'ii7 V7 Imaj7 vi7' },
  { id: 'dnb-rolling-minor', name: 'Rolling Minor', style: 'Drum and bass / jungle / garage', mode: 'minor', numerals: 'i VI i VII' },
  { id: 'dnb-jungle-pad', name: 'Jungle Pad Vamp', style: 'Drum and bass / jungle / garage', mode: 'minor', numerals: 'i7 VImaj7 i7 VImaj7' },
  { id: 'dnb-garage-shuffle', name: 'UK Garage Shuffle', style: 'Drum and bass / jungle / garage', mode: 'minor', numerals: 'i7 v7 VImaj7 v7' },
  { id: 'dnb-dark-step', name: 'Dark Step', style: 'Drum and bass / jungle / garage', mode: 'minor', numerals: 'i VI v iv' },
  { id: 'dnb-atmospheric', name: 'Atmospheric Drum and Bass', style: 'Drum and bass / jungle / garage', mode: 'major', numerals: 'Imaj7 IVmaj7 Imaj7 IVmaj7' },
  // Synthwave / synth-pop / italo
  { id: 'synth-outrun', name: 'Outrun Drive', style: 'Synthwave / synth-pop / italo', mode: 'minor', numerals: 'i VI III VII' },
  { id: 'synth-italo-disco', name: 'Italo Disco', style: 'Synthwave / synth-pop / italo', mode: 'minor', numerals: 'i iv VII III' },
  { id: 'synth-synth-pop-lift', name: 'Synth-Pop Major Lift', style: 'Synthwave / synth-pop / italo', mode: 'major', numerals: 'I V vi iii IV' },
  { id: 'synth-power-ballad', name: 'Power Ballad', style: 'Synthwave / synth-pop / italo', mode: 'major', numerals: 'I iii IV V' },
  { id: 'synth-suspended-pad', name: 'Suspended Pad Loop', style: 'Synthwave / synth-pop / italo', mode: 'major', numerals: 'Isus2 Isus2 IVsus2 Vsus4' },
  { id: 'synth-sunset-sevenths', name: 'Major Seventh Sunset', style: 'Synthwave / synth-pop / italo', mode: 'major', numerals: 'Imaj7 IVmaj7 Imaj7 IVmaj7' },
  // Ambient / IDM / downtempo
  { id: 'ambient-lydian-float', name: 'Lydian Float', style: 'Ambient / IDM / downtempo', mode: 'major', numerals: 'I II I II' },
  { id: 'ambient-two-chord-drift', name: 'Two-Chord Drift', style: 'Ambient / IDM / downtempo', mode: 'major', numerals: 'Imaj7 vi7 Imaj7 vi7' },
  { id: 'ambient-suspended-drone', name: 'Suspended Drone', style: 'Ambient / IDM / downtempo', mode: 'major', numerals: 'Isus2 IVsus2 Isus2 IVsus2' },
  { id: 'ambient-downtempo-minor', name: 'Downtempo Minor', style: 'Ambient / IDM / downtempo', mode: 'minor', numerals: 'i7 VImaj7 IIImaj7 VII' },
  { id: 'ambient-aeolian-drift', name: 'Aeolian Drift', style: 'Ambient / IDM / downtempo', mode: 'minor', numerals: 'i7 VImaj7 i7 VImaj7' },
  { id: 'ambient-planing-sevenths', name: 'Planing Seventh Chords', style: 'Ambient / IDM / downtempo', mode: 'major', numerals: 'Imaj7 bVIImaj7 bVImaj7 bVIImaj7' },
  // Metal / punk / hardcore
  { id: 'metal-punk-three-chord', name: 'Punk Three-Chord', style: 'Metal / punk / hardcore', mode: 'major', numerals: 'I5 IV5 V5 IV5' },
  { id: 'metal-phrygian', name: 'Phrygian Metal', style: 'Metal / punk / hardcore', mode: 'minor', numerals: 'I5 bII5 I5 bII5' },
  { id: 'metal-aeolian-gallop', name: 'Aeolian Gallop', style: 'Metal / punk / hardcore', mode: 'minor', numerals: 'I5 VI5 VII5 I5' },
  { id: 'metal-tritone-riff', name: 'Tritone Riff', style: 'Metal / punk / hardcore', mode: 'minor', numerals: 'I5 bV5 I5 bV5' },
  { id: 'metal-doom-descent', name: 'Doom Descent', style: 'Metal / punk / hardcore', mode: 'minor', numerals: 'I5 VII5 VI5 V5' },
  { id: 'metal-pop-punk', name: 'Pop Punk', style: 'Metal / punk / hardcore', mode: 'major', numerals: 'I5 V5 VI5 IV5' },
  // Funk / disco / R&B
  { id: 'funk-dominant-vamp', name: 'Dominant Vamp', style: 'Funk / disco / R&B', mode: 'major', numerals: 'I7 IV7 I7 IV7' },
  { id: 'funk-dorian-vamp', name: 'Dorian Seventh Vamp', style: 'Funk / disco / R&B', mode: 'minor', numerals: 'i7 IV7 i7 IV7' },
  { id: 'funk-disco-two-five', name: 'Disco Two-Five', style: 'Funk / disco / R&B', mode: 'major', numerals: 'ii7 V7 ii7 V7' },
  { id: 'funk-disco-strings', name: 'Disco Strings Turn', style: 'Funk / disco / R&B', mode: 'major', numerals: 'vi7 ii7 V7 Imaj7' },
  { id: 'funk-slow-jam', name: 'Slow Jam', style: 'Funk / disco / R&B', mode: 'major', numerals: 'ii7 iii7 IVmaj7 V7' },
  { id: 'funk-mixolydian-groove', name: 'Mixolydian Funk Groove', style: 'Funk / disco / R&B', mode: 'major', numerals: 'I7 bVII7 IV7 I7' },
  // Blues / country / folk
  { id: 'blues-quick-change', name: 'Quick-Change Blues', style: 'Blues / country / folk', mode: 'major', numerals: 'I7 IV7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7' },
  { id: 'blues-eight-bar', name: 'Eight-Bar Blues', style: 'Blues / country / folk', mode: 'major', numerals: 'I7 V7 IV7 IV7 I7 V7 I7 V7' },
  { id: 'blues-country-three-chord', name: 'Country Three-Chord', style: 'Blues / country / folk', mode: 'major', numerals: 'I IV V I' },
  { id: 'blues-ragtime-circle', name: 'Ragtime Circle of Fifths', style: 'Blues / country / folk', mode: 'major', numerals: 'III7 VI7 II7 V7' },
  { id: 'blues-celtic-dorian', name: 'Celtic Dorian', style: 'Blues / country / folk', mode: 'minor', numerals: 'i IV i VII' },
  { id: 'blues-folk-plagal', name: 'Folk Plagal Loop', style: 'Blues / country / folk', mode: 'major', numerals: 'I IV I V' },
  // Hip hop / lo-fi / trap
  { id: 'hiphop-lofi-two-five', name: 'Lo-Fi Two-Five', style: 'Hip hop / lo-fi / trap', mode: 'major', numerals: 'ii7 V7 Imaj7 IVmaj7' },
  { id: 'hiphop-lofi-minor-sevenths', name: 'Lo-Fi Minor Sevenths', style: 'Hip hop / lo-fi / trap', mode: 'minor', numerals: 'i7 iv7 VII7 IIImaj7' },
  { id: 'hiphop-trap-minor', name: 'Trap Minor Loop', style: 'Hip hop / lo-fi / trap', mode: 'minor', numerals: 'i i VI VII' },
  { id: 'hiphop-boom-bap-jazz', name: 'Boom Bap Jazz Loop', style: 'Hip hop / lo-fi / trap', mode: 'major', numerals: 'ii7 V7 iii7 VI7' },
  { id: 'hiphop-trap-harmonic-minor', name: 'Trap Harmonic Minor', style: 'Hip hop / lo-fi / trap', mode: 'minor', numerals: 'i iv V i' },
  { id: 'hiphop-soul-sample', name: 'Soul Sample Loop', style: 'Hip hop / lo-fi / trap', mode: 'major', numerals: 'Imaj7 IVmaj7 iii7 vi7' },
  // Latin / bossa / salsa
  { id: 'latin-bossa-major-turn', name: 'Bossa Major Turn', style: 'Latin / bossa / salsa', mode: 'major', numerals: 'Imaj7 II7 ii7 V7' },
  { id: 'latin-bossa-minor-turn', name: 'Bossa Minor Turn', style: 'Latin / bossa / salsa', mode: 'minor', numerals: 'i7 iv7 ii° V7' },
  { id: 'latin-salsa-montuno', name: 'Salsa Montuno', style: 'Latin / bossa / salsa', mode: 'major', numerals: 'I IV V IV' },
  { id: 'latin-minor-montuno', name: 'Minor Montuno', style: 'Latin / bossa / salsa', mode: 'minor', numerals: 'i iv V iv' },
  { id: 'latin-flamenco', name: 'Flamenco Andalusian Cadence', style: 'Latin / bossa / salsa', mode: 'minor', numerals: 'i VII VI V' },
  { id: 'latin-tango-minor', name: 'Tango Minor', style: 'Latin / bossa / salsa', mode: 'minor', numerals: 'i iv V7 i' },
  { id: 'latin-cumbia-vamp', name: 'Cumbia Vamp', style: 'Latin / bossa / salsa', mode: 'major', numerals: 'I V7 I V7' },
  // Classical / baroque / film
  { id: 'classical-perfect-cadence', name: 'Perfect Cadence', style: 'Classical / baroque / film', mode: 'major', numerals: 'I IV V7 I' },
  { id: 'classical-plagal-cadence', name: 'Plagal Cadence', style: 'Classical / baroque / film', mode: 'major', numerals: 'IV IV I I' },
  { id: 'classical-deceptive-cadence', name: 'Deceptive Cadence', style: 'Classical / baroque / film', mode: 'major', numerals: 'I IV V vi' },
  { id: 'classical-circle-major', name: 'Circle of Fifths (Major)', style: 'Classical / baroque / film', mode: 'major', numerals: 'I IV vii° iii vi ii V I' },
  { id: 'classical-circle-minor', name: 'Circle of Fifths (Minor)', style: 'Classical / baroque / film', mode: 'minor', numerals: 'i iv VII III VI ii° V i' },
  { id: 'classical-romanesca', name: 'Romanesca', style: 'Classical / baroque / film', mode: 'minor', numerals: 'III VII i V' },
  { id: 'classical-neapolitan', name: 'Neapolitan Cadence', style: 'Classical / baroque / film', mode: 'minor', numerals: 'i bII V i' },
  { id: 'classical-chromatic-mediant', name: 'Chromatic Mediant (Film)', style: 'Classical / baroque / film', mode: 'major', numerals: 'I bVI I bIII' },
  // Gospel / soul / Motown
  { id: 'gospel-minor-plagal', name: 'Gospel Minor Plagal', style: 'Gospel / soul / Motown', mode: 'major', numerals: 'I IV iv I' },
  { id: 'gospel-circle-turnaround', name: 'Gospel Circle Turnaround', style: 'Gospel / soul / Motown', mode: 'major', numerals: 'vii° III7 vi7 II7 ii7 V7 I' },
  { id: 'gospel-motown-climb', name: 'Motown Stepwise Climb', style: 'Gospel / soul / Motown', mode: 'major', numerals: 'I ii iii IV V' },
  { id: 'gospel-soul-ballad', name: 'Soul Ballad', style: 'Gospel / soul / Motown', mode: 'major', numerals: 'I I7 IV iv' },
  { id: 'gospel-five-of-five', name: 'Gospel Five-of-Five', style: 'Gospel / soul / Motown', mode: 'major', numerals: 'I VI7 ii7 V7' },
  // Ska / dancehall / afrobeat
  { id: 'ska-shuffle', name: 'Ska Shuffle', style: 'Ska / dancehall / afrobeat', mode: 'major', numerals: 'I vi IV V' },
  { id: 'ska-rocksteady-minor', name: 'Rocksteady Minor', style: 'Ska / dancehall / afrobeat', mode: 'minor', numerals: 'i iv v i' },
  { id: 'ska-dancehall-minor', name: 'Dancehall Minor Loop', style: 'Ska / dancehall / afrobeat', mode: 'minor', numerals: 'i VI VII VII' },
  { id: 'ska-highlife-cycle', name: 'Highlife Cycle', style: 'Ska / dancehall / afrobeat', mode: 'major', numerals: 'I IV I V' },
  { id: 'ska-afrobeat-two-chord', name: 'Afrobeat Two-Chord', style: 'Ska / dancehall / afrobeat', mode: 'minor', numerals: 'i7 VII i7 VII' },
  { id: 'ska-afropop-loop', name: 'Afropop Loop', style: 'Ska / dancehall / afrobeat', mode: 'major', numerals: 'vi IV I V' },
  // Amiga MOD / cracktro / keygen
  { id: 'amiga-cracktro-minor', name: 'Cracktro Minor Loop', style: 'Amiga MOD / cracktro / keygen', mode: 'minor', numerals: 'i VI III VII' },
  { id: 'amiga-keygen-descent', name: 'Keygen Descent', style: 'Amiga MOD / cracktro / keygen', mode: 'minor', numerals: 'i VII VI V' },
  { id: 'amiga-euro-minor-drive', name: 'Euro Minor Drive', style: 'Amiga MOD / cracktro / keygen', mode: 'minor', numerals: 'i iv VI V' },
  { id: 'amiga-mod-ballad', name: 'MOD Ballad Sevenths', style: 'Amiga MOD / cracktro / keygen', mode: 'minor', numerals: 'i7 VImaj7 IIImaj7 VII' },
  { id: 'amiga-sus-fanfare', name: 'Suspended Fanfare', style: 'Amiga MOD / cracktro / keygen', mode: 'major', numerals: 'Isus4 I IVsus2 IV' },
  { id: 'amiga-harmonic-scroller', name: 'Harmonic Minor Scroller', style: 'Amiga MOD / cracktro / keygen', mode: 'minor', numerals: 'i VI iv V' },
  // C64 SID / NES / Game Boy
  { id: 'sid-minor-arpeggio', name: 'SID Minor Arpeggio Loop', style: 'C64 SID / NES / Game Boy', mode: 'minor', numerals: 'i iv i V' },
  { id: 'sid-boss-chromatic', name: 'Boss Battle Chromatic', style: 'C64 SID / NES / Game Boy', mode: 'minor', numerals: 'I5 bII5 I5 VII5' },
  { id: 'sid-overworld-major', name: 'Overworld Major', style: 'C64 SID / NES / Game Boy', mode: 'major', numerals: 'I IV I V' },
  { id: 'sid-dungeon-diminished', name: 'Dungeon Diminished', style: 'C64 SID / NES / Game Boy', mode: 'minor', numerals: 'i ii° V i' },
  { id: 'sid-castle-harmonic', name: 'Castle Harmonic Minor', style: 'C64 SID / NES / Game Boy', mode: 'minor', numerals: 'i VI V i' },
  { id: 'sid-title-fanfare', name: 'Title Screen Fanfare', style: 'C64 SID / NES / Game Boy', mode: 'major', numerals: 'I bVII bVI bVII I' },
  // JRPG / 16-bit console / arcade
  { id: 'jrpg-royal-road-full', name: 'Royal Road (Full)', style: 'JRPG / 16-bit console / arcade', mode: 'major', numerals: 'IVmaj7 V7 iii7 vi ii7 V7 I' },
  { id: 'jrpg-minor-plagal-hero', name: 'Minor Plagal Hero', style: 'JRPG / 16-bit console / arcade', mode: 'major', numerals: 'IV iv I I' },
  { id: 'jrpg-victory-fanfare', name: 'Victory Fanfare', style: 'JRPG / 16-bit console / arcade', mode: 'major', numerals: 'I bVI bVII I' },
  { id: 'jrpg-minor-chromatic-boss', name: 'Minor Chromatic Boss', style: 'JRPG / 16-bit console / arcade', mode: 'minor', numerals: 'i VI bII V' },
  { id: 'jrpg-arcade-major-drive', name: 'Arcade Major Drive', style: 'JRPG / 16-bit console / arcade', mode: 'major', numerals: 'I bIII IV I' },
  { id: 'jrpg-town-theme', name: 'Town Theme', style: 'JRPG / 16-bit console / arcade', mode: 'major', numerals: 'I IV iii vi ii V I' },
  // Rave / hardcore / gabber / happy hardcore
  { id: 'rave-happy-hardcore-anthem', name: 'Happy Hardcore Anthem', style: 'Rave / hardcore / gabber / happy hardcore', mode: 'major', numerals: 'IV V iii vi' },
  { id: 'rave-stab-minor', name: 'Rave Stab Minor', style: 'Rave / hardcore / gabber / happy hardcore', mode: 'minor', numerals: 'i VI VII v' },
  { id: 'rave-gabber-riff', name: 'Gabber Minor Riff', style: 'Rave / hardcore / gabber / happy hardcore', mode: 'minor', numerals: 'I5 bII5 VI5 V5' },
  { id: 'rave-hoover-two-chord', name: 'Hoover Two-Chord', style: 'Rave / hardcore / gabber / happy hardcore', mode: 'minor', numerals: 'i VI i VI' },
  { id: 'rave-breakbeat-hardcore', name: 'Breakbeat Hardcore', style: 'Rave / hardcore / gabber / happy hardcore', mode: 'minor', numerals: 'i v VI iv' },
  { id: 'rave-euphoric-lift', name: 'Euphoric Lift', style: 'Rave / hardcore / gabber / happy hardcore', mode: 'major', numerals: 'I iii vi IV' },
];

/** Style names in table order. */
export function presetStyles(): string[] {
  return [...new Set(PROGRESSION_PRESETS.map((p) => p.style))];
}

/** Build an editable progression from a preset in the given key root (pitch class 0-11). */
export function presetToProgression(preset: ProgressionPreset, keyRoot: number, rowsPerChord: number): Progression {
  return {
    keyRoot,
    scale: preset.mode,
    slots: preset.numerals.split(/\s+/).map((n) => ({ ...parseRoman(n), rows: rowsPerChord })),
  };
}
