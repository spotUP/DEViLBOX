import { describe, it, expect } from 'vitest';
import { songAutoDetails, withAutoDetails, sampleNameMessage, type SongFacts } from '../songAutoInfo';
import { buildId3v24, durationMs } from '@/lib/export/audioTags';
import { parseSIDFile } from '@/lib/import/formats/SIDParser';

const facts = (f: Partial<SongFacts>): SongFacts => ({ instrumentNames: [], ...f });

describe('song auto details', () => {
  it('fills empty fields from the song and keeps owner values', () => {
    const f = facts({
      sourceFormat: 'MOD', bpm: 125, durationMs: 185_400,
      instrumentNames: ['Sample 1', '  greets to   ', '', '------', 'all of you  ', 'inst 3'],
      songDB: { authors: ['Lizardking'], publishers: [], album: '', year: '1993', duration_ms: 0 },
    });
    const auto = songAutoDetails(f);
    expect(auto.info).toMatchObject({ bpm: '125', duration: '3:05', sourceFormat: 'MOD', releaseDate: '1993' });
    expect(auto.description).toBe('  greets to\nall of you');
    expect(auto.author).toBe('Lizardking');

    const owner = withAutoDetails(
      { name: 'Song', author: 'Owner', description: 'My notes', info: { bpm: '140' } }, f);
    expect(owner.author).toBe('Owner');
    expect(owner.description).toBe('My notes');
    expect(owner.info?.bpm).toBe('140');
    expect(owner.info?.duration).toBe('3:05');

    const empty = withAutoDetails({ name: 'Song', author: '', description: 'Imported from x.mod' }, f);
    expect(empty.author).toBe('Lizardking');
    expect(empty.description).toBe('  greets to\nall of you');
  });

  it('takes the year from a SID copyright line and invents nothing', () => {
    expect(songAutoDetails(facts({ sid: { author: 'Rob Hubbard', copyright: '1986 Gremlin' } })).info)
      .toEqual({ releaseDate: '1986', copyright: '1986 Gremlin' });
    expect(songAutoDetails(facts({}))).toEqual({ author: undefined, description: undefined, info: {} });
    expect(sampleNameMessage(['....', 'Sample 12', '   '])).toBe('');
  });

  it('writes BPM, length and format to ID3', () => {
    expect(durationMs('3:05')).toBe('185000');
    const tag = new TextDecoder('latin1').decode(buildId3v24({ name: 'T', author: 'A', description: '', info: { bpm: '125', duration: '3:05', sourceFormat: 'MOD' } }));
    expect(tag).toContain('TBPM');
    expect(tag).toContain('TLEN');
    expect(tag).toContain('185000');
    expect(tag).toContain('TMED');
  });
});

describe('title holds the title only', () => {
  it('SID header author goes to author, not into the name', async () => {
    const buf = new Uint8Array(0x7c + 4);
    buf.set([0x50, 0x53, 0x49, 0x44]); // PSID
    buf[5] = 2; buf[7] = 0x7c;           // version 2, data offset
    buf[8] = 0x10; buf[9] = 0x00;        // load address $1000
    buf[0x0f] = 1;                       // one song
    const put = (off: number, s: string) => buf.set(new TextEncoder().encode(s), off);
    put(0x16, 'Commando'); put(0x36, 'Rob Hubbard'); put(0x56, '1985 Elite');
    buf.set([0x60, 0x60, 0x60, 0x60], 0x7c); // rts
    const song = await parseSIDFile(buf.buffer, 'commando.sid');
    expect(song.name).toBe('Commando');
    expect(song.author).toBe('Rob Hubbard');
  });
});
