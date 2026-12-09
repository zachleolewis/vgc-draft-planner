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
