import type { RuntimeItemInfo } from '../../shared/types.ts';

const normalize = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const known = <T>(source: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(source, key) ? source[key] : undefined;

// The store replaces both maps when it loads a new item catalog or bundle.
// Share case-insensitive fallback indexes across all chips for that snapshot.
const runtimeIndex = new WeakMap<object, Map<string, RuntimeItemInfo>>();
const bundleIndex = new WeakMap<object, Map<string, string>>();

export function resolveItemArtwork(
  item: string,
  items: Readonly<Record<string, RuntimeItemInfo>>,
  sprites: Readonly<Record<string, string>>,
  offline: boolean,
  assetBaseUrl = '',
): { name: string; src: string } {
  const key = normalize(item);
  if (!key) return { name: item, src: '' };
  const exact = known(sprites, item);
  if (exact) return { name: item, src: exact };

  let entry = known(items, key) ?? known(items, item);
  if (!entry) {
    let index = runtimeIndex.get(items);
    if (!index) {
      index = new Map();
      for (const [id, value] of Object.entries(items)) {
        if (value && typeof value === 'object') {
          index.set(normalize(id), value);
          if (value.name) index.set(normalize(value.name), value);
        }
      }
      runtimeIndex.set(items, index);
    }
    entry = index.get(key);
  }
  const name = entry?.name || item;
  const byName = known(sprites, name);
  if (byName) return { name, src: byName };

  let bundled = bundleIndex.get(sprites);
  if (!bundled) {
    bundled = new Map(Object.entries(sprites).map(([label, src]) => [normalize(label), src]));
    bundleIndex.set(sprites, bundled);
  }
  const bundledSrc = bundled.get(key);
  if (bundledSrc) return { name, src: bundledSrc };

  const path = entry?.spriteUrl || '';
  return { name, src: !offline && path.startsWith('/assets/items/') ? assetBaseUrl + path : '' };
}
