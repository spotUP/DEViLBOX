---
date: 2026-12-22
topic: GF-9 agent control, independent security review
tags: [security, mcp, agent-control, gf-9, review]
status: complete
---

# GF-9 agent control: security review

Read-only review of the uncommitted work on `main`. Findings were formed from the code before the author's notes (`gf9-security-notes-2026-12-22.md`) were opened. Nothing was run: no test, browser, server or type-check. Every statement below comes from reading code.

## Verdict

**Land.** No finding blocks landing. Three GF-9 findings should be fixed soon (F1 to F3). One further finding (F4) is in the older developer relay; GF-9 did not cause it.

## Findings

### F1. Fix soon: the link runs on page routes that have no sign

- Attack: a web site opens `https://devilbox.uprough.net/?embed=pattern-editor` (or `?_isolate=x`) as a top-level tab. If the user has the switch on and a paired helper is running, that tab connects and takes the link over from the normal tab. The paired agent then controls a page that shows no sign and no Disconnect. The web site itself gains no control.
- Evidence: `src/main.tsx:69` starts the bridge on every route except the mobile mock; `src/bridge/MCPBridge.ts:823` starts the link there. `src/App.tsx` returns the embed, design-system and `_isolate` pages without `App`, so without `AppLayout`, and the sign exists only in `AppLayout.tsx:70` and `NavBar.tsx:235`. The audio-start error screen in `App.tsx` also has no sign. The takeover is `server/src/mcp/agentHelper.ts:184-191`.
- Smallest fix: start the link from `AppLayout` (mount effect) instead of `initMCPBridge`, or skip `startAgentLink` when `embed`, `_isolate` or the design-system route is active.

### F2. Fix soon: the sign can be covered while a link is live

- Case: the drum pad Perform mode, VJ fullscreen and full-size dialogs cover the sign. The user can then forget that an agent has control, and has no Disconnect in view.
- Evidence: `src/components/drumpad/DrumPadManager.tsx:199-200` (`fixed inset-0 z-[99995]`, opaque); `src/components/vj/VJView.tsx:613` (element fullscreen); `src/components/instruments/EditInstrumentModal.tsx:423` and other `fixed inset-0 z-[99990]` dialogs. The sign has no fixed position or z-index (`src/components/layout/AgentControlSign.tsx`).
- Limit: I found no allowed tool that turns these on. Perform mode is local component state (`DrumPadManager.tsx:63`), and fullscreen is a button. An agent cannot hide the sign by itself through the paths I read.
- Smallest fix: render one fixed sign in a portal above the highest overlay. For element fullscreen, also render it inside the VJ container.

### F3. Fix soon: Disconnect does not stop work that already started

- Case: the user presses Disconnect, but the agent's effects go on. The socket closes at once and later messages are ignored, but:
  - a call that waits for the boot restore still runs its handler afterwards (`src/bridge/MCPBridge.ts:659`, then `:664`; `src/bridge/agentLinkClient.ts:193` checks the socket only before that wait);
  - a long call such as a library load runs to its end;
  - `set_auto_effect` leaves an endless animation loop that changes a master effect (`src/bridge/handlers/writeHandlers.ts`, `setAutoEffect`). Only `cancel_auto_effect` or a page reload ends it;
  - Auto Dub, Auto DJ and held dub moves have no stop tied to the link that I found.
- Smallest fix: pass a "still wanted" check to `dispatchBridgeCall` and test it after the boot wait. In `cut()`, cancel all entries in `__autoEffects` and release held dub moves. State in the panel text that Auto Dub and Auto DJ stay on.

### F4. Fix soon, older code, not part of GF-9: the developer relay on 4003 is open to web sites and the network

- Attack: while the developer stack runs and a localhost page is open, any web site can open `ws://localhost:4003/controller` or `/mcp` and send `evaluate_script`. Another machine on the network can do the same without an Origin.
- Evidence: `server/src/mcp/wsRelay.ts:50-53` skips the Origin check for those paths; `:81-107` and `:120-150` forward any method unchanged; `:251` listens without a host, so on all interfaces; `src/bridge/MCPBridge.ts:530` maps `evaluate_script` to `eval` (`writeHandlers.ts:3405-3410`).
- Unproven: whether the browser's local-network permission stops the web-site case. The no-Origin case does not depend on a browser.
- Smallest fix: apply the Origin check to all paths, bind to `127.0.0.1`, and give the phone controller its own opt-in with a method allow list.
- Who is exposed: developers only. The hosted page no longer connects to this relay.

### Accept

| # | Point | Evidence |
|---|---|---|
| A1 | A local program can forge the Origin and use up the 5 code tries or the 8 waiting places. Denial only | `agentHelper.ts:72-77`, `:169-177` |
| A2 | A program that takes port 4013 first keeps the real helper away and sees pairing ids. It gets no secret; the page refuses it | `agentHelper.ts:88`, `agentLinkClient.ts:137-142` |
| A3 | The page keeps the secret readable in local storage. Script in the page's origin, or a local program that reads the browser profile, can take it. With it, a program can act as the page towards the helper: it receives the agent's calls and can return false answers. It can also act as the helper towards the page, because the stored hash derives from it, and make allow-listed calls | `useAgentControlStore.ts`, `agentLinkClient.ts:137-148` |
| A4 | The helper file holds SHA-256(secret). That hash is enough to act as the helper towards the page, limited to the allow list. File is 0600 in a 0700 folder | `agentLinkClient.ts:140-142`, `agentHelper.ts:248-255` |
| A5 | Remove while disconnected leaves the helper's record. The page's copy is gone, so the page no longer accepts that helper | `agentLinkClient.ts:82-85` |
| A6 | The agent chooses its name in the sign (60 characters). The fixed text "Agent in control:" stays in front | `agentLinkClient.ts:187`, `AgentControlSign.tsx` |

## The six questions

1. **Who can connect.** Helper: loopback only (`agentHelper.ts:84`), exact Origin, and Host `127.0.0.1:port` (`:72-77`), which stops other web sites, other machines and DNS rebinding. A missing Origin is refused. A forged Origin still needs the code or the secret. A false helper is refused by the page before anything made from the secret is sent (`agentLinkClient.ts:141-142`).
2. **Pairing code.** 40 bits from `randomInt`, 5 minutes, 5 tries counted before the check, single use also with parallel tries (`agentHelper.ts:102-106`, `:169-177`). Fresh numbers from both sides stop replay; compares are constant time. A false helper gets one proof to search offline; at 200,000 rounds I estimate this takes far longer than 5 minutes. For a leaked secret see A3 and A4.
3. **Allowed tools.** I found no path to script execution, to an address the agent picks, to local files or to an upload.
   - Script sinks that take configuration are WAM (`WAMSynth.ts:237`, `:603`; `WAMEffectNode.ts:137`) and the SuperCollider panel (`SCGuiRenderer.tsx:52`). Both types and both config keys are blocked (`agentTools.ts:63-66`). An effect's WAM address comes from a fixed table by type name, not from its settings (`registry/effects/wam.ts`, `EffectFactory.ts`). `catalogSynthConfig` takes the type from a fixed table (`synthCategories/helpers.ts:113`). Other `new Function` uses load the app's own files.
   - `set_project_metadata` accepts any text, including `javascript:` in the website field. I found no place that renders that field as a link or as HTML.
   - `load_file` accepts bytes only. Projects are chosen by file name (`openSong.ts:186-191`), and project names and zip bytes are refused (`agentTools.ts:92-103`).
   - The server tools that call `readFile` (`load_file`, `play_fur`, `dj_load_file`, `voice_to_notes`, `dj_vj_action`) are not on the list, so the helper does not register them.
   - UI state, dialog state and DJ playlist handlers return no keys or tokens. A text search of `readHandlers.ts` for storage, key and token access found none.
4. **Ending the link.** Socket, retry and replies end at once on both sides, and other tabs follow through the storage event. Started work does not end: F3.
5. **Port 4003.** Not weakened. Both hosted-page opt-ins are gone, so it is stricter. The older hole is F4.
6. **The sign.** An agent cannot hide it through the tools read. It is absent on some routes (F1) and can be covered by the user's own actions (F2).

## The author's open points

- **Matter:** 9 (started calls, F3; it also misses auto effects and the boot wait) and 10 (covered sign, F2; it also misses Perform mode and VJ fullscreen). 11 (instructions hidden in song text) is the most likely real misuse: it needs no break-in, and the allow list is what limits it. An agent can still replace the open song without a question.
- **Matter less:** 1 and 2 (block list inside settings). I found no sink that gets through, but a new synth that loads by a differently named field would. A test that lists every configuration field reaching `import`, `new Function` or `fetch` would hold this. A same-site path passes and causes at most a same-site GET, as far as I read.
- **Accept:** 3, 4, 7, 8, 12.
- **Not security:** 5 and 6. They decide whether the feature works at all and need a real browser and the packaged app.
- **Not in the notes:** F1, and F4's open paths as an attack.

## Not checked

- Not every allow-listed handler was read line by line. The DJ, slicer and generator handlers were checked by their function list, imports and a search for storage and fetch calls. Pattern, cursor and most mixer handlers were not read.
- Not every synth engine was read for fields that load by address. A search of engine code for direct fetches of configuration fields found nothing beyond the sample and patch address fields, whose names are blocked.
- Third-party format importers (memory safety on untrusted bytes) and the hosted server's download routes.
