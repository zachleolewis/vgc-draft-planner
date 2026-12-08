# VGC Draft Planner

A browser-based draft board with roster planning, watchlists, coach setup, draft history and a draft-flow editor. The built-in CTCL Regulation M-D league has 16 coaches, a 115-point budget and 10 picks per coach. Create or import another league in Settings → Leagues. Use the header league menu to switch without mixing picks, plans, or league prices. Import and export use one league JSON for the rules and per-form prices; it does not include picks or personal draft notes. Optional rules notes are for reference, not enforcement. For a variable roster size, the live tracker uses the maximum per coach. Browser saves are scoped to the site path and this edition. Earlier practice-edition saves are left untouched and are not loaded as CTCL drafts. Use Settings to export a backup before changing browser, origin or project path.

**Themes:** Settings → Appearance has the original themes, six additional palettes, and a Pokémon form picker. The browser samples the selected existing sprite (no theme API); if unavailable, it uses the form's type colors. Palette accents are mixed with fixed contrast targets rather than using image colors directly for text. Theme settings are shared across your leagues on that browser. See [Canvas pixel sampling](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData) and [WCAG contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).

## Run locally

Use Node 26.13.0 for parity with Pages CI. From the source root:

```sh
npm ci
npm run build:pages
npm start
```

Open the address Vite prints. The default build is deterministic and needs no network after installation. The board works without a server API, SQLite, spreadsheets or upstream snapshots. Exact-form Pokémon and item sprites are hosted with the site. See [artwork credits](release/SPRITE-CREDITS.txt) and the pinned [sprite manifest](release/sprite-manifest.json). Sprite files are separate from the MIT-licensed code. File import, saved plans and draft-flow editing stay in the browser. The same app entry, theme, Board scores, role summaries, Wiki, and Scouting views ship on Pages. The site uses a reviewed snapshot of the model and in-app evidence; it does not publish personal plans, workbook contents, or raw upstream captures. The data, font, and artwork credits are in Settings → Data & sources.

## Daily evidence and deployment

The optional daily update gathers **one leading move and usage share for each of Garchomp, Pelipper and Gengar** from Pokémon Champions Battle Data's dated Doubles endpoint. These appear as a separately dated sample under Settings → Data & sources; the refresh does not rewrite Board rankings, role frequencies, or the model's date. These observations describe ranked play. They do not establish tournament performance, the battle regulation, league rules or prices. [API guide](https://championsbattledata.com/api_guide) · [API usage rules](https://championsbattledata.com/api-rules/)

1. Review the source scope, upstream terms, privacy and ownership of the clean snapshot. The original code is MIT-licensed; keep the separate artwork and upstream software notices. Bundled software notices are generated into `assets/LICENSE.md` by Vite.
2. After publication is authorized, use a new repository initialized from the reviewed public source. Under Settings → Pages select **GitHub Actions**. Restrict the `github-pages` deployment environment to the default branch.
3. To enable the reviewed data scope, set the Actions **repository variable** `PUBLIC_DATA_APPROVAL` to `cbd-doubles-top-move-v1`. Remove it to suspend refreshes. No secret or write access to repository contents is required. To change source, fields, forms or cadence, re-review the source terms and update the adapter and its consent version together.
4. Run **Refresh and deploy public planner** manually from the default branch. It also runs daily at **18:37 UTC**, subject to GitHub scheduling delays. The build takes three sequential bounded requests, honors source failures including HTTP 429, and accepts only the latest consistent source date (today or yesterday UTC) and season, and rejects missing forms or invalid values.
5. Verify the deployment URL under its repository path. Confirm the source date, attribution, a Pokémon's leading move, and watchlist persistence after reload. Automated tests do the same subpath and storage checks before upload.
6. A refresh, build or browser failure prevents the deploy job. The previously deployed site remains available with its previous data date. Inspect the failed step and retry after the provider or runner recovers. If the adapter or permissions change, fix and review the default branch before retrying. Revert a bad code change via ordinary Git review, then dispatch again. GitHub may disable schedules in inactive public repositories. [GitHub schedule documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Verification

```sh
npm run lint
npm run check
npm test
npm run build:pages
npx --no-install playwright install chromium
npm run test:pages
```

For an approved live check on a POSIX shell, run `PUBLIC_DATA_APPROVAL=cbd-doubles-top-move-v1 npm run build:pages -- --mode refresh` and `EXPECT_CURRENT_DATA=true node release/browser.test.mjs`. In PowerShell, set each variable with `$env:NAME='value'` before running its command. The workflow uses the same entry points on Ubuntu and uploads only `dist-pages/`.
