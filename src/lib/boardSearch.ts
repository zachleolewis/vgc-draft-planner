import type { CompactRow, WikiDex } from '../../shared/types.ts';
import { rolesOf, typesOf } from '../../shared/scoring.ts';
import { roleMatches } from './rolePreview.ts';
import { isRetiredRole, roleAlternatives } from './roleAliases.ts';
import { championsMdWikiAbilities, championsMdWikiMoves } from './championsMdWiki.ts';
import { normWiki, pokemonBaseStats } from './wiki.ts';

export const BOARD_STATS = [
  ['hp', 'HP'], ['atk', 'Attack'], ['def', 'Defense'], ['spa', 'Special Attack'],
  ['spd', 'Special Defense'], ['spe', 'Speed'], ['bst', 'Base Stat Total'],
] as const;

type Stat = (typeof BOARD_STATS)[number][0];
type Operator = '<' | '<=' | '>' | '>=' | '=';
type TextField = 'name' | 'type' | 'role' | 'move' | 'ability';

export type SearchClause =
  | { raw: string; kind: 'text' | TextField; value: string; negate: boolean }
  | { raw: string; kind: 'stat'; stat: Stat; operator: Operator; value: number; negate: boolean }
  | { raw: string; kind: 'sort'; value: string }
  | { raw: string; kind: 'incomplete'; hint: string };

const statAliases: Record<string, Stat> = {
  hp: 'hp', health: 'hp', atk: 'atk', attack: 'atk', def: 'def', defense: 'def', defence: 'def',
  spa: 'spa', spatk: 'spa', specialattack: 'spa', spattack: 'spa',
  spd: 'spd', spdef: 'spd', specialdefense: 'spd', specialdefence: 'spd', spdefense: 'spd',
  spe: 'spe', speed: 'spe', bst: 'bst', basestattotal: 'bst',
};

export const DEFAULT_BOARD_SORT = 'balanced';

export const BOARD_SORT_OPTIONS: readonly [string, string][] = [
  [DEFAULT_BOARD_SORT, 'Balanced score'], ['balanced:asc', 'Balanced score: low first'], ['value', 'Value / point (verified)'],
  ['costLow', 'Cost: low first'], ['costHigh', 'Cost: high first'],
  ['name', 'Name: A to Z'], ['name:desc', 'Name: Z to A'],
  ...BOARD_STATS.flatMap(([id, label]): [string, string][] => [
    [`${id}:desc`, `${label}: high first`], [`${id}:asc`, `${label}: low first`],
  ]),
];

const textFields = new Set<string>(['name', 'type', 'role', 'move', 'ability']);
const keyPattern = 'special[ ._-]+(?:attack|defen[cs]e)|sp[ ._-]+(?:atk|def|attack|defen[cs]e)|base[ ._-]+stat[ ._-]+total|[a-z]+';
const knownKeys = new Set([...textFields, ...Object.keys(statAliases), 'sort', 'cost', 'points']);

/** Commas delimit clauses; recognized fields also begin a new clause after whitespace. */
export function splitBoardQuery(query: string): string[] {
  const result: string[] = [];
  const boundary = new RegExp(`^-?(${keyPattern})\\s*([:<>]=?|=)`, 'i');
  let quoted = false;
  let escaped = false;
  let start = 0;
  function push(end: number) {
    const chunk = query.slice(start, end).trim();
    if (chunk) result.push(chunk);
  }
  for (let i = 0; i < query.length; i++) {
    const ch = query[i];
    if (escaped) { escaped = false; continue; }
    if (quoted && ch === '\\') { escaped = true; continue; }
    if (ch === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (ch === ',') { push(i); start = i + 1; continue; }
    if (i > start && /\s/.test(query[i - 1]) && !/\s/.test(ch)) {
      const m = query.slice(i).match(boundary);
      if (m && knownKeys.has(normWiki(m[1]))) {
        // A multi-word field such as “special attack” starts at its first word, not the second.
        const before = query.slice(start, i).trim();
        if (!/^(?:sort\s*:\s*)?(?:-?special|-?sp|-?base stat)?$/i.test(before)) {
          push(i);
          start = i;
        }
      }
    }
  }
  push(query.length);
  return result;
}

function unquote(value: string): string {
  const clean = value.trim();
  return clean.startsWith('"') ? clean.slice(1).replace(/"$/, '').replace(/\\(["\\])/g, '$1') : clean;
}

function direction(raw: string): 'asc' | 'desc' | null {
  const id = normWiki(raw);
  if (['asc', 'ascending', 'lowtohigh', 'lowfirst', 'lowest', 'atoz'].includes(id)) return 'asc';
  if (['desc', 'descending', 'hightolow', 'highfirst', 'highest', 'ztoa'].includes(id)) return 'desc';
  return null;
}

function asSort(key: string, rawDirection = ''): string | undefined {
  const id = normWiki(key);
  const order = direction(rawDirection);
  if (rawDirection.trim() && !order) return undefined;
  if (['balanced', 'score', 'balancedscore'].includes(id)) return order === 'asc' ? 'balanced:asc' : 'balanced';
  if (['value', 'valueperpoint'].includes(id) && order !== 'asc') return 'value';
  if (['cost', 'point', 'points', 'pts', 'costlow', 'costhigh'].includes(id)) {
    return (order ?? (id === 'costhigh' ? 'desc' : 'asc')) === 'desc' ? 'costHigh' : 'costLow';
  }
  if (id === 'name') return order === 'desc' ? 'name:desc' : 'name';
  if (Object.hasOwn(statAliases, id)) return `${statAliases[id]}:${order ?? 'desc'}`;
  return undefined;
}

export function normalizeBoardSort(value: unknown): string {
  return typeof value === 'string' && BOARD_SORT_OPTIONS.some(([id]) => id === value)
    ? value : DEFAULT_BOARD_SORT;
}

function isRetiredSortClause(raw: string): boolean {
  const match = raw.match(/^sort\s*:\s*(.*)$/i);
  if (!match) return false;
  const value = unquote(match[1]);
  const metric = value.replace(/(?::|\s)\s*(?:asc(?:ending)?|desc(?:ending)?|low to high|high to low|low first|high first|lowest|highest|a to z|z to a)\s*$/i, '');
  return ['teamfit', 'bestteamfit'].includes(normWiki(metric));
}

/** Retire stored Team Fit commands without discarding unrelated query clauses. */
export function migrateBoardQuery(query: string): string {
  const clauses = splitBoardQuery(query);
  return clauses.some(isRetiredSortClause) ? clauses.filter(raw => !isRetiredSortClause(raw)).join(', ') : query;
}

export function parseBoardQuery(query: string): SearchClause[] {
  return splitBoardQuery(query).map((raw): SearchClause => {
    const sort = raw.match(/^sort\s*:\s*(.*)$/i);
    if (sort) {
      if (isRetiredSortClause(raw)) return { raw, kind: 'incomplete', hint: 'Team Fit sort retired. Find teammates in Plan.' };
      const value = unquote(sort[1]);
      const pieces = value.match(/^(.*?)\s*(?::|\s)\s*(asc(?:ending)?|desc(?:ending)?|low to high|high to low|low first|high first|lowest|highest|a to z|z to a)\s*$/i);
      const parsed = pieces ? asSort(pieces[1], pieces[2]) : asSort(value);
      return parsed ? { raw, kind: 'sort', value: parsed } : { raw, kind: 'incomplete', hint: 'Try sort:speed desc or sort:cost asc.' };
    }
    const field = raw.match(new RegExp(`^(-?)(${keyPattern})\\s*(:)?\\s*(.*)$`, 'i'));
    const key = field ? normWiki(field[2]) : '';
    const stat = Object.hasOwn(statAliases, key) ? statAliases[key] : undefined;
    if (field && stat && (field[3] || /^[<>=]/.test(field[4]))) {
      const value = unquote(field[4]);
      const order = direction(value);
      if (order) return { raw, kind: 'sort', value: `${stat}:${order}` };
      const m = value.match(/^(>=|<=|>|<|=)?\s*(\d+)$/);
      return m
        ? { raw, kind: 'stat', stat, operator: (m[1] || '=') as Operator, value: Number(m[2]), negate: Boolean(field[1]) }
        : { raw, kind: 'incomplete', hint: 'Use a base-stat comparison like speed:<120.' };
    }
    if (field?.[3] && ['cost', 'points'].includes(key) && direction(field[4])) {
      return { raw, kind: 'sort', value: asSort(key, field[4])! };
    }
    if (field?.[3] && textFields.has(key)) {
      const value = unquote(field[4]);
      if (key === 'name' && direction(value)) return { raw, kind: 'sort', value: asSort(key, value)! };
      return value
        ? { raw, kind: key as TextField, value, negate: Boolean(field[1]) }
        : { raw, kind: 'incomplete', hint: `Add a value after ${key}:.` };
    }
    return { raw, kind: 'text', value: unquote(raw), negate: false };
  });
}

export function boardStat(row: CompactRow, stat: string, wikiDex?: WikiDex | null): number | null {
  const bs = pokemonBaseStats(wikiDex, row.id, row);
  if (!bs) return null;
  const index = BOARD_STATS.findIndex(([id]) => id === stat);
  const value = stat === 'bst' ? bs.slice(0, 6).reduce((sum, n) => sum + n, 0) : bs[index];
  return Number.isFinite(value) ? value : null;
}

export function matchesBoardQuery(row: CompactRow, clauses: readonly SearchClause[], wikiDex?: WikiDex | null, roleNames = rolesOf(row)): boolean {
  return clauses.every((clause) => {
    if (clause.kind === 'sort' || clause.kind === 'incomplete') return true;
    let matches: boolean;
    if (clause.kind === 'stat') {
      const actual = boardStat(row, clause.stat, wikiDex);
      if (actual === null) return false;
      const goal = clause.value;
      switch (clause.operator) {
        case '<': matches = actual < goal; break;
        case '<=': matches = actual <= goal; break;
        case '>': matches = actual > goal; break;
        case '>=': matches = actual >= goal; break;
        default: matches = actual === goal;
      }
    } else {
      const term = clause.value.toLowerCase();
      switch (clause.kind) {
        case 'ability': {
          const ability = normWiki(term);
          matches = Boolean(ability) && championsMdWikiAbilities(row).some(name => normWiki(name).includes(ability));
          break;
        }
        case 'move': {
          const move = normWiki(term);
          matches = Boolean(move) && championsMdWikiMoves(row).some(id => id === move || normWiki(wikiDex?.moves?.[id]?.n || id).includes(move));
          break;
        }
        case 'type': matches = typesOf(row).some(t => t.toLowerCase() === term); break;
        case 'role': {
          matches = roleMatches(row, clause.value) ||
            (!isRetiredRole(clause.value) && roleAlternatives(clause.value).length === 1 && roleNames.some(role => role.toLowerCase().includes(term)));
          break;
        }
        case 'name': matches = [row.n, row.s].some(name => name.toLowerCase().includes(term)); break;
        default: matches = [row.n, row.s, ...typesOf(row), ...roleNames, row.sg, row.note].join(' ').toLowerCase().includes(term);
      }
    }
    return clause.negate ? !matches : matches;
  });
}
