const assert = require('node:assert/strict');
const test = require('node:test');
const { possibleOpponentSpeed } = require('../src/lib/matchSpeedReview.ts');

const own = { name: 'Vanilluxe', species: 'Vanilluxe', item: 'Choice Scarf', nature: 'Modest',
  points: { hp: 6, spa: 32, spe: 28 }, moves: ['Blizzard'] };
const neutral = { ownFirst: true, trickRoom: false, ownTailwind: false, opponentTailwind: false,
  opponentScarf: false, ownMega: false };

test('Speed review allows ties and changes direction in Trick Room', () => {
  const result = possibleOpponentSpeed(own, 'Vanilluxe', { ...neutral, opponentScarf: true });
  assert.equal(result.ownSpeed, 190);
  assert.equal(result.variants[1].last.points, 28);
  const reversed = possibleOpponentSpeed(own, 'Vanilluxe', { ...neutral, opponentScarf: true, trickRoom: true });
  assert.equal(reversed.variants[1].first.points, 28);
  assert.equal(reversed.variants[1].last.points, 32);
});

test('M-D Mega and fallback forms resolve in a finished-game check', () => {
  const result = possibleOpponentSpeed(own, 'Mega Salamence', neutral);
  assert.equal(result.opponent, 'Salamence-Mega');
  assert.equal(result.variants[2].last.raw, 189);
  const heatran = { ...own, name: 'Heatran', species: 'Heatran', item: 'Shuca Berry', points: {} };
  assert.equal(possibleOpponentSpeed(heatran, 'Garchomp', neutral).ownSpeed, 97);
});
