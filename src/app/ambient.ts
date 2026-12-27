import { imgUrl } from "../components/ui";

/**
 * The page is lit by the artwork: we find the strongest colour in a title's
 * image and use a dark version of it as the background glow. Working in OKLab
 * keeps every glow equally dark, so text contrast doesn't depend on the film.
 */

export const NEUTRAL = "oklch(0.2 0.008 260)";
const HUE_BINS = 18;
const cache = new Map<string, Promise<string>>();

function toLinear(value: number): number {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function toOklab(r8: number, g8: number, b8: number): [number, number, number] {
  const r = toLinear(r8);
  const g = toLinear(g8);
  const b = toLinear(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function readPixels(img: HTMLImageElement, width: number, height: number): Uint8ClampedArray | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  try {
    context.drawImage(img, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  } catch {
    return null; // Cross-origin image without CORS headers.
  }
}

function glowFrom(pixels: Uint8ClampedArray): string {
  const bins = Array.from({ length: HUE_BINS }, () => ({ weight: 0, a: 0, b: 0 }));
  for (let i = 0; i < pixels.length; i += 4) {
    const [lightness, a, b] = toOklab(pixels[i], pixels[i + 1], pixels[i + 2]);
    const chroma = Math.hypot(a, b);
    // Near-black and blown-out pixels carry unreliable hues.
    if (lightness < 0.18 || lightness > 0.95) continue;
    const turn = (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1;
    const bin = bins[Math.min(HUE_BINS - 1, Math.floor(turn * HUE_BINS))];
    bin.weight += chroma;
    bin.a += a * chroma;
    bin.b += b * chroma;
  }
  const top = bins.reduce((best, bin) => (bin.weight > best.weight ? bin : best));
  if (top.weight <= 0) return NEUTRAL;
  const a = top.a / top.weight;
  const b = top.b / top.weight;
  const chroma = Math.min(0.075, Math.hypot(a, b) * 0.75);
  if (chroma < 0.012) return NEUTRAL;
  let hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  // Darkened yellow reads as olive, so gold light leans to amber instead.
  if (hue > 62 && hue < 112) hue = 62;
  return `oklch(0.25 ${chroma.toFixed(3)} ${hue.toFixed(1)})`;
}

export function glowFor(path: string | null | undefined): Promise<string> {
  if (!path) return Promise.resolve(NEUTRAL);
  const cached = cache.get(path);
  if (cached) return cached;
  const glow = new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const pixels = readPixels(img, 32, 32);
      resolve(pixels ? glowFrom(pixels) : NEUTRAL);
    };
    img.onerror = () => resolve(NEUTRAL);
    // Its own cache key: the CDN omits CORS headers on plain <img> requests, and
    // a cached copy of one of those would make the pixels unreadable here.
    img.src = `${imgUrl(path, "w300")}?glow`;
  });
  cache.set(path, glow);
  return glow;
}

const layers = document.querySelector<HTMLElement>("#ambient")!;
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
let pageArt: string | null = null;
let focusArt: string | null = null;
let shown = "";
let turn = 0;

/** The browser's own bars take the colour too, but don't all read oklch(). */
export function toRgb(light: string): string {
  const [lightness = 0, chroma = 0, hue = 0] = (light.match(/[\d.]+/g) ?? []).map(Number);
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((value) => {
    const v = Math.min(1, Math.max(0, value));
    return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  });
  return `rgb(${channels.join(", ")})`;
}

/**
 * Fade the room to a new colour. Each colour is a layer that fades in over the
 * last one, which the GPU does alone; animating a colour that the whole page
 * inherits would restyle every element on every frame.
 */
export function shine(light: string): void {
  if (light === shown) return;
  shown = light;
  const layer = document.createElement("i");
  layer.style.setProperty("--light", light);
  layer.addEventListener("animationend", () => {
    while (layers.firstElementChild && layers.firstElementChild !== layer) {
      layers.firstElementChild.remove();
    }
  });
  layers.append(layer);
  themeColor?.setAttribute("content", toRgb(light));
}

function relight(): void {
  const now = ++turn;
  void glowFor(focusArt ?? pageArt).then((light) => {
    if (now === turn) shine(light);
  });
}

/** Light the whole page from one title's artwork (or go neutral). */
export function lightPage(path: string | null | undefined): void {
  pageArt = path ?? null;
  relight();
}

/** Borrow the light for the title under the mouse; null gives it back to the page. */
export function lightFocus(path: string | null | undefined): void {
  focusArt = path ?? null;
  relight();
}

/** Some title logos are drawn in black for light pages; flip those to white. */
export function keepLogoReadable(img: HTMLImageElement): void {
  const pixels = readPixels(img, 48, 24);
  if (!pixels) return;
  let ink = 0;
  let light = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3] / 255;
    ink += alpha;
    light += toOklab(pixels[i], pixels[i + 1], pixels[i + 2])[0] * alpha;
  }
  if (ink > 0 && light / ink < 0.4) img.classList.add("is-flipped");
}
