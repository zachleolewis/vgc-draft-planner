import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { readSpritePack } from './sprites.mjs';

const dist = fileURLToPath(new URL('../dist-pages/', import.meta.url));
const base = '/repository-name/';
const files = (await fs.readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => !entry.isDirectory())
  .map((entry) => path.relative(dist, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
const allowed = /^(?:index\.html|assets\/(?:LICENSE\.md|NOTICES\.txt|[\w-]+\.(?:js|css)|sprites\/(?:pokemon|items)\/[a-z0-9-]+\.png))$/;
assert.ok(
  files.every((name) => allowed.test(name)),
  'Unexpected file in Pages artifact'
);
assert.ok(files.includes('assets/LICENSE.md') && files.includes('assets/NOTICES.txt'));
const pack = readSpritePack();
assert.equal(files.filter((name) => name.endsWith('.png')).length, pack.unique.size);
for (const [file, { bytes }] of pack.unique) {
  assert.ok((await fs.readFile(path.join(dist, 'assets/sprites', file))).equals(bytes), 'Wrong sprite: ' + file);
}
for (const name of files.filter((file) => !file.endsWith('.png'))) {
  const content = await fs.readFile(path.join(dist, name), 'utf8');
  assert.doesNotMatch(
    content,
    /data:(?:image|font)\/[^;]{1,40};base64|official_confirmed_md|data\/raw\/|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i
  );
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.md': 'text/plain', '.txt': 'text/plain', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const name = (req.url || '').slice(base.length) || 'index.html';
  if (!req.url?.startsWith(base) || !files.includes(name)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(name)] });
  res.end(await fs.readFile(path.join(dist, name)));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  try {
    browser = await chromium.launch();
  } catch (error) {
    if (process.env.CI) throw error;
    browser = await chromium.launch({ channel: 'chrome' });
  }
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const failures = [];
    page.on('pageerror', (err) => failures.push(err.message));
    page.on('response', (res) => {
      if (!res.ok()) failures.push(String(res.status()) + ' ' + res.url());
    });
    await page.route('**/*', (route) => {
      if (
        !route
          .request()
          .url()
          .startsWith(origin + base)
      ) {
        failures.push('Outside project path');
        return route.abort();
      }
      return route.continue();
    });
    await page.addInitScript(() => {
      localStorage.setItem('ctcl-md-draft-planner-v1', 'legacy sentinel');
      localStorage.setItem('vgc-pages:/repository-name/:ctcl-md-draft-planner-v1', 'old practice sentinel');
    });
    await page.goto(origin + base);
    const boardRow = page.locator('#board [data-select="Garchomp"]').first();
    await boardRow.waitFor();
    const boardSprite = boardRow.locator('img').first();
    assert.match(await boardSprite.getAttribute('src'), /assets\/sprites\/pokemon\/garchomp\.png$/);
    assert.ok(await boardSprite.evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0; }));
    assert.equal(await page.title(), 'VGC Draft Planner');
    assert.equal(await page.evaluate(() => window.offlineBundle.data.length), 374);
    if (process.env.EXPECT_CURRENT_DATA === 'true') {
      const dates = [Date.now(), Date.now() - 86_400_000].map((t) => new Date(t).toISOString().slice(0, 10));
      assert.ok(dates.includes(await page.evaluate(() => window.offlineBundle.generated)), 'Expected a current source date');
      assert.equal(await page.getByRole('link', { name: 'Pokémon Champions Battle Data' }).count(), 1);
    }
    if (width === 1280) {
      const watch = page.locator('#board button[data-watch="Garchomp"]');
      await watch.click();
      await page.reload();
      await watch.waitFor();
      assert.equal(await watch.getAttribute('aria-pressed'), 'true');
    }
    await boardRow.click();
    if (process.env.EXPECT_CURRENT_DATA === 'true') {
      const observed = await page.evaluate(() => window.offlineBundle.data.find(row => row.id === 'Garchomp').mv[0]);
      assert.equal(typeof observed.pct, 'number');
      assert.ok((await page.locator('#inspector .note').allTextContents()).some(note => note.includes(observed.name)));
    }
    if (width === 1280) {
      await page.getByRole('button', { name: 'Add to planning roster' }).click();
      await page.reload();
      await page.locator('#board [data-select="Pelipper"]').first().waitFor();
      assert.equal(await boardRow.count(), 0);
      const savedPlan = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith('vgc-pages:') && k.endsWith(':ctcl-md:ctcl-md-draft-planner-v1'));
        return JSON.parse(localStorage.getItem(key)).planRoster;
      });
      assert.deepEqual(savedPlan, ['Garchomp']);
    }
    assert.equal(await page.evaluate(() => localStorage.getItem('ctcl-md-draft-planner-v1')), 'legacy sentinel');

    if (width === 1280) {
      await page.evaluate(() => window.selectMon('Charizard-Mega-X'));
      const itemSprite = page.locator('#inspector img.item-sprite[src$="/charizardite-x.png"]').first();
      await itemSprite.waitFor();
      assert.ok(await itemSprite.evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0; }));
      assert.match(await page.locator('#inspector img[src$="/charizard-megax.png"]').first().getAttribute('src'), /sprites\/pokemon\//);
      const settings = page.locator('#settingsBtn');
      await settings.click();
      await page.getByRole('tab', { name: 'Leagues' }).click();
      const panel = page.getByRole('tabpanel', { name: 'Leagues' });
      assert.match(await panel.innerText(), /8 coaches.*115 points.*10 picks/);
      const downloading = page.waitForEvent('download');
      await panel.getByRole('button', { name: 'Export league rules' }).click();
      const exported = JSON.parse(await fs.readFile(await (await downloading).path(), 'utf8'));
      assert.equal(exported.name, 'CTCL Regulation M-D');
      assert.equal(exported.entries.length, 374);
      assert.ok(!('planRoster' in exported) && !('notes' in exported));
      await panel.getByRole('button', { name: 'Create league' }).click();
      await panel.getByLabel('League name').fill('Weekend 90');
      await panel.getByLabel('Point cap').fill('90');
      await panel.getByLabel('Picks per coach').fill('2');
      await panel.getByLabel('Coaches', { exact: true }).fill('6');
      await panel.getByLabel('Price sheet (optional)').fill('Pokemon,Points,Status\nNonexistent,7,priced');
      await panel.getByRole('button', { name: 'Review league' }).click();
      assert.match(await panel.getByRole('alert').innerText(), /unknown form/);
      await panel.getByLabel('Price sheet (optional)').fill('Pokemon,Points,Status\nGarchomp,7,priced\nPelipper,9,priced\nGengar,,banned');
      await panel.getByRole('button', { name: 'Review league' }).click();
      await panel.getByRole('button', { name: 'Save and switch' }).click();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      assert.equal(await page.evaluate(() => window.POINT_CAP), 90);
      assert.equal(await page.evaluate(() => window.DATA_BY_ID.get('Garchomp').c), 7);
      assert.equal(await page.evaluate(() => window.DATA_BY_ID.get('Gengar').l), 0);
      assert.deepEqual(await page.evaluate(() => window.state.planRoster), []);
      await page.reload();
      await settings.click();
      await page.getByRole('tab', { name: 'Leagues' }).click();
      await panel.getByLabel('Active league').selectOption('');
      assert.equal(await page.evaluate(() => window.POINT_CAP), 115);
      assert.deepEqual(await page.evaluate(() => window.state.planRoster), ['Garchomp']);
      await panel.getByLabel('Import league JSON').setInputFiles({
        name: 'ctcl.league.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
      });
      await panel.getByRole('heading', { name: 'Review CTCL Regulation M-D' }).waitFor();
    } else {
      await page.locator('#settingsBtn').click();
      await page.getByRole('tab', { name: 'Leagues' }).click();
      const panel = page.getByRole('tabpanel', { name: 'Leagues' });
      await panel.getByRole('button', { name: 'Create league' }).click();
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'League form fits narrow containers');
    }

    assert.equal(await page.evaluate(() => localStorage.getItem('vgc-pages:/repository-name/:ctcl-md-draft-planner-v1')), 'old practice sentinel');
    assert.deepEqual(failures, []);
    await page.close();
  }
  console.log('Pages passed under ' + base + ' at desktop and mobile widths; persisted watch verified.');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
