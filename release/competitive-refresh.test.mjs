import assert from 'node:assert/strict';
import test from 'node:test';
import snapshot from './planner-snapshot.json' with {type:'json'};
import { aggregate,eligible,formResolver,seeds } from './tournament-feed.mjs';
import { approval,refreshCompetitive,publicBackup,validateBackup } from './competitive-refresh.mjs';
import { buildCatalog } from './catalog.mjs';
import { computeAllScores,DEFAULT_WEIGHTS } from '../shared/scoring.ts';

const now=new Date('2026-12-08T15:00:00Z');
const rows=snapshot.data;
const event={id:seeds[0],game:'VGC',name:'Sitrus-Series | Champions-MD | #85',
  date:'2026-12-02T23:00:00.000Z',format:'CUSTOM',organizer:{id:1468},players:12};
const other={...event,id:seeds[1],organizer:{id:1752},name:"Tenki's Cart Weekly #129 - Reg M-D",date:'2026-12-03T16:10:00.000Z'};
const team=[
  {name:'Heatran',item:'Heatranite'},{name:'Tatsugiri Droopy Form',item:'Tatsugirinite'},
  {name:'Latias',item:'Latiasite'},{name:'Latios',item:'Latiosite'},
  {name:'Garchomp',item:'Lum Berry'},{name:'Rillaboom',item:'Life Orb'},
];
const standings=Array.from({length:12},(_,i)=>({placing:i+1,player:'private-player-'+i,
  record:{wins:3,losses:2},decklist:team}));
const baseInGame=(id,date='08_12_2026')=>({showdownId:id,format:'Doubles',daily:[{date,season:'M9',rows:[
  {name:'Protect',rank:1,category:'move',percentage_value:90},{name:'Life Orb',rank:1,category:'held_item',percentage_value:40},
]}]});
const scope={rows,now,consent:approval,pause:async()=>{}};
const response=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json'}});
const request=(options={})=>async (url)=>{
  if(url===publicBackup)return options.previous ? response(options.previous) : response({},404);
  if(url.includes('limitlesstcg.com')){
    if(options.tFail)return response({},503);
    if(url.includes('limit='))return response([event,{...event,id:'000000000000000000000001',format:'M-C'}]);
    if(url.endsWith('details'))return response(url.includes(seeds[1])?other:event);
    return response(standings);
  }
  if(options.gFail)return response({},503);
  const id=new URL(url).pathname.split('/').at(-1);
  return response(baseInGame(id,options.inGameDate));
};

test('verified series and actual Mega stone aliases, never title-alone admission',()=>{
  assert.equal(eligible(event,now),true);
  assert.equal(eligible({...event,organizer:{id:999}},now),false);
  assert.equal(eligible({...event,format:'M-C'},now),false);
  assert.equal(eligible({...event,name:'Sitrus-Series REG M-C',format:'M-D'},now),false);
  const resolve=formResolver(rows);
  assert.equal(resolve({name:'Tatsugiri Stretchy Form', item:'Tatsugirinite'}),'Mega Tatsugiri');
  assert.equal(resolve({name:'Tatsugiri Stretchy Form', item:'Life Orb'}),null);
  assert.equal(resolve({name:'Heatran',item:'Heatranite'}),'Mega Heatran');
  assert.equal(resolve({name:'Heatran',item:'Life Orb'}),'Heatran');
  assert.equal(resolve({name:'Heatran'}),null);
  assert.equal(resolve({name:'Heatran',item:'Latiasite'}),null);
  assert.equal(aggregate(event,standings.slice(1),resolve,now),null);
  assert.equal(aggregate({...event,date:'2026-12-07T18:00:00Z'},standings,resolve,now),null);
});

test('feeds refresh independently, duplicate events do not inflate counts and backup is aggregate-only',async()=>{
  const result=await refreshCompetitive({...scope,request:request()});
  assert.equal(result.tournament.cohorts.length,2);
  assert.equal(result.tournament.cohorts[0].teams,12);
  assert.equal(result.inGame.observations.length,5);
  assert.doesNotMatch(JSON.stringify(result),/private-player|decklist|organizer/);
  const catalog=buildCatalog(result);
  assert.equal(catalog.data.find(r=>r.id==='Mega Heatran').c,18);
  const scores=computeAllScores(catalog.data,DEFAULT_WEIGHTS,'tournament',catalog.tournamentLenses,'M-D',true);
  for(const id of ['Mega Heatran','Mega Tatsugiri','Mega Latias','Mega Latios']){
    assert.ok(Number.isFinite(scores.get(id).balanced));
    assert.equal(scores.get(id).valueRank,null);
  }
  assert.equal(scores.get('Pikachu-Cosplay').balanced,null);
  const previous=structuredClone(result);
  previous.tournament.checkedAt='2026-12-07T15:00:00Z';previous.inGame.generated='2026-12-07';
  const noTour=await refreshCompetitive({...scope,request:request({previous,tFail:true})});
  assert.equal(noTour.tournament.held,true); assert.equal(noTour.tournament.checkedAt,previous.tournament.checkedAt);
  assert.equal(noTour.inGame.held,false);assert.equal(noTour.inGame.generated,'2026-12-08');
  const noGame=await refreshCompetitive({...scope,request:request({previous,gFail:true})});
  assert.equal(noGame.tournament.held,false);assert.equal(noGame.inGame.held,true);
  assert.equal(noGame.inGame.generated,previous.inGame.generated);
  assert.equal(noGame.tournament.cohorts.length,2);
  await assert.rejects(refreshCompetitive({...scope,request:request({gFail:true})}),/no verified last-good/);
  await assert.rejects(refreshCompetitive({...scope,consent:'',request:()=>{throw new Error('network should not be reached')}}),/documented/);
  assert.throws(()=>validateBackup({...result,tournament:{...result.tournament,cohorts:[result.tournament.cohorts[0],result.tournament.cohorts[0]]}},rows,now),/prior event/);
});

test('malformed, stale and cross-species responses never replace last good summaries',async()=>{
  const previous=await refreshCompetitive({...scope,request:request({inGameDate:'07_12_2026'})});
  const good=request({previous});
  async function reject(gengar){
    const result=await refreshCompetitive({...scope,request:url=>url.includes('/gengar?')?gengar():good(url)});
    assert.equal(result.inGame.generated,'2026-12-07');
    assert.equal(result.inGame.held,true);
    assert.equal(result.tournament.held,false);
  }
  await reject(()=>response(baseInGame('heatran')));
  await reject(()=>response(baseInGame('gengar','06_12_2026')));
  await reject(()=>new Response('<html>down</html>',{headers:{'content-type':'text/html'}}));
  await reject(()=>response({showdownId:'gengar',format:'Doubles',daily:[]}));
  await reject(()=>response(baseInGame('gengar','07_12_2026')));
});

import {acceptLadder,pullRankings,rankingApproval,verifyRankings} from './ranking-feed.mjs';
import {presencePercentiles,publicRanking} from '../shared/rankingEvidence.ts';

test('ordinal ranks validate format and never assign family results to Mega or base',async()=>{
  const fixtures=Array.from({length:100},(_,i)=>({id:'P'+i,n:'P'+i,s:'P'+i,sd:'p'+i}));
  fixtures.push({id:'Heatran',n:'Heatran',s:'Heatran',sd:'heatran'},
    {id:'Mega Heatran',n:'Mega Heatran',s:'Heatran',sd:'heatranmega',i:'Heatranite'});
  const blob={season:'M9',format:'Doubles',offset:0,count:101,total:101,rankings:[
    {position:1,showdownId:'heatran'},...fixtures.slice(0,100).map((r,i)=>({position:i+2,showdownId:r.sd}))]};
  const result=acceptLadder(blob,'current',fixtures,now);
  assert.equal(result.total,101);
  assert.equal(result.positions.Heatran,undefined);
  assert.equal(result.positions['Mega Heatran'],undefined);
  assert.equal(result.positions.P0,2);
  assert.throws(()=>acceptLadder({...blob,format:'Singles'},'current',fixtures,now));
  assert.throws(()=>acceptLadder({...blob,season:'M8'},'current',fixtures,now));
  assert.throws(()=>acceptLadder({...blob,rankings:blob.rankings.toReversed()},'current',fixtures,now));
  assert.equal(verifyRankings({current:{...result,positions:{...result.positions,Heatran:1}}},fixtures,now).current,null);
  const halted=await pullRankings({consent:'',read:()=>assert.fail(),rows:fixtures,now});
  assert.equal(halted.rankings,null);
  const held=await pullRankings({consent:rankingApproval,read:()=>{throw Error('unavailable')},
    pause:async()=>{},rows:fixtures,now,previous:{current:result,archive:{...result,season:'M8'}}});
  assert.equal(held.rankings.current.held,true);
  assert.deepEqual(held.rankings.current.positions,result.positions);
  assert.equal(held.rankings.archive.season,'M8');
});

test('same-format views combine ordinal signals only, preserve unknown and never borrow dates',async()=>{
  const data=await refreshCompetitive({...scope,request:request()});
  data.rankings={current:{season:'M9',total:100,positions:{Garchomp:10,Scrafty:80},checkedAt:now.toISOString(),held:false},
    archive:{season:'M8',total:100,positions:{Garchomp:40},checkedAt:now.toISOString(),held:false}};
  const catalog=buildCatalog(data), rows=catalog.data;
  const current=publicRanking(rows,catalog.config.competitiveRefresh,catalog.tournamentLenses,'current');
  const archive=publicRanking(rows,catalog.config.competitiveRefresh,catalog.tournamentLenses,'archive');
  const g=rows.find(x=>x.id==='Garchomp'), mega=rows.find(x=>x.id==='Mega Heatran');
  assert.equal(current.metrics(g,'combined').m,(current.metrics(g,'tournament').m+current.metrics(g,'smogon').m)/2);
  assert.equal(current.metrics(g,'smogon').w,null);
  assert.equal(current.metrics(g,'smogon').u,null);
  assert.equal(current.metrics(mega,'smogon').m,null);
  assert.notEqual(current.metrics(g,'smogon').m,archive.metrics(g,'smogon').m);
  assert.equal(archive.metrics(g,'tournament').m,null);
  assert.deepEqual([...presencePercentiles([{id:'a',usage:1},{id:'b',usage:1},{id:'c',usage:3}])],[['a',25],['b',25],['c',100]]);
  const score=(pool,weights)=>computeAllScores(pool,weights,'combined',catalog.tournamentLenses,'M-D',true,r=>current.metrics(r,'combined'));
  assert.equal(score(rows,{meta:0,performance:0,role:100,absolute:65}).get(g.id).balanced,null);
  const original=score(rows,DEFAULT_WEIGHTS).get(g.id).balanced;
  assert.equal(score(rows.map(r=>({...r,c:r.c==null?null:3*r.c})),DEFAULT_WEIGHTS).get(g.id).balanced,original);
});
