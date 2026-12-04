'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { nationalDexNumber } = require('../src/lib/nationalDex.ts');
const snapshot = require('../release/planner-snapshot.json');
test('every published form has a National Pokédex number based on its species', () => {
  const rows = new Map(snapshot.data.map(row => [row.id, row]));
  for (const row of rows.values()) assert.ok(nationalDexNumber(row.s) > 0, row.id);
  for (const id of ['Raichu','Raichu-Alola','Raichu-Mega-X','Raichu-Mega-Y'])
    assert.equal(nationalDexNumber(rows.get(id).s), 26);
  assert.equal(nationalDexNumber('Pikachu'), 25);
  assert.equal(nationalDexNumber('Archaludon'), 1018);
  assert.equal(nationalDexNumber('Unknown species'), undefined);
  assert.equal(nationalDexNumber('constructor'), undefined);
});
