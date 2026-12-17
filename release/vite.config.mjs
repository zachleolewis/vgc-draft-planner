import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { buildCatalog } from './catalog.mjs';
import { readSpritePack } from './sprites.mjs';
import { refreshCompetitive } from './competitive-refresh.mjs';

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
          ['Smogon damage calculator · https://github.com/smogon/damage-calc', 'LICENSE.smogon-calc.txt'],
        ].map(([label, file]) => label + '\n\n' + fs.readFileSync(path.resolve(root, file), 'utf8'));
        this.emitFile({ type: 'asset', fileName: 'assets/NOTICES.txt', source: notices.join('\n\n') });
      },
      async load(id) {
        if (id !== '\0public-catalog') return;
        const feeds = mode === 'refresh' ? await refreshCompetitive({
          consent: process.env.PUBLIC_DATA_APPROVAL, rankedConsent: process.env.PUBLIC_RANKED_APPROVAL, rows: buildCatalog().data,
        }) : null;
        if (feeds) {
          const { warnings, ...publicData } = feeds;
          for (const warning of warnings) this.warn(warning);
          console.info('[feeds] Limitless: ' + feeds.tournament.cohorts.length + ' events, ' +
            feeds.tournament.cohorts.reduce((n,c)=>n+c.teams,0) + ' teams' + (feeds.tournament.held ? ' (held)' : '') +
            '; Champions Battle Data: ' + feeds.inGame.generated + (feeds.inGame.held ? ' (held)' : ''));
          this.emitFile({ type: 'asset', fileName:'assets/feeds-latest.json', source:JSON.stringify(publicData) });
        }
        const { pokemon, items } = spritePack();
        const catalog = buildCatalog(feeds);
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
