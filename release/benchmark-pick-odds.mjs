/** Deterministic policy benchmark on the public CTCL snapshot; no real coach decisions are used. */
import snapshot from './planner-snapshot.json' with { type: 'json' };
import { pickEvidence } from '../src/lib/pickEvidence.ts';
import { nextPickOdds } from '../src/lib/pickOdds.ts';

const models = ['ratio', 'reserve', 'frontier', 'blend'];
const catalog = pickEvidence(snapshot.data, snapshot.config?.leagueRules?.regulation);
if (catalog.some(row => !Number.isSafeInteger(row.points))) throw Error('Exact benchmark requires integer prices');

function rng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function grouped(pool) {
  const result = new Map();
  for (const row of pool) {
    if (!result.has(row.species)) result.set(row.species, []);
    result.get(row.species).push(row);
  }
  return result;
}

// An exact offline oracle: for k slots, at most B budget, choose at most one
// form per species. Prefix/suffix DP lets us force each possible next choice.
function exactOracle(today, futureUnavailable, slots, points, value) {
  const groups = [...grouped(today)];
  const index = new Map(groups.map(([id], i) => [id, i]));
  const width = points + 1;
  const size = slots * width;
  const initial = () => {
    const a = new Float64Array(size).fill(-Infinity);
    a.fill(0, 0, width);
    return a;
  };
  const add = (current, [species, forms]) => {
    if (futureUnavailable.has(species)) return current;
    const next = current.slice();
    for (const row of forms) {
      const gain = value.get(row.id);
      for (let k = 1; k < slots; k++) {
        for (let b = row.points; b <= points; b++) {
          const i = k * width + b;
          next[i] = Math.max(next[i], current[i - width - row.points] + gain);
        }
      }
    }
    return next;
  };
  const prefix = [initial()];
  for (const group of groups) prefix.push(add(prefix.at(-1), group));
  const suffix = Array(groups.length + 1);
  suffix[groups.length] = initial();
  for (let i = groups.length - 1; i >= 0; i--) suffix[i] = add(suffix[i + 1], groups[i]);
  return row => {
    const budget = points - row.points;
    if (budget < 0) return -Infinity;
    const i = index.get(row.species);
    const left = prefix[i];
    const right = suffix[i + 1];
    let best = -Infinity;
    for (let k = 0; k < slots; k++) {
      for (let b = 0; b <= budget; b++) {
        best = Math.max(best, left[k * width + b] + right[(slots - 1 - k) * width + budget - b]);
      }
    }
    return best + value.get(row.id);
  };
}

function rankedRemove(pool, count, random) {
  const bySpecies = new Map();
  for (const row of pool) bySpecies.set(row.species,
    Math.max(row.strength, bySpecies.get(row.species) ?? 0));
  return [...bySpecies].map(([id, strength]) => [id, strength + random() * .8])
    .sort((a, b) => b[1] - a[1]).slice(0, count).map(([id]) => id);
}

function scenario(seed, n) {
  const random = rng(seed + n * 179791);
  const prices = n % 3;
  const byPrice = catalog.map(row => ({ ...row,
    points: prices === 0 ? row.points : prices === 1 ? Math.max(1, Math.round(.74 * row.points))
      : Math.max(1, row.points + Math.floor(random() * 7) - 3),
  }));
  const taken = new Set(rankedRemove(byPrice, 16 + n % 57, random));
  const rosterMap = new Map();
  for (const row of byPrice) if (taken.has(row.species) && !rosterMap.has(row.species)) rosterMap.set(row.species, row);
  const roster = [...rosterMap.values()].slice(n % 12, n % 12 + 3);
  const covered = new Set(roster.flatMap(row => row.roles.map(role => role.role)));
  const today = byPrice.filter(row => !taken.has(row.species));
  const slots = 2 + n % 6;
  const minima = [...grouped(today).values()].map(forms => Math.min(...forms.map(row => row.points))).sort((a,b) => a-b);
  const floor = minima.slice(0,slots).reduce((a,b) => a+b,0);
  const regime = Math.floor(n / 9) % 4;
  const points = floor + [2, 5, 9, 13][regime] * slots + n % 4;
  const byId = new Map(today.map(row => [row.id, row]));
  const input = { pool: [...today, ...roster], target:'a', turns:['a'], coaches:[
    { id:'a', remainingPoints:points, remainingSlots:slots, roster:roster.map(row => row.id) },
  ] };
  const futureUnavailable = new Set(rankedRemove(today, Math.floor(random() * 4) * 5, random));
  const roleValue = row => Math.max(0, ...row.roles.filter(role => !covered.has(role.role)).map(role => role.share));
  const objective = Math.floor(n / 3) % 3;
  const score = objective === 0 ? row => row.strength
    : objective === 1 ? row => .87 * row.strength + .13 * roleValue(row)
      : row => Math.pow(row.strength, 1.65);
  const value = new Map(today.map(row => [row.id, score(row)]));
  const oracle = exactOracle(today, futureUnavailable, slots, points, value);
  const best = Math.max(...today.map(oracle));
  if (!Number.isFinite(best)) return null;
  return { input, oracle, best, byId, slots, regime };
}

function measure(seed, count) {
  const results = Object.fromEntries(models.map(model => [model, { n:0, top1Regret:0, top3Regret:0,
    expectedRegret:0, deadEndMass:0, infeasible:0, budgets: Array.from({length:4}, () => ({n:0, regret:0})) }]));
  for (let i = 0; i < count; i++) {
    const sc = scenario(seed, i);
    if (!sc) continue;
    const { input, oracle, best, byId, slots, regime } = sc;
    // Fixed dead-end loss of 1 normalized point per slot. Also report the failure mass.
    const regret = raw => Number.isFinite(raw) ? (best - raw) / slots : 1;
    const realized = new Map([...byId].map(([id,row])=>[id,oracle(row)]));
    for (const model of models) {
      const r=results[model];
      const out=nextPickOdds(input, { model, limit: Infinity });
      if (!out.picks.length) throw Error('Benchmark state has no modeled pick');
      const candidates=out.picks.map(pick => [pick,realized.get(pick.id)]);
      const first=candidates[0][1];
      r.n++;
      r.top1Regret+=regret(first);
      r.top3Regret+=regret(Math.max(...candidates.slice(0,3).map(x=>x[1])));
      r.expectedRegret+=candidates.reduce((sum,[pick,v])=>sum+pick.probability*regret(v),0);
      r.deadEndMass+=candidates.reduce((sum,[pick,v])=>sum+(Number.isFinite(v)?0:pick.probability),0);
      r.infeasible+=Number(!Number.isFinite(first));
      r.budgets[regime].n++; r.budgets[regime].regret+=regret(first);
    }
  }
  for(const r of Object.values(results)) {
    for(const key of ['top1Regret','top3Regret','expectedRegret','deadEndMass']) r[key]=+(r[key]/r.n).toFixed(6);
    r.budgets = r.budgets.map(({n,regret}) => n ? +(regret/n).toFixed(6) : null);
  }
  return results;
}

function time() {
  const input = { pool: catalog, target:'a', turns:['b','c','d','e','f','g','h','a'],
    coaches:['a','b','c','d','e','f','g','h'].map(id=>({id,remainingPoints:115,remainingSlots:10,roster:[]})) };
  return Object.fromEntries(models.map(model => {
    nextPickOdds(input,{model});
    const ms = [];
    for(let i=0;i<5;i++){
      const before=performance.now(); nextPickOdds(input,{model}); ms.push(performance.now()-before);
    }
    return [model, Math.round(ms.sort((a,b)=>a-b)[2])];
  }));
}

const [mode = 'development'] = process.argv.slice(2);
const design = {
  development: [41041, 144],
  check: [904021, 180],
}[mode];
if (!design) throw new Error('Use development or check');
console.log(JSON.stringify({ mode, candidates:catalog.length, species:grouped(catalog).size,
  states:design[1], metrics:measure(...design), workerEquivalentMs:time() }, null, 2));
