'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {roleLabel} = require('../src/lib/roleLabel.ts');

test('role display names capitalize every word without mangling punctuation or abbreviations', () => {
  assert.equal(roleLabel('Trick Room setter'), 'Trick Room Setter');
  assert.equal(roleLabel('screens or aurora veil / anti-setup'), 'Screens Or Aurora Veil / Anti-Setup');
  assert.equal(roleLabel('SpA support for VGC'), 'SpA Support For VGC');
  assert.equal(roleLabel('coach\u2019s role'), 'Coach\u2019s Role');
});
