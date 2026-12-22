/** MCP glue for the share link: the logic lives in @/lib/share/shareService. */

/** Make a share link for the song as currently edited (uploads it). */
export async function shareSong(): Promise<Record<string, unknown>> {
  const { buildShareLink } = await import('@/lib/share/shareService');
  return { ...(await buildShareLink()) };
}

/** Open a share link (/s/... or #share=..., whole URL or not) the way a visitor's tab does: no autoplay, Play prompt shown. */
export async function openShare(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { openShareHash } = await import('@/lib/share/shareService');
  const { skipStartupJingle } = await import('@/lib/startup/startupSequence');
  skipStartupJingle();
  const opened = await openShareHash(String(params.link ?? ''));
  if (!opened) throw new Error('Not a share link: expected /s/<name>-<id> or a hash with #share=');
  return { opened };
}
