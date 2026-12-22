import { SHARE_API_URL } from '@lib/apiBase';

/** Store a song. `title` is what the link's preview card shows. */
export async function uploadShare(container: Uint8Array, title: string, parentId?: string): Promise<{ id: string; ownerKey: string }> {
  const query = new URLSearchParams({ name: title, ...(parentId ? { parent: parentId } : {}) });
  const res = await fetch(`${SHARE_API_URL}/share?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: container as BodyInit,
  });
  if (res.status === 413) throw new Error('This song is over 8 MB, too big to share. Export it as a file instead.');
  if (res.status === 429) throw new Error('Too many shares from this address. Try again in an hour.');
  if (!res.ok) throw new Error(`Sharing failed (${res.status}).`);
  return (await res.json()) as { id: string; ownerKey: string };
}

export async function downloadShare(id: string): Promise<Uint8Array> {
  const res = await fetch(`${SHARE_API_URL}/share/${encodeURIComponent(id)}`);
  if (res.status === 404) throw new Error('This share link has expired or does not exist.');
  if (!res.ok) throw new Error(`Opening the share link failed (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

const ownerHeaders = (ownerKey: string) => ({ 'X-Share-Owner-Key': ownerKey });

/** Send an edited song to the share's author. */
export async function uploadReply(shareId: string, container: Uint8Array): Promise<void> {
  const res = await fetch(`${SHARE_API_URL}/share/${encodeURIComponent(shareId)}/replies`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: container as BodyInit,
  });
  if (res.status === 404) throw new Error('The shared song has expired, so changes cannot be sent back.');
  if (res.status === 413) throw new Error('This song is over 8 MB, too big to send back.');
  if (res.status === 429) throw new Error('Too many uploads from this address. Try again in an hour.');
  if (!res.ok) throw new Error(`Sending changes back failed (${res.status}).`);
}

export interface ReplyInfo { id: string; size: number; createdAt: number }

/** The replies waiting on one share; null when the share is gone or the key is wrong. Throws when the server fails. */
export async function listReplies(shareId: string, ownerKey: string): Promise<ReplyInfo[] | null> {
  const res = await fetch(`${SHARE_API_URL}/share/${encodeURIComponent(shareId)}/replies`, { headers: ownerHeaders(ownerKey) });
  if (res.status === 403) return null;
  if (!res.ok) throw new Error(`Checking for sent back changes failed (${res.status}).`);
  return ((await res.json()) as { replies: ReplyInfo[] }).replies;
}

export async function downloadReply(shareId: string, replyId: string, ownerKey: string): Promise<Uint8Array> {
  const res = await fetch(`${SHARE_API_URL}/share/${encodeURIComponent(shareId)}/replies/${encodeURIComponent(replyId)}`, { headers: ownerHeaders(ownerKey) });
  if (!res.ok) throw new Error('This reply has expired or was already handled.');
  return new Uint8Array(await res.arrayBuffer());
}

export async function dismissReply(shareId: string, replyId: string, ownerKey: string): Promise<void> {
  const res = await fetch(`${SHARE_API_URL}/share/${encodeURIComponent(shareId)}/replies/${encodeURIComponent(replyId)}`, { method: 'DELETE', headers: ownerHeaders(ownerKey) });
  // 403 and 404: the share or the reply is already gone, which is what was asked for.
  if (!res.ok && res.status !== 403 && res.status !== 404) throw new Error(`Deleting the changes failed (${res.status}).`);
}
