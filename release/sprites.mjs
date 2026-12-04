import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./', import.meta.url));

export function readSpritePack() {
  const entries = JSON.parse(fs.readFileSync(path.join(root, 'sprite-manifest.json'), 'utf8'));
  const unique = new Map();
  const pokemon = Object.create(null);
  const items = Object.create(null);
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 2000) throw new Error('Invalid sprite manifest');
  for (const { name, file, sha256 } of entries) {
    if (typeof name !== 'string' || !name || !/^(pokemon|items)\/[a-z0-9][a-z0-9-]{0,100}\.png$/.test(file) ||
        !/^[a-f0-9]{64}$/.test(sha256))
      throw new Error('Invalid sprite manifest entry');
    const target = file.startsWith('pokemon/') ? pokemon : items;
    if (Object.hasOwn(target,name)) throw new Error('Duplicate sprite name: ' + name);
    target[name] = './assets/sprites/' + file;
    if (unique.has(file)) {
      if (unique.get(file).sha256 !== sha256) throw new Error('Conflicting sprite entry: ' + file);
      continue;
    }
    const src = path.resolve(root, 'sprites', file);
    if (fs.realpathSync(src) !== src || !fs.lstatSync(src).isFile()) throw new Error('Invalid local sprite: ' + file);
    const bytes = fs.readFileSync(src);
    if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        createHash('sha256').update(bytes).digest('hex') !== sha256)
      throw new Error('Sprite failed its integrity check: ' + file);
    unique.set(file, { sha256, bytes });
  }
  return { pokemon, items, unique };
}
