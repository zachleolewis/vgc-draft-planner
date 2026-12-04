'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { completionPrices, pointsToFill, pickFitsCompletion } = require('../src/lib/draftWorkbench.ts');

function option(id, s, c, l = 1) {
  return /** @type {import('../src/lib/draftWorkbench.ts').PickOption} */ ({ id, s, c, l });
}

test('completion reserves distinct legal species only; one cheap form is not two slots', () => {
  const rows = [option('A1','A',2), option('A2','A',4), option('B','B',3), option('C','C',10),
    option('X','X',1,0), option('Y','Y',0), option('Z','Z',1)];
  const prices = completionPrices(rows,new Set(['Z']));
  assert.deepEqual([...prices], [['A',2],['B',3],['C',10]]);
  assert.equal(pointsToFill(prices,3),15);
  assert.equal(pointsToFill(prices,4),null);
  assert.equal(pointsToFill(prices,0),0);
  assert.equal(pickFitsCompletion(rows[3],prices,3,12),false);
  assert.equal(pickFitsCompletion(rows[3],prices,3,15),true);
});

test('candidate takes its entire species out of the reserve, including cheaper forms', () => {
  const rows = [option('A1','A',2),option('A2','A',6),option('B','B',8),option('C','C',9)];
  const prices = completionPrices(rows,new Set());
  assert.equal(pointsToFill(prices,2,'A'),17);
  assert.equal(pickFitsCompletion(rows[1],prices,3,19),false);
  assert.equal(pickFitsCompletion(rows[1],prices,3,23),true);
  assert.equal(pickFitsCompletion(rows[1],prices,0,23),false);
});
