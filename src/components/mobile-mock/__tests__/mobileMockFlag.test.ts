import { describe, it, expect } from 'vitest';
import { mobileMockPageFor, isMobileMockPage } from '../mobileMockFlag';

describe('mobile mock flag', () => {
  it('is off by default and the page is absent without it', () => {
    for (const search of ['', '?quiet', '?drafts', '?mobile=1', '?mock']) {
      expect(isMobileMockPage(search)).toBe(false);
      expect(mobileMockPageFor(search)).toBeNull();
    }
  });

  it('gives the page with ?mobile-mock, with or without a screen id', () => {
    expect(mobileMockPageFor('?quiet&mobile-mock')).not.toBeNull();
    expect(mobileMockPageFor('?mobile-mock=tracker-a')).not.toBeNull();
  });
});
