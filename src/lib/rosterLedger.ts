import type { CompactRow, DraftState, LiveLeagueRules, RuntimeConfig, TransactionRecord } from '../../shared/types.ts';
import { PICK_COUNT_DEFAULT, POINT_CAP_DEFAULT, legal } from '../../shared/scoring.ts';

import { draftClaim, isMegaOwnership, rosterClaim } from './draftOwnership.ts';

const int = (value: unknown, fallback: number, minimum = 1) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum ? value : fallback;

export function pinnedRules(raw: unknown, config?: RuntimeConfig | null): LiveLeagueRules {
  const fields = typeof raw === 'object' && raw ? (raw as Partial<LiveLeagueRules>) : {};
  const cfg = config?.leagueRules;
  return {
    megaOwnership: isMegaOwnership(fields.megaOwnership) ? fields.megaOwnership : cfg?.megaOwnership ?? 'split',
    genderOwnership: isMegaOwnership(fields.genderOwnership) ? fields.genderOwnership : cfg?.genderOwnership ?? 'split',
    regionalOwnership: isMegaOwnership(fields.regionalOwnership) ? fields.regionalOwnership : cfg?.regionalOwnership ?? 'species',
    otherFormOwnership: isMegaOwnership(fields.otherFormOwnership) ? fields.otherFormOwnership : cfg?.otherFormOwnership ?? 'species',
    pointCap: int(fields.pointCap, int(cfg?.pointCap, POINT_CAP_DEFAULT)),
    pickCount: int(fields.pickCount, int(cfg?.pickCount, PICK_COUNT_DEFAULT)),
    freeAgentLimit: int(fields.freeAgentLimit, int(cfg?.freeAgentLimit, 5, 0), 0),
    tradeLimitPerPartner: int(fields.tradeLimitPerPartner, int(cfg?.tradeLimitPerPartner, 2, 0), 0),
  };
}

type Ledger = Pick<DraftState, 'coaches' | 'picks' | 'transactions' | 'userIndex'>;
export function replayOwnership(state: Ledger, rows: ReadonlyMap<string, CompactRow>) {
  const rosters: Record<string, string[]> = Object.fromEntries(state.coaches.map((c) => [c.id, []]));
  const terms = new Map<string, { cost: number | null; species: string; estimated?: boolean }>();
  const add = (coach: string, id: string) => {
    if (!Object.hasOwn(rosters, coach) || rosters[coach].includes(id)) return;
    rosters[coach].push(id);
  };
  const drop = (coach: string, id: string) => {
    if (Object.hasOwn(rosters, coach)) rosters[coach] = rosters[coach].filter((v) => v !== id);
  };
  for (const pick of state.picks) {
    add(pick.coachId, pick.pokemonId);
    terms.set(pick.pokemonId, { cost: pick.cost, species: pick.species });
  }
  const user = state.coaches[state.userIndex]?.id;
  for (const tx of state.transactions) {
    if (tx.type === 'free-agent' && user) {
      drop(user, tx.drop);
      add(user, tx.add);
      terms.set(tx.add, {
        ...(tx.addCostEstimated || tx.addCost == null ? { estimated: true } : {}),
        cost: tx.addCost ?? rows.get(tx.add)?.c ?? null,
        species: tx.addSpecies ?? rows.get(tx.add)?.s ?? tx.add,
      });
    } else if (tx.type === 'trade') {
      drop(tx.userId, tx.give);
      drop(tx.partnerId, tx.get);
      add(tx.userId, tx.get);
      add(tx.partnerId, tx.give);
    }
  }
  return { rosters, terms };
}

/** Old backups lacked acquisition terms. Snapshot their earliest available estimate before a feed replacement. */
export function stabilizeTransactions(
  txs: readonly TransactionRecord[],
  rows: ReadonlyMap<string, CompactRow>
): TransactionRecord[] {
  return txs.map((tx) => {
    if (tx.type !== 'free-agent') return tx;
    const row = rows.get(tx.add);
    if (!row || (tx.addCost != null && tx.addSpecies)) return tx;
    return {
      ...tx,
      ...(tx.addCost == null && typeof row.c === 'number' && Number.isFinite(row.c)
        ? { addCost: row.c, addCostEstimated: true }
        : {}),
      addSpecies: tx.addSpecies || row.s,
    };
  });
}

export type Ownership = ReturnType<typeof replayOwnership>;
export type Operation =
  { type: 'free-agent'; drop: string; add: string } | { type: 'trade'; partnerId: string; give: string; get: string };
export type TransactionPreview =
  | { ok: false; reason: string }
  | { ok: true; before: number; after: number; partnerBefore?: number; partnerAfter?: number };

export function transactionPhase(completedAt: string | null, now: number): 'not-ready' | 'grace' | 'season' {
  const finished = Date.parse(completedAt ?? '');
  if (!Number.isFinite(finished) || finished > now) return 'not-ready';
  return now - finished < 24 * 60 * 60 * 1000 ? 'grace' : 'season';
}

export function previewTransaction(
  state: Pick<DraftState, 'mode' | 'coaches' | 'userIndex' | 'completedAt' | 'transactions'>,
  ledger: Ownership,
  rows: ReadonlyMap<string, CompactRow>,
  rules: LiveLeagueRules,
  op: Operation,
  now: number,
  agreementWeek?: number
): TransactionPreview {
  const reject = (reason: string): TransactionPreview => ({ ok: false, reason });
  const user = state.coaches[state.userIndex]?.id,
    phase = transactionPhase(state.completedAt, now);
  if (state.mode !== 'live' || !user || phase === 'not-ready')
    return reject('Finish the draft and make-up picks first.');
  if (phase === 'season' && !(Number.isSafeInteger(agreementWeek) && agreementWeek! >= 1))
    return reject('Choose the agreement week. Record once effective.');
  if (phase === 'season' && op.type === 'free-agent' && agreementWeek! > 6)
    return reject('Free-agent agreements end after Week 6.');
  const sum = (list: string[]) => {
    let total = 0;
    for (const id of list) {
      const cost = ledger.terms.get(id)?.cost;
      if (cost == null) return null;
      total += cost;
    }
    return total;
  };
  const roster = ledger.rosters[user] ?? [];
  const before = sum(roster);
  if (before == null) return reject('A historical acquisition price is unknown; the cap cannot be verified.');
  if (op.type === 'free-agent') {
    const { drop, add } = op,
      row = rows.get(add);
    if (!drop || !roster.includes(drop)) return reject('Choose a Pokémon on your current roster to drop.');
    if (!row || !legal(row) || row.c == null || !Number.isFinite(row.c) || row.c <= 0)
      return reject('Choose a legal, priced free agent.');
    if (drop === add) return reject('Choose a different Pokémon to add.');
    if (state.transactions.some((t) => t.type === 'free-agent' && t.drop === add))
      return reject('You can’t re-sign a Pokémon you dropped.');
    const owner = Object.entries(ledger.rosters).find(([coach, ids]) =>
      ids.some((id) => {
        if (coach === user && id === drop) return false;
        const species = ledger.terms.get(id)?.species ?? rows.get(id)?.s ?? id;
        return id === add || (coach === user && rosterClaim(id, species, rules) === rosterClaim(add, row.s, rules)) ||
          draftClaim(id, species, rules) === draftClaim(add, row.s, rules);
      })
    );
    if (owner)
      return reject(
        row.s +
          ' is already on ' +
          (state.coaches.find((c) => c.id === owner[0])?.name || 'another coach') +
          '’s roster.'
      );
    if (state.transactions.filter((t) => t.type === 'free-agent').length >= rules.freeAgentLimit)
      return reject('The free-agent limit (' + rules.freeAgentLimit + ') has been reached.');
    const after = before - ledger.terms.get(drop)!.cost! + row.c;
    if (after > rules.pointCap)
      return reject('This move would cost ' + after + ' points, over the ' + rules.pointCap + '-point cap.');
    return { ok: true, before, after };
  }
  const { partnerId, give, get } = op;
  if (
    partnerId === user ||
    !state.coaches.some((c) => c.id === partnerId) ||
    !roster.includes(give) ||
    !ledger.rosters[partnerId]?.includes(get) ||
    give === get
  )
    return reject('Choose one Pokémon per coach, from two coaches.');
  if (state.transactions.some((t) => t.type === 'free-agent' && t.drop === get))
    return reject('You can’t reacquire a Pokémon you dropped.');
  if (
    state.transactions.filter(
      (t) =>
        t.type === 'trade' &&
        ((t.userId === user && t.partnerId === partnerId) || (t.userId === partnerId && t.partnerId === user))
    ).length >= rules.tradeLimitPerPartner
  )
    return reject('The trade limit with this coach (' + rules.tradeLimitPerPartner + ') has been reached.');
  const partner = ledger.rosters[partnerId],
    partnerBefore = sum(partner);
  if (partnerBefore == null) return reject('A partner acquisition price is unknown; the cap cannot be verified.');
  const delta = ledger.terms.get(get)!.cost! - ledger.terms.get(give)!.cost!;
  if (before + delta > rules.pointCap || partnerBefore - delta > rules.pointCap)
    return reject('This trade would put a roster over ' + rules.pointCap + ' points.');
  // Also reject invalid (e.g. imported) same-species rosters surviving the exchange.
  for (const ids of [roster.map((id) => (id === give ? get : id)), partner.map((id) => (id === get ? give : id))])
    if (new Set(ids.map((id) => rosterClaim(id, ledger.terms.get(id)?.species ?? rows.get(id)?.s ?? id, rules))).size !== ids.length)
      return reject('Trade would duplicate a species on a roster.');
  return { ok: true, before, after: before + delta, partnerBefore, partnerAfter: partnerBefore - delta };
}
