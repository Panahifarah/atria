/**
 * The tone of panels and widgets on an image or a color: every violet-tinted color of tokens.css
 * with another hue, and the same lightness, so that text stays as readable as it is in violet.
 */
export const TONES = ['violet', 'blue', 'green', 'warm', 'gray', 'custom'] as const;
export type Tone = (typeof TONES)[number];

/** Hues in OKLCH degrees. Violet is what tokens.css has, and gray has no hue. */
export const TONE_HUES = { violet: 290, blue: 242, green: 160, warm: 55 } as const;

/** What the page is painted with: a hue, 'gray', or null for the violet of tokens.css. */
export type Tint = number | 'gray' | null;

export const tintOf = (tone: Tone, hue: number): Tint =>
  tone === 'violet' ? null : tone === 'gray' ? tone : tone === 'custom' ? hue : TONE_HUES[tone];

const linear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const encoded = (value: number) => {
  const part = Math.min(1, Math.max(0, value));
  return part <= 0.0031308 ? 12.92 * part : 1.055 * part ** (1 / 2.4) - 0.055;
};

/**
 * How colorful a hue is next to the violet of tokens.css. Near blue it is almost the same; green,
 * yellow and orange look stronger at the same chroma, so they get about half.
 */
const strength = (hue: number) => 0.68 + 0.18 * Math.cos(((hue - 265) * Math.PI) / 180);

/** `color` with the hue of `tint`. https://bottosson.github.io/posts/oklab/ */
export function tinted(color: string, tint: Tint): string {
  if (tint === null) return color;
  const [r, g, b] = [1, 3, 5].map((at) => linear(parseInt(color.slice(at, at + 2), 16) / 255)) as [
    number,
    number,
    number,
  ];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const light = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const chroma = Math.hypot(
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  );
  return tint === 'gray' ? fromOklch(light, 0, 0) : fromOklch(light, chroma * strength(tint), tint);
}

function fromOklch(light: number, chroma: number, hue: number): string {
  const x = chroma * Math.cos((hue * Math.PI) / 180);
  const y = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (light + 0.3963377774 * x + 0.2158037573 * y) ** 3;
  const m = (light - 0.1055613458 * x - 0.0638541728 * y) ** 3;
  const s = (light - 0.0894841775 * x - 1.291485548 * y) ** 3;
  return `#${[
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
    .map((value) =>
      Math.round(encoded(value) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** How a tone is shown where the user chooses it. */
export const toneSample = (tint: Tint) =>
  fromOklch(0.55, tint === 'gray' ? 0 : 0.09, typeof tint === 'number' ? tint : TONE_HUES.violet);
