'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { nextPickOdds } = require('../src/lib/pickOdds.ts');
const { coachRoles } = require('../src/lib/coachRoles.ts');
const row=(id,points,strength,species=id,roles=[])=>({id,name:id,species,points,strength,roles});
const coach=(id,remainingPoints,remainingSlots,roster=[])=>({id,remainingPoints,remainingSlots,roster});

test('strong roles need observed share and adequate sample; 1/100 and capability stay below the fold',()=>{
  const evidence=(role,count,sample)=>({role,pct:100*count/sample,via:'submitted',tier:'primary',weight:1,evidence:{kind:'submitted',count,sample}});
  const roles=coachRoles(/** @type {any} */ ({rp:[evidence('Fake Out',25,32),evidence('Rare',1,100),evidence('Tiny',1,1),{role:'Capability',pct:100,weight:1,via:'tag',tier:'primary'}]}));
  assert.deepEqual(roles.strong.map(e=>e.role),['Fake Out']);
  assert.equal(roles.other.find(e=>e.role==='Rare').evidence.percent,'1%');
  assert.equal(roles.other.find(e=>e.role==='Capability').evidence,null);
});

test('next pick rules out previously drafted species, overspend, and impossible full rosters',()=>{
  const result=nextPickOdds({target:'a',turns:['a'],coaches:[coach('a',6,2),coach('b',2,0,['taken'])],
    pool:[row('taken',1,.8,'shared'),row('notAllowed',1,.99,'shared'),row('budgetTrap',6,.99),row('fair',4,.8),row('reserve',2,.6)]});
  assert.deepEqual(result.picks.map(p=>p.id).sort(),['fair','reserve']);
  assert.ok(Math.abs(result.picks.reduce((sum,p)=>sum+p.probability,0)-1)<1e-12);
});
test('reserve cannot reuse a cheaper alternate form of a candidate',()=>{
  const result=nextPickOdds({target:'a',turns:['a'],coaches:[coach('a',6,2)],
    pool:[row('formA',1,.7,'species1'),row('formB',4,.9,'species1'),row('other',5,.6)]});
  assert.deepEqual(result.picks.map(p=>p.id).sort(),['formA','other']);
});

test('intervening picks change the outlook; repeated inputs are deterministic',()=>{
  const args={target:'a',turns:['b','a'],coaches:[coach('a',10,1),coach('b',2,1)],
    pool:[row('mustGo',2,.99),row('available',4,.7),row('another',5,.6)]};
  const result=nextPickOdds(args);
  assert.equal(result.completed,result.trials);
  assert.ok(!result.picks.some(p=>p.id==='mustGo'));
  assert.deepEqual(result,nextPickOdds({...args,pool:args.pool.slice().reverse()}));
  assert.ok(result.picks.every(p=>p.min<=p.probability+1e-10 && p.max>=p.probability-1e-10));
});

test('the model withholds odds for unknown budgets and dead-end branches',()=>{
  const pool=[row('one',1,.9)];
  assert.match(nextPickOdds({pool,target:'a',turns:['b','a'],coaches:[coach('a',5,1),coach('b',null,1)]}).reason,/unknown budget/);
  assert.deepEqual(nextPickOdds({pool,target:'a',turns:['b','a'],coaches:[coach('a',5,1),coach('b',5,1)]}).picks,[]);
  assert.match(nextPickOdds({pool,target:'a',turns:[],coaches:[coach('a',0,0)]}).reason,/no remaining pick/);
});
