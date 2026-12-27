'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseBoardQuery, matchesBoardQuery } = require('../src/lib/boardSearch.ts');
const { matchRoleCondition } = require('../src/lib/roleRules.ts');
const { championsMdWikiMoves, championsMdWikiAbilities, championsMdWikiDex } = require('../src/lib/championsMdWiki.ts');

/** @typedef {import('../shared/types.ts').CompactRow} Row */
/** @typedef {import('../shared/types.ts').WikiDex} WikiDex */

test('M-D searches and role rules reject historical move and ability leaks', async () => {
  const { buildCatalog } = await import('../release/catalog.mjs');
  const catalog = buildCatalog();
  const rows = catalog.data;
  /** @param {string} id @returns {Row} */
  const find = id => {
    const row = rows.find(entry => entry.id === id);
    assert.ok(row, id);
    return /** @type {Row} */ (/** @type {unknown} */ (row));
  };
  const sableye = find('Sableye');
  const medicham = find('Medicham-Mega');
  const meowstic = find('Meowstic-M-Mega');
  const stale = /** @type {WikiDex} */ ({
    moves: {}, abilities: {}, items: {},
    pokemon: { Sableye: { bs: [], ab: ['Levitate'], mv: ['fakeout', 'roleplay'] } },
  });
  const both = parseBoardQuery('move:Role Play, move:Fake Out');
  assert.equal(matchesBoardQuery(sableye, both, stale), false);
  assert.equal(matchesBoardQuery(medicham, both, stale), false);
  assert.equal(matchesBoardQuery(meowstic, both, stale), true);
  assert.equal(matchesBoardQuery(sableye, parseBoardQuery('move:Fake Out'), stale), true);
  assert.equal(matchesBoardQuery(sableye, parseBoardQuery('ability:Prankster'), stale), true);
  assert.equal(matchesBoardQuery(sableye, parseBoardQuery('ability:Levitate'), stale), false);
  assert.equal(matchRoleCondition(sableye, stale, { field:'move', op:'=', value:'Role Play' }), false);
  assert.equal(matchRoleCondition(meowstic, stale, { field:'move', op:'=', value:'Role Play' }), true);
  assert.equal(matchRoleCondition(sableye, stale, { field:'ability', op:'=', value:'Levitate' }), false);
  assert.equal(matchRoleCondition(sableye, stale, { field:'ability', op:'=', value:'Prankster' }), true);
  assert.ok(championsMdWikiAbilities(find('Meowstic-F')).includes('Competitive'));
  assert.ok(!championsMdWikiAbilities(find('Meowstic-F')).includes('Prankster'));
  assert.ok(championsMdWikiMoves(find('Floette-Mega')).includes('moonblast'));
  assert.deepEqual(championsMdWikiMoves(find('Pikachu-Cosplay')), []);
  assert.ok(!Object.hasOwn(championsMdWikiDex(catalog.wikiDex).moves, 'hiddenpower'));
});
