# Command-stream format effects (Riff Raff, Howie Davies, Hippel CoSo, Sound Programming Language, Ron Klaren, AM-Composer, Steve Barrett, Speedy System, Jason Brooke, Paul Summers)

Source: src/lib/import/formats/commandStreamEffectGlyphs.ts, the table the grid renderer imports. These formats store compiled per-channel command streams; the editor shows them as a tick grid. None of their commands is a standard effect: a cell stores the effTyp below and the one-byte eff operand verbatim (the stream's argument byte). effTyp is one global id space, so write exactly these numbers with set_cells; the standard table (topic pc-tracker-composing) does not apply.

Cell example: {"note":60,"instrument":1,"effTyp":1296,"eff":64} writes the Riff Raff set volume command with operand 64.

Where a row says "parameter meaning not documented", no machine-readable table states it; do not guess it. Background on the grid recipe: docs/FORMAT_COMMAND_STREAM_GRID.md.

### Riff Raff

Formats: riffRaff.

- effTyp 1296 (0x510), grid Vxx: set volume. Parameter: parameter meaning not documented.
- effTyp 1297 (0x511), grid Sxx: volume slide. Parameter: parameter meaning not documented.
- effTyp 1298 (0x512), grid Rxx: volume slide rate. Parameter: parameter meaning not documented.
- effTyp 1299 (0x513), grid Fxx: master fade. Parameter: parameter meaning not documented.
- effTyp 1300 (0x514), grid Gxx: master fade rate. Parameter: parameter meaning not documented.
- effTyp 1301 (0x515), grid Pxx: pitch slide. Parameter: parameter meaning not documented.
- effTyp 1302 (0x516), grid Qxx: pitch slide low. Parameter: parameter meaning not documented.
- effTyp 1303 (0x517), grid Oxx: pitch slide off. Parameter: parameter meaning not documented.

### Howie Davies

Formats: howieDavies.

- effTyp 1312 (0x520), grid Sxx: speed. Parameter: parameter meaning not documented.
- effTyp 1313 (0x521), grid Vxx: max volume. Parameter: parameter meaning not documented.

### Jochen Hippel CoSo and MCMD (note parameter: CoSo = the byte after the info byte, MCMD = the info byte of the row before)

Formats: hippelCoso, mcmd.

- effTyp 1328 (0x530), grid Pxx: portamento. Parameter: parameter meaning not documented.
- effTyp 1329 (0x531), grid Fxx: alt sequence. Parameter: parameter meaning not documented.

### Sound Programming Language

Formats: soundProgrammingLanguage.

- effTyp 1344 (0x540), grid Nxx: extra note1. Parameter: parameter meaning not documented.
- effTyp 1345 (0x541), grid Nxx: extra note2. Parameter: parameter meaning not documented.
- effTyp 1346 (0x542), grid Nxx: extra note3. Parameter: parameter meaning not documented.

### Ron Klaren

Formats: ronKlaren.

- effTyp 1360 (0x550), grid Axx: arpeggio. Parameter: parameter meaning not documented.
- effTyp 1361 (0x551), grid Pxx: portamento end. Parameter: parameter meaning not documented.
- effTyp 1362 (0x552), grid Pxx: portamento increment. Parameter: parameter meaning not documented.
- effTyp 1363 (0x553), grid Wxx: portamento wait. Parameter: parameter meaning not documented.
- effTyp 1364 (0x554), grid Sxx: adsr speed. Parameter: parameter meaning not documented.

### Sawteeth (effect byte split: effTyp from the high nibble, eff the low nibble)

Formats: sawteeth.

- effTyp 1376 (0x560), grid 0xx: effect0. Parameter: parameter meaning not documented.
- effTyp 1377 (0x561), grid 1xx: effect1. Parameter: parameter meaning not documented.
- effTyp 1378 (0x562), grid 2xx: effect2. Parameter: parameter meaning not documented.
- effTyp 1379 (0x563), grid 3xx: effect3. Parameter: parameter meaning not documented.
- effTyp 1380 (0x564), grid 4xx: effect4. Parameter: parameter meaning not documented.
- effTyp 1381 (0x565), grid 5xx: effect5. Parameter: parameter meaning not documented.
- effTyp 1382 (0x566), grid 6xx: effect6. Parameter: parameter meaning not documented.
- effTyp 1383 (0x567), grid 7xx: effect7. Parameter: parameter meaning not documented.
- effTyp 1384 (0x568), grid 8xx: effect8. Parameter: parameter meaning not documented.
- effTyp 1385 (0x569), grid 9xx: effect9. Parameter: parameter meaning not documented.
- effTyp 1386 (0x56A), grid Axx: effect a. Parameter: parameter meaning not documented.
- effTyp 1387 (0x56B), grid Bxx: effect b. Parameter: parameter meaning not documented.
- effTyp 1388 (0x56C), grid Cxx: effect c. Parameter: parameter meaning not documented.
- effTyp 1389 (0x56D), grid Dxx: effect d. Parameter: parameter meaning not documented.
- effTyp 1390 (0x56E), grid Exx: effect e. Parameter: parameter meaning not documented.
- effTyp 1391 (0x56F), grid Fxx: effect f. Parameter: parameter meaning not documented.

### Jochen Hippel ST (note event with info bit 0x20: eff is the extra byte, the speed per tick)

Formats: jochenHippelST.

- effTyp 1392 (0x570), grid Pxx: portamento. Parameter: parameter meaning not documented.

### Paul Robotham (voice-stream command 0x80..0xff, effTyp = 0x580 + command index & 0x1f, eff = first operand byte; master fade also has a second operand; a parameter can change, a command cannot be added, removed or replaced)

Formats: paulRobotham.

- effTyp 1409 (0x581), grid Lxx: loop start. Parameter: times the part up to the loop end plays; read-only, it moves rows.
- effTyp 1410 (0x582), grid Exx: loop end. Parameter: none.
- effTyp 1415 (0x587), grid Hxx: vibrato depth. Parameter: 0 = off, higher is deeper.
- effTyp 1416 (0x588), grid Ixx: vibrato speed. Parameter: vibrato table steps per tick.
- effTyp 1417 (0x589), grid Pxx: portamento. Parameter: 0 = off, else the period step per tick, times 4.
- effTyp 1419 (0x58B), grid Yxx: vibrato table. Parameter: table number from 0.
- effTyp 1420 (0x58C), grid Zxx: envelope table. Parameter: table number from 0.
- effTyp 1421 (0x58D), grid Vxx: volume. Parameter: 0..63.
- effTyp 1422 (0x58E), grid Txx: tempo. Parameter: higher is slower; read-only, it moves rows.
- effTyp 1427 (0x593), grid Fxx: options. Parameter: bit 0 legato, bit 1 the envelope runs on, bit 2 the vibrato runs on.
- effTyp 1428 (0x594), grid Mxx: unused20. Parameter: the player ignores it.
- effTyp 1429 (0x595), grid Xxx: unused21. Parameter: the player ignores it.
- effTyp 1430 (0x596), grid Dxx: master fade. Parameter: volume of the whole song to go to, 0..63.
- effTyp 1431 (0x597), grid Uxx: fade start. Parameter: none; the voice fades out from here.
- effTyp 1432 (0x598), grid Kxx: fade step. Parameter: volume steps of the fade-out.
- effTyp 1433 (0x599), grid Jxx: led off. Parameter: none.
- effTyp 1434 (0x59A), grid Nxx: led on. Parameter: none.
- effTyp 1435 (0x59B), grid Gxx: master fade ticks. Parameter: ticks per step of the master fade, 0 = at once.

### Medley (track-stream command 0x80 | command, effTyp = 0x5a0 + command number, eff = the parameter byte; Randomtrack picks its track at run time and ends the grid walk of that voice)

Formats: medley.

- effTyp 1442 (0x5A2), grid Vxx: volume. Parameter: parameter meaning not documented.
- effTyp 1444 (0x5A4), grid Rxx: random track. Parameter: parameter meaning not documented.
- effTyp 1448 (0x5A8), grid Txx: transpose. Parameter: parameter meaning not documented.
- effTyp 1455 (0x5AF), grid Lxx: tie. Parameter: parameter meaning not documented.

### AM-Composer (arpeggio entry whose eight periods are not a 0xy chord; the cell reads J00 and keeps the loaded periods, eff is 0; a plain chord shows as standard 0xy)

Formats: amComposer.

- effTyp 1456 (0x5B0), grid Jxx: arpeggio. Parameter: none; the periods stay in the loaded entry.

### Steve Barrett (note-event command byte 0x7a..0x7f, effTyp = 0x5c0 + its low nibble, eff = the parameter byte (0x7b, 0x7e and 0x7f have none, eff 0); envelope prefix 0xc0..0xdf, effTyp 0x5c0, eff = the envelope number; a 0x7d chord of two notes shows as standard 0xy; a command can change to one of the same length (0x7a/0x7c/0x7d or 0x7b/0x7e/0x7f), not be added or removed)

Formats: steveBarrett.

- effTyp 1472 (0x5C0), grid Exx: envelope. Parameter: envelope number 0..31.
- effTyp 1482 (0x5CA), grid Dxx: vibrato delay. Parameter: ticks before the vibrato starts.
- effTyp 1483 (0x5CB), grid Xxx: slide b. Parameter: none, eff 0 (a slide or glide the nuade port does not play).
- effTyp 1484 (0x5CC), grid Hxx: chord hold. Parameter: chord table bit mask.
- effTyp 1485 (0x5CD), grid Cxx: chord. Parameter: chord table bit mask.
- effTyp 1486 (0x5CE), grid Yxx: slide e. Parameter: none, eff 0 (a slide or glide the nuade port does not play).
- effTyp 1487 (0x5CF), grid Zxx: slide f. Parameter: none, eff 0 (a slide or glide the nuade port does not play).

### Speedy System (3-byte cell; the period slides are standard 1xx / 2xx with the low byte of the 16-bit amount, H in the second effect column is its high byte; a cell holds a note or a slide, never both)

Formats: speedySystem.

- effTyp 1488 (0x5D0), grid Dxx: delays. Parameter: high nibble attack delay, low nibble release delay; FF starts no sound; only beside a note.
- effTyp 1489 (0x5D1), grid Hxx: amount high. Parameter: high byte of the slide amount, second effect column beside 1xx or 2xx.
- effTyp 1490 (0x5D2), grid Exx: slide end. Parameter: the opcode byte, 0x52..0x8F, all alike.
- effTyp 1491 (0x5D3), grid Xxx: no sample. Parameter: the stored sample byte, above 0x30; second effect column beside a note.
- effTyp 1492 (0x5D4), grid Nxx: unknown note. Parameter: the stored note byte, outside the period table.

### Jason Brooke (commands read before a row, one effect column per argument byte; a parameter can change, a command cannot be added, removed or replaced)

Formats: jasonBrooke.

- effTyp 1504 (0x5E0), grid Cxx: clear flags. Parameter: none, eff 0.
- effTyp 1505 (0x5E1), grid Pxx: slide step. Parameter: signed step; in version A the high byte of it.
- effTyp 1506 (0x5E2), grid Pxx: slide step low. Parameter: low byte of the step, version A only.
- effTyp 1507 (0x5E3), grid Wxx: slide delay. Parameter: delay before the slide.
- effTyp 1508 (0x5E4), grid Dxx: note down. Parameter: none, eff 0.
- effTyp 1509 (0x5E5), grid Uxx: note up. Parameter: none, eff 0.
- effTyp 1510 (0x5E6), grid Sxx: vibrato speed. Parameter: speed.
- effTyp 1511 (0x5E7), grid Hxx: vibrato depth. Parameter: depth.
- effTyp 1512 (0x5E8), grid Xxx: stop. Parameter: none, eff 0.
- effTyp 1513 (0x5E9), grid Txx: transpose. Parameter: signed semitones.
- effTyp 1514 (0x5EA), grid Kxx: modulation. Parameter: modulation bits, not used.
- effTyp 1515 (0x5EB), grid Ixx: tie. Parameter: none, eff 0.
- effTyp 1516 (0x5EC), grid Jxx: tie no envelope. Parameter: none, eff 0.
- effTyp 1517 (0x5ED), grid Nxx: no envelope. Parameter: none, eff 0.
- effTyp 1518 (0x5EE), grid Lxx: pulse high. Parameter: sample level.
- effTyp 1519 (0x5EF), grid Mxx: pulse low. Parameter: sample level.
- effTyp 1520 (0x5F0), grid Gxx: pulse length. Parameter: length less one.
- effTyp 1521 (0x5F1), grid Vxx: volume. Parameter: volume.
- effTyp 1522 (0x5F2), grid Zxx: unused byte. Parameter: the skipped byte.
- effTyp 1523 (0x5F3), grid Oxx: global transpose. Parameter: signed semitones.
- effTyp 1524 (0x5F4), grid Bxx: tempo. Parameter: tempo.
- effTyp 1525 (0x5F5), grid Axx: sequence program. Parameter: program number.
- effTyp 1526 (0x5F6), grid Rxx: loop start. Parameter: number of plays.
- effTyp 1527 (0x5F7), grid Rxx: loop twice. Parameter: none, eff 0.
- effTyp 1528 (0x5F8), grid Fxx: loop end. Parameter: none, eff 0.
- effTyp 1529 (0x5F9), grid Qxx: pitch sequence. Parameter: sequence number, 0..15.
- effTyp 1530 (0x5FA), grid Exx: envelope. Parameter: envelope number, 0..31 (version B 0..39).
- effTyp 1531 (0x5FB), grid Yxx: unknown. Parameter: the stored command byte.

### Paul Summers (commands read before a note, one effect column per argument byte; a parameter can change, a command cannot be added, removed or replaced)

Formats: paulSummers.

- effTyp 1532 (0x5FC), grid Vxx: volume. Parameter: volume, 0..64.
- effTyp 1533 (0x5FD), grid Nxx: slide steps. Parameter: how many notes below the note played the slide starts, 0..64.
- effTyp 1534 (0x5FE), grid Pxx: slide step. Parameter: position of the slide, 0 = its start, 64 = the note played.
- effTyp 1535 (0x5FF), grid Wxx: slide delay. Parameter: ticks before that position is set.

### Desire (commands read before a note or rest, one effect column each; a parameter can change, a command cannot be added, removed or replaced)

Formats: desire.

- effTyp 1332 (0x534), grid Vxx: volume. Parameter: volume of the voice.
- effTyp 1333 (0x535), grid Sxx: slide speed. Parameter: speed of the slide from the last note to the next, 0 = none.
- effTyp 1334 (0x536), grid Pxx: pitch offset. Parameter: signed pitch offset, 96 = one octave.
- effTyp 1335 (0x537), grid Mxx: modulation table. Parameter: number of the modulation table, 0..15.

### Thomas Hermann (one of note, note off, R and X per row; S goes with a note or R)

Formats: thomasHermann.

- effTyp 1336 (0x538), grid Sxx: start. Parameter: 1 = slide from the last pitch, 2 = the voice is not stopped the tick before, 3 = both.
- effTyp 1337 (0x539), grid Rxx: retrigger. Parameter: none; starts the instrument of the row at its own pitch.
- effTyp 1338 (0x53A), grid Xxx: stop. Parameter: none.

### MusicMaker V8 (one stored event per row; a parameter can change, a command cannot be added, removed or replaced, except R)

Formats: musicMaker, musicMaker4V, musicMaker8V.

- effTyp 1536 (0x600), grid Rxx: loop. Parameter: 1 = the note plays the loop of the sample; can be added and removed beside a note.
- effTyp 1537 (0x601), grid Nxx: stored note. Parameter: the stored note, 0..63; shown where it is a quarter tone the note column cannot name.
- effTyp 1538 (0x602), grid Lxx: legato. Parameter: none, eff 0.
- effTyp 1539 (0x603), grid Gxx: glide. Parameter: signed nibbles: high = volume per tick, low = period per tick.
- effTyp 1540 (0x604), grid Hxx: glide double. Parameter: as G, with the period slide doubled.
- effTyp 1541 (0x605), grid Txx: glide to. Parameter: the stored note, 0..63, the glide ends on.
- effTyp 1542 (0x606), grid Uxx: glide level. Parameter: volume level, 0..16, the glide ends on; read-only.
- effTyp 1543 (0x607), grid Mxx: mark. Parameter: none, eff 0; 8 voices only, instrument 37 plays on from the marked place.
- effTyp 1544 (0x608), grid Vxx: volume by note. Parameter: 0 = off, else on.
- effTyp 1545 (0x609), grid Bxx: bend. Parameter: signed speed, 0 = off.
- effTyp 1546 (0x60A), grid Cxx: pitch scale. Parameter: 0 = highest, else normal.
- effTyp 1547 (0x60B), grid Pxx: period slide. Parameter: signed period change per tick.
- effTyp 1548 (0x60C), grid Sxx: volume slide. Parameter: signed volume change per tick.
- effTyp 1549 (0x60D), grid Xxx: alternate. Parameter: signed; negative = volume, positive = period; the sign changes every second tick.
- effTyp 1550 (0x60E), grid Exx: table. Parameter: high nibble instrument, low nibble table, 0 = none.
- effTyp 1551 (0x60F), grid Ixx: table bank. Parameter: number added to the instrument of E.
- effTyp 1552 (0x610), grid Qxx: tempo ratio. Parameter: song tempo times the high nibble over the low nibble.
- effTyp 1553 (0x611), grid Zxx: nothing. Parameter: the stored byte; the player does nothing with it.

### Mark Cooksey (commands read before a note; a parameter can change, a command cannot be added, removed or replaced)

Formats: markCooksey.

- effTyp 1352 (0x548), grid Vxx: volume. Parameter: volume of the voice, 0..255 where 256 would be full (old player: 0..16, 16 = full).
- effTyp 1353 (0x549), grid Pxx: portamento. Parameter: length of the slide to every next note, in ticks.
- effTyp 1354 (0x54A), grid Oxx: portamento off. Parameter: none, eff 0.

### Sean Connolly (commands read before a note, one effect column per argument byte; read-only, only the notes can change)

Formats: seanConnolly.

- effTyp 1457 (0x5B1), grid Sxx: slide start. Parameter: the stored note the slide starts from (the cell holds the note it goes to).
- effTyp 1458 (0x5B2), grid Rxx: slide rate. Parameter: period steps per tick.
- effTyp 1459 (0x5B3), grid Jxx: arpeggio table. Parameter: number of the arpeggio table.
- effTyp 1460 (0x5B4), grid Txx: sequence transpose. Parameter: semitones added to a wave sequence.
- effTyp 1461 (0x5B5), grid Hxx: chunk high. Parameter: high byte of the length of a wave chunk.
- effTyp 1462 (0x5B6), grid Lxx: chunk low. Parameter: low byte of that length.
- effTyp 1463 (0x5B7), grid Kxx: keep instrument. Parameter: none, eff 0; later notes do not start the instrument again.
- effTyp 1464 (0x5B8), grid Ixx: restart instrument. Parameter: none, eff 0; later notes start it again.
- effTyp 1465 (0x5B9), grid Fxx: fade. Parameter: ticks between two volume steps of the fade of all voices.

### Mark II (step and song row flags; read-only, only notes, instruments and volumes can change)

Formats: markII.

- effTyp 1493 (0x5D5), grid Kxx: keep. Parameter: none, eff 0; the sample runs on instead of starting again.
- effTyp 1494 (0x5D6), grid Uxx: period up. Parameter: amount added to the last period, 0..0x7F.
- effTyp 1495 (0x5D7), grid Dxx: period down. Parameter: amount taken off the last period, 0..0x7F.
- effTyp 1496 (0x5D8), grid Hxx: hold. Parameter: none, eff 0; the last period stays.
- effTyp 1497 (0x5D9), grid Pxx: step up. Parameter: semitones up on the second tick of the step, 0..0x1F.
- effTyp 1498 (0x5DA), grid Qxx: step down. Parameter: semitones down on the second tick of the step, 0..0x1F.
- effTyp 1499 (0x5DB), grid Wxx: swap. Parameter: none, eff 0; the column changes Paula channels with the column to its right.
- effTyp 1500 (0x5DC), grid Ixx: fade in. Parameter: none, eff 0; first step of a song row, the volume ramps in.
- effTyp 1501 (0x5DD), grid Oxx: fade out. Parameter: none, eff 0; first step of a song row, the volume ramps out.
- effTyp 1502 (0x5DE), grid Nxx: note byte. Parameter: the stored note byte, 0x60..0x7F.

### Professional Sound Artists (amounts too large for the standard Fxx and Axy; every other effect is standard)

Formats: psa.

- effTyp 1348 (0x544), grid Sxx: speed. Parameter: ticks per row, 32..129.
- effTyp 1349 (0x545), grid Uxx: volume up. Parameter: volume steps per tick, 16..127.
- effTyp 1350 (0x546), grid Dxx: volume down. Parameter: volume steps per tick, 16..127.

### ZX Spectrum AY, STRC (note played on the AY hardware envelope, effTyp = 0x550 + the envelope shape 7 to 14; read-only)

Formats: ayStructured.

- effTyp 1367 (0x557), grid 7xx: envelope7. Parameter: envelope period, low byte.
- effTyp 1368 (0x558), grid 8xx: envelope8. Parameter: envelope period, low byte.
- effTyp 1369 (0x559), grid 9xx: envelope9. Parameter: envelope period, low byte.
- effTyp 1370 (0x55A), grid Axx: envelope a. Parameter: envelope period, low byte.
- effTyp 1371 (0x55B), grid Bxx: envelope b. Parameter: envelope period, low byte.
- effTyp 1372 (0x55C), grid Cxx: envelope c. Parameter: envelope period, low byte.
- effTyp 1373 (0x55D), grid Dxx: envelope d. Parameter: envelope period, low byte.
- effTyp 1374 (0x55E), grid Exx: envelope e. Parameter: envelope period, low byte.

### Jeroen Tel

Formats: jeroenTel.

- effTyp 1568 (0x620), grid Jxx: arpeggio. Parameter: the arpeggio list the note plays.
- effTyp 1569 (0x621), grid Sxx: slide speed. Parameter: period units per tick, from the note of the row to the slide target; beside slide target.
- effTyp 1570 (0x622), grid Txx: slide target. Parameter: the stored note the slide ends on, 0 = C-1; second effect column beside slide speed.
- effTyp 1571 (0x623), grid Lxx: legato. Parameter: 1: the note does not start the instrument again.
- effTyp 1572 (0x624), grid Vxx: vibrato. Parameter: 1: the note vibrates at once, without the instrument's vibrato delay.

### Oktalyzer (volume, speed 1..15, position jump, filter and period slides are standard Cxx, Axy, EAx, EBx, Fxx, Bxx, E0x, 1xx and 2xx)

Formats: oktalyzer.

- effTyp 1584 (0x630), grid Xxx: arpeggio1. Parameter: high nibble semitones down, low nibble semitones up.
- effTyp 1585 (0x631), grid Yxx: arpeggio2. Parameter: high nibble semitones down, low nibble semitones up.
- effTyp 1586 (0x632), grid Zxx: arpeggio3. Parameter: high nibble semitones down, low nibble semitones up.
- effTyp 1587 (0x633), grid Dxx: note down tick. Parameter: semitones down per tick.
- effTyp 1588 (0x634), grid Uxx: note up tick. Parameter: semitones up per tick.
- effTyp 1589 (0x635), grid Lxx: note down line. Parameter: semitones down on the first tick of the row.
- effTyp 1590 (0x636), grid Hxx: note up line. Parameter: semitones up on the first tick of the row.
- effTyp 1591 (0x637), grid Rxx: release. Parameter: not used.
- effTyp 1592 (0x638), grid Oxx: old volume. Parameter: 0..0x40 volume, 0x41..0x4F down and 0x51..0x5F up per tick, 0x61..0x6F down and 0x71..0x7F up once per row.
- effTyp 1593 (0x639), grid Nxx: nothing. Parameter: the stored argument; the player ignores the command.

### Up Rough Ting (our own instrument, any song: the note of the cell is the pad, K is the key the pad plays at)

Formats: upRoughTing.

- effTyp 1600 (0x640), grid Kxx: key. Parameter: MIDI note 0..127 read against the root note of the pad (60 = the sound as it is); written by Keys mode in record.

## Not verified

- Names are the table's own identifiers; glyphs are what the grid shows. Playback was not checked per command.
- Other command-stream formats (SidMon 2, Face The Music, IFF SMUS, KT, David Hanney, EMS v6, Dynamic Synthesizer, Synth Dream, Tim Follin) have no command-stream table in the repo: see thoughts/spot/2026-11-12_effect-mapping-gaps.md.
