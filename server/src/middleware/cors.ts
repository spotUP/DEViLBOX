import cors from 'cors';
import type { Express, RequestHandler } from 'express';

function parseCorsOrigin(envVal: string | undefined): string | string[] {
  if (!envVal || envVal === '*') return '*';
  // Support comma-separated list for multiple dev ports
  const parts = envVal.split(',').map(s => s.trim()).filter(Boolean);
  return parts.length === 1 ? parts[0] : parts;
}

/**
 * Exactly one CORS rule per request: a second cors() after the first overwrites its
 * Access-Control-Allow-Origin on everything except preflight, so localhost tabs could
 * send shares but never read an answer (SHARE-SAVE-BACK).
 */
export function applyCors(app: Express, envOrigin: string | undefined): void {
  const origin = parseCorsOrigin(envOrigin);
  const siteCors: RequestHandler = cors({ origin, credentials: true });
  // Shares made in a developer's localhost tab are stored here, because the link
  // they get names this site. The routes are anonymous and need no cookies.
  const shareCors: RequestHandler = cors({ origin: origin === '*' ? '*' : [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, ...[origin].flat()] });
  app.use((req, res, next) => (/^\/api\/share(\/|$)/i.test(req.path) ? shareCors : siteCors)(req, res, next));
}
