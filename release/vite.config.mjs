import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { buildCatalog } from './catalog.mjs';
import { readSpritePack } from './sprites.mjs';
import { refresh } from './refresh.mjs';
import { emptySnapshots } from './empty-snapshots.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
let pack;
function spritePack() { return pack ??= readSpritePack(); }

export default defineConfig(({ mode }) => ({
  root,
  base: './',
  publicDir: false,
  envDir: false,
  plugins: [
    {
      name: 'public-planner-inputs',
      buildStart() {
        for (const [file, { bytes }] of spritePack().unique) {
          this.emitFile({ type: 'asset', fileName: 'assets/sprites/' + file, source: bytes });
        }
      },
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === 'virtual:public-catalog') return '\0public-catalog';
        const name = source.replace(/^\.\//, '');
        if (
          importer &&
          path.resolve(path.dirname(importer)) === path.resolve(root, '../src/lib') &&
          Object.hasOwn(emptySnapshots, name)
        )
          return '\0public-snapshot:' + name;
      },
      generateBundle() {
        const notices = [
          ['Pokémon and item artwork', 'SPRITE-CREDITS.txt'],
          ['Retro design system', '../theme/LICENSE.retro-design-system.txt'],
          ['Showdown-derived type references', '../src/lib/champions-coverage-data.LICENSE'],
        ].map(([label, file]) => label + '\n\n' + fs.readFileSync(path.resolve(root, file), 'utf8'));
        this.emitFile({ type: 'asset', fileName: 'assets/NOTICES.txt', source: notices.join('\n\n') });
      },
      async load(id) {
        if (id.startsWith('\0public-snapshot:'))
          return JSON.stringify(emptySnapshots[id.slice('\0public-snapshot:'.length)]);
        if (id !== '\0public-catalog') return;
        const facts = mode === 'refresh' ? await refresh({ consent: process.env.PUBLIC_DATA_APPROVAL }) : [];
        const { pokemon, items } = spritePack();
        const catalog = buildCatalog(facts);
        if (catalog.data.some(({ id }) => !Object.hasOwn(pokemon, id))) throw new Error('Incomplete catalog sprite map');
        return 'export default ' + JSON.stringify({ ...catalog, sprites: pokemon, itemSprites: items });
      },
    },
    svelte({ configFile: path.resolve(root, '../svelte.config.js') }),
  ],
  build: {
    outDir: '../dist-pages',
    emptyOutDir: true,
    license: { fileName: 'assets/LICENSE.md' },
    sourcemap: false,
    target: 'es2022',
  },
}));
