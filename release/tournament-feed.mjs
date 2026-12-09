// Limitless open team sheets; never serialize players or their individual sheets.
export const source = 'limitlesstcg.com';
export const seeds = ['6aff0e979c256f7bbd23ff05','6b08bec1e0b5cca158bbe43f'];
export const windowDays = 28;
const day = 86400000;
const formatMD = /^(?:reg(?:ulation)?\s*(?:set\s*)?)?m\s*[-–/]?\s*d$/i;
const titleMD = /\b(?:champions|reg(?:ulation)?(?:\s+set)?)\s*[-: ]*\s*m\s*[-–/]?\s*d\b/i;
const titleOther = /\b(?:champions|reg(?:ulation)?(?:\s+set)?)\s*[-: ]*\s*m\s*[-–/]?\s*[abce-z]\b/i;
const series = new Map([
  [1468, /\bsitrus[-\s]+series\b/i],
  [1752, /\btenki.s cart weekly\b/i],
]);
export const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const norm = x => typeof x === 'string' ? x.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'') : '';
const api = 'https://play.limitlesstcg.com/api/tournaments';

export function eligible(event, now) {
  if (!event || !validId(event.id) || event.game !== 'VGC' || event.isPublic === false || event.multideck ||
      !Number.isSafeInteger(event.players) || event.players < 12 || event.players > 500 ||
      !Number.isFinite(Date.parse(event.date)) || now - Date.parse(event.date) < 0 ||
      now - Date.parse(event.date) > windowDays * day || Date.parse(event.date) < Date.parse('2026-12-03T02:00:00Z') - day)
    return false;
  const name = event.name ?? '';
  if (titleOther.test(name)) return false;
  if (formatMD.test(event.format ?? '')) return true;
  return event.format === 'CUSTOM' && titleMD.test(name) && Boolean(series.get(event.organizer?.id)?.test(name));
}

export function formResolver(rows) {
  const labels = new Map(), stones = new Map(), megaFamilies = new Set(), stoneItems = new Set();
  const add = (map, key, id) => {
    if (!key) return;
    map.set(key, !map.has(key) || map.get(key)?.id === id.id ? id : null);
  };
  for (const row of rows.filter(r=>r.l === 1 || r.md === 1)) {
    for (const key of [row.id,row.n,row.sd,...(row.sds??[])]) add(labels,norm(key),row);
    if (row.i && /mega/i.test(row.n)) {
      const base = norm(row.s), stone = norm(row.i);
      add(stones,base+'|'+stone,row); megaFamilies.add(base); stoneItems.add(stone);
    }
  }
  return (entry) => {
    const label = norm(entry?.name ?? entry?.pokemon);
    const id = norm(entry?.id);
    const item = norm(entry?.item);
    const named = labels.get(label), direct = labels.get(id);
    if (named && direct && named.s !== direct.s) return null;
    // The planner explicitly groups the three Mega Tatsugiri forms; base forms are not pooled this way.
    if (/^tatsugiri(curly|droopy|stretchy)(form)?$/.test(label) && item === 'tatsugirinite')
      return stones.get('tatsugiri|tatsugirinite')?.id ?? null;
    const row = direct ?? named;
    if (!row) return null;
    const base = norm(row.s);
    const byStone = stones.get(base+'|'+item);
    if (byStone) return /mega/i.test(row.n) && byStone.id !== row.id ? null : byStone.id;
    if (stoneItems.has(item)) return null;
    if (/mega/i.test(row.n)) return item ? null : row.id;
    if (megaFamilies.has(base) && !item) return null;
    return row.id;
  };
}
const validRecord = n => Number.isSafeInteger(n) && n >= 0;

export function aggregate(event, standings, resolve, now, regulation = 'M-D', admit = eligible) {
  if (!admit(event,now) || !Array.isArray(standings) || standings.length !== event.players) return null;
  const status = event.tournamentStatus ?? event.status;
  const finished = status != null ? /^(finished|completed)$/i.test(status) :
    now - Date.parse(event.date) >= 2 * day &&
    standings.every(p=>Number.isSafeInteger(p.placing)&&p.placing>0&&
      validRecord(p.record?.wins)&&validRecord(p.record?.losses)&&p.record.wins+p.record.losses>0);
  if (!finished) return null;
  const counts = new Map();
  const seen = new Set();
  let teams = 0;
  for (const p of standings) {
    const ids = Array.isArray(p.decklist) ? p.decklist.map(resolve) : [];
    if (ids.length !== 6 || ids.includes(null) || new Set(ids).size !== 6) continue;
    if (p.player != null && seen.has(p.player)) return null;
    if (p.player != null) seen.add(p.player);
    const wins = p.record?.wins, losses = p.record?.losses;
    const n = validRecord(wins)&&validRecord(losses)? wins+losses : 0;
    teams++;
    for (const id of ids) {
      const v = counts.get(id)??{count:0,wins:0,n:0};
      v.count++; if (n > 0) { v.wins+=wins; v.n+=n; }
      counts.set(id,v);
    }
  }
  if (teams < 12 || teams < standings.length * .8) return null;
  const pokemon = Object.fromEntries([...counts].sort(([a],[b])=>a.localeCompare(b)).map(([id,v])=>[id,{
    count:v.count,u:100*v.count/teams,w:v.n?100*v.wins/v.n:null,ws:v.n||null
  }]));
  return {id:event.id,regulation,startsAt:event.date,endedAt:null,finished:true,
    capturedAt:now.toISOString(),coverage:'complete-forms',teams,battles:0,pokemon};
}

export async function pullTournaments({read,pause,now,rows,previous}) {
  const [custom,md] = await Promise.all([read(api+'?game=VGC&format=CUSTOM&limit=80'),read(api+'?game=VGC&format=M-D&limit=40')]);
  if (!Array.isArray(custom)||!Array.isArray(md)) throw Error('Tournament discovery returned an invalid listing');
  const resolve = formResolver(rows);
  const cohorts = new Map((previous?.cohorts??[]).filter(c=>now-Date.parse(c.startsAt)<=windowDays*day).map(c=>[c.id,c]));
  const ids = [...new Set([...seeds,...[...custom,...md].filter(e=>eligible(e,now)&&now-Date.parse(e.date)>=2*day).map(e=>e.id)])]
    .filter(id=>!cohorts.has(id)).slice(0,8);
  const warnings=[];
  let validLookups=0;
  for (const id of ids) {
    try {
      await pause(650);
      const details=await read(api+'/'+id+'/details');
      if (details.id!==id || !eligible(details,now) || now-Date.parse(details.date)<2*day) { validLookups++; continue; }
      await pause(650);
      const standings=await read(api+'/'+id+'/standings');
      if (!Array.isArray(standings)) throw Error('Invalid standings');
      const c=aggregate(details,standings,resolve,now);
      validLookups++;
      if (c) cohorts.set(id,c);
      else warnings.push('Unverified standings or inadequate mapped coverage for '+id);
    } catch { warnings.push('Could not refresh event '+id); }
  }
  if (!cohorts.size || (ids.length && !validLookups)) throw Error('No verified tournament data recovered');
  return { checkedAt:now.toISOString(), cohorts:[...cohorts.values()].sort((a,b)=>b.startsAt.localeCompare(a.startsAt)).slice(0,20), warnings };
}
