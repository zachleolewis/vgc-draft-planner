const test = require('node:test');
const assert = require('node:assert/strict');
const { blankNotebook, completeSeries, factsForPrep, fieldSlots, notebookKey, readNotebook, validPicks } =
  require('../src/lib/matchNotebook.ts');

/** @param {import('../src/lib/matchNotebook.ts').MatchOutcome | null} outcome
 * @returns {import('../src/lib/matchNotebook.ts').NotebookGame}
 */
function game(outcome = null) {
/** @type {import('../src/lib/matchNotebook.ts').MatchEvent[]} */
  const events = [
    { id: '1', turn: 1, kind: 'Move', slot: 0, actor: 'Raichu', value: 'Fake Out', target: '', detail: '' },
    { id: '2', turn: 1, kind: 'KO', slot: 1, actor: 'Garchomp', value: '', target: '', detail: '' },
    { id: '3', turn: 1, kind: 'Switch', slot: 1, actor: '', value: 'Rotom', target: '', detail: '' },
    { id: '4', turn: 2, kind: 'Move', slot: 2, actor: 'Torkoal', value: 'Protect', target: '', detail: '' },
  ];
  return { picked: ['Torkoal', 'Altaria', 'Milotic', 'Scizor'], leads: ['Raichu', 'Garchomp', 'Torkoal', 'Altaria'], turn: 2, events, outcome };
}

test('fixture notebooks are scoped by fixture and league and persist independently', () => {
  assert.notEqual(notebookKey('one', 'match'), notebookKey('two', 'match'));
  assert.notEqual(notebookKey('one', 'match'), notebookKey('one', 'other'));
  const original = { ...blankNotebook(), games: [game('Win')] };
  assert.deepEqual(readNotebook(JSON.stringify(original)), original);
  assert.throws(() => readNotebook('{"games": []}'), /could not be read/);
});

test('field slots replay recorded events in order and reset to the next game leads', () => {
  assert.deepEqual(fieldSlots(game(), 2), ['Raichu', '', 'Torkoal', 'Altaria']);
  assert.deepEqual(fieldSlots(game()), ['Raichu', 'Rotom', 'Torkoal', 'Altaria']);
  assert.deepEqual(fieldSlots(game(), 0), ['Raichu', 'Garchomp', 'Torkoal', 'Altaria']);
});

test('between-game scouting only includes opponent facts from completed games', () => {
  assert.deepEqual(factsForPrep([game()]), []);
  assert.deepEqual(factsForPrep([game('Win')]), ['Raichu led', 'Garchomp led', 'Raichu · Move · Fake Out', 'Rotom appeared']);
});

test('series completion and pick validation enforce best of three and a locked six', () => {
  assert.equal(completeSeries([game('Win'), game()]), false);
  assert.equal(completeSeries([game('Win'), game('Win')]), true);
  assert.equal(completeSeries([game('Draw'), game('Win'), game('Loss')]), true);
  const names = [...game().picked, 'Raichu', 'Garchomp'];
  assert.equal(validPicks(['Garchomp', 'Altaria', 'Raichu', 'Torkoal'], names), true);
  assert.equal(validPicks(['Garchomp', 'Garchomp', 'Raichu', 'Torkoal'], names), false);
  assert.equal(validPicks(['Garchomp', 'Rotom', 'Raichu', 'Torkoal'], names), false);
});

test('observation order changes only within a turn and respects changes to the same slot', () => {
  const { canMoveMatchEvent, moveMatchEvent } = require('../src/lib/matchNotebook.ts');
  /** @type {import('../src/lib/matchNotebook.ts').MatchEvent} */
  const first = { id:'opponent', actor:'Politoed', slot:0, kind:'Move', turn:1, value:'Perish Song', target:'', detail:'' };
  const second = { ...first, id:'own', actor:'Garchomp', slot:2, value:'Earthquake' };
  const nextTurn = { ...first, id:'next-turn', turn:2 };
  const changed = moveMatchEvent([first, second, nextTurn], 1, -1);
  assert.ok(changed);
  assert.deepEqual(changed.map(event => event.id), ['own', 'opponent', 'next-turn']);
  assert.equal(canMoveMatchEvent([first, nextTurn], 0, 1), false);
  assert.equal(canMoveMatchEvent([first, { ...second, kind:'Switch', slot:0 }], 0, 1), false);
  assert.equal(canMoveMatchEvent([first, { ...second, kind:'Switch' }], 0, 1), true);
});

test('HP bars only render explicit percentages or fractions', () => {
  const { hpPercent } = require('../src/lib/matchNotebook.ts');
  assert.equal(hpPercent('~59%'), 59);
  assert.equal(hpPercent('31 / 124'), 25);
  assert.equal(hpPercent('31'), null);
  assert.equal(hpPercent('10/0'), null);
  assert.equal(hpPercent('150%'), null);
});
