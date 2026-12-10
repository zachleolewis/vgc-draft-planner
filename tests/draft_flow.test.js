'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { editFlowOptions, flowOptions, flowLiveContext, flowAvailability, flowRecommendations, makeFlowOption, normalizeDraftFlow } = require('../src/lib/draftFlow.ts');
const { defaultState, migrateState, exportFullBackup, importFullBackup } = require('../src/lib/migrate.ts');

/** @typedef {import('../shared/types.ts').CompactRow} Row */
/** @param {string} pokemonId @returns {import('../shared/types.ts').DraftFlowOption} */
function choice(pokemonId) { return { kind:'pick', id:'option-' + pokemonId, pokemonId }; }
/** @param {string} id @param {number} c @param {string} [roles] @param {string[]} [types] @param {Partial<Row>} [fields] */
function mon(id, c, roles = '', types = ['Normal'], fields = {}) {
  return /** @type {Row} */ ({ id, s:id, n:id, c, l:1, roles, types, ...fields });
}
/** @typedef {import('../src/lib/draftFlow.ts').FlowContext} FlowCtx */
/** @param {Row[]} rows @param {Partial<FlowCtx>} [extra] @returns {FlowCtx} */
function ctx(rows, extra = {}) {
  return { rows, pointCap:115, pickCount:3, path:[], ...extra };
}
/** @param {string} coachId @param {string} pokemonId @param {string} species @param {number} round */
function livePick(coachId, pokemonId, species, round) {
  return { coachId, pokemonId, species, round, cost:8 };
}

test('ranked alternatives are uncapped and reordered without changing branch identity', () => {
  const longOrder = Array.from({length:32}, (_, index) => choice('p' + index));
  const opening = editFlowOptions(undefined, [], 1, longOrder);
  const parent = editFlowOptions(opening, ['p7'], 2, [choice('setter')]);
  const reversed = editFlowOptions(parent, [], 1, [...longOrder].reverse());
  assert.equal(flowOptions(reversed, [], 1).options.length, 32);
  assert.equal(flowOptions(reversed, [], 1).options.at(-1).id, 'option-p0');
  assert.deepEqual(flowOptions(reversed, ['p7'], 2).options, [choice('setter')]);
  assert.equal(flowOptions(reversed, ['p6'], 2).sourcePath, null);
});

test('round-specific overrides inherit the most specific path, including an intentional empty round', () => {
  let plan = editFlowOptions(undefined, [], 4, [choice('shared')]);
  plan = editFlowOptions(plan, ['anchor'], 4, [choice('path-default')]);
  plan = editFlowOptions(plan, ['anchor','partner'], 4, []);
  assert.deepEqual(flowOptions(plan, ['anchor','partner','other'], 4), {options:[],sourcePath:['anchor','partner'],isOverride:false});
  assert.deepEqual(flowOptions(plan, ['second','partner','other'], 4).options, [choice('shared')]);
  assert.deepEqual(flowOptions(plan, ['anchor','partner'], 4).sourcePath, ['anchor','partner']);
  const restored = editFlowOptions(plan, ['anchor','partner'], 4, null);
  assert.deepEqual(flowOptions(restored, ['anchor','partner'], 4).options, [choice('path-default')]);
  assert.equal(flowOptions(plan, ['anchor','partner'], 4).options.length, 0);
});

test('the path follows exact drafted forms and does not switch on an opponent snipe; undo derives previous path', () => {
  const coaches = [{id:'them',name:'Away'}, {id:'me',name:'Home'}];
  const picks = [livePick('them','anchor','Anchor',1),livePick('me','mega','Different',1),
    livePick('me','speed','Speed',2),livePick('them','alt','Alternate',2)];
  const state = {mode:/** @type {const} */ ('live'), coaches, userIndex:1, picks};
  assert.deepEqual(flowLiveContext(state), {path:['mega','speed'], takenIds:['anchor','alt'], takenSpecies:['Anchor','Alternate'], round:3});
  assert.deepEqual(flowLiveContext({...state,picks:picks.slice(0,2)}).path,['mega']);
  assert.deepEqual(flowLiveContext({...state,mode:'pre-draft'}),{path:[],takenIds:[],takenSpecies:[],round:1});
  assert.deepEqual(flowLiveContext({...state,picks:picks.slice(0,1)}).path,[]);
});

test('reserves the exact cheapest remaining distinct legal species, excluding alternate forms', () => {
  const rows = [mon('A',7),mon('A-mega',1,'',['Normal'],{s:'A'}),mon('B',8),mon('C',9),mon('Illegal',1,'',['Normal'],{l:0})];
  const over = flowAvailability('A',ctx(rows,{pointCap:23}));
  assert.match(over.reason,/Too few points/);
  assert.deepEqual([over.pointsLeft,over.reserve],[16,17]);
  assert.equal(flowAvailability('A',ctx(rows,{pointCap:24})).reason,null);
  assert.match(flowAvailability('A-mega',ctx(rows,{takenIds:['A']})).reason,/Drafted by another coach/);
  assert.match(flowAvailability('A-mega',ctx(rows,{takenSpecies:['A']})).reason,/Drafted by another coach/);
  assert.match(flowAvailability('A-mega',ctx(rows,{path:['A']})).reason,/already on this path/);
  assert.match(flowAvailability('A',ctx(rows,{takenIds:['C']})).reason,/unique species/);
  assert.match(flowAvailability('A',ctx(rows,{path:['unknown']})).reason,/missing/);
  assert.match(flowAvailability('C',ctx(rows,{path:['A'],takenIds:['A-mega']})).reason,/earlier pick/);
});

test('filtered recommendations use path context, shortlist eligibility and board-search predicates without reading score', () => {
  const rows = [mon('Snow',7,'Snow setter',['Ice']), mon('Rain',7,'Rain setter',['Water']),
    mon('Snow payoff',12,'Snow beneficiary',['Ice']),mon('Rain payoff',12,'Rain beneficiary',['Water']),
    mon('Catalog-only',9,'Snow beneficiary',['Ice']),mon('Other',2,'',['Fire'])];
  const input = ctx(rows,{roleChains:{'Snow beneficiary':['Catalog-only','Snow payoff']},
    watchlist:['Snow payoff','Rain payoff'],goals:[]});
  const filter = {maxCost:12,shortlistOnly:true};
  assert.equal(flowRecommendations(filter,{...input,path:['Snow']})[0].row.id,'Snow payoff');
  assert.equal(flowRecommendations(filter,{...input,path:['Rain']})[0].row.id,'Rain payoff');
  assert.match(flowRecommendations(filter,{...input,path:['Rain']})[0].reasons[0],/Rain pairing/);
  assert.deepEqual(flowRecommendations({...filter,query:'type: water'},{...input,path:['Snow']}).map(x=>x.row.id), ['Rain payoff']);
  assert.deepEqual(flowRecommendations({...filter,maxCost:11},{...input,path:['Snow']}), []);
  assert.deepEqual(flowRecommendations({role:'Snow beneficiary',shortlistOnly:true},input).map(x=>x.row.id),['Catalog-only','Snow payoff']);
  assert.deepEqual(flowRecommendations({role:'Snow beneficiary',shortlistOnly:true},{...input,roleChains:{}}),[]);
  assert.deepEqual(flowRecommendations({query:'ability:'},input), []);
  assert.deepEqual(flowRecommendations({query:'sort:cost'},input), []);
});

test('a two-Mega combination is not offered as a working weather pairing', () => {
  const rows = [mon('Froslass-Mega',18,'Snow setter',['Ice']),mon('Camerupt-Mega',7,'Snow beneficiary',['Ground']),mon('Ordinary',9,'Snow beneficiary',['Ice'])];
  const result=flowRecommendations({role:'Snow beneficiary'},ctx(rows,{path:['Froslass-Mega']}));
  assert.equal(result[0].row.id,'Ordinary');
  assert.match(result[0].reasons[0],/Snow pairing/);
  assert.ok(!result[1].reasons.some(reason=>reason.includes('pairing')));
});

test('serialization preserves filters, absent form IDs, legacy shortlist order and explicit empty branches', () => {
  const state = defaultState();
  const filter = makeFlowOption({kind:'filter',filter:{role:'Snow setter',shortlistOnly:true,query:'type: ice',maxCost:15}});
  state.draftFlow = editFlowOptions(state.draftFlow,[],1,[choice('missing-form'),filter]);
  state.draftFlow = editFlowOptions(state.draftFlow,['missing-form'],2,[]);
  state.roleChains = { 'Snow setter':['second','first'] };
  state.watchlist = ['unassigned'];
  state.interestPool = { first:'favorite' };
  assert.deepEqual(migrateState(state).draftFlow,state.draftFlow);
  const payload = JSON.parse(JSON.stringify(exportFullBackup(state)));
  const imported = importFullBackup(payload).state;
  assert.deepEqual(imported.draftFlow,state.draftFlow);
  assert.deepEqual(imported.roleChains,state.roleChains);
  assert.deepEqual(imported.watchlist,state.watchlist);
  assert.deepEqual(imported.interestPool,state.interestPool);
});

test('malformed imports neither create wrong branches nor quietly relax invalid filters', () => {
  const normalized = normalizeDraftFlow({branches:[
    {path:['future'],round:1,options:[choice('B')]},
    {path:[],round:2,options:[{id:'f',kind:'filter',filter:{maxCost:-1}}]},
    {path:[],round:1,options:[choice('A'),choice('A'),{kind:'pick',id:'option-A',pokemonId:'B'}]},
  ]});
  assert.deepEqual(normalized.branches.map(x=>x.round),[1]);
  assert.deepEqual(normalized.branches[0].options.map(x=>x.id),['option-A','option-A-2']);
  assert.deepEqual(normalizeDraftFlow(normalized),normalized);
});

test('flow separates an opposing Mega claim from the same species roster limit', () => {
  const rows = [mon('Heatran',18), mon('Mega Heatran',18,'',['Fire'],{s:'Heatran'}),mon('filler',1)];
  const base = ctx(rows,{megaOwnership:'split',takenIds:['Heatran'],pickCount:2});
  assert.equal(flowAvailability('Mega Heatran',base).reason,null);
  assert.match(flowAvailability('Mega Heatran',{...base,megaOwnership:'species'}).reason,/another coach/);
  assert.match(flowAvailability('Mega Heatran',{...base,path:['Heatran'],takenIds:[]}).reason,/already on this path/);
  assert.match(flowAvailability('Mega Heatran',{...base,takenIds:['Mega Heatran']}).reason,/another coach/);
});

test('split genders count as different roster slots for completion', () => {
  const rows = [mon('Indeedee',16),mon('Indeedee-F',14,'',['Normal'],{s:'Indeedee'})];
  const base = ctx(rows,{formOwnership:{genderOwnership:'split'},pointCap:30,pickCount:2});
  assert.deepEqual(flowAvailability('Indeedee',base),{reason:null,pointsLeft:14,reserve:14});
  assert.equal(flowAvailability('Indeedee-F',{...base,path:['Indeedee']}).reason,null);
  assert.match(flowAvailability('Indeedee',{...base,formOwnership:{genderOwnership:'species'}}).reason,/Too few/);
});

test('opponent regional and alternate forms leave siblings in the flow and budget', () => {
  const rows=[mon('Arcanine',11),mon('Arcanine-Hisui',12,'',['Fire'],{s:'Arcanine'}),
    mon('Rotom-Heat',12,'',['Fire'],{s:'Rotom'}),mon('Rotom-Wash',14,'',['Water'],{s:'Rotom'})];
  const base=ctx(rows,{takenIds:['Arcanine-Hisui','Rotom-Heat'],pointCap:25,pickCount:2,
    formOwnership:{regionalOwnership:'split',otherFormOwnership:'split'}});
  assert.deepEqual(flowAvailability('Arcanine',base),{reason:null,pointsLeft:14,reserve:14});
  assert.equal(flowAvailability('Rotom-Wash',base).reason,null);
  assert.match(flowAvailability('Arcanine-Hisui',base).reason,/another coach/);
  assert.match(flowAvailability('Arcanine',{...base,formOwnership:{regionalOwnership:'species',otherFormOwnership:'split'}}).reason,/another coach/);
});
