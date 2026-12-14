import { describe, it, expect } from 'vitest';
import { decodeDoc, stripAmigaGuide, htmlToText, addEntry, type FormatDocEntry } from '../convert';

describe('format docs conversion', () => {
  it('reads ISO-8859-1 as UTF-8 text and leaves valid UTF-8 alone', () => {
    expect(decodeDoc(Uint8Array.from([0x42, 0xe4, 0x72]))).toBe('Bär');
    expect(decodeDoc(new TextEncoder().encode('Bär\r\n'))).toBe('Bär\n');
  });
  it('strips AmigaGuide commands', () => {
    const t = stripAmigaGuide('@database x\n@node main "Main"\nSee @{"the page" link page2} now\n@endnode');
    expect(t).toBe('See the page now');
  });
  it('turns html into text without markup', () => {
    expect(htmlToText('<head><title>t</title></head><p>a &amp; b &#228;</p><script>x()</script><b>c</b>')).toBe('a & b ä\nc\n');
  });
  it('lists a file once per id', () => {
    const idx: Record<string, FormatDocEntry[]> = {};
    const e: FormatDocEntry = { title: 'T', file: 'a.txt', source: 'hdf', language: 'en' };
    addEntry(idx, 'x', e); addEntry(idx, 'x', e);
    expect(idx.x).toHaveLength(1);
  });
});
