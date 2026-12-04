# VGC Draft Planner

A browser-based draft board with roster planning, watchlists, coach setup, draft history and a draft-flow editor. The public practice league contains 12 Pokémon with illustrative prices, two coaches, a 20-point budget and four picks per coach. Costs and eligibility apply only to this practice catalog. Browser saves are scoped to this site's path. Use Settings to export a backup before changing browser, origin or project path.

## Run locally

Use Node 26.13.0 for parity with Pages CI. From the source root:

```sh
npm ci
npm run build:pages
npm start
```

Open the address Vite prints. The default build is deterministic and needs no network after installation. The board works without a server API, SQLite, spreadsheets, graphics or upstream snapshots. File import, saved plans and draft-flow editing stay in the browser. Private league scoring references, third-party wiki entries, artwork and tournament evidence are excluded. Some scouting views will show missing evidence.

## Daily evidence and deployment

The optional daily update gathers **one leading move and usage share for each of Garchomp, Pelipper and Gengar** from Pokémon Champions Battle Data's dated Doubles endpoint. The board displays these in each form's inspector with the observation date and linked source attribution. These observations describe ranked play. They do not establish tournament performance, the battle regulation, league rules or prices. [API guide](https://championsbattledata.com/api_guide) · [API usage rules](https://championsbattledata.com/api-rules/)

1. Review the source scope, upstream terms, privacy and ownership of the clean snapshot. Include an approved license for project-owned code before distributing it as open source. Bundled software notices are generated into `assets/LICENSE.md` by Vite.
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

## License

Original project code is licensed under [MIT](LICENSE). Third-party software notices remain in their original files and in the built site. The code license does not grant rights to third-party data, trademarks, or artwork.
