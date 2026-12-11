'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  pinnedRules,
  replayOwnership,
  stabilizeTransactions,
  transactionPhase,
  previewTransaction,
} = require('../src/lib/rosterLedger.ts');
const { migrateState, exportFullBackup, importFullBackup } = require('../src/lib/migrate.ts');
const now = Date.UTC(2026, 11, 4, 12);
const cfg = { leagueRules: { otherFormOwnership: /** @type {const} */ ('species'), pointCap: 115, pickCount: 10, freeAgentLimit: 5, tradeLimitPerPartner: 2 } };
const rules = pinnedRules(null, cfg);
const row = (id, s, c, l = 1) => /** @type {import('../shared/types.ts').CompactRow} */ ({ id, n: id, s, c, l });
const baseRows = [
  row('Mega', 'Frost', 22),
  row('Ice', 'Frost', 7),
  row('P', 'P', 4),
  row('Q', 'Q', 10),
  row('A', 'A', 9),
  row('Illegal', 'Z', 3, 0),
];
const catalog = new Map(baseRows.map((r) => [r.id, r]));
function state() {
  return migrateState(
    {
      mode: 'live',
      coaches: [
        { id: 'a', name: 'Me' },
        { id: 'b', name: 'Other' },
      ],
      userIndex: 0,
      picks: [
        { pokemonId: 'P', species: 'P', cost: 4, round: 1, coachId: 'a' },
        { pokemonId: 'Mega', species: 'Frost', cost: 18, round: 1, coachId: 'b' },
      ],
      completedAt: new Date(now - 1000).toISOString(),
      liveLeagueRules: rules,
    },
    cfg
  );
}
test('ledger prices, species and active rules survive a catalog reprice/removal and backup restore', () => {
  const model = state(),
    other = { leagueRules: { pointCap: 20, pickCount: 3 } };
  const restored = importFullBackup(exportFullBackup(model), other).state;
  assert.deepEqual(restored.liveLeagueRules, rules);
  const l = replayOwnership(restored, new Map());
  assert.deepEqual(l.terms.get('Mega'), { cost: 18, species: 'Frost' });
  assert.deepEqual(l.rosters.b, ['Mega']);
});
test('effective roster moves pin acquisition prices through a trade or feed refresh; legacy acquisition can be stabilized', () => {
  const model = state(),
    oldTx = { type: 'free-agent', drop: 'P', add: 'A', at: new Date(now).toISOString() };
  const txs = stabilizeTransactions([/** @type {import('../shared/types.ts').TransactionRecord} */ (oldTx)], catalog);
  assert.equal(txs[0].type === 'free-agent' && txs[0].addCost, 9);
  assert.equal('addCost' in oldTx, false);
  model.transactions = [...txs, { type: 'trade', userId: 'a', partnerId: 'b', give: 'A', get: 'Mega', at: oldTx.at }];
  const restored = migrateState(model, cfg),
    l = replayOwnership(restored, new Map());
  assert.equal(l.terms.get('A').cost, 9);
  assert.equal(l.terms.get('A').estimated, true);
  assert.deepEqual(l.rosters.a, ['Mega']);
  assert.deepEqual(l.rosters.b, ['A']);
  assert.equal(l.terms.get('Mega').cost, 18);
});
test('free agent and trade preview reject illegal ownership and preserve ledger, even when species catalog row is missing', () => {
  const model = state();
  const frozen = JSON.stringify(model);
  const map = new Map(catalog);
  map.delete('Mega');
  const check = (op, limit = rules) =>
    /** @type {{ ok:boolean; reason?: string }} */ (
      previewTransaction(model, replayOwnership(model, map), map, limit, op, now)
    );
  assert.match(check({ type: 'free-agent', drop: 'P', add: 'Ice' }).reason, /Other/);
  assert.match(check({ type: 'free-agent', drop: 'Q', add: 'A' }).reason, /current roster/);
  assert.match(check({ type: 'free-agent', drop: 'P', add: 'Illegal' }).reason, /legal/);
  assert.match(check({ type: 'free-agent', drop: 'P', add: 'A' }, { ...rules, pointCap: 8 }).reason, /cap/);
  assert.deepEqual(check({ type: 'free-agent', drop: 'P', add: 'A' }), { ok: true, before: 4, after: 9 });
  assert.deepEqual(check({ type: 'trade', partnerId: 'b', give: 'P', get: 'Mega' }), {
    ok: true,
    before: 4,
    after: 18,
    partnerBefore: 18,
    partnerAfter: 4,
  });
  assert.equal(check({ type: 'trade', partnerId: 'a', give: 'P', get: 'Mega' }).ok, false);
  assert.equal(JSON.stringify(model), frozen);
});
test('grace boundary permits explicitly effective seasonal moves instead of silently imposing a season-long ban', () => {
  const model = state();
  model.completedAt = new Date(now - 24 * 3600 * 1000).toISOString();
  const op = /** @type {const} */ ({ type: 'free-agent', drop: 'P', add: 'A' });
  assert.equal(transactionPhase(model.completedAt, now - 1), 'grace');
  assert.equal(transactionPhase(model.completedAt, now), 'season');
  const check = (week) => previewTransaction(model, replayOwnership(model, catalog), catalog, rules, op, now, week);
  assert.equal(check().ok, false);
  assert.equal(check(6).ok, true);
  assert.equal(check(7).ok, false);
  model.transactions = [
    { type: 'free-agent', drop: 'A', add: 'Q', addCost: 10, addSpecies: 'Q', at: model.completedAt },
  ];
  const result = check(6);
  assert.ok(result.ok === false);
  assert.match(result.reason, /re-sign.*dropped/);
});

test('legacy lineup repair drops only proven departures; a form without an acquisition price is not a free slot', () => {
  const model = state();
  model.battleSix = ['P', 'legacy-note'];
  model.transactions = [{ type: 'free-agent', drop: 'P', add: 'Missing', at: new Date(now).toISOString() }];
  const restored = migrateState(model, cfg);
  assert.deepEqual(restored.battleSix, ['legacy-note']);
  const ledger = replayOwnership(restored, new Map());
  assert.equal(ledger.terms.get('Missing').cost, null);
  const preview = previewTransaction(
    restored,
    ledger,
    catalog,
    rules,
    { type: 'trade', partnerId: 'b', give: 'Missing', get: 'Mega' },
    now
  );
  assert.ok(preview.ok === false);
  assert.match(preview.reason, /price is unknown/);
});

test('split rules permit a free Mega while another coach owns base, but strict rules do not', () => {
  const model = state();
  model.picks[1] = {...model.picks[1],pokemonId:'Heatran',species:'Heatran'};
  const rows = new Map([...catalog,['Mega Heatran',row('Mega Heatran','Heatran',18)]]);
  const op = /** @type {const} */ ({type:'free-agent',drop:'P',add:'Mega Heatran'});
  const check = (policy) => previewTransaction(model,replayOwnership(model,rows),rows,{...rules,megaOwnership:policy},op,now);
  assert.equal(check('split').ok,true);
  const strict = check('species');
  assert.ok(strict.ok === false);
  assert.match(strict.reason,/Other/);
  model.picks[1] = {...model.picks[1], round:2, coachId:'a'};
  assert.equal(check('split').ok,false);
});

test('free agency uses the exact form unless the league configured a shared lock', () => {
  const model = state();
  model.picks[1] = {...model.picks[1], pokemonId:'Arcanine-Hisui', species:'Arcanine', cost:12};
  const rows=new Map([...catalog,['Arcanine-Hisui',row('Arcanine-Hisui','Arcanine',12)],['Arcanine',row('Arcanine','Arcanine',11)]]);
  const ledger=replayOwnership(model,rows);
  const action=/** @type {const} */ ({type:'free-agent',drop:'P',add:'Arcanine'});
  assert.deepEqual(previewTransaction(model,ledger,rows,{...rules,regionalOwnership:'split'},action,now),{ok:true,before:4,after:11});
  assert.equal(previewTransaction(model,ledger,rows,{...rules,regionalOwnership:'species'},action,now).ok,false);
});

test('log an opponent free agent and opponent-only trade without charging the owner or rewriting picks', () => {
  const model=state();
  model.coaches.push({id:'c',name:'Third'});
  model.picks.push({coachId:'c',round:1,pokemonId:'Q',species:'Q',cost:10});
  const snapshot=structuredClone(model.picks);
  const move=/** @type {const} */ ({type:'free-agent',coachId:'b',drop:'Mega',add:'A'});
  const reason = result => 'reason' in result ? result.reason : '';
  const check=(op,limit=rules)=>previewTransaction(model,replayOwnership(model,catalog),catalog,limit,op,now);
  assert.equal(check(move).ok,true);
  assert.equal(check({...move,coachId:'missing'}).ok,false);
  model.transactions.push({...move,addCost:9,addSpecies:'A',at:new Date(now).toISOString()});
  const roster=replayOwnership(model,catalog).rosters;
  assert.deepEqual(roster,{a:['P'],b:['A'],c:['Q']});
  const trade={type:'trade',coachId:'b',partnerId:'c',give:'A',get:'Q'};
  assert.equal(check(trade).ok,true);
  assert.match(reason(check({...trade,get:'P'})),/one Pok/);
  assert.match(reason(check({type:'free-agent',coachId:'b',drop:'A',add:'Ice'},{...rules,freeAgentLimit:1})),/limit/);
  assert.equal(check({type:'free-agent',coachId:'a',drop:'P',add:'Mega'},{...rules,freeAgentLimit:1}).ok,true);
  model.transactions.push({type:'trade',userId:'b',partnerId:'c',give:'A',get:'Q',at:new Date(now).toISOString()});
  const restored=importFullBackup(JSON.parse(JSON.stringify(exportFullBackup(model))),cfg).state;
  assert.deepEqual(restored.picks,snapshot);
  assert.deepEqual(replayOwnership(restored,catalog).rosters,{a:['P'],b:['Q'],c:['A']});
});
