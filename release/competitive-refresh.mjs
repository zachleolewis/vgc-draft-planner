import { pullRankings, verifyRankings } from './ranking-feed.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { pullTournaments, validId, windowDays } from './tournament-feed.mjs';

export const approval = 'limitless-md-cbd-set-sample-v1';
export const publicBackup = 'https://zachleolewis.github.io/vgc-draft-planner/assets/feeds-latest.json';
const ids = ['garchomp','pelipper','gengar','heatran','tatsugiri'];
const categories = ['move','held_item','ability','stat_alignment','stat_points','teammate'];
const names = /^[\p{L}\p{N}][\p{L}\p{N} .,'’()\-–+/:♀♂]{0,79}$/u;
const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v??'') && Number.isFinite(Date.parse(v));
const finite = (v,max) => typeof v === 'number' && Number.isFinite(v)&&v>=0&&v<=max;
const whole = (v,max) => finite(v,max)&&Number.isSafeInteger(v);
const day = 86400000;

export async function readJson(url,request=fetch) {
  const response = await request(url,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(18000),
    headers:{Accept:'application/json','User-Agent':'VGC-Draft-Planner/2 (public evidence summary)'}});
  if (!response.ok || !response.body || !/application\/json/i.test(response.headers.get('content-type')??''))
    throw Error('Provider returned unusable HTTP '+response.status);
  const buffer=[]; let size=0;
  for await (const bytes of response.body) {
    if ((size+=bytes.length)>4*1024*1024) throw Error('Provider response exceeded size limit');
    buffer.push(bytes);
  }
  return JSON.parse(Buffer.concat(buffer).toString('utf8'));
}

function sampleDay(body,id,now) {
  const row=body?.daily?.[0];
  const parts=/^(\d{2})_(\d{2})_(\d{4})$/.exec(row?.date??'');
  const date=parts&&[parts[3],parts[2],parts[1]].join('-');
  const days=[now.toISOString().slice(0,10),new Date(now-day).toISOString().slice(0,10)];
  if (body.showdownId!==id||body.format!=='Doubles'||body.daily?.length!==1||!days.includes(date)||!/^M\d+$/.test(row.season)||!Array.isArray(row.rows))
    throw Error('Wrong in-game sample identity or date');
  const summaries={};
  for (const category of categories) {
    const top=row.rows.filter(r=>r.category===category&&Number(r.rank)===1);
    const hit=top[0];
    const points=[hit?.hp_points,hit?.attack_points,hit?.defense_points,hit?.sp_atk_points,hit?.sp_def_points,hit?.speed_points];
    const label=category==='stat_points'&&points.every(n=>n!=null&&n!==''&&whole(Number(n),32)) ? points.join('/') : hit?.name;
    if (top.length===1 && names.test(label??'')&&finite(hit.percentage_value,100)&&hit.percentage_value>0)
      summaries[category]={name:label,pct:hit.percentage_value};
  }
  if (!summaries.move||!summaries.held_item) throw Error('Incomplete in-game sample');
  return {id,date,season:row.season,summaries};
}

async function pullInGame({read,pause,now}) {
  const observations=[];
  for (const id of ids) {
    if (observations.length) await pause(800);
    observations.push(sampleDay(await read('https://championsbattledata.com/api/battle/Doubles/'+id+'?days=1'),id,now));
  }
  const {date,season}=observations[0];
  if (observations.some(o=>o.date!==date||o.season!==season)) throw Error('Inconsistent in-game dates');
  return {generated:date,season,observations:observations.map(({id,summaries})=>({id,summaries}))};
}

export function validateBackup(raw,rows,now) {
  if (raw?.version!==1) throw Error('Unsupported competitive data version');
  const validRows=new Set(rows.map(r=>r.id));
  const output={version:1,tournament:null,inGame:null};
  const t=raw.tournament;
  if (t) {
    if (!Array.isArray(t.cohorts)||t.cohorts.length>20||!t.cohorts.length||!Number.isFinite(Date.parse(t.checkedAt))||Date.parse(t.checkedAt)>now)
      throw Error('Invalid prior tournament snapshot');
    const seen=new Set();
    const cohorts=t.cohorts.map(c=>{
      const ts=Date.parse(c.startsAt), capture=Date.parse(c.capturedAt);
      if (!validId(c.id)||seen.has(c.id)||c.regulation!=='M-D'||c.coverage!=='complete-forms'||c.finished!==true||
          !Number.isFinite(ts)||!Number.isFinite(capture)||ts>capture||capture>now||!whole(c.teams,500)||c.teams<12||
          !c.pokemon||Array.isArray(c.pokemon)||Object.keys(c.pokemon).length>rows.length)
        throw Error('Invalid prior event');
      seen.add(c.id);
      const pokemon=Object.fromEntries(Object.entries(c.pokemon).map(([id,p])=>{
        if (!validRows.has(id)||!whole(p?.count,c.teams)||p.count<1||
           (p.w!==null&&!finite(p.w,100))||(p.ws!==null&&!whole(p.ws,250000))||
           ((p.w===null)!==(p.ws===null))||p.ws===0) throw Error('Invalid prior form data');
        return [id,{count:p.count,u:100*p.count/c.teams,w:p.w,ws:p.ws}];
      }));
      if (Object.values(pokemon).reduce((n,p)=>n+p.count,0)!==6*c.teams) throw Error('Prior totals do not reconcile');
      return {id:c.id,startsAt:c.startsAt,capturedAt:c.capturedAt,teams:c.teams,pokemon,
        regulation:'M-D',coverage:'complete-forms',finished:true,endedAt:null,battles:0};
    });
    output.tournament={checkedAt:t.checkedAt,cohorts,held:t.held===true};
  }
  const g=raw.inGame;
  if (g) {
    if (!validDate(g.generated)||Date.parse(g.generated)>now||!/^M\d+$/.test(g.season)||
        !Array.isArray(g.observations)||g.observations.length!==ids.length||
        new Set(g.observations.map(o=>o.id)).size!==ids.length) throw Error('Invalid prior in-game sample');
    output.inGame={generated:g.generated,season:g.season,held:g.held===true,
      observations:g.observations.map(o=>{
        if (!ids.includes(o.id)||!o.summaries?.move||!o.summaries?.held_item) throw Error('Invalid prior subject');
        const summaries=Object.fromEntries(Object.entries(o.summaries).map(([k,p])=>{
          if (!categories.includes(k)||!names.test(p?.name??'')||!finite(p.pct,100)||!p.pct)
            throw Error('Invalid prior set sample');
          return [k,{name:p.name,pct:p.pct}];
        }));
        return {id:o.id,summaries};
      })};
  }
  if (raw.rankings) output.rankings=verifyRankings(raw.rankings,rows,now);
  return output;
}

export async function refreshCompetitive({consent, rankedConsent, rows, request=fetch, now=new Date(), pause=delay, backupUrl=publicBackup}) {
  if (consent!==approval) throw Error('Approve the documented competitive feed scope before network access');
  const read=url=>readJson(url,request);
  let previous={version:1,tournament:null,inGame:null};
  try { previous=validateBackup(await read(backupUrl),rows,now); } catch { /* first deploy or invalid/unavailable cache */ }
  const ranked=pullRankings({consent:rankedConsent,read,pause,rows,now,previous:previous.rankings});
  const [t,g]=await Promise.allSettled([
    pullTournaments({read,pause,now,rows,previous:previous.tournament}),
    pullInGame({read,pause,now}),
  ]);
  const {rankings,warnings}=await ranked;
  const pick=(result,key)=>{
    if (result.status==='fulfilled') { warnings.push(...(result.value.warnings??[])); return {...result.value,held:false}; }
    warnings.push(key+' held: '+result.reason?.message);
    if (!previous[key]) throw Error(key+' refresh failed with no verified last-good data: '+result.reason?.message);
    return {...previous[key],held:true};
  };
  let tournament=pick(t,'tournament');
  const inGame=pick(g,'inGame');
  if (previous.inGame && inGame.generated<previous.inGame.generated) {
    warnings.push('In-game source returned an earlier date; kept last-good sample');
    return { ...validateBackup({version:1,tournament,inGame:{...previous.inGame,held:true},rankings},rows,now),warnings };
  }
  if (tournament.held && !tournament.cohorts.some(c=>now-Date.parse(c.startsAt)<=windowDays*day))
    warnings.push('Held tournaments are outside the scoring window');
  return {...validateBackup({version:1,tournament,inGame,rankings},rows,now),warnings};
}
