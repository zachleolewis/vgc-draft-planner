const assert = require('node:assert/strict');
const test = require('node:test');
const {
  emptyScore,
  formatMultiplier,
  generateQuestion,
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

test('generateQuestion picks two distinct defense types and accurate multiplier', () => {
  const q1 = generateQuestion(null, () => 0);
  assert.notEqual(q1.defense[0], q1.defense[1]);
  assert.equal(q1.answer, typeEffect(q1.attack, q1.defense));

  let calls = 0;
  const values = [0, 0, 0, 0.5, 0.25, 0.75];
  const q2 = generateQuestion(q1, () => values[calls++] ?? 0.3);
  assert.notEqual(q2.defense[0], q2.defense[1]);
  assert.equal(q2.answer, typeEffect(q2.attack, q2.defense));
  assert.ok(!(q2.attack === q1.attack && q2.defense[0] === q1.defense[0] && q2.defense[1] === q1.defense[1]));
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
