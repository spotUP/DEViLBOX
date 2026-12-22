---
date: 2026-12-22
status: fixed in the working tree, server part needs a deploy
topic: Changes sent back to a shared song never reach its author (SHARE-SAVE-BACK)
---

# Share: changes sent back were not announced

Expected (plan 2026-11-14-share-song-link.md, phase 2): the opener presses Share > Send Changes Back, the server
stores the edited song as a reply, the author's browser holds the owner key and shows "N changes waiting" and a review.

## Verdict: built, shipped, but broken in two places

Invariant violated: a reply stored for a share must become visible to the browser that holds its owner key.

1. **The inbox was asked once, at page load, and never told anybody.** `src/App.tsx:295` held the only
   `refreshShareInbox()` outside `applyReview`. No timer, no focus check: a reply that arrives while the app is open is
   not seen until a reload. The result went only to a small toolbar button (`FT2Toolbar.tsx:621`), no notification.
2. **On localhost the browser may not read any share answer.** `server/src/index.ts:61` adds a CORS rule that allows
   localhost on /api/share, but the general `cors()` on line 62 runs after it for GET/POST/DELETE and overwrites
   Access-Control-Allow-Origin with the site's own origin (preflight OPTIONS ends in the first one, so it looks right).
   Measured on the live server with a plain GET and `Origin: http://localhost:5174`: the answer says
   `access-control-allow-origin: https://devilbox.uprough.net`. So a localhost tab cannot read its inbox, and a share
   made there loses the upload answer (id and owner key).
3. That failure was hidden: `refreshShareInbox` swallowed it, and replaced the list with an empty one although its
   comment said "the inbox stays as it was"; `listReplies` turned every server error into "no replies".

Found on the way, same path:

4. The review merged into whatever song was open. At the next start that may be another song (`shareInbox.ts` startReview).
5. Apply deleted the reply on the server although the merge covers only cells, order and instruments
   (`shareMerge.ts`): tempo, added channels and dub settings of the other version were lost with it.

6. Not fixed: Send Changes Back knows its share only in memory (`shareService.ts` openedFromShare). After the friend
   reloads the page the song is restored but the item is greyed out. The friend can then only press Share, which
   makes a new link of their own (stored with parent_id, which no code reads). The author is not told of those, on
   purpose: a new link is not a message to the author. Needs the share id in the saved project.

Not known: which button the friend pressed, and whether a reply is on the server. Only the browser holding the owner
key can ask; nothing was written to or listed from the live site.

## Fix

- `src/lib/share/shareInbox.ts`: `watchShareInbox()` checks at start, every minute while the page is visible, and when it
  becomes visible. New replies give one lasting notification with a Review Changes button, again at each start until
  handled. A failed check keeps what was known and logs a warning.
- Review: merges only when the open song is still the shared one (`isSameSong`: at least half of the base's filled
  cells unchanged). Otherwise, or as a choice, Open Their Version opens the reply whole through openSong, which saves
  the open song as a revision first. The dialog says so before the click.
- Merge no longer deletes the server copy; the toolbar button reads Received Changes. Delete Changes is its own button.
  Server lifetime is unchanged: 5 days from the last open of the share or last reply.
- `server/src/middleware/cors.ts`: one CORS rule per request. The old pair gives OPTIONS the localhost origin and GET the
  site origin (reproduced locally with the same two cors() calls).
- Copy Author Link on localhost names the live site, as share links do.

Existing limit: if the browser cannot write the revision, openSong warns and still replaces the song
(`useProjectPersistence.ts` saveOpenSongBeforeReplace).

Tests: `src/__tests__/ci/shareRepliesReachTheAuthor.test.ts`, `server/src/middleware/cors.test.ts`.

Test result: client 4 of 4 new tests pass; server cors.test.ts and share.test.ts ended with exit code 0 at 21:28 (exit code only, the log with the test count was lost).
Three tests in selectaLink.test.tsx fail on document.fonts (src/lib/startup/revealGate.ts:95), outside this change.
