import { describe, expect, it } from 'vitest';
import { acceptsConnection } from './wsRelay';

describe('relay browser slot is local only', () => {
  it('accepts localhost pages on any port', () => {
    expect(acceptsConnection('http://localhost:5174', '/')).toBe(true);
    expect(acceptsConnection('http://127.0.0.1:5173', '/')).toBe(true);
    expect(acceptsConnection('http://[::1]:5174', '/')).toBe(true);
  });
  it('refuses the hosted page', () => {
    expect(acceptsConnection('https://devilbox.uprough.net', '/')).toBe(false);
    expect(acceptsConnection('https://localhost.evil.example', '/')).toBe(false);
  });
  it('keeps non-browser clients and the mcp, controller and probe paths', () => {
    expect(acceptsConnection(undefined, '/')).toBe(true);
    expect(acceptsConnection('https://devilbox.uprough.net', '/mcp')).toBe(true);
    expect(acceptsConnection('https://devilbox.uprough.net', '/controller')).toBe(true);
    expect(acceptsConnection('https://devilbox.uprough.net', '/probe')).toBe(true);
  });
});
