'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { leagueFromCatalog, leagueFromCsv, validateLeaguePack, reviewLeague, applyLeagueRows } =
  require('../src/lib/leaguePacks.ts');

const { setupCount } = require('../src/lib/draftRecovery.ts');

const base = [
  { id: 'Garchomp', n: 'Garchomp', sd: 'garchomp', s: 'Garchomp', l: 1, c: 18 },
  { id: 'Raichu', n: 'Raichu', sd: 'raichu', s: 'Raichu', l: 1, c: 9 },
  { id: 'Raichu-Alola', n: 'Raichu-Alola', sd: 'raichualola', s: 'Raichu', l: 1, c: 6 },
  { id: 'Gengar', n: 'Gengar', sd: 'gengar', s: 'Gengar', l: 1, c: 10 },
  { id: 'Bulbasaur', n: 'Bulbasaur', sd: 'bulbasaur', s: 'Bulbasaur', l: 0, c: null },
];
const rules = { name: 'League B', regulation: 'M-D', coachCount: 6, pointCap: 90, pickCount: 2,
  freeAgentLimit: 2, tradeLimitPerPartner: 1 };

test('CSV accepts exact forms and handles quotes, blank prices and bans without mutating catalog', () => {
  const pack = leagueFromCsv('\uFEFFPokémon,Points,Status\r\n"Garchomp",12,priced\r\nRaichu-Alola,3,\r\nGengar,,\r\nRaichu,,banned', rules, base);
  assert.deepEqual(pack.entries.map((r) => [r.formId, r.status, r.points]), [
    ['Garchomp', 'priced', 12], ['Raichu-Alola', 'priced', 3], ['Gengar', 'unpriced', null], ['Raichu', 'banned', null],
  ]);
  assert.equal(reviewLeague(pack, base).cheapest, 15);
  const next = applyLeagueRows(base, pack);
  assert.equal(next.find((r) => r.id === 'Garchomp').c, 12);
  assert.equal(next.find((r) => r.id === 'Raichu').l, 0);
  assert.equal(base[0].c, 18);
});
test('import requires exact, distinct viable entries and never turns an unavailable form legal', () => {
  const unavailable = leagueFromCsv('Pokémon,Points\nBulbasaur,1', rules, base);
  assert.match(reviewLeague(unavailable,base).issues[0], /eligible/);
  assert.equal(applyLeagueRows(base, unavailable).at(-1).l, 0);
  assert.throws(() => leagueFromCsv('Pokémon,Points\nRaichu-Alola,4\nraichualola,5', rules, base), /duplicate/i);
  assert.throws(() => leagueFromCsv('Pokémon,Points\nRaichu-Galar,4', rules, base), /unknown form/i);
  assert.throws(() => leagueFromCsv('Pokémon,Points\nRaichu,0', rules, base), /price/i);
  const sameSpecies = leagueFromCsv('Pokémon,Points\nRaichu,4\nraichualola,5', {...rules, regionalOwnership:'species'}, base);
  assert.equal(reviewLeague(sameSpecies, base).cheapest, null);
});
test('sharing allowlists rules only and works for the CTCL default', () => {
  const defaultPack = leagueFromCatalog(base, {leagueRules:{ regulation: 'M-D', pointCap: 115, pickCount: 10 }});
  const roundtrip = validateLeaguePack(JSON.parse(JSON.stringify({ ...defaultPack, notes:'private', entries: defaultPack.entries.map((row) => ({ ...row, note:'private' })) })));
  assert.equal(defaultPack.pointCap, 115);
  assert.equal(defaultPack.pickCount, 10);
  assert.equal(defaultPack.coachCount, 16);
  assert.deepEqual(roundtrip, defaultPack);
});

test('CTCL defaults to 16 and saved drafts and custom leagues keep their coach counts', () => {
  const snapshot = require('../release/planner-snapshot.json');
  const builtIn = { leagueRules: snapshot.config.leagueRules };
  const custom = { leagueRules: { regulation: 'M-D', coachCount: 6 } };
  const practice = { leagueRules: { regulation: 'Practice' } };
  assert.equal(snapshot.config.leagueRules.coachCount, 16);
  assert.equal(setupCount(0), 16);
  assert.equal(setupCount(0, builtIn), 16);
  assert.equal(setupCount(8, builtIn), 8);
  assert.equal(setupCount(0, custom), 6);
  assert.equal(leagueFromCatalog(base, custom).coachCount, 6);
  assert.equal(setupCount(0, practice), 2);
  assert.equal(leagueFromCatalog(base, practice).coachCount, 2);
});

test('built-in and omitted rules split all forms; explicit shared imports keep shared rights', () => {
  assert.equal(leagueFromCatalog(base,null).megaOwnership,'split');
  assert.equal(validateLeaguePack({...rules,schemaVersion:1,entries:[]}).megaOwnership,'split');
  assert.equal(validateLeaguePack({...rules,schemaVersion:1,entries:[],megaOwnership:'species'}).megaOwnership,'species');
  assert.throws(()=>validateLeaguePack({...rules,schemaVersion:1,entries:[],megaOwnership:'yes'}),/Mega/);
});
