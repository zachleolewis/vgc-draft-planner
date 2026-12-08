type RGB = [number, number, number];

const typeColors: Record<string, string> = {
  normal: '#ada6a0', fire: '#ef693b', water: '#429efa', electric: '#efbf24', grass: '#65b351',
  ice: '#79d5e4', fighting: '#c86248', poison: '#be6acf', ground: '#c99058', flying: '#849fea',
  psychic: '#ee6a9a', bug: '#a5b739', rock: '#c6a860', ghost: '#8c74c9', dragon: '#7969e9',
  dark: '#796985', steel: '#8a9ca8', fairy: '#e790bb',
};
export const typeAccent = (type?: string) => typeColors[type?.toLowerCase() ?? ''] ?? '#939daa';
const toHex = (rgb: RGB) => '#' + rgb.map(n => n.toString(16).padStart(2, '0')).join('');
const distance = (a: RGB, b: RGB) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);

/** Rank rounded RGB buckets by coverage, with a mild chroma preference over outline pixels. */
export function paletteFromPixels(rgba: ArrayLike<number>): { color: string; secondary: string } | null {
  const bins = new Map<number, { total: RGB; count: number }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i+1], b = rgba[i+2];
    if (rgba[i+3] < 180 || Math.max(r,g,b) < 42) continue;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bucket = bins.get(key) ?? { total: [0,0,0], count: 0 };
    bucket.total[0] += r; bucket.total[1] += g; bucket.total[2] += b;
    bucket.count++;
    bins.set(key, bucket);
  }
  const ranked = [...bins.values()].map(({ total, count }) => {
    const rgb = total.map(n => Math.round(n/count)) as RGB;
    const chroma = Math.max(...rgb) - Math.min(...rgb);
    return { rgb, count, rank: count * (0.65 + chroma / 145) };
  }).sort((a,b) => b.rank - a.rank);
  const primary = ranked[0];
  if (!primary) return null;
  const other = ranked.find(({ rgb, count }) => count >= primary.count * .10 && distance(rgb,primary.rgb) >= 75);
  return { color: toHex(primary.rgb), secondary: toHex(other?.rgb ?? primary.rgb) };
}

export async function readSpritePalette(src: string): Promise<ReturnType<typeof paletteFromPixels>> {
  if (!src) return null;
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = 64 / Math.max(image.naturalWidth, image.naturalHeight);
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return paletteFromPixels(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  } catch { return null; }
}
