/**
 * Vite looks a public/ file up by decodeURI(url), which leaves %26, %2B and the other reserved
 * characters encoded, so `a%26b.mod` found no file and got the app page. Decode them in the path only.
 * # and ? stay encoded: written plain they would cut the URL.
 */
export function decodeReservedPathChars(url: string): string {
  const q = url.indexOf('?');
  const path = q < 0 ? url : url.slice(0, q);
  return path.replace(/%(24|26|2B|2C|3A|3B|3D|40)/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))) + url.slice(path.length);
}

export function publicPathMiddleware(req: { url?: string }, _res: unknown, next: () => void): void {
  // /api is proxied to the server, which decodes for itself
  if (req.url && !req.url.startsWith('/api')) req.url = decodeReservedPathChars(req.url);
  next();
}
