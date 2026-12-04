import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = fileURLToPath(new URL('../dist-pages/', import.meta.url));
const base = '/repository-name/';
const files = (await fs.readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => !entry.isDirectory())
  .map((entry) => path.relative(dist, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
const allowed = /^(?:index\.html|assets\/(?:LICENSE\.md|NOTICES\.txt|[\w-]+\.(?:js|css)))$/;
assert.ok(
  files.every((name) => allowed.test(name)),
  'Unexpected file in Pages artifact'
);
assert.ok(files.includes('assets/LICENSE.md') && files.includes('assets/NOTICES.txt'));
for (const name of files) {
  const content = await fs.readFile(path.join(dist, name), 'utf8');
  assert.doesNotMatch(
    content,
    /data:(?:image|font)\/[^;]{1,40};base64|official_confirmed_md|data\/raw\/|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i
  );
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.md': 'text/plain' };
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
    await page.addInitScript(() => localStorage.setItem('ctcl-md-draft-planner-v1', 'legacy sentinel'));
    await page.goto(origin + base);
    const boardRow = page.locator('#board [data-select="Garchomp"]').first();
    await boardRow.waitFor();
    assert.equal(await page.title(), 'VGC Draft Planner');
    assert.equal(await page.evaluate(() => window.offlineBundle.data.length), 12);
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
        const key = Object.keys(localStorage).find((k) => k.startsWith('vgc-pages:') && k.endsWith('draft-planner-v1'));
        return JSON.parse(localStorage.getItem(key)).planRoster;
      });
      assert.deepEqual(savedPlan, ['Garchomp']);
    }
    assert.equal(await page.evaluate(() => localStorage.getItem('ctcl-md-draft-planner-v1')), 'legacy sentinel');
    assert.deepEqual(failures, []);
    await page.close();
  }
  console.log('Pages passed under ' + base + ' at desktop and mobile widths; persisted watch verified.');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
