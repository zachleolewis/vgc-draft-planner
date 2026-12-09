'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { draftClaim } = require('../src/lib/draftOwnership.ts');

test('split ownership separates exact Megas but not base and regional forms', () => {
  assert.notEqual(draftClaim('Heatran','Heatran'),draftClaim('Mega Heatran','Heatran'));
  assert.equal(draftClaim('Mega Heatran','Heatran'),draftClaim('Heatran-Mega','Heatran'));
  assert.equal(draftClaim('Raichu','Raichu'),draftClaim('Raichu-Alola','Raichu'));
  assert.equal(draftClaim('Raichu-Mega-Y','Raichu'),draftClaim('Mega Raichu Y','Raichu'));
  assert.notEqual(draftClaim('Raichu-Mega-Y','Raichu'),draftClaim('Raichu-Mega-X','Raichu'));
  assert.equal(draftClaim('Mega Heatran','Heatran','species'),draftClaim('Heatran','Heatran','species'));
});
