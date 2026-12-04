import type { CompactRow, RoleProfileEntry, WikiDex } from '../../shared/types.ts';
import { rolesOf } from '../../shared/scoring.ts';
import { roleAlternatives } from './roleAliases.ts';
import { championsLearnset } from './typingCoverage.ts';
import { normWiki, wikiPokemon } from './wiki.ts';
import snapshot from './role-preview-data.json' with { type: 'json' };
import submitted from './submitted-roles-data.json' with { type: 'json' };

type FieldRule = { ability: string[]; move: string[]; payoff: string[] };
type Observations = { sets: number; roles: Record<string, { count: number; reasons: string[] }> };
type Rule = { id: string; label: string; group: string; moves?: string[]; abilities?: string[]; requireAll?: boolean };

type SubmittedExample = { roles: string[]; count: number; moves: string[]; ability: string; item: string | null };
const submittedForms: Record<string, (Observations & { builds: SubmittedExample[] }) | undefined> = submitted.forms;
export const submittedRoleSources = submitted.sources;
export const submittedRoleTeams = submitted.teams;
export const offenseRoleNames: Readonly<Record<string, string>> = {
  physical_damage: 'Physical damage',
  special_damage: 'Special damage',
  mixed_damage: 'Mixed damage',
  defense_damage: 'Defense-based damage',
  other_damage: 'Other damage scaling',
  immediate_pressure: 'Immediate pressure',
  setup_pressure: 'Setup pressure',
  spread_pressure: 'Spread pressure',
  physical_spread: 'Physical spread',
  special_spread: 'Special spread',
  conditional_cleanup: 'Late-game scaling',
  trick_room_attacker: 'Trick Room attacker',
};

const fields: Record<string, FieldRule> = snapshot.field;
const forms: Record<string, Observations | undefined> = snapshot.forms;
export const previewSource = { url: snapshot.source, title: snapshot.title, teams: snapshot.teams };
const words = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const previewRoles: Rule[] = [
  ...Object.entries(fields).flatMap(([id, field]) => {
    const [kind, name] = id.split(':');
    const group = kind === 'weather' ? 'Weather' : 'Terrain';
    const label = kind === 'weather' ? words(name) : words(name) + ' Terrain';
    return [
      { id: id + ':setter', label: label + ' setter', group, abilities: field.ability, moves: field.move },
      { id: id + ':beneficiary', label: label + ' beneficiary', group,
        abilities: field.payoff, moves: field.payoff },
    ];
  }),
  { id: 'speed:tailwind', label: 'Tailwind setter', group: 'Speed & priority', moves: ['Tailwind'] },
  { id: 'speed:drops', label: 'Speed drops', group: 'Speed & priority', moves: ['Icy Wind','Electroweb','Scary Face','String Shot','Bulldoze','Rock Tomb'] },
  { id: 'speed:turn-order', label: 'Turn order support', group: 'Speed & priority', moves: ['Quash','After You'] },
  { id: 'priority:attack', label: 'Priority attacker', group: 'Speed & priority', moves: ['Grassy Glide','Extreme Speed','Sucker Punch','Aqua Jet','Bullet Punch','Jet Punch','Thunderclap','Shadow Sneak','Ice Shard','Mach Punch','Vacuum Wave','Accelerock','First Impression','Quick Attack','Water Shuriken'] },
  { id: 'disruption:reset', label: 'Boost reset', group: 'Disruption', moves: ['Haze','Clear Smog'] },
  { id: 'disruption:lock', label: 'Taunt or Encore', group: 'Disruption', moves: ['Taunt','Encore'] },
  { id: 'disruption:sleep', label: 'Sleep disruption', group: 'Disruption', moves: ['Spore','Sleep Powder','Hypnosis','Yawn'] },
  { id: 'disruption:status', label: 'Status control', group: 'Disruption', moves: ['Will-O-Wisp','Thunder Wave','Glare','Toxic'] },
  { id: 'mitigation:special', label: 'Special damage reduction', group: 'Tempo & protection', moves: ['Snarl','Struggle Bug','Mystical Fire','Spirit Break','Eerie Impulse'] },
  { id: 'speed:trick-room', label: 'Trick Room setter', group: 'Speed & priority', moves: ['Trick Room'] },
  { id: 'speed:trick-room-lockout', label: 'Trick Room lockout', group: 'Speed & priority', moves: ['Trick Room', 'Imprison'], requireAll: true },
  { id: 'priority:denial', label: 'Priority denial', group: 'Speed & priority', abilities: ['Armor Tail', 'Queenly Majesty', 'Dazzling'] },
  { id: 'tempo:fake-out', label: 'Fake Out', group: 'Tempo & protection', moves: ['Fake Out'] },
  { id: 'mitigation:attack-drop', label: 'Intimidate', group: 'Tempo & protection', abilities: ['Intimidate'] },
  { id: 'positioning:switch-pivot', label: 'Switching pivot', group: 'Tempo & protection', moves: ['Parting Shot','U-turn','Volt Switch','Flip Turn','Chilly Reception'] },
  { id: 'positioning:redirection', label: 'Redirection', group: 'Tempo & protection', moves: ['Follow Me','Rage Powder'] },
  { id: 'positioning:ally-switch', label: 'Ally Switch', group: 'Tempo & protection', moves: ['Ally Switch'] },
  { id: 'protection:spread', label: 'Spread protection', group: 'Tempo & protection', moves: ['Wide Guard'] },
  { id: 'protection:screens', label: 'Screens or Aurora Veil', group: 'Tempo & protection', moves: ['Reflect', 'Light Screen', 'Aurora Veil'] },
  ...Object.entries(offenseRoleNames).map(([id, label]) => ({ id, label, group: 'Offense' })),
];

function lexicon(row: CompactRow, dex: WikiDex | null) {
  return {
    learned: new Set(championsLearnset(row) ?? []),
    abilities: new Set((wikiPokemon(dex, row.id)?.ab ?? []).map(normWiki)),
  };
}

export function getPreviewEvidence(row: CompactRow, role: Rule, dex: WikiDex | null, lookup = lexicon(row, dex)) {
  const source = (role.group === 'Offense' ? submittedForms : forms)[row.id];
  const evidence = source?.roles[role.id];
  const { learned, abilities } = lookup;
  const moves = (role.moves ?? []).filter((name) => learned.has(normWiki(name)));
  const abilityMatches = (role.abilities ?? []).filter((name) => abilities.has(normWiki(name)));
  const possible = role.requireAll && moves.length !== role.moves?.length ? [] : [...new Set([...moves, ...abilityMatches])];
  return { count: evidence?.count ?? 0, sets: source?.sets ?? 0, reasons: evidence?.reasons ?? [], possible };
}

export function previewCandidates(
  rows: CompactRow[], role: Rule, dex: WikiDex | null, rosteredIds: ReadonlySet<string>,
  maxCost: number, observedOnly: boolean, scoreOf: (id: string) => number | null,
) {
  const takenSpecies = new Set(rows.filter((row) => rosteredIds.has(row.id)).map((row) => row.s));
  return rows.flatMap((row) => {
    if (row.l !== 1 || row.c == null || row.c <= 0 || row.c > maxCost || takenSpecies.has(row.s)) return [];
    const evidence = getPreviewEvidence(row, role, dex);
    if (!evidence.count && (observedOnly || !evidence.possible.length)) return [];
    return [{ row, evidence, score: scoreOf(row.id) }];
  }).sort((a, b) => Number(Boolean(b.evidence.count)) - Number(Boolean(a.evidence.count)) ||
    (b.score ?? -1) - (a.score ?? -1) || a.row.n.localeCompare(b.row.n));
}


const roleByName = new Map(previewRoles.map((role) => [role.label, role]));
export const preciseRoleNames = previewRoles.map((role) => role.label);

/** A custom form-level rule is not evidence that a published build filled that role. */
export function submittedBuildMatch(row: Pick<CompactRow, 'id' | 'overriddenRoleNames'>, labels: readonly string[]) {
  if (!labels.length) return null;
  const overrides = new Set(row.overriddenRoleNames?.map(normWiki));
  const ids = labels.map((label) => overrides.has(normWiki(label)) ? null : roleByName.get(label)?.id);
  if (ids.some((id) => !id)) return null;
  const data = submittedForms[row.id];
  const matches = data?.builds.filter(({ roles }) => ids.every((id) => roles.includes(id))) ?? [];
  const example = matches[0] ?? null;
  return { sample: data?.sets ?? 0, count: matches.reduce((sum, build) => sum + build.count, 0), example };
}

export function canCompareSubmittedRole(row: CompactRow, name: string) {
  return submittedBuildMatch(row, [name]) !== null;
}

export function roleGroup(name: string): string {
  const known = roleByName.get(name)?.group;
  if (known) return known;
  if (/attack|sweeper/i.test(name)) return 'Offense';
  return 'Custom & other';
}

export function roleMatches(row: CompactRow | null | undefined, name: string): boolean {
  if (!row) return false;
  const names = rolesOf(row);
  if (names.some((role) => role.toLowerCase() === name.trim().toLowerCase())) return true;
  if (row.overriddenRoleNames?.some((role) => normWiki(role) === normWiki(name))) return false;
  const alternatives = roleAlternatives(name);
  return alternatives.slice(1).some((candidate) => names.includes(candidate));
}

/** Project only submitted or mechanically supported roles. Preserve historical numeric score inputs. */
export function projectSetRoles(row: CompactRow, dex: WikiDex | null): CompactRow {
  const lookup = lexicon(row, dex);
  const precise = previewRoles.flatMap((role): RoleProfileEntry[] => {
    const evidence = getPreviewEvidence(row, role, dex, lookup);
    if (evidence.count) return [{ role: role.label, tier: 'primary', weight: 0.75,
      pct: 100 * evidence.count / evidence.sets, via: 'Submitted builds',
      evidence: { kind: 'submitted', count: evidence.count, sample: evidence.sets, reasons: evidence.reasons } }];
    if (evidence.possible.length) return [{ role: role.label, tier: 'secondary', weight: 0.75,
      pct: 0, via: 'Possible tools', evidence: { kind: 'capability', reasons: evidence.possible } }];
    return [];
  });
  const rp = [...precise.filter((entry) => entry.tier === 'primary'), ...precise.filter((entry) => entry.tier === 'secondary')];
  return { ...row, rp, roles: rp.map((entry) => entry.role).join('; '), ec: row.ec ? { ...row.ec, roles: rp } : row.ec };
}
