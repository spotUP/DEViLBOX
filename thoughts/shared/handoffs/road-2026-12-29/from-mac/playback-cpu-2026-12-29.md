# Playback CPU in Chrome: measured ranking (2026-12-29)

State: MEASURED AND RANKED. NO CODE CHANGED, NO FIX LANDED. The two largest costs sit in files other lanes
are editing (PatternEditorCanvas.tsx) or needed more calls than the budget had left; exact changes are below.
Duty Cycle was NOT measured. Changed files for the commit: none (only this report and the ledger row).

## How it was measured
- Own tab at localhost:5174/?quiet, renderer pid 58431 (owner's tab is pid 8182). The relay answered from the
  OWNER's hidden tab, so every page number here was read through the claude-in-chrome tab directly
  (`import('/src/bridge/MCPBridge.ts')` then `dispatchBridgeCall`), never through the DEViLBOX MCP.
- Process CPU: `top` in 3 to 6 s samples. Threads: `sample <pid> 6 1`, idle = time in mach_msg/read/kevent.
- Mac busy all the time: fs-uae 60-100 %, node 60-145 %, Defender 75-112 %, kernel_task 55-144 %.
- TRAP that spoiled several rounds: other agents open DEViLBOX tabs in the same window and push this tab to the
  background (visibilitychange logged, rAF 0 frames). The GPU process is shared by all tabs, so it then shows
  the other agent's tab. Only rows marked "visible" below had this tab on screen (frame count checked).
- `sample` stops the process while it reads it: worklet ms/s read during a sample are inflated (510 ms/s seen,
  185 to 285 ms/s without it).

## Still true: Chrome draws everything on the CPU
gpu-process runs with `--use-gl=disabled`, every renderer with `--disable-gpu-compositing`, `webgl2` context
is null in the page. Display rate is 120 Hz (rAF gave 114 frames/s with the page content hidden). Not changed
(owner: "Leave it").

## Baseline
| Song | Tab on screen | Renderer | GPU process | Frames/s | Worklets ms/s |
|---|---|---|---|---|---|
| break the box.mod (4 ch) | not proven (another tab opened during it) | 27-30 % (first run 40-51 %) | 10-31 % | 50 (avg 19.9 ms) | 55-69 (libopenmpt 51-64) |
| awake.hyb (12 ch), playing | visible | 60-80 % (82-118 % while a profile ran) | 89-99 % | 55-65 | 185-285 (amigahybrid, 2 instances, 750 calls/s) |
| awake.hyb, stopped | visible | not read | not read | - | 4.9 |
| awake.hyb, playing, tab hidden | hidden | 57-90 % | (other tab's) | 0 | - |
| Duty Cycle.dbx | NOT MEASURED | | | | |
Owner's figure (renderer 135-148 %, GPU 97 %) matches awake.hyb visible plus the dev build's profile overhead.

Renderer threads, awake.hyb playing visible (one 6 s sample): audio worklet thread 35 %, pattern render worker
22 % (almost all Chrome's own raster code, not script), main thread 17 % (script 89 % idle in the JS profile),
compositor 4 %, raster helper 2 %.

## Cost ranking (awake.hyb, visible)
| # | Cost | Size | Proof |
|---|---|---|---|
| 1 | Putting frames on screen (GPU process, software compositing) | 89-99 % of a core, saturated | Page content hidden (`#root` visibility hidden): GPU 12.6 %, rAF 114/s. Shown: GPU 92 %, 59 frames/s. The process is at its limit, so the page gets 55-65 frames of the 120 it asks for. |
| 1a | of which VU meter overlay (`.vu-meters-canvas`, 2032x730 px, transparent, over the pattern) | about one third of each frame | Hidden alone: frames 65/s -> 97/s (two runs: 55->90, 65->97), GPU still saturated. |
| 1b | of which track scopes canvas (2372x140 px) | not visible in the numbers | Hidden alone: 64-69 frames/s against 55-65. |
| 1c | of which pattern canvas (2100x826 px, redrawn by the worker on every rAF) | NOT separated (tab was pushed to the background in each run) | - |
| 2 | Amiga Hybrid worklet | 185-285 ms/s = 19-29 % of a core | Profile. Two `amigahybrid-processor` nodes run process() while playing (750 calls/s), one when stopped (375). Census: 3 created, 2 alive after 3 Plays. |
| 3 | Pattern render worker | 22 % | Thread sample. 2D raster of the whole canvas each frame (no WebGL2 here). |
| 4 | Main thread | 17 % of a core, script only about 11 % busy | TrackScopesStrip.tsx:96 1.2 %, LibopenmptEngine handleMessage 0.9 % (MOD), channelMeterFeed.ts:77 0.7 %, moveAudibilityLog.ts:39 read 0.7 %, songChannelIdentity.ts:45 0.5 % (dub code running in the tracker view). |
| 5 | Other worklets | 4-5 ms/s | scratch-capture 2.3-3.4 (a DJ worklet in tracker view), nan-scrubber 1, convolution 0.2-0.8. |
Only two main-thread canvases draw while playing (VU 136-1000 calls/s, scopes 3000 calls/s); the 22 instrument
plot canvases and 7 hidden ones draw nothing. No backdrop blur or blend layer is left on the page (a77397466e
holds). Running CSS animations: logo (3 infinite, 14x17 px), one `pulse` bar, instrument list row transitions.
Their cost was NOT separated (run spoiled by the tab going to the background).

## Earlier repairs: all committed, nothing lost
3bab841ed9 (silent libopenmpt slots rest, idle V2 sleeps), f33e8c6ad3 (no module parse for silent slots),
a77397466e (no blur, no blend, hidden effect tabs do not draw), d21574c69e (Wobble Bass formant).
chainRest.ts (resting silent effect chains) was never committed; its own agent recommended dropping it (no gain shown).

## Why nothing was changed, and the exact changes wanted
The GPU process is saturated: making a frame cheaper only gives more frames (65 -> 97) at the same 97 %.
CPU falls only when the frame RATE is also bounded. Both halves are needed together.

1. PACE THE PATTERN TICK (file of the lanes agent, not touched): `src/components/tracker/PatternEditorCanvas.tsx`,
   the playback loop `const tick = () => {` near line 3094 runs on bare requestAnimationFrame = 120 times a
   second on this display, each one a full redraw of the 2100x826 canvas in the worker. Wanted:
   `let lastTickAt = 0; const tick = (now: number) => { if (document.hidden) {...}; if (now - lastTickAt < 1000 / 60 - 1) { rafId = requestAnimationFrame(tick); return; } lastTickAt = now; ...`
   (same pacing as `useAnimationCoordinator.ts` TARGET_FPS 60 and the VU meters' `fps: 60`).
   OWNER DECISION: on a 120 Hz screen with a working GPU this shows the scroll at 60 instead of 120. On this Mac
   the screen gets 55-65 today, so nothing visible is lost. A variant that paces only when WebGL2 is missing
   keeps 120 for GPU machines. Estimated gain alone: small (65 -> 60 frames). With item 2: GPU process about 97 % -> 60 %.
2. VU OVERLAY THE SIZE OF THE METERS: `src/components/tracker/ChannelVUMeters.tsx` (free to edit). The canvas
   covers the whole pattern area and is cleared and sent whole 60 times a second, though the meters only reach
   NUM_SEGMENTS rows above (and, mirrored, below) the edit row. Wanted: place and size the canvas to that band
   (top = edit row top - meter height, height = band), `ctx.translate(0, -bandTop)` in drawFrame, band re-read
   in the frame function because edit row and scale live in refs. In 'fill' style with mirror the band is the
   whole area: no gain there. Not built: the meter height constants and the positioning were not read, and no
   picture check was possible inside the budget. Test idea: canvas bitmap height equals the band, not the editor height.
   Estimated gain: up to one third of the compositing cost per frame.
3. SECOND HYBRID WORKLET: read `process()` time per node (the profile sums both). If the second node is the
   engine of the previous Play still rendering, ending it saves up to half of 185-285 ms/s. Start at
   `AmigaHybridEngine.getInstance` / `dispose` and what Stop and Play do with the instance.
4. HIDDEN TAB: renderer 57-90 % with the tab in the background and the song playing: worklet about 30 %, the
   rest not broken down (worker and main thread timers are the suspects).
5. MOD: libopenmpt 51-64 ms/s for a 4-channel MOD is far above one module render; check the number of
   isolation slots and scope renders that run for a plain MOD (`activeIsolationSlots` in the worklet state).
6. scratch-capture runs in the tracker view (2.3-3.4 ms/s), dub readers on the main thread (about 1.2 %).

## Unmeasured
Duty Cycle; MOD with the tab proven visible; the pattern canvas's own share of the compositing; CSS animation
share; quality setting was "high" in this tab's ui state (the brief said "low"): not followed up; no before/after
since nothing changed. No regression test written.
