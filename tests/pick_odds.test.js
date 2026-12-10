'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { nextPickOdds } = require('../src/lib/pickOdds.ts');
const { prepareBudgetFrontier } = require('../src/lib/pickBudget.ts');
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

test('preserving quality changes the best nominal pick under a tight budget', () => {
  const pool = [row('star',11,.97),row('bundle-a',6,.77),row('bundle-b',6,.76),row('bundle-c',5,.73),
    row('filler-a',1,.18),row('filler-b',1,.14)];
  const input = { pool, target:'a', turns:['a'], coaches:[coach('a',13,3)] };
  const old = nextPickOdds(input, { model:'ratio', limit:Infinity });
  const tight = nextPickOdds(input, { limit:Infinity });
  const loose = nextPickOdds({...input, coaches:[coach('a',24,3)]}, { limit:Infinity });
  assert.equal(old.picks[0].id, 'star');
  assert.equal(tight.picks[0].id, 'bundle-c');
  assert.equal(loose.picks[0].id, 'star');
  assert.ok(tight.picks.some(p => p.id === 'star'), 'legal but strategically costly is not a ban');
  assert.ok(tight.picks.find(p => p.id === 'star').probability < loose.picks[0].probability);
  assert.ok(Math.abs(tight.picks.reduce((sum,p)=>sum+p.probability,0)-1)<1e-12);
});

test('future roster value cannot substitute another form of the forced species', () => {
  const bundle = row('a',3,.9,'A');
  const wider = row('alt',2,.85,'A');
  const b = row('b',4,.8,'B');
  const c = row('c',5,.7,'C');
  const cost = prepareBudgetFrontier([bundle,wider,b,c])(new Set(),30,1);
  assert.ok(Math.abs(cost(bundle)-.1)<1e-12);
  assert.ok(Math.abs(cost(wider)-.1)<1e-12);
  assert.equal(cost(c),0);
});

test('on the last pick a cheaper equally strong form does not get bonus utility', () => {
  const pool = [row('cheap',1,.75),row('costly',12,.75),row('too-expensive',13,1)];
  const outlook = nextPickOdds({pool,target:'a',turns:['a'],coaches:[coach('a',12,1)]});
  assert.deepEqual(outlook.picks.map(p => [p.id,p.probability]),[['cheap',.5],['costly',.5]]);
});

test('recorded species ownership survives an absent or newly unpriced form', () => {
  const result = nextPickOdds({
    pool:[row('still-taken',3,.99,'Species A'),row('free',5,.6)], target:'a', turns:['a'],
    coaches:[coach('a',6,1),{...coach('b',0,0,['missing-form']),rosterSpecies:['Species A']}],
  });
  assert.deepEqual(result.picks.map(p=>p.id),['free']);
});

test('split Megas stay on another coach’s board but not their base owner’s forecast', () => {
  const pool = [row('Mega Heatran',18,.8,'Heatran'),row('other',12,.6)];
  const coaches = [{...coach('a',30,1,['Heatran']),rosterSpecies:['Heatran']},coach('b',30,1)];
  const input = {pool, coaches, megaOwnership: /** @type {const} */ ('split')};
  assert.deepEqual(nextPickOdds({...input, target:'b', turns:['b']}).picks.map(p=>p.id).sort(), ['Mega Heatran','other']);
  assert.deepEqual(nextPickOdds({...input, target:'a', turns:['a']}).picks.map(p=>p.id), ['other']);
  assert.deepEqual(nextPickOdds({...input, megaOwnership:'species', target:'b', turns:['b']}).picks.map(p=>p.id), ['other']);
});

test('budget feasibility and forecasts use the gender draft rule', () => {
  const pool = [row('Indeedee',16,.9),row('Indeedee-F',14,.8,'Indeedee')];
  const input = {pool,coaches:[coach('a',30,2)],target:'a',turns:['a']};
  assert.equal(nextPickOdds({...input,formOwnership:{genderOwnership:'split'}}).picks.length,2);
  assert.equal(nextPickOdds({...input,formOwnership:{genderOwnership:'species'}}).picks.length,0);
});

test('forecast leaves base Arcanine and Rotom-Wash after rival forms are drafted', () => {
  const pool=[row('Arcanine',11,.85,'Arcanine'),row('Arcanine-Hisui',12,.9,'Arcanine'),
    row('Rotom-Wash',14,.85,'Rotom'),row('Rotom-Heat',12,.8,'Rotom')];
  const input={pool,target:'a',turns:['a'],coaches:[coach('a',25,2),
    {...coach('b',20,0,['Arcanine-Hisui','Rotom-Heat']),rosterSpecies:['Arcanine','Rotom']}]};
  const result=nextPickOdds({...input,formOwnership:{regionalOwnership:'split',otherFormOwnership:'split'}});
  assert.deepEqual(result.picks.map(p=>p.id).sort(),['Arcanine','Rotom-Wash']);
  assert.equal(nextPickOdds({...input,formOwnership:{regionalOwnership:'species',otherFormOwnership:'split'}}).picks.length,0);
});
