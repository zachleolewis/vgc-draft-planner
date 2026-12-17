'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultThreat, notebookOptions, parseNotebookTeam } = require('../src/lib/matchNotebookPrep.ts');

const paste = [
  ['Heatran', 'Shuca Berry', 'Flash Fire', 'Flamethrower'],
  ['Rillaboom', 'Assault Vest', 'Grassy Surge', 'Wood Hammer'],
  ['Pikachu', 'Light Ball', 'Static', 'Thunderbolt'],
  ['Charizard', 'Charizardite X', 'Blaze', 'Flamethrower'],
  ['Gyarados', 'Sitrus Berry', 'Intimidate', 'Waterfall'],
  ['Dragonite', 'Choice Band', 'Inner Focus', 'Dragon Claw'],
].map(([name, item, ability, attack]) => [
  name + ' @ ' + item, 'Ability: ' + ability, 'Level: 50', 'EVs: 32 HP / 32 Atk / 2 Spe',
  'Adamant Nature', '- ' + attack, '- Protect', '- Substitute', '- Facade',
].join('\n')).join('\n\n');

test('validates Champions paste and M-D catalog additions', () => {
  const parsed = parseNotebookTeam(paste);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.sets[0].name, 'Heatran');
  assert.equal(parsed.sets[1].item, 'Assault Vest');
  assert.equal(parsed.sets[0].points.atk, 32);
  assert.equal(parsed.sets[0].moves[0], 'Flamethrower');
  assert.ok(parseNotebookTeam(paste.replace('32 HP', '252 HP')).errors.some(error => error.includes('32 points')));
  assert.ok(parseNotebookTeam(paste.replace('Sitrus Berry', 'Shuca Berry')).errors.some(error => error.includes('more than once')));
  assert.ok(parseNotebookTeam(paste.replace('Sitrus Berry', 'Safety Goggles')).errors.some(error => error.includes('M-D item list')));
  assert.ok(parseNotebookTeam(paste.replace('Dragonite @', 'Gyarados @')).errors.some(error => error.includes('repeats a species')));
  assert.ok(parseNotebookTeam(paste.replace('Level: 50', 'Level: 100')).errors.some(error => error.includes('level 50')));
});

test('produces distinct bring fours with realized matchup calculations using completed-game evidence', () => {
  const { sets } = parseNotebookTeam(paste);
  const threat = defaultThreat('Gholdengo', undefined, [
    'Gholdengo · Move · Make It Rain',
    'Gholdengo · Item · Choice Scarf',
    'Gholdengo · Ability · Good as Gold',
    'Altaria · Move · Perish Song',
  ]);
  assert.deepEqual(threat.moves, ['Make It Rain']);
  assert.equal(threat.item, 'Choice Scarf');
  assert.equal(threat.ability, 'Good as Gold');
  const plans = notebookOptions(sets, [threat, defaultThreat('Mega Salamence')]);
  assert.equal(plans.length, 3);
  assert.equal(new Set(plans.map(plan => [...plan.names].sort().join('|'))).size, 3);
  for (const plan of plans) {
    assert.equal(plan.names.length, 4);
    assert.equal(new Set(plan.names).size, 4);
    assert.ok(plan.matchups.every(row => row.speed > 0 && row.targetSpeed > 0));
    assert.ok(plan.matchups[0].damage.max > 0);
  }
});
