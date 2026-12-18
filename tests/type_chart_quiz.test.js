const assert = require('node:assert/strict');
const test = require('node:test');
const {
  eligibleQuizPokemon,
  emptyScore,
  formatMultiplier,
  generateQuestion,
  QUIZ_MOVES_BY_TYPE,
  QUIZ_MULTIPLIERS,
  readQuizScore,
  recordQuizAnswer,
  singleTypeSpread,
} = require('../src/lib/typeChartQuiz.ts');
const { COVERAGE_TYPES, typeEffect } = require('../src/lib/typingCoverage.ts');

test('formatMultiplier formats all supported multipliers', () => {
  assert.deepEqual(
    QUIZ_MULTIPLIERS.map((m) => formatMultiplier(m)),
    ['0×', '1/4×', '1/2×', '1×', '2×', '4×']
  );
});

test('QUIZ_MOVES_BY_TYPE has damaging moves for every type', () => {
  for (const type of COVERAGE_TYPES) {
    const moves = QUIZ_MOVES_BY_TYPE[type];
    assert.ok(moves.length > 0, `expected damaging moves for ${type}`);
    for (const move of moves) {
      assert.equal(move.type, type);
      assert.ok(move.power > 0);
    }
  }
});

test('generateQuestion picks Reg M-D Pokémon (single or dual type) and matching attacking move', () => {
  /** @type {import('../shared/types.ts').CompactRow[]} */
  const samplePool = /** @type {any} */ ([
    { id: 'raichu', n: 'Raichu', l: 1, types: ['Electric'] },
    { id: 'charizard', n: 'Charizard', l: 1, md: 1, types: ['Fire', 'Flying'] },
    { id: 'banned', n: 'BannedMon', l: 0, types: ['Water'] },
  ]);
  assert.equal(eligibleQuizPokemon(samplePool).length, 2);

  const q1 = generateQuestion({ pool: samplePool, rng: () => 0 });
  assert.equal(q1.pokemon?.id, 'raichu');
  assert.deepEqual(q1.defense, ['Electric']);
  assert.equal(q1.move?.type, q1.attack);
  assert.equal(q1.answer, typeEffect(q1.attack, q1.defense));

  let calls = 0;
  const values = [0, 0, 0, 0, 0, 0.7, 0.5, 0.9];
  const q2 = generateQuestion({ previous: q1, pool: samplePool, rng: () => values[calls++] ?? 0.6 });
  assert.equal(q2.pokemon?.id, 'charizard');
  assert.deepEqual(q2.defense, ['Fire', 'Flying']);
  assert.equal(q2.move?.type, q2.attack);
  assert.equal(q2.answer, typeEffect(q2.attack, q2.defense));
});

test('singleTypeSpread returns complete independent weaknesses, neutral, resists, and immunities', () => {
  const fire = singleTypeSpread('Fire', 'Rock');
  assert.equal(fire.vsAttack, 2);
  assert.deepEqual(fire.weak, ['Water', 'Ground', 'Rock']);
  assert.deepEqual(fire.resist, ['Fire', 'Grass', 'Ice', 'Bug', 'Steel', 'Fairy']);
  assert.deepEqual(fire.immune, []);
  assert.equal(
    fire.weak.length + fire.neutral.length + fire.resist.length + fire.immune.length,
    COVERAGE_TYPES.length
  );

  const ghost = singleTypeSpread('Ghost', 'Normal');
  assert.equal(ghost.vsAttack, 0);
  assert.deepEqual(ghost.immune, ['Normal', 'Fighting']);
  assert.equal(
    ghost.weak.length + ghost.neutral.length + ghost.resist.length + ghost.immune.length,
    COVERAGE_TYPES.length
  );
});

test('recordQuizAnswer and readQuizScore track and validate scores safely', () => {
  let score = emptyScore();
  score = recordQuizAnswer(score, true);
  score = recordQuizAnswer(score, true);
  assert.deepEqual(score, { correct: 2, total: 2, streak: 2, bestStreak: 2 });

  score = recordQuizAnswer(score, false);
  assert.deepEqual(score, { correct: 2, total: 3, streak: 0, bestStreak: 2 });

  assert.deepEqual(readQuizScore(JSON.stringify(score)), score);
  assert.deepEqual(readQuizScore(null), emptyScore());
  assert.deepEqual(readQuizScore('{bad json'), emptyScore());
  assert.deepEqual(readQuizScore(JSON.stringify({ correct: 5, total: 2, streak: 0, bestStreak: 5 })), emptyScore());
  assert.deepEqual(readQuizScore(JSON.stringify({ correct: -1, total: 2, streak: 0, bestStreak: 0 })), emptyScore());
});
