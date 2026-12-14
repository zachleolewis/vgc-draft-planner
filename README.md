# VGC Draft Planner

A browser-based draft board with roster planning, watchlists, coach setup, draft history and a draft-flow editor. The built-in CTCL Regulation M-D league has 16 coaches, a 115-point budget and 10 picks per coach. Create or import another league in Settings → Leagues. Use the header league menu to switch without mixing picks, plans, or league prices. Import and export use one league JSON for the rules and per-form prices; it does not include picks or personal draft notes. Optional rules notes are for reference, not enforcement. For a variable roster size, the live tracker uses the maximum per coach. Browser saves are scoped to the site path and this edition. Earlier practice-edition saves are left untouched and are not loaded as CTCL drafts. Use Settings → Plans → Export Backup before changing browser, origin, or project path. This one versioned JSON contains the active league's identity, rules, prices and eligibility per form, draft, transactions, schedule, private notes and named plans. Restore it from Import Backup as a separate league; review the league and price counts before saving. Board views, shortcuts and layout can optionally be restored for the receiving browser. Themes and the shared, refreshed Pokémon catalog are not backed up. Older backups without a price table still open, but require that you first import and select the matching rules-and-prices league JSON. An old state-only backup cannot recover prices for undrafted forms.

**Live draft edits:** Enter coach names in first-round pick order; the selected seat is labeled **You** without moving any names. In History, use **Correct pick** or **Fill pass** to update one numbered turn without rewinding later picks. Open a coach’s roster card and choose **Edit roster** to add or remove a Pokémon without using a turn. For a make-up pick, enter the external pick number if known, even beyond the last round. These edits update current ownership and points, stay separate from the numbered draft history and trade/free-agent limits, and are included in league backups. After the draft, log **trades or free-agent swaps** for any coach. Moves update current rosters and budgets without changing draft picks. Original picks for coaches with recorded roster moves are locked to protect transaction history.

**Match Prep:** Add a week and opponent, then add optional dates, times, and notes. Paste spreadsheet rows with Week, Opponent, and optional Date (YYYY-MM-DD) and Time (local 24-hour) columns, or grouped Drafteon matchup text with your username. Edit dates, coaches, or opponents in the preview before adding the matches. Exact names link automatically; choose a saved coach to resolve an alias and load their roster. The schedule is local to each league and included in full backups, not league JSON or named planning snapshots. Match details show both current rosters when linked; marking a match played preserves the rosters shown then. No suggested lineups or sets are generated.

**Form ownership:** CTCL treats each separately priced entry as its own draft pick, including regional, male/female, Mega, and other forms. A base pick never grants the Mega stone, and a coach cannot roster a Mega and its underlying form together. Existing built-in drafts pick up the new ownership rules without losing picks or plans. For custom leagues, Settings → Leagues → Edit form ownership controls separate or shared draft locks per category. League JSON supports `megaOwnership`, `genderOwnership`, `regionalOwnership` and `otherFormOwnership`, each `split` or `species`. Omitted fields default to separate picks; explicit settings in saved leagues are preserved. Draft settings do not change battle-format rules.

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

The daily Pages workflow refreshes two separate feeds. **Current tournament** uses public Limitless team registrations and registered-team match records. It admits the native M-D tag or explicitly reviewed custom event series, and requires settled standings and at least 80% exact-form coverage. It counts events once, uses held stones and aliases, and retains a rolling 28-day window when the source is available. Usage is measured on fully mapped teams; records do not measure individual Pokémon or in-battle Mega Evolution performance. Historical references stay separate and do not confer a verified value rank.

**In-game set sample** shows only the current leading choices per category for five covered forms, where the provider publishes them. It is a descriptive sample, not a full data mirror, ladder usage rate or win rate. It is not part of tournament scores. [Battle Data API rules](https://championsbattledata.com/api-rules/) · [Limitless API documentation](https://docs.limitlesstcg.com/developer)

The first deployment requires both feeds to validate. Subsequent releases reuse the validated, previously published aggregate of a failed feed and show a last-good notice without advancing its data date. No raw team sheets or player names are saved. To run the network refresh, set the repository variable `PUBLIC_COMPETITIVE_APPROVAL=limitless-md-cbd-set-sample-v1`. Tests cover the deployable bundle and the four audited Mega forms. The Roles tab retains its separately labeled registered-set sample. League packs, browser state, reference assets, and the historical reference snapshot is unchanged by refreshes.

1. Review the source scope, upstream terms, privacy and ownership of the clean snapshot. The original code is MIT-licensed; keep the separate artwork and upstream software notices. Bundled software notices are generated into `assets/LICENSE.md` by Vite.
2. After publication is authorized, use a new repository initialized from the reviewed public source. Under Settings → Pages select **GitHub Actions**. Restrict the `github-pages` deployment environment to the default branch.
3. To enable the reviewed data scope, set the Actions **repository variable** `PUBLIC_COMPETITIVE_APPROVAL` to `limitless-md-cbd-set-sample-v1`. Remove it to suspend refreshes. No secret or write access to repository contents is required. To change source, fields, forms or cadence, re-review the source terms and update the adapter and its consent version together.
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

For an approved live check on a POSIX shell, run `PUBLIC_DATA_APPROVAL=limitless-md-cbd-set-sample-v1 npm run build:pages -- --mode refresh` and `EXPECT_CURRENT_DATA=true node release/browser.test.mjs`. In PowerShell, set each variable with `$env:NAME='value'` before running its command. The workflow uses the same entry points on Ubuntu and uploads only `dist-pages/`.
