/**
 * GET /api/google-fonts - the families of the Google Fonts library, most popular first:
 * { families: [{ family, category, popularity, weights }] }, upright weights only.
 *
 * The list is read from the address the fonts.google.com catalogue itself uses. It needs no key, but it is not
 * documented and may change, so its shape is checked and a list that does not look right counts as a failure.
 * One answer is kept for a day, in memory and in DB_DIR/google-fonts.json. When Google does not answer, the last
 * good list is served however old it is; without one the answer is 502. No font file passes through this server.
 */
import { Router, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';

export const GOOGLE_FONTS_LIST_URL = 'https://fonts.google.com/metadata/fonts';
const DAY_MS = 24 * 60 * 60 * 1000;
/** After a failed read Google is left alone this long, whatever the visitors ask. */
const RETRY_MS = 60_000;

export interface GoogleFontFamily { family: string; category: string; popularity: number; weights: number[] }
interface CachedList { fetchedAt: number; families: GoogleFontFamily[] }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The trimmed list from the raw answer. Rows of another shape are left out; an answer with no usable row throws. */
export function parseGoogleFontList(text: string): GoogleFontFamily[] {
  // The answer used to open with the )]}' guard line of Google's JSON services.
  const data: unknown = JSON.parse(text.replace(/^\)\]\}'/, ''));
  if (!isRecord(data) || !Array.isArray(data.familyMetadataList)) throw new Error('the font list has an unknown shape');
  const families: GoogleFontFamily[] = [];
  for (const row of data.familyMetadataList as unknown[]) {
    if (!isRecord(row) || typeof row.family !== 'string' || !row.family.trim() || row.family.length > 100) continue;
    if (typeof row.category !== 'string' || typeof row.popularity !== 'number' || !isRecord(row.fonts)) continue;
    const weights = Object.keys(row.fonts).filter((k) => /^\d{1,4}$/.test(k)).map(Number).sort((a, b) => a - b);
    if (weights.length) families.push({ family: row.family, category: row.category, popularity: row.popularity, weights });
  }
  if (!families.length) throw new Error('the font list has an unknown shape');
  return families.sort((a, b) => a.popularity - b.popularity);
}

export function createGoogleFontsRouter(
  cacheFile = path.join(process.env.DB_DIR || path.join(__dirname, '../../data'), 'google-fonts.json'),
  now: () => number = Date.now,
): Router {
  const router = Router();
  let cached: CachedList | undefined;
  let pending: Promise<CachedList> | undefined;
  let retryAt = 0;

  const readCacheFile = (): CachedList | undefined => {
    try {
      const data = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as CachedList;
      return typeof data.fetchedAt === 'number' && Array.isArray(data.families) && data.families.length ? data : undefined;
    } catch { return undefined; } // no file yet, or a damaged one: read the list again
  };

  const refresh = async (): Promise<CachedList> => {
    try {
      const response = await fetch(GOOGLE_FONTS_LIST_URL, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`Google Fonts returned ${response.status}`);
      cached = { fetchedAt: now(), families: parseGoogleFontList(await response.text()) };
    } catch (err) {
      retryAt = now() + RETRY_MS;
      throw err;
    }
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(cached));
    } catch (err) {
      console.warn('[Google Fonts] List not cached on disk:', err);
    }
    return cached;
  };

  router.get('/', async (_req: Request, res: Response) => {
    cached ??= readCacheFile();
    let list = cached;
    if ((!list || now() - list.fetchedAt >= DAY_MS) && now() >= retryAt) {
      // Visitors asking at the same time share one read.
      pending ??= refresh().finally(() => { pending = undefined; });
      try {
        list = await pending;
      } catch (err) {
        console.error('[Google Fonts] List not read:', err);
      }
    }
    if (!list) return res.status(502).json({ error: 'The Google Fonts list cannot be read right now' });
    res.set('Cache-Control', 'public, max-age=3600').json({ families: list.families });
  });

  return router;
}

export default createGoogleFontsRouter();
