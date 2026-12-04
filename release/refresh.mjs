import { setTimeout as delay } from 'node:timers/promises';

export const terms = 'https://championsbattledata.com/api-rules/';
export const species = ['garchomp', 'pelipper', 'gengar'];
export const approval = 'cbd-doubles-top-move-v1';
const byteLimit = 2 * 1024 * 1024;

export function parseObservation(body, id, now) {
  const day = body?.daily?.[0];
  if (!species.includes(id) || body?.showdownId !== id || body.format !== 'Doubles' || body.daily?.length !== 1 || !day)
    throw new Error('Unexpected species, format or daily coverage for ' + id);
  const parts = /^(\d{2})_(\d{2})_(\d{4})$/.exec(day.date);
  const date = parts && [parts[3], parts[2], parts[1]].join('-');
  // The provider returns its newest published day, which may lag UTC midnight.
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  if ((date !== today && date !== yesterday) || !/^M\d+$/.test(day.season))
    throw new Error('Stale or unexpected source period for ' + id);
  const top = Array.isArray(day.rows) ? day.rows.filter((r) => r?.category === 'move' && Number(r.rank) === 1) : [];
  const move = top[0]?.name;
  const pct = top[0]?.percentage_value;
  if (
    top.length !== 1 ||
    typeof move !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9 .'-]{0,49}$/.test(move) ||
    typeof pct !== 'number' ||
    !Number.isFinite(pct) ||
    pct <= 0 ||
    pct > 100
  )
    throw new Error('Invalid leading move for ' + id);
  return { id, date, season: day.season, move, pct };
}

async function boundedJson(response) {
  if (!response.ok) throw new Error('Battle data returned HTTP ' + response.status);
  if (!/application\/json/i.test(response.headers.get('content-type') || '') || !response.body)
    throw new Error('Expected a JSON response');
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > byteLimit) throw new Error('Response exceeded the size limit');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// All observations must validate before the Vite build can generate an artifact.
export async function refresh({ consent, request = fetch, now = new Date(), pause = delay }) {
  if (consent !== approval) throw new Error('Confirm the documented source scope with PUBLIC_DATA_APPROVAL');
  const observations = [];
  for (const id of species) {
    if (observations.length) await pause(800);
    const response = await request('https://championsbattledata.com/api/battle/Doubles/' + id + '?days=1', {
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(30000),
      headers: { Accept: 'application/json', 'User-Agent': 'VGC-Draft-Planner/1 (daily public summary)' },
    });
    observations.push(parseObservation(await boundedJson(response), id, now));
  }
  if (new Set(observations.map(({ date, season }) => date + ':' + season)).size !== 1)
    throw new Error('Inconsistent source dates or seasons');
  return observations;
}
