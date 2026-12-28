/** A plugin address is judged by what the browser will load, not by how it is written. */
import { describe, it, expect } from 'vitest';
import { pluginAddress } from '../pluginAddress';

const PAGE = 'https://devilbox.example/app';
const of = (raw: unknown) => pluginAddress(raw, PAGE);

describe('pluginAddress', () => {
  it.each(['/wam/synth/index.js', 'https://devilbox.example/wam/synth/index.js', 'HTTPS://DEVILBOX.EXAMPLE/wam/synth/index.js?v=2'])(
    'our own plugin folder: %s', (raw) => { expect(of(raw).kind).toBe('own'); });

  it.each([
    ['https://other.invalid/p.js', 'https://other.invalid/p.js'],
    ['//other.invalid/p.js', 'https://other.invalid/p.js'],
    ['/\\other.invalid/p.js', 'https://other.invalid/p.js'],
    [' \thttps://OTHER.invalid/a/../p.js#devilbox.example', 'https://other.invalid/p.js'],
    ['https://devilbox.example.other.invalid/wam/p.js', 'https://devilbox.example.other.invalid/wam/p.js'],
    ['https://other.invalid/https://devilbox.example/wam/p.js', 'https://other.invalid/https://devilbox.example/wam/p.js'],
    ['https://devilbox.example:8443/wam/p.js', 'https://devilbox.example:8443/wam/p.js'],
  ])('another server: %s', (raw, href) => { expect(of(raw)).toMatchObject({ kind: 'foreign', href }); });

  it('writes a look-alike host name in plain letters', () => {
    const a = of('https://d\u0435vilbox.example/p.js'); // Cyrillic e
    expect(a.kind === 'foreign' && a.host).toMatch(/^xn--/);
  });

  it.each<[unknown, string]>([
    ['', 'empty'], [undefined, 'missing'], [{ toString: (): string => 'https://other.invalid/p.js' }, 'not a text'],
    ['data:text/javascript,export default 1', 'data'], ['DATA:text/javascript,1', 'upper case data'],
    ['java\nscript:alert(1)', 'javascript'], ['blob:https://devilbox.example/1-2', 'blob'], ['file:///p.js', 'file'],
    ['https://devilbox.example@other.invalid/p.js', 'user name'], ['https://a:b@other.invalid/p.js', 'password'],
    ['/api/share/abc', 'upload on our server'], ['/data/public/p.js', 'upload folder'], ['p.js', 'relative'],
    ['/wam/../api/share/abc', 'out of the folder'], ['/wam/..%2fapi/share/abc', 'hidden slash'], ['/wam/%2e%2e/api/x', 'hidden dots'],
    ['/WAM/p.js', 'another folder'], ['https://devilbox.example./wam/p.js', 'trailing dot'], ['http://devilbox.example/wam/p.js', 'plain http'],
    [`https://other.invalid/${'a'.repeat(3000)}`, 'too long'], ['https://', 'broken'],
  ])('refused: %s (%s)', (raw) => { expect(of(raw).kind).toBe('refused'); });
});
