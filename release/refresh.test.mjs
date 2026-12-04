import test from 'node:test';
import assert from 'node:assert/strict';
import { approval, refresh, species } from './refresh.mjs';
import { buildCatalog } from './catalog.mjs';

const now = new Date('2026-12-04T18:37:00Z');
const row = { rank: 1, category: 'move', name: 'Example Move', percentage_value: 83 };
function body(id) {
  return {
    showdownId: id,
    format: 'Doubles',
    daily: [{ date: '04_12_2026', season: 'M9', rows: [row], unused: 'raw private sentinel' }],
  };
}
function run(request, consent = approval) {
  return refresh({ consent, now, request, pause: async () => {} });
}
test('approval gate precedes any network access', async () => {
  let calls = 0;
  await assert.rejects(
    run(() => {
      calls++;
    }, ''),
    /approval/i
  );
  assert.equal(calls, 0);
});
test('accepts exactly the reviewed source and projects only the dated leading move', async () => {
  const urls = [];
  const facts = await run(async (url, options) => {
    urls.push(url);
    assert.equal(options.redirect, 'error');
    return Response.json(body(species[urls.length - 1]));
  });
  assert.deepEqual(
    urls,
    species.map((id) => 'https://championsbattledata.com/api/battle/Doubles/' + id + '?days=1')
  );
  assert.deepEqual(facts[0], { id: 'garchomp', date: '2026-12-04', season: 'M9', move: 'Example Move', pct: 83 });
  const feed = buildCatalog(facts);
  assert.equal(feed.config.pageRefresh.generated, '2026-12-04');
  assert.equal(feed.config.pageRefresh.observations.length, 3);
  assert.deepEqual(feed.data, buildCatalog().data);
  assert.ok(!JSON.stringify(feed).includes('sentinel'));
  assert.equal(buildCatalog().config.pageRefresh, null);
});
for (const [name, change] of Object.entries({
  stale: (b) => (b.daily[0].date = '02_12_2026'),
  future: (b) => (b.daily[0].date = '05_12_2026'),
  species: (b) => (b.showdownId = 'other'),
  format: (b) => (b.format = 'Singles'),
  missing: (b) => (b.daily = []),
  duplicate: (b) => b.daily[0].rows.push(row),
  empty: (b) => (b.daily[0].rows = []),
  percentage: (b) => (b.daily[0].rows = [{ ...row, percentage_value: null }]),
  season: (b) => (b.daily[0].season = 'unknown'),
})) {
  test('rejects ' + name + ' data', async () => {
    await assert.rejects(
      run(async () => {
        const b = body(species[0]);
        change(b);
        return Response.json(b);
      })
    );
  });
}
test('rejects partially successful refresh, blocked source, HTML and oversized responses', async () => {
  for (const failure of [
    new Response(null, { status: 429 }),
    new Response('<html>'),
    new Response('x'.repeat(2 * 1024 * 1024 + 1), { headers: { 'content-type': 'application/json' } }),
  ]) {
    let calls = 0;
    await assert.rejects(run(async () => (++calls === 1 ? Response.json(body(species[0])) : failure)));
    assert.equal(calls, 2);
  }
});

test('accepts a consistent previous UTC day but rejects mixed observations', async () => {
  const facts = await run(async (url) => {
    const b = body(species.find((id) => url.includes('/' + id + '?')));
    b.daily[0].date = '03_12_2026';
    return Response.json(b);
  });
  assert.equal(buildCatalog(facts).config.pageRefresh.generated, '2026-12-03');
  await assert.rejects(run(async (url) => {
    const b = body(species.find((id) => url.includes('/' + id + '?')));
    if (b.showdownId === species[0]) b.daily[0].date = '03_12_2026';
    return Response.json(b);
  }), /inconsistent/i);
});
