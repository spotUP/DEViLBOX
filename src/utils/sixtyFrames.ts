/**
 * One shared choice of display frames, at most 60 a second, for the meters and scopes that draw on the CPU. The
 * pattern grid is not one of them: it moves every display frame (owner 2026-12-29: "it used to reach 120 fps").
 *
 * Callers pass their requestAnimationFrame timestamp, which is the same for every callback of a frame: all of them
 * then draw in the same frames, so the compositor has 60 pictures to put together and not 120 halves. The limit sits
 * 4 ms under a 60th of a second so a 60 Hz or 50 Hz display keeps every frame and a 120 Hz one keeps every second
 * frame, whatever the jitter of the timestamps (a limit of exactly 16.67 ms beats against a 60 Hz display).
 */
const LIMIT_MS = 1000 / 60 - 4;
let taken = -Infinity;

export function isSixtyFrame(now: number): boolean {
  if (now === taken) return true;
  if (now >= taken && now - taken < LIMIT_MS) return false;
  taken = now;
  return true;
}
