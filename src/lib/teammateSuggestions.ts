import type { CompactRow } from '../../shared/types.ts';
import { roleProfileOf, typesOf } from '../../shared/scoring.ts';
import { completionPrices, pointsToFill, pricedDraftOption } from './draftWorkbench.ts';
import { roleMatches, submittedBuildMatch } from './rolePreview.ts';
import { roleAlternatives } from './roleAliases.ts';
import { defenseCoverage, type CoverageType } from './typingCoverage.ts';
import { formsCanPair, isMegaForm } from './battleMega.ts';
import { normWiki } from './wiki.ts';

export type TeammateFocus = 'roles' | 'modes' | 'defense';
export interface TeammateContext {
  pool: readonly CompactRow[];
  roster: readonly CompactRow[];
  claimed: ReadonlySet<string>;
  keyFor?: (row: CompactRow) => string;
  goals: readonly string[];
  points: number;
  slots: number;
  anchor?: CompactRow | null;
  scoreOf?: (id: string) => number | null;
}

export const teammateModes = [
  { name: 'Snow', setter: 'Snow setter', payoff: 'Snow beneficiary' },
  { name: 'Rain', setter: 'Rain setter', payoff: 'Rain beneficiary' },
  { name: 'Sun', setter: 'Sun setter', payoff: 'Sun beneficiary' },
  { name: 'Sand', setter: 'Sand setter', payoff: 'Sand beneficiary' },
  { name: 'Trick Room', setter: 'Trick Room setter', payoff: 'Trick Room attacker' },
  ...['Grassy', 'Psychic', 'Electric', 'Misty'].map(name => ({
    name: name + ' Terrain', setter: name + ' Terrain setter', payoff: name + ' Terrain beneficiary',
  })),
];

type RoleEvidence = { kind: 'submitted' | 'possible' | 'tag'; strength: number; detail: string; label: string };
function roleEvidence(row: CompactRow, role: string): RoleEvidence {
  const names = new Set(roleAlternatives(role).map(normWiki));
  const evidence = roleProfileOf(row).filter(entry => names.has(normWiki(entry.role)));
  const entry = evidence.find(entry => entry.evidence?.kind === 'submitted') ??
    evidence.find(entry => entry.evidence?.kind === 'capability');
  if (entry?.evidence?.kind === 'submitted') {
    const { count, sample, reasons } = entry.evidence;
    const ratio = count && sample ? count + '/' + sample + ' submitted builds' : 'Submitted build';
    return { kind: 'submitted', strength: 3, detail: ratio + (reasons?.length ? ': ' + reasons.slice(0, 2).join(', ') : ''), label: entry.role };
  }
  if (entry?.evidence?.kind === 'capability') return { kind: 'possible', strength: 2, label: entry.role,
    detail: 'Possible tool' + (entry.evidence.reasons?.length ? ': ' + entry.evidence.reasons.slice(0, 3).join(', ') : '') };
  return { kind: 'tag', strength: 1, detail: 'Role tag only', label: role };
}

export function suggestTeammates(ctx: TeammateContext, focus: TeammateFocus, specificGoal = '', specificMode = '') {
  const { pool, roster, points, slots, anchor, keyFor = (row: CompactRow) => row.s } = ctx;
  const claimed = new Set([...ctx.claimed, ...roster.map(keyFor)]);
  const before = completionPrices(pool, claimed, undefined, keyFor);
  const alreadyRostered = anchor && roster.some(row => row.id === anchor.id);
  if (!slots) return { message: 'Your roster is full.', candidates: [], openGoals: [], availableModes: [] };
  if (anchor && !alreadyRostered && (!pricedDraftOption(anchor) || !pool.some(row => row.id === anchor.id) || !before.has(keyFor(anchor)) || slots < 2 || anchor.c > points)) {
    return { message: 'This pick and a teammate won’t fit your slots and budget.', candidates: [], openGoals: [], availableModes: [] };
  }
  if (anchor && !alreadyRostered) claimed.add(keyFor(anchor));
  const team = anchor && !alreadyRostered ? [...roster, anchor] : [...roster];
  const slotsLeft = slots - Number(Boolean(anchor && !alreadyRostered));
  const budget = points - (anchor && !alreadyRostered ? anchor.c ?? 0 : 0);
  const prices = anchor && !alreadyRostered ? completionPrices(pool, claimed, undefined, keyFor) : before;
  const openGoals = [...new Set(ctx.goals)].filter(goal => !team.some(row => roleMatches(row, goal)));
  const goals = specificGoal ? openGoals.filter(goal => goal === specificGoal) : openGoals;

  const weaknesses = new Map<CoverageType, number>();
  const resistances = new Set<CoverageType>();
  for (const row of team) {
    for (const group of defenseCoverage(typesOf(row)) ?? []) for (const type of group.types) {
      if (group.multiplier > 1) weaknesses.set(type, (weaknesses.get(type) ?? 0) + 1);
      else if (group.multiplier < 1) resistances.add(type);
    }
  }
  const anchorWeak = new Set((anchor ? defenseCoverage(typesOf(anchor)) ?? [] : [])
    .filter(group => group.multiplier > 1).flatMap(group => group.types));
  const unprotected = [...weaknesses].filter(([type, count]) => !resistances.has(type) &&
    (count >= 2 || team.length === 1 || anchorWeak.has(type))).map(([type]) => type);

  const unfinishedModes = teammateModes.map(mode => {
    const setters = team.filter(row => roleMatches(row, mode.setter));
    const payoffs = team.filter(row => roleMatches(row, mode.payoff));
    return { ...mode, setters, payoffs, active: setters.some(row => payoffs.some(partner => formsCanPair(row, partner))) };
  }).filter(mode => !mode.active && (mode.setters.length || mode.payoffs.length));
  const modes = specificMode ? unfinishedModes.filter(mode => mode.name === specificMode) : unfinishedModes;
  const candidates = pool.flatMap(row => {
    if (!pricedDraftOption(row) || claimed.has(keyFor(row))) return [];
    const reserve = pointsToFill(prices, slotsLeft - 1, keyFor(row));
    const left = budget - row.c;
    if (reserve == null || left < reserve) return [];
    const gaps = goals.filter(goal => roleMatches(row, goal)).map(goal => ({ goal, ...roleEvidence(row, goal) }));
    const labels = [...new Set(gaps.map(gap => gap.label))];
    const joint = labels.length > 1 ? submittedBuildMatch(row, labels) : null;
    const links = modes.flatMap(mode => {
      const directions = [
        { holders: mode.setters, partnerRole: mode.setter, role: mode.payoff },
        { holders: mode.payoffs, partnerRole: mode.payoff, role: mode.setter },
      ];
      return directions.flatMap(({ holders, partnerRole, role }) => {
        if (!roleMatches(row, role)) return [];
        const evidence = roleEvidence(row, role);
        const best = holders.filter(partner => formsCanPair(row, partner)).map(partner => ({ partner, evidence: roleEvidence(partner, partnerRole) }))
          .sort((a, b) => b.evidence.strength - a.evidence.strength || Number(b.partner.id === anchor?.id) - Number(a.partner.id === anchor?.id))[0];
        if (!best) return [];
        return [{ mode: mode.name, role, partner: best.partner.n, partnerRole, evidence, partnerEvidence: best.evidence,
          strength: Math.min(evidence.strength, best.evidence.strength) }];
      });
    });
    const typing = defenseCoverage(typesOf(row));
    const cover = typing?.filter(group => group.multiplier < 1).flatMap(group => group.types)
      .filter(type => unprotected.includes(type)) ?? [];
    const shared = typing?.filter(group => group.multiplier > 1).flatMap(group => group.types)
      .filter(type => weaknesses.has(type) && !resistances.has(type)) ?? [];
    const relevance = focus === 'roles' ? Math.max(0, ...gaps.map(gap => gap.strength))
      : focus === 'modes' ? Math.max(0, ...links.map(link => link.strength)) : cover.length;
    if (!relevance) return [];
    return [{ row, left, reserve, gaps, joint, labels, links, cover, shared, relevance,
      alternateMega: isMegaForm(row) && team.some(isMegaForm) }];
  }).sort((a, b) => b.relevance - a.relevance ||
    (focus === 'defense' ? a.shared.length - b.shared.length : 0) ||
    (b.left - b.reserve) - (a.left - a.reserve) ||
    (ctx.scoreOf?.(b.row.id) ?? -1) - (ctx.scoreOf?.(a.row.id) ?? -1) || a.row.n.localeCompare(b.row.n));
  const seen = new Set<string>();
  const unique = candidates.filter(item => {
    if (seen.has(item.row.s)) return false;
    seen.add(item.row.s);
    return true;
  });
  const message = unique.length ? '' : focus === 'roles' && !goals.length ? 'No open role goals in this plan. Set goals in Roster plan or try another focus.'
    : focus === 'modes' && !modes.length ? 'No unfinished team mode here. Start with a setter or payoff Pokémon to look for partners.'
    : focus === 'defense' && !unprotected.length ? 'No uncovered anchor weakness or shared roster weakness to target.'
    : 'No match leaves enough points and unique species to fill the roster.';
  return { candidates: unique, openGoals, availableModes: unfinishedModes.map(mode => mode.name), message };
}
