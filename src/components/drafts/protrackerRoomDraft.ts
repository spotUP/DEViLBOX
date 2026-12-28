/**
 * Draft look (owner 2026-12-20): ProTracker 2.3 halfway to the silver 303. The pixels stay (PT2 font, 1px bevels,
 * square corners); one sheet over the whole window adds the 303's flake texture and one lamp, upper left.
 * Dev only: `?draft-look=protracker-room` (main.tsx). Touches no theme: it shows only while the
 * ProTracker 2.3 look (`panelBevel` treatment) is on, and a reload without the flag removes it.
 */
import { roomEllipse } from '../mobile-mock/roomLight';

// The 303's tile at one tile pixel per CSS pixel, unsmoothed, so the grain is pixel sized like the rest of the look.
const FLAKE = `url(${new URL('../mobile-mock/db303-flake.png', import.meta.url).href}) 0 0/320px 320px`;
// Same lamp place as the silver 303 day rig (Db303SilverLook): pool upper left, shade toward the lower right.
const POOL = roomEllipse(0.8, 1.2, 0.34, 0.18, 'rgba(255,255,255,.34) 0%,rgba(255,255,255,.12) 45%,rgba(255,255,255,0) 75%');
const SHADE = roomEllipse(0.9, 1.15, 0.4, 0.3, 'rgba(0,0,0,0) 40%,rgba(0,0,0,.3) 100%');

const ID = 'protracker-room-draft';

// shortcut: one blended sheet over the window (the pattern canvas under it is recomposited each frame), paint texture and light per panel face if the look is adopted.
// Overlay blend: the grey panels take texture and light, the black pattern screen stays black, no edge is blurred.
const CSS = `
#${ID} { display: none; }
[data-format-treatments~="panelBevel"] #${ID} {
  display: block; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;
  background: ${POOL}, ${SHADE}, ${FLAKE};
  image-rendering: pixelated;
  mix-blend-mode: overlay;
}`;

export function applyProtrackerRoomDraft(): void {
  if (document.getElementById(ID)) return;
  const style = document.createElement('style');
  style.textContent = CSS;
  const sheet = document.createElement('div');
  sheet.id = ID;
  sheet.setAttribute('aria-hidden', 'true');
  document.head.append(style);
  document.body.append(sheet);
}
