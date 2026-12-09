const assert=require('node:assert/strict');
const test=require('node:test');
const {format,launch,listedPublicGame,parseGame,aggregateSets,smogonTarget,parseSmogonUsage,
  runReplayPilot,readPublic,UpstreamError}=require('../scripts/ranked-pilot-core.mjs');
const {formResolver}=require('../release/tournament-feed.mjs');

const names=['Heatran','Garchomp','Regice','Gallade','Primarina','Scrafty','Vanilluxe','Latios',
  'Pelipper','Incineroar','Rillaboom','Farigiraf'];
const rows=names.map(id=>({id,n:id,s:id,sd:id.toLowerCase(),i:'',l:1}));
rows.push({id:'Mega Heatran',n:'Mega Heatran',s:'Heatran',sd:'heatranmega',i:'Heatranite',l:1});
const resolve=formResolver(rows);
const epoch=launch+86400, bounds={start:epoch-10,end:epoch+600};
const parent=format+'-1234567001';
const publicMeta=(id,t=epoch+300,rating=null)=>({id,private:0,password:null,uploadtime:t,rating});
function sheet(ids,held){
  return ids.map((id,i)=>'Nick'+i+'|'+id+'|'+(held[id]??'')+'|ability|protect,othermove|||||||').join(']');
}
const a=sheet(names.slice(0,6),{Heatran:'Heatranite'});
const b=sheet(['Heatran',...names.slice(7)],{Heatran:'Shuca Berry'});
function synthetic(n,{slot='alpha',rated=n===2,root=parent,base=1234567100,team=a,both=true,result=true}={}){
  const id=format+'-'+(base+n);
  const row=publicMeta(id,epoch+220+n,rated?1300:null);
  const alpha=slot==='alpha', first=alpha?'Alpha Test':'Beta Test', second=alpha?'Beta Test':'Alpha Test';
  const day=epoch+n*60;
  return {row,replay:{...row,formatid:format,log:[
    '|t:|'+day,'|rated|','|player|p1|'+first,'|player|p2|'+second,
    '|uhtml|bestof|<h2><strong>Game '+n+'</strong> of <a href="/game-bestof3-'+root+'">a best-of-3</a></h2>',
    '|showteam|p1|'+(alpha?team:b),...(both?['|showteam|p2|'+(alpha?b:team)]:[]),
    '|turn|1',...(result?['|win|Alpha Test']:['|tie']),
  ].join('\n')}};
}
const parsed=(r)=>parseGame(r.row,r.replay,resolve,bounds);

test('rated open sheets separate Mega by held stone, including without Mega activation',()=>{
  const g=parsed(synthetic(1)).game;
  assert.ok(g);
  assert.ok(g.sides.get('alphatest').ids.includes('Mega Heatran'));
  assert.ok(g.sides.get('betatest').ids.includes('Heatran'));
  assert.equal(g.rated,false);
});

test('private, wrong regulation, unrated, missing sheets or missing result are never accepted',()=>{
  const {row,replay}=synthetic(2);
  assert.equal(listedPublicGame({...row,private:1}),false);
  assert.equal(listedPublicGame({...row,password:'do-not-follow'}),false);
  assert.equal(parseGame(row,{...replay,private:1},resolve,bounds).rejected,'identity_or_privacy');
  assert.equal(parseGame(row,{...replay,formatid:'gen9championsvgc2026regmcbo3'},resolve,bounds).rejected,'identity_or_privacy');
  assert.equal(parseGame(row,{...replay,log:replay.log.replace('|rated|\n','')},resolve,bounds).rejected,'unrated_log');
  assert.equal(parsed(synthetic(2,{both:false})).rejected,'missing_open_team_sheets');
  assert.equal(parsed(synthetic(2,{result:false})).rejected,'no_verified_game_result');
  assert.equal(parseGame(row,{...replay,log:replay.log.replace('|t:|'+(epoch+120),'|t:|1')},resolve,bounds).rejected,'outside_battle_window');
  assert.equal(parseGame(row,{...replay,log:replay.log.replace('/game-bestof3-','https://outside.example/')},resolve,bounds).rejected,'missing_or_conflicting_parent');
});
test('completed sets deduplicate games and accept swapped sides; numerators and denominators reconcile',()=>{
  const g1=parsed(synthetic(1)).game, g2=parsed(synthetic(2,{slot:'beta'})).game;
  const v=aggregateSets([g2,g1,g2]);
  assert.equal(v.acceptedSets,1);
  assert.equal(v.acceptedGames,2);
  assert.equal(v.teamDenominator,2);
  assert.equal(v.rejected.duplicate_replay_id,1);
  assert.equal(v.rows.reduce((a,r)=>a+r.teamRegistrations,0),12);
  assert.equal(v.rows.reduce((a,r)=>a+r.setWins,0),6);
  const h=v.rows.find(x=>x.id==='Mega Heatran');
  assert.equal(h.setWins,1);
  assert.equal(h.registrationPct,50);
  assert.equal(h.setWinPct,null,'tiny samples never receive a published win percent');
  assert.doesNotMatch(JSON.stringify(v),/alpha|beta|1234567|nick/i);
});
test('BO3 2–1 joins through real numbered series; unanchored, truncated or changed teams are discarded',()=>{
  const g1=parsed(synthetic(1)).game,g2=parsed(synthetic(2)).game;
  const g3=parsed(synthetic(3)).game;
  const m=aggregateSets([g1,{...g2,winner:'betatest'},g3]);
  assert.equal(m.acceptedSets,1);
  assert.equal(m.acceptedGames,3);
  assert.equal(aggregateSets([g1,g3]).acceptedSets,0);
  assert.equal(aggregateSets([g2,g3]).acceptedSets,0);
  assert.equal(aggregateSets([g1,g2,g3]).acceptedSets,0);
  assert.equal(aggregateSets([g1,{...g2,rated:false}]).acceptedSets,0);
  const changed=parsed(synthetic(2,{team:sheet(names.slice(0,6),{Heatran:'Shuca Berry'})})).game;
  assert.equal(aggregateSets([g1,changed]).acceptedSets,0);
});
test('Smogon monthly input is format-pinned, preserves reported denominators, and exposes no win rate',()=>{
  const text='Total battles: 1000\nAvg. weight/team: 0.38\n| Rank | Pokemon | Usage % | Raw | % | Real | % |\n'
    +'| 1 | Heatran-Mega | 45.00% | 800 | 40% | 450 | 45% |\n'
    +'| 2 | Heatran | 25% | 510 | 25.5% | 200 | 20% |\n';
  const m=smogonTarget('2026-12'), arc=smogonTarget('2026-11');
  assert.match(m.url,/2026-12\/gen9championsvgc2026regmdbo3-1760/);
  assert.match(arc.url,/2026-11\/gen9championsvgc2026regmcbo3-1760/);
  const r=parseSmogonUsage(text,m,rows);
  assert.equal(r.totalBattles,1000);
  assert.equal(r.matchedForms,2);
  assert.equal(r.rows[0].id,'Mega Heatran');
  assert.equal(r.rows[0].rawTeamRegistrations,800);
  assert.equal(r.rows[0].winPct,null);
  assert.throws(()=>parseSmogonUsage('<html>Invalid</html>',m,rows));
  assert.throws(()=>parseSmogonUsage(text.replace('800','3000'),m,rows));
  assert.throws(()=>smogonTarget('../'));
});

test('replay adapter stays bounded, skips private before fetch, and backs off on 429',async()=>{
  const a=synthetic(1), b=synthetic(2);
  const privateRow={...a.row,id:format+'-1234567544',private:1};
  const urls=[], waits=[];
  const result=await runReplayPilot({rows,now:new Date((epoch+350)*1000),limit:10,pages:1,days:7,
    pause:async n=>{waits.push(n);},read:async url=>{
      urls.push(url);
      if(url.includes('search.json')) return [a.row,privateRow,b.row];
      if(url.includes(b.row.id)) return b.replay;
      return a.replay;
    }});
  assert.equal(result.acceptedSets,1);
  assert.equal(result.httpRequests,3);
  assert.deepEqual(waits,[1100,1100]);
  assert.ok(urls.every(u=>!u.includes(privateRow.id)));
  assert.doesNotMatch(JSON.stringify(result),/alpha|beta|1234567|nick/i);
  const held=await runReplayPilot({rows,now:new Date((epoch+350)*1000),limit:10,pages:1,
    pause:async()=>{},read:async url=>{
      if(url.includes('search.json')) return [b.row,a.row];
      throw new UpstreamError(429);
    }});
  assert.equal(held.status,'upstream_blocked');
  assert.equal(held.httpRequests,2);
  assert.equal(held.diagnostics.replay_http_429,1);
  await assert.rejects(()=>readPublic('https://not-used.example',{fetcher:async()=>new Response('<html>',{headers:{'content-type':'text/html'}})}),/Unexpected response/);
});
