# DEViLBOX Project Memory

**Global rules:** `~/.claude/CLAUDE.md` set house defaults (precedence, root-cause fix, no cheap alternative, regression tests, git safety, no emoji, single source truth, `thoughts/` dir, dual handoff formats, MCP-preferred debug, full English UI labels, `## Commands` section). This file override global when clash — DEViLBOX bump several rules to *hard* requirement (MCP-first debug, DOM-first render, strict Tailwind class allowlist, knob/control `useRef` pattern, build verify command).

## Commands

| Action | Command |
|--------|---------|
| Start dev (Vite :5174 ONLY — no Express/relay) | `npm run dev` |
| Start dev fullstack (Express :3011 + Vite :5174 + WS relay :4003 — required for MCP) | `npm run dev:fullstack` (or `cd server && npm run dev` next to plain `npm run dev`) |
| Start dev fullstack for agents (no automatic page reload: no HMR, no engine-change reload; reload the tab on purpose after a code change) | `DEVILBOX_NO_RELOAD=1 npm run dev:fullstack` |
| Stop dev | Ctrl-C in terminal running dev script |
| Type-check (strict) | `npm run type-check` (`tsc -b --force` — catch more than `tsc --noEmit`) |
| Type-check (incremental, while iterating) | `npm run type-check:fast` (`tsc -b`, reuses `node_modules/.tmp/*.tsbuildinfo`; seconds after a small edit). Agents use it between edits; `npm run type-check` stays the gate before commit / done |
| Lint | `npm run lint` |
| Test (interactive UI) | `npm run test:ui` (`vitest --ui`; `npm run test` is a single `vitest run`) |
| Test (CI mode, headless) | `npm run test:ci` |
| Build production | `npm run build` |
| Deploy | `git push origin main` (CI build + server pull auto — never `gh-pages`) |
| Sound check (headless, silent, resumable) | `npm run sound-check` — tables every song under `public/data/songs` (recursive, one dir per format) via UADE WASM; rows to `test-data/uade-corpus-sweep.json` |
| Sync preset banks (clone/pull devilbox-presets into public/data/presets) | `npm run presets:sync` |
| Format status tracker | `npx tsx tools/format-server.ts &` (serve on :4444) |
| BossGame .fur opens+plays in Furnace 0.6.8.3 (headless, resumable; `--only <name>`, `--failed`) | `nice -n 19 npx tsx tools/bossgame-furnace-check.ts` -> `test-data/bossgame-furnace-check.json` |
| NES ROM bus-write check (capture -> buildNesRom -> Mesen2 headless -> per-tick diff; resumable, `--only <name>`, `--failed`) | `nice -n 19 npx tsx tools/nes-rom-check.ts` -> `test-data/nes-rom-check.json` |
| Render tour narration (Kokoro-82M, resumable; `--only <stepId>`, `--force`, `--prune`; `--check` = CI staleness check, no model) | `nice -n 19 npx tsx tools/render-tour-narration.ts` -> `public/tour/narration/` (model files by hand in git-ignored `tools/.cache/kokoro/`) |

**Type-check mandatory after every change.** `npm run type-check` must pass before task done — catch unused vars (TS6133), strict null/undefined, enum syntax `tsc --noEmit` miss. Stricter than global rule; no substitute.

## Project-specific overrides

### Debugging — MCP + real Chrome, NEVER Playwright

DEViLBOX bump global "MCP preferred" to **MCP required**. Playwright bundled Chromium lack WASM SIMD, break cross-origin isolation, can't run ONNX inference or AudioWorklets — false negatives for features work fine in real Chrome.

Always debug via DEViLBOX MCP (`get_console_errors`, `play_fur`, `load_file`, `get_audio_level`, `play` / `stop`). Need first:

1. `npm run dev:fullstack` running (agents: `DEVILBOX_NO_RELOAD=1 npm run dev:fullstack`). Plain `npm run dev` has no relay.
2. Browser open at `http://localhost:5174`.
3. Click browser once, unlock AudioContext.

**Agents driving the page:** start dev stack with `DEVILBOX_NO_RELOAD=1 npm run dev:fullstack` (no reload on file change; reload tab on purpose after code change) and open `http://localhost:5174/?quiet` (no welcome dialog, no jingle, that load only; owner settings untouched). Plain `http://localhost:5174` open welcome dialog + jingle every load — confuse agents, jingle draw cells in pattern while it run.

**Before first MCP write: read [`docs/AGENT_TRACKER_GUIDE.md`](docs/AGENT_TRACKER_GUIDE.md).** Hosted page share local relay — confirm `location.host` is `localhost:5174` before every write batch. Effect commands: call `get_mcp_help` with format-family topic (`pc-tracker-composing`, `neo-geo-composing`), never guess `effTyp`. Tool `ok` not proof — read cells back.

MCP say "No browser connected" — check `lsof -nP -iTCP:4003 -sTCP:LISTEN` confirm Express own port 4003, then reconnect Claude Code. Full troubleshoot: `docs/MCP_DEBUGGING_GUIDE.md`. Tools by category — call `get_mcp_help` for live catalogue.

**Always stop playback when test done.** Playing song keep audio graph, WASM engines, render loop hot — heat + battery drain. After any MCP test start playback (`play`, `play_fur`, `load_file`+play, `trigger_note`), finish with `stop` (plus `release_all_notes` if notes triggered) before task end.

### Deployment — NOT GitHub Pages

Host at `devilbox.uprough.net`. Deploy full auto on `git push origin main` — CI build via `.github/workflows/deploy.yml`, make GitHub Release with `devilbox-dist.tar.gz`, webhook trigger server pull + deploy.

**Never** `gh-pages` / `npx gh-pages -d dist` — publish wrong host. CI fail → fix root code (type error / missing file / etc.), push again. Server setup: `scripts/server-setup.sh`.

### UI architecture — DOM first, single source of truth

DEViLBOX render DOM (React HTML / canvas). **No Pixi** — that tree deleted, no
whole-app GL render mode exist. WebGL2 still live, but confined to five places:
pattern-grid worker renderer (`TrackerGLRenderer` + `tracker-render.worker.ts` +
`readonly-pattern.worker.ts`), DJ/tracker visualizers
(`components/dj/visualizers/**`, `TrackerVisualBackground`), DJ 3D overlay
(`DJ3DOverlay` + deck/mixer 3D views), Aelapse springs UI
(`AelapseSpringsRenderer`), VJ view (`components/vj/**`, `engine/vj/**`). Outside
those — DOM.

```
Stores + Hooks (shared data)  →  DOM Components
```

1. **Share stores + hooks.** `useGTUltraStore`, `useGTUltraFormatData`, etc. single source truth. Components consume them.
2. **Never duplicate logic.** Data transform, cell change handler, adapter function live in shared hooks / utils (`useGTUltraFormatData.ts`, `gtuAdapter.ts`). Components handle presentation only.
3. **Design tokens only — never hardcode colors.** DOM components use Tailwind token classes from `tailwind.config.js`, never raw colour like `text-red-400`. Exception: intentional decorative palette (channel colour, hot-cue colour, oscilloscope voice colour).

#### Tailwind token class allowlist (MANDATORY)

These the **only** valid colour classes. Don't invent class name — not in list, not exist. Common mistake: `bg-bg-primary`, `border-border-primary`, `bg-bg-secondary` — don't exist. Correct prefix `dark-` for bg/border, `text-` for text.

| Purpose | Background | Text | Border |
|---------|-----------|------|--------|
| Primary surface | `bg-dark-bg` | `text-text-primary` | `border-dark-border` |
| Secondary surface | `bg-dark-bgSecondary` | `text-text-secondary` | `border-dark-borderLight` |
| Tertiary surface | `bg-dark-bgTertiary` | `text-text-muted` | — |
| Hover state | `bg-dark-bgHover` | — | — |
| Active state | `bg-dark-bgActive` | — | — |
| Inverse text | — | `text-text-inverse` | — |
| Primary accent | `bg-accent-primary` | `text-accent-primary` | `border-accent-primary` |
| Secondary accent | `bg-accent-secondary` | `text-accent-secondary` | `border-accent-secondary` |
| Highlight accent | `bg-accent-highlight` | `text-accent-highlight` | `border-accent-highlight` |
| Error / destructive | `bg-accent-error` | `text-accent-error` | `border-accent-error` |
| Success | `bg-accent-success` | `text-accent-success` | `border-accent-success` |
| Warning | `bg-accent-warning` | `text-accent-warning` | `border-accent-warning` |

- Opacity variant: append `/<opacity>` — `bg-accent-primary/10`, `border-accent-primary/50`.
- Focus ring: `focus:ring-accent-primary`; use `focus:ring-1` compact panel, not `focus:ring-2`.
- Inputs / controls: `bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs`.
- Panel typography: labels in the UI font (Inter), sizes `text-[10px]` (knob / field label), `text-[11px]` (button, input, section title), `text-xs` (12px, modal title), `text-sm` (14px, page heading only); `text-[9px]` badges only, nothing smaller. `font-mono` only for numbers and pattern data (values, readouts, hex, note cells). No `uppercase`, no `tracking-*`, no weight above `font-medium`; buttons `font-normal`. Spec: `thoughts/shared/design/standard-theme/spec-2026-12-17.md`.

#### UI component allowlist

Use design-system components in `src/components/ui/` — never build one-off inline button / modal:

| Need | Use | NOT |
|------|-----|-----|
| Clickable action | `<Button variant="primary\|default\|ghost\|danger">` | inline `<button className="px-4 py-2 bg-...">` |
| Dialog / popup | `<Modal>` + `<ModalHeader>` + `<ModalFooter>` | `<div className="fixed inset-0 ...">` |
| Dropdown select | `<CustomSelect>` (`@components/common/CustomSelect`) | `<select className="...">` |
| Continuous value | `<Knob>` (`@components/controls/Knob`) | `<input type="range">` |
| Boolean toggle | `<Toggle>` (`@components/controls/Toggle`) | `<input type="checkbox">` |
| Toast message | `notify.success` / `error` / `warning()` | `alert()` or custom toast div |

### Knob / control handling — `useRef`-based current state

See [`docs/CONTROL_PATTERNS.md`](docs/CONTROL_PATTERNS.md) full pattern + reference impl (`JC303StyledKnobPanel.tsx`).

Gist: **never** capture `config` direct in `useCallback`; mirror in `useRef`, read `configRef.current` in callback, list only `onChange` in deps. Avoid stale-closure bug where rapid knob input cause controls interfere each other.

Every knob in app must use `@components/controls/Knob` and pass right `paramKey` prop when value can be driven by MIDI CC — see `docs/CONTROL_PATTERNS.md` for imperative fast-path, `parameterRouter` table, knob perf invariant (no CSS transition, no idle drop-shadow, `React.memo`-skip on subscribed value, rAF-batched store write).

### Pattern data — never guessed (HARD, owner 2026-12-17)

Owner: "guessing pattern data is totally forbidden". Every importer decodes notes, instruments, effects and timing exactly as the format's own replayer reads them: from the replayer source or a disassembly of the real player, or from a format document. Never heuristics, never "looks like a note" byte scans, never fitted tables. Unknown bytes stay unknown and are shown as such; they are never filled with a plausible guess. Proof of a decoder is a per-tick match against the real replayer on several songs of the format, including unused or odd songs. A format whose decoder cannot be derived from the player is shown read-only with an honest notice, not with guessed cells.

### Synth / firmware ports — full port or not done (HARD, owner 2026-12-17)

Any port of an open-firmware or hardware synth (Mutable, FM-1, 303 clones, and the like):

1. Load skill `synth-port` before the first edit, and give it to every port agent's brief.
2. Write the control inventory first: `thoughts/shared/research/<name>-parameter-audit-<date>.md`, from `thoughts/shared/research/_template-parameter-audit.md`. One row per knob, attenuverter, button, switch, LED, jack/CV input, gate, shift setting, alternate mode and menu page. Read the firmware `ui.cc`, switch handling, settings and CV scaling, not only the DSP.
3. Every row gets an editor control, a faceplate control and a MIDI route, or a written not-applicable reason.
4. The faceplate is a drawn front panel built from `hardware/eurorack/` (`ModulePanel`, `Jack`, `Led`, `PushButton`, `EurorackKnob`). Never a knob grid. Gate test: `hardware/__tests__/modulePortGate.test.tsx` (add the synth to `MODULE_VIEW_SYNTHS`).
5. Report "N of M controls exposed" plus the not-applicable list. A missing row means the port is not done. Never call a missing control a follow-up.
6. Every synth, effect or engine that creates an `AudioWorkletNode` drops it with `endWorklet(node)` (`src/engine/audio/endWorklet.ts`), never a bare `disconnect()`: Chrome runs a dropped worklet forever, and leaked 303s overloaded the app into silence (2026-12-22). If the node is created after an `await`, check the disposed flag first. Gate test: `src/engine/__tests__/droppedWorkletsStopRunning.test.ts`.

## Synth implementation references

Big impl guide live in `docs/`:

- [`docs/CONTROL_PATTERNS.md`](docs/CONTROL_PATTERNS.md) — knob / fader / control handling, MIDI fast-path, perf invariant.
- [`docs/SYNTH_TB303.md`](docs/SYNTH_TB303.md) — DB303 / TB-303 emulation definitive ref.
- [`docs/SYNTH_FURNACE.md`](docs/SYNTH_FURNACE.md) — Furnace synth integration pattern.
- [`docs/HARDWARE_UI_PATTERN.md`](docs/HARDWARE_UI_PATTERN.md) — hardware UI WASM module extract pattern (PT2, FT2, etc.).
- [`docs/FORMAT_COMMAND_STREAM_GRID.md`](docs/FORMAT_COMMAND_STREAM_GRID.md) — "Rob Hubbard recipe": turn compiled per-channel command-stream format into editable tick-grid with byte-exact `blockRows` carrier (davidWhittaker/hippel/benDaglish class).
- [`docs/FORMAT_TYPED_NOTE_GRID.md`](docs/FORMAT_TYPED_NOTE_GRID.md) — grid cell = note composer typed; play-time transpose (track/position/song/instrument) goes in layout `playTranspose`, never baked in cell. Read before any importer/exporter/pattern-layout change.
- [`docs/FORMAT_REPLAYER_DECODE_RECIPE.md`](docs/FORMAT_REPLAYER_DECODE_RECIPE.md) — how CustomMade got exact notes from its player; recipe for other custom Amiga formats.
- [`docs/MCP_DEBUGGING_GUIDE.md`](docs/MCP_DEBUGGING_GUIDE.md) — full MCP tool ref, debug workflow, architecture.
- [`docs/AGENT_TRACKER_GUIDE.md`](docs/AGENT_TRACKER_GUIDE.md) — how agent drive tracker right: page check before write, write-tool argument shapes, effect-command help topic per format family, verify-after-write, known traps. Read before first MCP write.
- [`docs/FORMAT_STATUS_TRACKER.md`](docs/FORMAT_STATUS_TRACKER.md) — `localhost:4444` format-audit dashboard, API, key convention.

Read these 'stead of inline content here. Update when impl change.

## localStorage schema versioning

DEViLBOX persist project state in localStorage under versioned key. Breaking schema change → bump version key + write migration fn. Don't read old key without one. Migration helper live in `src/lib/persistence/migrations/`.