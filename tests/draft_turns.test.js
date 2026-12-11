'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { snakeOrder, normalizePasses, recordedTurns } = require('../src/lib/draftTurns.ts');
const { migrateState, defaultState, exportFullBackup, importFullBackup } = require('../src/lib/migrate.ts');
const { replayOwnership } = require('../src/lib/rosterLedger.ts');

const coaches = Array.from({length:16}, (_,index) => ({id:'seat-' + (index + 1), name:'Coach ' + (index + 1)}));
const pick = { round:1, coachId:'seat-1', pokemonId:'Heatran', species:'Heatran', cost:18 };

test('passes preserve numbered turns at both edges of the 16-seat snake', () => {
  const order = snakeOrder(16,3);
  assert.deepEqual(order.slice(15,17), [{round:1,coachIndex:15},{round:2,coachIndex:15}]);
  assert.deepEqual(order.slice(31,33), [{round:2,coachIndex:0},{round:3,coachIndex:0}]);
  const picks = [pick, {...pick, coachId:'seat-4', pokemonId:'Latios', cost:16}];
  const history = recordedTurns(picks,[2,3],order,coaches);
  assert.deepEqual(history.map(({kind,pick,coachId}) => [kind,pick,coachId]),
    [['pick',1,'seat-1'],['pass',2,'seat-2'],['pass',3,'seat-3'],['pick',4,'seat-4']]);
  assert.ok(!Object.hasOwn(history[1],'pokemonId') && !Object.hasOwn(history[1],'cost'));
});

test('legacy backups keep their picks; new backups round-trip passes without roster or budget effects', () => {
  const legacy = {...defaultState(),mode:'live',coaches,picks:[pick]};
  delete legacy.passedTurns;
  assert.deepEqual(migrateState(legacy).passedTurns, []);
  const state = migrateState({...legacy,passedTurns:[2,3]});
  const restored = importFullBackup(JSON.parse(JSON.stringify(exportFullBackup(state)))).state;
  assert.deepEqual(restored.passedTurns,[2,3]);
  assert.deepEqual(restored.picks,state.picks);
  assert.deepEqual(replayOwnership(restored,new Map()),replayOwnership(migrateState(legacy),new Map()));
});

test('unreachable, duplicate, and out-of-range pass markers cannot fill turns', () => {
  assert.deepEqual(normalizePasses([11,3,2,3,1.5,'4',-1,161],1,160),[2,3]);
  assert.deepEqual(normalizePasses([160],159,160),[160]);
  assert.deepEqual(normalizePasses([3],3,3),[]);
  assert.deepEqual(normalizePasses([1,2],0,20),[1,2]);
});

test('setup names stay at their seats when the selected coach changes', () => {
  const { setupSeatNames } = require('../src/lib/draftTurns.ts');
  const names = ['First coach', 'Second coach', '', '', '', 'Soup'];
  assert.deepEqual(setupSeatNames(names, 5), ['First coach','Second coach','Coach 3','Coach 4','Coach 5','Soup']);
  assert.deepEqual(setupSeatNames(names, 2), ['First coach','Second coach','You','Coach 4','Coach 5','Soup']);
  assert.equal(names[2], '');
});

test('correct an earlier turn and fill a pass without changing the next coach or pick numbers', () => {
  const { previewPickCorrection, pinnedRules } = require('../src/lib/rosterLedger.ts');
  const order = snakeOrder(16,2);
  const later = {...pick,coachId:'seat-4',pokemonId:'Latios',species:'Latios',cost:16};
  const model = {...defaultState(),mode:'live',coaches,picks:[pick,later],passedTurns:[2,3]};
  const row = id => /** @type {import('../shared/types.ts').CompactRow} */ ({id,n:id,s:id,l:1,c:20});
  const reason = result => 'reason' in result ? result.reason : '';
  const check = (pickNo,id,cap) => previewPickCorrection(model, recordedTurns(model.picks,model.passedTurns,order,coaches)[pickNo-1],
    row(id), new Map(), {...pinnedRules(null),pointCap:cap});
  assert.match(reason(check(1,'Latios',110)),/conflicts/);
  assert.match(reason(check(1,'Garchomp',19)),/cap/);
  const corrected=check(1,'Garchomp',110);
  assert.equal(corrected.ok,true);
  assert.deepEqual(corrected.picks.map(p=>p.pokemonId),['Garchomp','Latios']);
  const filled=check(3,'Garchomp',110);
  assert.equal(filled.ok,true);
  assert.deepEqual(filled.passedTurns,[2]);
  const updated=recordedTurns(filled.picks,filled.passedTurns,order,coaches);
  assert.deepEqual(updated.map(t=>[t.pick,t.kind,t.coachId]),[
    [1,'pick','seat-1'],[2,'pass','seat-2'],[3,'pick','seat-3'],[4,'pick','seat-4']
  ]);
  assert.deepEqual(model.picks,[pick,later]);
  model.transactions=[{type:'trade',userId:'seat-1',partnerId:'seat-16',give:'Heatran',get:'Other',at:'2026-12-11'}];
  assert.match(reason(check(1,'Garchomp',110)),/history/);
  assert.equal(check(3,'Garchomp',110).ok,true);
});
