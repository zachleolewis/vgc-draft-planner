import type { CompactRow, WikiDex } from '../../shared/types.ts';
import { roleProfileOf, rolesOf, typesOf } from '../../shared/scoring.ts';
import { normWiki, pokemonBaseStats, wikiPokemon } from './wiki.ts';
import { championsLearnset } from './typingCoverage.ts';

export const conditionFields = [
  ['move', 'Champions move'], ['ability', 'Ability'], ['type', 'Type'],
  ['hp', 'HP'], ['atk', 'Attack'], ['def', 'Defense'], ['spa', 'Sp. Attack'],
  ['spd', 'Sp. Defense'], ['spe', 'Speed'], ['bst', 'Base stat total'],
] as const;
export const operators = ['>=', '<=', '>', '<', '='] as const;
export type RoleField = (typeof conditionFields)[number][0];
export type RoleOperator = (typeof operators)[number];
export interface RoleCondition { field: RoleField; op: RoleOperator; value: string }
export interface RoleRule { name: string; mode: 'any' | 'all'; conditions: RoleCondition[] }

export const rolePresets: RoleRule[] = [
  { name: 'Trick Room Setter', mode: 'all', conditions: [{ field: 'move', op: '=', value: 'Trick Room' }] },
  { name: 'Physical Trick Room Attacker', mode: 'all', conditions: [
    { field: 'spe', op: '<=', value: '65' }, { field: 'atk', op: '>=', value: '100' },
  ] },
  { name: 'Special Trick Room Attacker', mode: 'all', conditions: [
    { field: 'spe', op: '<=', value: '65' }, { field: 'spa', op: '>=', value: '100' },
  ] },
  { name: 'Tailwind Setter', mode: 'all', conditions: [{ field: 'move', op: '=', value: 'Tailwind' }] },
  { name: 'Priority Denial', mode: 'any', conditions: [
    { field: 'ability', op: '=', value: 'Armor Tail' }, { field: 'ability', op: '=', value: 'Queenly Majesty' },
    { field: 'ability', op: '=', value: 'Dazzling' }, { field: 'ability', op: '=', value: 'Psychic Surge' },
  ] },
  { name: 'Fake Out User', mode: 'all', conditions: [{ field: 'move', op: '=', value: 'Fake Out' }] },
  { name: 'Intimidate User', mode: 'all', conditions: [{ field: 'ability', op: '=', value: 'Intimidate' }] },
  { name: 'Wide Guard User', mode: 'all', conditions: [{ field: 'move', op: '=', value: 'Wide Guard' }] },
];

const statFields = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const fieldSet = new Set<string>(conditionFields.map(([k]) => k));
const roleKey = (name: string) => name.trim().toLowerCase();
const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

export function normalizeRoleRules(raw: unknown): RoleRule[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const rules: RoleRule[] = [];
  for (const input of raw.slice(0, 45)) {
    const obj = object(input);
    if (!obj || typeof obj.name !== 'string' || !Array.isArray(obj.conditions)) continue;
    const name = obj.name.trim();
    const key = roleKey(name);
    if (!name || name.length > 60 || name.includes(';') || [...name].some((ch) => ch.charCodeAt(0) < 32) || ['all','__proto__','constructor','prototype'].includes(key) || seen.has(key)) continue;
    const conditions: RoleCondition[] = [];
    const supplied = obj.conditions.slice(0, 12);
    for (const input of supplied) {
      const item = object(input);
      if (!item || typeof item.field !== 'string' || !fieldSet.has(item.field) || typeof item.value !== 'string') continue;
      const field = item.field as RoleField;
      const value = item.value.trim();
      if (!value || value.length > 80) continue;
      const numeric = statFields.includes(field) || field === 'bst';
      if (numeric && (!/^\d{1,4}$/.test(value) || !operators.includes(item.op as RoleOperator))) continue;
      if (!numeric && !normWiki(value)) continue;
      conditions.push({ field, op: numeric ? item.op as RoleOperator : '=', value });
    }
    if (!conditions.length || conditions.length !== obj.conditions.length) continue;
    seen.add(key);
    rules.push({ name, mode: obj.mode === 'any' ? 'any' : 'all', conditions });
  }
  return rules;
}

export function matchRoleCondition(row: CompactRow, dex: WikiDex | null, condition: RoleCondition): boolean {
  const query = normWiki(condition.value);
  if (!query) return false;
  if (condition.field === 'type') return typesOf(row).some((type) => normWiki(type) === query);
  if (condition.field === 'move') return championsLearnset(row)?.includes(query) ?? false;
  if (condition.field === 'ability') {
    const abilities = wikiPokemon(dex, row.id)?.ab ?? [];
    return abilities.some((name) => normWiki(name) === query)
      || Boolean(row.ec?.abilityForms?.some((entry) => normWiki(entry.ability) === query));
  }
  const stats = pokemonBaseStats(dex, row.id, row);
  if (!stats) return false;
  const actual = condition.field === 'bst'
    ? stats.slice(0, 6).reduce((a, b) => a + b, 0)
    : stats[statFields.indexOf(condition.field)];
  const target = Number(condition.value);
  if (!Number.isFinite(actual) || !Number.isFinite(target)) return false;
  if (condition.op === '>') return actual > target;
  if (condition.op === '<') return actual < target;
  if (condition.op === '>=') return actual >= target;
  if (condition.op === '<=') return actual <= target;
  return actual === target;
}

export function describeCondition(condition: RoleCondition): string {
  const label = conditionFields.find(([key]) => key === condition.field)?.[1] ?? condition.field;
  if (['type', 'move', 'ability'].includes(condition.field)) return label + ': ' + condition.value;
  return label + ' ' + condition.op + ' ' + condition.value;
}

export function matchingRoleConditions(row: CompactRow, dex: WikiDex | null, rule: RoleRule): RoleCondition[] | null {
  if (!rule.conditions.length) return null;
  const matches = rule.conditions.filter((condition) => matchRoleCondition(row, dex, condition));
  return (rule.mode === 'all' ? matches.length === rule.conditions.length : matches.length > 0) ? matches : null;
}

/** Rule overrides supersede a supplied role; unrelated catalog tags remain untouched. */
export function applyPlanRoles(row: CompactRow, dex: WikiDex | null, rules: RoleRule[]): CompactRow {
  if (!rules.length) return row;
  const overridden = new Set(rules.map(({ name }) => roleKey(name)));
  const roles = rolesOf(row).filter((name) => !overridden.has(roleKey(name)));
  const rp = roleProfileOf(row).filter(({ role }) => !overridden.has(roleKey(role)));
  for (const rule of rules) {
    const matched = matchingRoleConditions(row, dex, rule);
    if (!matched) continue;
    roles.push(rule.name);
    rp.push({
      role: rule.name, pct: 0, tier: 'primary', weight: 0.75,
      via: 'Plan rule: ' + matched.map(describeCondition).join(' · '),
    });
  }
  // Keep an empty override authoritative rather than falling back to ec.roles.
  return { ...row, roles: roles.join('; '), rp, overriddenRoleNames: rules.map((rule) => rule.name) };
}
