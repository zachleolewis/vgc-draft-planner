# AGENTS.md — VGC Draft Planner (Canonical Public Repository)

## Canonical Repository & Deployment

- **Canonical local checkout:** `C:\dev\vgc-draft-planner-public`
- **GitHub repository:** `https://github.com/zachleolewis/vgc-draft-planner`
- **Deployment branch:** `main`
- **Live site:** `https://zachleolewis.github.io/vgc-draft-planner/`

> **Warning:** Do **not** work in `C:\dev\vgc-drafter` for live-site changes, and do **not** attach `C:\dev\vgc-drafter` to the live `origin` remote or copy its entire working tree into this repo. That checkout is an older/different workspace.

## Preserving Existing Identity & Features

- Keep the retro terminal aesthetic, **CRT display effect**, and bundled **`Px437 IBM VGA` pixel font**. (`release/browser.test.mjs` asserts the exact embedded font SHA-256 hash.)
- Preserve all newer features: **Match Prep**, **Live Notes [Beta]**, **Type Chart Test [Beta]**, **League switching**, **Format / evidence period selection**, **Coach roster editing**, and all **preset + dynamic Pokémon sprite themes**.
- Never force-push to `main`.

## Local Verification Commands

```powershell
npm run lint
npm run typecheck
npm run check
npm test
npm run build:pages
```

Full Playwright Pages artifact & browser verification:

```powershell
node release/browser.test.mjs
```

## GitHub Pages Deployment Procedure

`.github/workflows/pages.yml` runs on **daily schedule** (`37 18 * * *` UTC) and **manual `workflow_dispatch`** — pushing to `main` alone does **not** automatically trigger a Pages deploy.

After verifying checks locally and pushing to `origin/main`:

```powershell
git push origin main
gh workflow run pages.yml --ref main
gh run list --workflow=pages.yml --limit 3
gh run watch <run-id>
```

Confirm the run completes with `conclusion: success` and verify the updated asset/content is live at `https://zachleolewis.github.io/vgc-draft-planner/`.
