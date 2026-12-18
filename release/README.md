# VGC Draft Planner

A browser-based draft board with roster planning, watchlists, coach setup, draft history and a draft-flow editor. The built-in CTCL Regulation M-D league has 16 coaches, a 115-point budget and 10 picks per coach. Create or import another league in Settings → Leagues. Every league gets a separate browser save. Import and export use the same league JSON with all per-form prices, but no picks or notes. Browser saves are scoped to the site path and this edition. Earlier practice-edition saves are left untouched and are not loaded as CTCL drafts. Use Settings to export a backup before changing browser, origin or project path.

## Run locally

Use Node 26.13.0 for parity with Pages CI. From the source root:

```sh
npm ci
npm run build:pages
npm start
```

Open the address Vite prints. The default build is deterministic and needs no network after installation. The board works without a server API, SQLite, spreadsheets or upstream snapshots. Exact-form Pokémon and item sprites are hosted with the site. See [artwork credits](release/SPRITE-CREDITS.txt) and the pinned [sprite manifest](release/sprite-manifest.json). Sprite files are separate from the MIT-licensed code. File import, saved plans and draft-flow editing stay in the browser. The same app entry, theme, Board scores, role summaries, Wiki, and Scouting views ship on Pages. The site uses a reviewed snapshot of the model and in-app evidence; it does not publish personal plans, workbook contents, or raw upstream captures. The data, font, and artwork credits are in Settings → Data & sources.

## Match Notebook beta

Open **Settings → Beta → Enable beta mode**, then open **Live Notes [Beta]** in the workspace tabs. The setting is off by default and is remembered in this browser. The Match Prep workspace is the source for scheduled fixtures. Notebook records are stored separately in the browser by league and fixture. Turning the beta off hides the workspace and keeps its entries. Site data clearing removes these local records.

Paste your six sets to review their cards, then lock the team. For a linked opponent, pick their confirmed six from the roster slots. Use prep to compare bring-four plans. In **Opening**, confirm the actual lead positions and record visible ability, item and field events in the order Champions shows them. Start Turn 1 when ready. During a turn, select a battlefield slot, choose a known move or search for it, then record the target and result. The log supports corrections and reordering within the same turn. Reopen prep between games as league rules allow.

To reconstruct a finished Showdown doubles match, select its fixture and open **Import Showdown replays**. Enter your Showdown username and select the downloaded game HTML files together. The optional best-of-three overview establishes game order. Preview the opponent, leads and results, then save. The files are processed in the browser, and the import preserves existing game notes by requiring a fixture with no games. Saved games appear under the fixture’s review timeline.

## Daily evidence and deployment

Pages checks evidence at **18:37 UTC** daily, subject to scheduling delays. Current M-D tournament aggregates and M9 Doubles placements are kept separate from historical M-C and M8. The five-Pokémon in-game set sample is separate from the scores. See the [ranking audit and methodology](RANKINGS.md).

1. Review the scope, source terms, privacy, and credits. Use GitHub Actions for Pages and restrict the deployment environment to the default branch.
2. Set the repository variable `PUBLIC_COMPETITIVE_APPROVAL=limitless-md-cbd-set-sample-v1` for the existing tournament and set feeds and `PUBLIC_RANKED_APPROVAL=cbd-doubles-rank-and-limitless-mc-v1` to opt into the ranked and M-C archive sources. These flags are not secrets.
3. Run **Refresh and deploy public planner** on the default branch to deploy immediately. Check the build, deploy job, and live source statuses. Failed builds or tests leave the prior deployment in place.

## Verification

```sh
npm run lint
npm run check
npm test
npm run build:pages
npx --no-install playwright install chromium
npm run test:pages
```

For an approved live check on a POSIX shell, run `PUBLIC_DATA_APPROVAL=limitless-md-cbd-set-sample-v1 PUBLIC_RANKED_APPROVAL=cbd-doubles-rank-and-limitless-mc-v1 npm run build:pages -- --mode refresh` and `EXPECT_CURRENT_DATA=true EXPECT_RANKED_DATA=true node release/browser.test.mjs`. In PowerShell, set each variable with `$env:NAME='value'` before running its command. The workflow uses the same entry points on Ubuntu and uploads only `dist-pages/`.

## Coach pick estimates

[See the forecast model, assumptions, and validation limits](release/PICK-ODDS.md).
