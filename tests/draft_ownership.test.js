'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { draftClaim, rosterClaim } = require('../src/lib/draftOwnership.ts');

test('split ownership separates exact Megas but not base and regional forms', () => {
  assert.notEqual(draftClaim('Heatran','Heatran'),draftClaim('Mega Heatran','Heatran'));
  assert.equal(draftClaim('Mega Heatran','Heatran'),draftClaim('Heatran-Mega','Heatran'));
  assert.equal(draftClaim('Raichu','Raichu'),draftClaim('Raichu-Alola','Raichu'));
  assert.equal(draftClaim('Raichu-Mega-Y','Raichu'),draftClaim('Mega Raichu Y','Raichu'));
  assert.notEqual(draftClaim('Raichu-Mega-Y','Raichu'),draftClaim('Raichu-Mega-X','Raichu'));
  assert.equal(draftClaim('Mega Heatran','Heatran','species'),draftClaim('Heatran','Heatran','species'));
});

test('categories are independent and a Mega links only to its underlying form on a roster', () => {
  const genders = /** @type {const} */ ({genderOwnership:'split', megaOwnership:'split'});
  for (const species of ['Indeedee','Meowstic','Basculegion']) {
    assert.notEqual(draftClaim(species,species,genders), draftClaim(species+'-F',species,genders));
    assert.equal(draftClaim(species,species,{}), draftClaim(species+'-F',species,{}));
    assert.notEqual(rosterClaim(species,species,genders), rosterClaim(species+'-F',species,genders));
  }
  assert.equal(rosterClaim('Meowstic-M-Mega','Meowstic',genders),rosterClaim('Meowstic','Meowstic',genders));
  assert.equal(rosterClaim('Meowstic-F-Mega','Meowstic',genders),rosterClaim('Meowstic-F','Meowstic',genders));
  assert.notEqual(draftClaim('Raichu','Raichu',{regionalOwnership:'split'}),draftClaim('Raichu-Alola','Raichu',{regionalOwnership:'split'}));
  assert.equal(draftClaim('Raichu','Raichu',{otherFormOwnership:'split'}),draftClaim('Raichu-Alola','Raichu',{otherFormOwnership:'split'}));
  assert.notEqual(draftClaim('Rotom-Heat','Rotom',{otherFormOwnership:'split'}),draftClaim('Rotom-Wash','Rotom',{otherFormOwnership:'split'}));
  assert.equal(draftClaim('Rotom-Heat','Rotom',{regionalOwnership:'split'}),draftClaim('Rotom-Wash','Rotom',{regionalOwnership:'split'}));
});

test('all separately priced built-in entries have a distinct draft claim', () => {
  const { data, config } = require('../release/planner-snapshot.json');
  const { leagueFromCatalog } = require('../src/lib/leaguePacks.ts');
  const pack = leagueFromCatalog(data, {leagueRules:config.leagueRules});
  const priced = new Set(pack.entries.filter(entry => entry.status === 'priced').map(entry => entry.formId));
  const claims = new Map();
  for (const row of data.filter(row => priced.has(row.id))) {
    const key = draftClaim(row.id, row.s, pack);
    assert.ok(!claims.has(key), row.id + ' should not share the claim for ' + claims.get(key));
    claims.set(key, row.id);
  }
  assert.equal(claims.size, priced.size);
});
