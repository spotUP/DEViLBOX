// Regression: a public/ file with & in its name, asked for as %26, got the app page from the dev server.
import { it, expect } from 'vitest';
import { publicPathMiddleware } from '../../vite-public-path';

const through = (url: string) => {
  const req = { url };
  publicPathMiddleware(req, null, () => {});
  return req.url;
};

it('hands Vite the file name a song is stored under', () => {
  expect(decodeURI(through('/data/songs/x/Tom%20%26%20Jerry%2b.mod'))).toBe('/data/songs/x/Tom & Jerry+.mod');
});

it('leaves the query, # and the API alone', () => {
  expect(through('/a%23%26.mod?q=%26')).toBe('/a%23&.mod?q=%26');
  expect(through('/api/x%26y')).toBe('/api/x%26y');
});
