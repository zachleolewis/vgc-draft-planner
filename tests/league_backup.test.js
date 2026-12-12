'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { snapshotLeaguePack, validateLeagueBackup } = require('../src/lib/leagueBackup.ts');
const { defaultState, exportFullBackup } = require('../src/lib/migrate.ts');
const { validateRecovery } = require('../src/lib/draftRecovery.ts');
const { applyLeagueRows } = require('../src/lib/leaguePacks.ts');

const catalog = [
  { id: 'Heatran', n: 'Heatran', s: 'Heatran', sd: 'heatran', l: 1, c: 18 },
  { id: 'Gengar', n: 'Gengar', s: 'Gengar', sd: 'gengar', l: 1, c: 9 },
  { id: 'Pelipper', n: 'Pelipper', s: 'Pelipper', sd: 'pelipper', l: 1, c: 10 },
  { id: 'Incineroar', n: 'Incineroar', s: 'Incineroar', sd: 'incineroar', l: 0, c: null },
];
/** @type {import('../src/lib/leaguePacks.ts').LeaguePack} */
const pack = { schemaVersion: 1, name: 'Yellow Fixture', regulation: 'M-D', coachCount: 16,
  pointCap: 110, pickCount: 12, minPickCount: 10, freeAgentLimit: 1, tradeLimitPerPartner: 0,
  draftNotes: 'Separate forms', entries: [
    { formId: 'Heatran', status: 'priced', points: 28 },
    { formId: 'Gengar', status: 'banned', points: null },
  ] };
const state = { ...defaultState(), notes: 'Draft notes', watchlist: ['Heatran'], planRoster: ['Heatran'] };
const backup = { ...exportFullBackup(state), backupVersion: 3,
  league: { id: 'test-yellow-id', pack: snapshotLeaguePack(pack, catalog) },
  namedPlans: [{ name: 'Pivot', state }] };

test('portable snapshot records priced, banned, and unpriced forms explicitly', () => {
  const restored = validateLeagueBackup(JSON.parse(JSON.stringify(backup)), null);
  assert.equal(restored.league.id, 'test-yellow-id');
  assert.equal(restored.league.pack.name, 'Yellow Fixture');
  assert.equal(restored.league.pack.minPickCount, 10);
  assert.deepEqual(restored.league.pack.entries, [
    { formId: 'Heatran', status: 'priced', points: 28 },
    { formId: 'Gengar', status: 'banned', points: null },
    { formId: 'Pelipper', status: 'unpriced', points: null },
    { formId: 'Incineroar', status: 'banned', points: null },
  ]);
  assert.deepEqual(applyLeagueRows(catalog, restored.league.pack).map(({c,l}) => [c,l]), [[28,1],[null,0],[null,1],[null,0]]);
  assert.equal(restored.state.notes, 'Draft notes');
  assert.deepEqual(restored.state.watchlist, ['Heatran']);
  assert.equal(restored.namedPlans[0].name, 'Pivot');
  assert.deepEqual(restored.namedPlans[0].state.planRoster, ['Heatran']);
  assert.equal(pack.entries.length, 2);
});

test('legacy state-only recovery still works; broken portable backups do not silently fall back', () => {
  const legacy = exportFullBackup(state);
  assert.deepEqual(validateRecovery(legacy, null).state.planRoster, ['Heatran']);
  assert.throws(() => validateLeagueBackup({...backup, league: { ...backup.league, pack: {...pack, entries: []}}}, null), /no league price table/);
  assert.throws(() => validateLeagueBackup({...backup, league: { ...backup.league, id: '' }}, null), /league identity/);
  assert.throws(() => validateLeagueBackup({...backup, namedPlans: [...backup.namedPlans, ...backup.namedPlans]}, null), /duplicate saved plan/);
  assert.throws(() => validateLeagueBackup({...backup, backupVersion: 99}, null));
});
