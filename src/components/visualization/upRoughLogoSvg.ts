/**
 * The animated Up Rough logo file (public/assets/up-rough-logo.svg), fetched once for every place
 * that shows it: the visualizer (LogoAnimation.tsx) and the FT2 toolbar logo slot (UpRoughLogo.tsx).
 *
 * The file is 640 x 480 and animates itself with CSS keyframes over 12 s: the letters draw in until
 * about 5.2 s, stand complete until about 7.4 s, then leave again.
 */
let request: Promise<string> | undefined;

export function loadUpRoughLogoSvg(): Promise<string> {
  request ??= fetch(`${import.meta.env.BASE_URL || '/'}assets/up-rough-logo.svg`)
    .then((res) => res.text())
    .catch((err: unknown) => { request = undefined; throw err; });
  return request;
}

/**
 * The drawing inside the file's root element, for a second inline copy on the same page: keyframe
 * names get their own prefix (the file's are a0_t, a1_do, ...), so the copy cannot clash with the
 * visualizer's, the root id is left behind with the root element, and white becomes the text colour.
 */
export function upRoughLogoInner(svgText: string, keyframePrefix: string): string {
  return svgText
    .slice(svgText.indexOf('>') + 1, svgText.lastIndexOf('</svg>'))
    .replace(/\ba(\d+)_/g, `${keyframePrefix}$1_`)
    .replaceAll('#fff', 'currentColor');
}
