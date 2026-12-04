import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { buildCatalog } from './catalog.mjs';
import { readSpritePack } from './sprites.mjs';
import { refresh } from './refresh.mjs';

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
      resolveId(source) {
        if (source === 'virtual:public-catalog') return '\0public-catalog';
      },
      generateBundle() {
        const notices = [
          ['Pokémon and item artwork', 'SPRITE-CREDITS.txt'],
          ['Px437 IBM VGA8 font by VileR (INT10h Oldschool PC Font Pack v2.2) · https://int10h.org/oldschool-pc-fonts/ · CC BY-SA 4.0 · unmodified WOFF', '../theme/LICENSE.px437.txt'],
          ['Planner data sources', 'DATA-CREDITS.txt'],
          ['Retro design system', '../theme/LICENSE.retro-design-system.txt'],
          ['Showdown-derived type references', '../src/lib/champions-coverage-data.LICENSE'],
        ].map(([label, file]) => label + '\n\n' + fs.readFileSync(path.resolve(root, file), 'utf8'));
        this.emitFile({ type: 'asset', fileName: 'assets/NOTICES.txt', source: notices.join('\n\n') });
      },
      async load(id) {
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
