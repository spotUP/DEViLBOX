/**
 * The DEViLBOX logo ("E Face" red cube), the one place the app draws it.
 * Drawings and lockup geometry are copied from thoughts/shared/design/icon/e-face*.svg
 * (16, 32, full mark, horizontal and stacked lockups, on-dark / on-light colours).
 * The brand colours live here only (decorative palette); nothing else hardcodes them.
 */
import React from 'react';
import { useThemeStore } from '@stores/useThemeStore';
import type { ThemeColors } from '@stores/useThemeStore';
import { isRetroLook } from '@stores/formatTheme';
import './DevilboxLogo.css';

export type DevilboxLogoVariant = 'mark' | 'horizontal' | 'stacked';
export type DevilboxLogoTone = 'dark' | 'light';
export type DevilboxLogoDrawing = 16 | 32 | 512;

export interface DevilboxLogoProps {
  /** `mark`: the cube alone. `horizontal` / `stacked`: cube with the DEViLBOX wordmark. */
  variant?: DevilboxLogoVariant;
  /** Height in px. Leave out to size by `className` (e.g. `h-full`). */
  size?: number;
  /** Background the logo sits on. Default: read from the theme surface named by `surface`. */
  tone?: DevilboxLogoTone;
  /** Theme surface behind the logo, for the automatic tone. */
  surface?: 'bg' | 'bgSecondary';
  /** Which cube drawing. Default by `size`: up to 16 px the 16 drawing, up to 32 px the 32 drawing. */
  drawing?: DevilboxLogoDrawing;
  /** Pixel-art drawing in whole-pixel steps. Default: on in retro looks (isRetroLook in formatTheme.ts). */
  pixel?: boolean;
  className?: string;
}

/** Cube faces: top, front, shadow side. */
const CUBE: Record<DevilboxLogoTone, readonly [string, string, string]> = {
  dark: ['#ff5547', '#e01b2d', '#a50f20'],
  light: ['#f43d32', '#c81426', '#860b1a'],
};
const INK: Record<DevilboxLogoTone, string> = { dark: '#ededee', light: '#18181b' };
const DOT = '#e01b2d';

type Face = 0 | 1 | 2;
/** In every drawing paths 0-2 are the cube faces (front and shadow carry an eye hole as 2nd subpath), the rest are horns. */
const FACE_PATHS = 3;
interface Drawing { box: number; x0: number; x1: number; y0: number; y1: number; paths: readonly (readonly [Face, string])[] }

const DRAWINGS: Record<DevilboxLogoDrawing, Drawing> = {
  16: {
    box: 16, x0: 2, x1: 14, y0: 0.5, y1: 15.5,
    paths: [
      [0, 'M2 5.5L8 2.5L14 5.5L8 8.5Z'],
      [1, 'M2 5.5L8 8.5L8 15.5L3 11.5ZM3 7.5L7 9.5L7 12.5L4.5 11Z'],
      [2, 'M8 8.5L14 5.5L13 11.5L8 15.5ZM13 7.5L9 9.5L9 12.5L11.5 11Z'],
      [1, 'M3.5 0.5L2.5 5.5L4.5 6.5L7.5 5.5Z'],
      [1, 'M12.5 0.5L8.5 5.5L11.5 6.5L13.5 5.5Z'],
    ],
  },
  32: {
    box: 32, x0: 3.5, x1: 28.5, y0: 0.5, y1: 31.5,
    paths: [
      [0, 'M3.5 9.5L16 4L28.5 9.5L16 17Z'],
      [1, 'M3.5 9.5L16 17L16 31.5L5 23.5ZM5.5 14.5L13.5 19.5L13.5 24L9 21Z'],
      [2, 'M16 17L28.5 9.5L27 23.5L16 31.5ZM26.5 14.5L18.5 19.5L18.5 24L23 21Z'],
      [1, 'M7 0.5L5 9.5L9 12Z'],
      [2, 'M7 0.5L9 12L13.5 9.5Z'],
      [1, 'M25 0.5L18.5 9.5L23 12Z'],
      [2, 'M25 0.5L23 12L27 9.5Z'],
    ],
  },
  512: {
    box: 512, x0: 88.9, x1: 423.1, y0: 56, y1: 456,
    paths: [
      [0, 'M88.9 166.6L256 93.5L423.1 166.6L256 263.1Z'],
      [1, 'M88.9 166.6L256 263.1L256 456L109.1 347.9ZM122.5 241.2L220.1 302.5L221.3 347.4L168.8 312.5Z'],
      [2, 'M256 263.1L423.1 166.6L402.9 347.9L256 456ZM389.5 241.2L291.9 302.5L290.7 347.4L343.2 312.5Z'],
      [1, 'M134 56L119 166.6L165.4 192.7Z'],
      [2, 'M134 56L165.4 192.7L219.2 166.6Z'],
      [1, 'M378 56L292.8 166.6L346.6 192.7Z'],
      [2, 'M378 56L346.6 192.7L393 166.6Z'],
    ],
  },
};

/** Wordmark of the lockups, in its own 652 x 100 units. */
const WORD_W = 652;
const WORD_H = 100;
const Wordmark: React.FC<{ ink: string }> = ({ ink }) => {
  const line = { fill: 'none', stroke: ink, strokeWidth: 20, strokeLinejoin: 'miter', strokeMiterlimit: 8 } as const;
  return (
    <>
      <path d="M10 10L44 10L64 30L64 70L44 90L10 90Z" {...line} />
      <path d="M152 10L102 10L102 90L152 90" {...line} />
      <path d="M102 50L144 50" {...line} />
      <path d="M170 0L193 0L212 62.3L231 0L254 0L223.5 100L200.5 100Z" fill={ink} />
      <path d="M272 32L292 32L292 100L272 100Z" fill={ink} />
      <path d="M272 0L292 0L292 20L272 20Z" fill={DOT} />
      <path d="M320 0L320 90L366 90" {...line} />
      <path d="M394 10L430 10L444 24L444 38L432 50L446 62L446 78L434 90L394 90Z" {...line} />
      <path d="M394 50L432 50" {...line} />
      <path d="M504 10L522 10L542 30L542 70L522 90L504 90L484 70L484 30Z" {...line} />
      <path d="M570 0L594 0L652 100L628 100Z" fill={ink} />
      <path d="M628 0L652 0L594 100L570 100Z" fill={ink} />
    </>
  );
};

/** Lockup geometry in "cube height = 100" units, ratios from the lockup files. */
const LOCKUP = {
  horizontal: { wordScale: 0.54, gap: 29 },
  stacked: { wordScale: 0.6, gap: 18 },
} as const;

/**
 * Pixel-art logo, drawn by hand on a grid (not a scaled vector). One character is one pixel:
 * T top face, F front face, S shadow side, X ink, R the red dot of the i, '.' empty.
 * The eyes are holes, so the face also reads on a two-colour screen.
 */
const PIXEL_MARK = [
  '.F........F.',
  '.FS......FS.',
  '.FS..TT..FS.',
  '.FFSTTTTFFS.',
  'TFFSTTTTFFST',
  'TTTTTTTTTTTT',
  'FFTTTTTTTTSS',
  'FFFFTTTTSSSS',
  'FFFFFFSSSSSS',
  'F..FFFSSS..S',
  'F....FS....S',
  'FFF..FS..SSS',
  '.FFFFFSSSSS.',
  '..FFFFSSSS..',
  '....FFSS....',
  '.....FS.....',
] as const;
/** Rows 0-2 of PIXEL_MARK are horn only; they grow in the entrance. */
const PIXEL_HORN_ROWS = 3;
/** Eyelids over the eye holes of PIXEL_MARK: L on the front face, R on the shadow side. */
const PIXEL_LIDS = [
  '.LL......RR.',
  '.LLLL..RRRR.',
  '...LL..RR...',
] as const;
const PIXEL_LIDS_Y = 9;
const PIXEL_WORD = [
  'XXXX..XXXXX.X...X.R.X....XXXX...XXX..X...X',
  'X...X.X.....X...X...X....X...X.X...X.X...X',
  'X...X.X.....X...X.X.X....X...X.X...X..X.X.',
  'X...X.XXXX..X...X.X.X....XXXX..X...X...X..',
  'X...X.X......X.X..X.X....X...X.X...X..X.X.',
  'X...X.X......X.X..X.X....X...X.X...X.X...X',
  'XXXX..XXXXX...X...X.XXXX.XXXX...XXX..X...X',
] as const;
const PIXEL_MARK_W = PIXEL_MARK[0].length;
const PIXEL_MARK_H = PIXEL_MARK.length;
const PIXEL_WORD_W = PIXEL_WORD[0].length;
const PIXEL_WORD_H = PIXEL_WORD.length;

/** One path of 1 x 1 squares (merged into row runs) for every `key` pixel of `rows`, moved by x0 / y0. */
function pixelPath(rows: readonly string[], key: string, x0: number, y0: number): string {
  let d = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== key) continue;
      let end = x;
      while (row[end + 1] === key) end++;
      d += `M${x0 + x} ${y0 + y}h${end - x + 1}v1h${x - end - 1}z`;
      x = end;
    }
  });
  return d;
}

const PixelLogo: React.FC<Pick<DevilboxLogoProps, 'size' | 'className'> & { variant: DevilboxLogoVariant; t: DevilboxLogoTone }> = ({ variant, size, className, t }) => {
  let width = PIXEL_MARK_W;
  let height = PIXEL_MARK_H;
  let markX = 0;
  let word: { x: number; y: number } | undefined;
  if (variant === 'horizontal') {
    word = { x: PIXEL_MARK_W + 3, y: 5 };
    width = word.x + PIXEL_WORD_W;
  } else if (variant === 'stacked') {
    width = PIXEL_WORD_W;
    markX = (PIXEL_WORD_W - PIXEL_MARK_W) / 2;
    word = { x: 0, y: PIXEL_MARK_H + 2 };
    height = word.y + PIXEL_WORD_H;
  }
  // Whole-number scale only, so every logo pixel covers the same number of screen pixels.
  const style: React.CSSProperties = size !== undefined
    ? { height: height * Math.max(1, Math.floor(size / height)), width: 'auto', flexShrink: 0 }
    : { height: `round(down, 100%, ${height}px)`, flexShrink: 0 };
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="DEViLBOX"
      data-devilbox-logo={variant}
      data-tone={t}
      data-pixel=""
      shapeRendering="crispEdges"
      className={`dvb-logo${className ? ` ${className}` : ''}`}
      style={style}
    >
      <g className="dvb-cube">
        {(['T', 'F', 'S'] as const).map((key, face) => (
          <path key={key} d={pixelPath(PIXEL_MARK.slice(PIXEL_HORN_ROWS), key, markX, PIXEL_HORN_ROWS)} fill={CUBE[t][face]} />
        ))}
        <g className="dvb-horns">
          {(['F', 'S'] as const).map((key) => (
            <path key={key} d={pixelPath(PIXEL_MARK.slice(0, PIXEL_HORN_ROWS), key, markX, 0)} fill={CUBE[t][key === 'F' ? 1 : 2]} />
          ))}
        </g>
        <path className="dvb-lid dvb-lid-a" d={pixelPath(PIXEL_LIDS, 'L', markX, PIXEL_LIDS_Y)} fill={CUBE[t][1]} />
        <path className="dvb-lid dvb-lid-b" d={pixelPath(PIXEL_LIDS, 'R', markX, PIXEL_LIDS_Y)} fill={CUBE[t][2]} />
      </g>
      {word && (
        <>
          <path d={pixelPath(PIXEL_WORD, 'X', word.x, word.y)} fill={INK[t]} />
          <path d={pixelPath(PIXEL_WORD, 'R', word.x, word.y)} fill={DOT} />
        </>
      )}
    </svg>
  );
};

/** Whether a theme colour is a light background (hex only; anything else counts as dark). */
function isLightBackground(color: string | undefined): boolean {
  const hex = color?.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!hex) return false;
  const [r, g, b] = (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g) ?? []).map((c) => parseInt(c, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

export const DevilboxLogo: React.FC<DevilboxLogoProps> = ({ variant = 'mark', size, tone, surface = 'bg', drawing, pixel, className }) => {
  const themeLight = useThemeStore((s) => isLightBackground(s.getCurrentTheme().colors[surface as keyof ThemeColors] as string | undefined));
  const retro = useThemeStore((s) => isRetroLook(s.getCurrentTheme()));
  const t: DevilboxLogoTone = tone ?? (themeLight ? 'light' : 'dark');
  if (pixel ?? retro) return <PixelLogo variant={variant} size={size} className={className} t={t} />;
  const d = DRAWINGS[drawing ?? (size !== undefined && size <= 16 ? 16 : size !== undefined && size <= 32 ? 32 : 512)];
  const scale = 100 / (d.y1 - d.y0);
  const cubeW = (d.x1 - d.x0) * scale;

  let width = cubeW;
  let height = 100;
  let cubeX = 0;
  let word: { x: number; y: number; scale: number } | undefined;
  if (variant === 'horizontal') {
    const s = LOCKUP.horizontal.wordScale;
    word = { x: cubeW + LOCKUP.horizontal.gap, y: (100 - WORD_H * s) / 2, scale: s };
    width = word.x + WORD_W * s;
  } else if (variant === 'stacked') {
    const s = LOCKUP.stacked.wordScale;
    width = WORD_W * s;
    cubeX = (width - cubeW) / 2;
    word = { x: 0, y: 100 + LOCKUP.stacked.gap, scale: s };
    height = word.y + WORD_H * s;
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width.toFixed(1)} ${height.toFixed(1)}`}
      role="img"
      aria-label="DEViLBOX"
      data-devilbox-logo={variant}
      data-tone={t}
      className={`dvb-logo${className ? ` ${className}` : ''}`}
      style={size !== undefined ? { height: size, width: 'auto', flexShrink: 0 } : undefined}
    >
      {/* The CSS transform sits on an outer group: on the inner one it would replace the transform attribute. */}
      <g className="dvb-cube">
        <g transform={`translate(${(cubeX - d.x0 * scale).toFixed(2)} ${(-d.y0 * scale).toFixed(2)}) scale(${scale.toFixed(4)})`}>
          {d.paths.slice(0, FACE_PATHS).map(([face, path]) => (
            <path key={path} d={path} fill={CUBE[t][face]} fillRule="evenodd" />
          ))}
          <g className="dvb-horns">
            {d.paths.slice(FACE_PATHS).map(([face, path]) => (
              <path key={path} d={path} fill={CUBE[t][face]} />
            ))}
          </g>
          {d.paths.slice(1, FACE_PATHS).map(([face, path], i) => (
            <path key={path} className={`dvb-lid ${i === 0 ? 'dvb-lid-a' : 'dvb-lid-b'}`} d={`M${path.split('ZM')[1]}`} fill={CUBE[t][face]}
              /* Stroke in the face colour covers the anti-aliased hole edge, else the background shows as a dark rim on a shut eye. */
              stroke={CUBE[t][face]} strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      </g>
      {word && (
        <g transform={`translate(${word.x.toFixed(1)} ${word.y.toFixed(1)}) scale(${word.scale})`}>
          <Wordmark ink={INK[t]} />
        </g>
      )}
    </svg>
  );
};
