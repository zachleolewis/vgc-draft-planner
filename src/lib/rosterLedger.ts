import type { CompactRow, DraftState, LiveLeagueRules, RuntimeConfig, TransactionRecord, PickRecord, ManualRosterEdit } from '../../shared/types.ts';
import { PICK_COUNT_DEFAULT, POINT_CAP_DEFAULT, legal } from '../../shared/scoring.ts';

import type { RecordedTurn } from './draftTurns.ts';

import { draftClaim, isMegaOwnership, rosterClaim } from './draftOwnership.ts';

const int = (value: unknown, fallback: number, minimum = 1) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum ? value : fallback;

export function pinnedRules(raw: unknown, config?: RuntimeConfig | null): LiveLeagueRules {
  const fields = typeof raw === 'object' && raw ? (raw as Partial<LiveLeagueRules>) : {};
  const cfg = config?.leagueRules;
  return {
    megaOwnership: isMegaOwnership(fields.megaOwnership) ? fields.megaOwnership : cfg?.megaOwnership ?? 'split',
    genderOwnership: isMegaOwnership(fields.genderOwnership) ? fields.genderOwnership : cfg?.genderOwnership ?? 'split',
    regionalOwnership: isMegaOwnership(fields.regionalOwnership) ? fields.regionalOwnership : cfg?.regionalOwnership ?? 'split',
    otherFormOwnership: isMegaOwnership(fields.otherFormOwnership) ? fields.otherFormOwnership : cfg?.otherFormOwnership ?? 'split',
    pointCap: int(fields.pointCap, int(cfg?.pointCap, POINT_CAP_DEFAULT)),
    pickCount: int(fields.pickCount, int(cfg?.pickCount, PICK_COUNT_DEFAULT)),
    freeAgentLimit: int(fields.freeAgentLimit, int(cfg?.freeAgentLimit, 5, 0), 0),
    tradeLimitPerPartner: int(fields.tradeLimitPerPartner, int(cfg?.tradeLimitPerPartner, 2, 0), 0),
  };
}

type Ledger = Pick<DraftState, 'coaches' | 'picks' | 'transactions' | 'userIndex'> & Partial<Pick<DraftState, 'passedTurns'>>;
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
  const passes = new Set(state.passedTurns);
  let pickIndex = 0, turn = 0;
  const replayPicksThrough = (limit: number) => {
    while (turn < limit && pickIndex < state.picks.length) {
      if (passes.has(++turn)) continue;
      const pick = state.picks[pickIndex++];
      add(pick.coachId, pick.pokemonId);
      terms.set(pick.pokemonId, { cost: pick.cost, species: pick.species });
    }
  };
  const user = state.coaches[state.userIndex]?.id;
  for (const tx of state.transactions) {
    const afterTurn = tx.type === 'roster-add' || tx.type === 'roster-remove' ? tx.afterTurn : undefined;
    replayPicksThrough(afterTurn ?? Infinity);
    if (tx.type === 'free-agent') {
      const coach = tx.coachId ?? user;
      if (!coach || !Object.hasOwn(rosters, coach)) continue;
      drop(coach, tx.drop);
      add(coach, tx.add);
      terms.set(tx.add, {
        ...(tx.addCostEstimated || tx.addCost == null ? { estimated: true } : {}),
        cost: tx.addCost ?? rows.get(tx.add)?.c ?? null,
        species: tx.addSpecies ?? rows.get(tx.add)?.s ?? tx.add,
      });
    } else if (tx.type === 'roster-add') {
      if (!Object.hasOwn(rosters, tx.coachId)) continue;
      add(tx.coachId, tx.pokemonId);
      terms.set(tx.pokemonId, { cost: tx.cost, species: tx.species });
    } else if (tx.type === 'roster-remove') {
      drop(tx.coachId, tx.pokemonId);
    } else if (tx.type === 'trade') {
      drop(tx.userId, tx.give);
      drop(tx.partnerId, tx.get);
      add(tx.userId, tx.get);
      add(tx.partnerId, tx.give);
    }
  }
  replayPicksThrough(Infinity);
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
  ({ type: 'free-agent'; drop: string; add: string } | { type: 'trade'; partnerId: string; give: string; get: string }) & { coachId?: string };
export type TransactionPreview =
  | { ok: false; reason: string }
  | { ok: true; before: number; after: number; partnerBefore?: number; partnerAfter?: number };

/** Validate a current-roster change independently of the snake and transaction windows. */
export function previewManualRosterEdit(
  state: Pick<DraftState, 'mode' | 'coaches'>, ledger: Ownership, rules: LiveLeagueRules,
  coachId: string, row: CompactRow | undefined, pokemonId: string,
  action: 'add' | 'remove', pickPosition?: number,
): { ok: true } | { ok: false; reason: string } {
  const reject = (reason: string) => ({ ok: false as const, reason });
  if (state.mode !== 'live' || !state.coaches.some(coach => coach.id === coachId))
    return reject('Choose a coach in the active draft.');
  const roster = ledger.rosters[coachId] ?? [];
  if (action === 'remove')
    return roster.includes(pokemonId) ? { ok: true } : reject('That form is no longer on this roster.');
  if (pickPosition !== undefined && (!Number.isSafeInteger(pickPosition) || pickPosition < 1))
    return reject('Enter a positive whole pick number, or leave it blank.');
  if (!row || !legal(row) || row.leagueStatus === 'unpriced' || !Number.isSafeInteger(row.c) || row.c! <= 0)
    return reject('Choose a legal, priced form.');
  for (const [owner, ids] of Object.entries(ledger.rosters)) {
    for (const id of ids) {
      const species = ledger.terms.get(id)?.species ?? id;
      if (id === row.id || draftClaim(id, species, rules) === draftClaim(row.id, row.s, rules) ||
        (owner === coachId && rosterClaim(id, species, rules) === rosterClaim(row.id, row.s, rules))) {
        const name = state.coaches.find(coach => coach.id === owner)?.name ?? 'another coach';
        return reject('This form or its draft rights are already on ' + name + '’s roster.');
      }
    }
  }
  if (roster.length >= rules.pickCount)
    return reject('This coach already has ' + rules.pickCount + ' Pokémon.');
  let spent = 0;
  for (const id of roster) {
    const cost = ledger.terms.get(id)?.cost;
    if (cost == null) return reject('A recorded roster price is unknown; the cap cannot be verified.');
    spent += cost;
  }
  if (spent + row.c! > rules.pointCap)
    return reject('This add would cost ' + (spent + row.c!) + ' points, over the ' + rules.pointCap + '-point cap.');
  return { ok: true };
}

export function isLeagueMove(tx: TransactionRecord): tx is Exclude<TransactionRecord, ManualRosterEdit> {
  return tx.type === 'free-agent' || tx.type === 'trade';
}

/** Correct only the given absolute turn. Moves remain a separate ledger. */
export function previewPickCorrection(
  state: Ledger & Pick<DraftState, 'passedTurns'>,
  turn: RecordedTurn | undefined,
  row: CompactRow | undefined,
  rows: ReadonlyMap<string, CompactRow>,
  rules: LiveLeagueRules
): {ok: false; reason: string} | {ok: true; picks: PickRecord[]; passedTurns: number[]; cost: number; before: number; after: number} {
  if (!turn) return {ok:false,reason:'This turn no longer exists.'};
  const ownCoach = state.coaches[state.userIndex]?.id;
  if (state.transactions.some(tx => tx.type === 'free-agent'
    ? (tx.coachId ?? ownCoach) === turn.coachId
    : tx.type === 'trade' ? tx.userId === turn.coachId || tx.partnerId === turn.coachId : tx.coachId === turn.coachId))
    return {ok:false,reason:'This coach has recorded roster moves. Their original picks are locked to preserve that history.'};
  if (!row || !legal(row) || row.leagueStatus === 'unpriced' || !Number.isSafeInteger(row.c) || row.c! <= 0)
    return {ok:false,reason:'Choose a legal, priced form.'};
  if (turn.kind === 'pick' && turn.pokemonId === row.id)
    return {ok:false,reason:'Choose a different form.'};
  const index = turn.pick - 1 - state.passedTurns.filter(pick => pick < turn.pick).length;
  const remaining = state.picks.filter((_, i) => turn.kind === 'pass' || i !== index);
  const conflicts = (id: string, species: string, coach: string) =>
    id === row.id || draftClaim(id, species, rules) === draftClaim(row.id, row.s, rules) ||
    (coach === turn.coachId && rosterClaim(id, species, rules) === rosterClaim(row.id, row.s, rules));
  if (remaining.some(pick => conflicts(pick.pokemonId, pick.species, pick.coachId)))
    return {ok:false,reason:'This form conflicts with a recorded draft pick.'};
  // A free-agent acquisition can be historical even if the form subsequently left its roster.
  if (state.transactions.some(tx => tx.type === 'free-agent'
    ? conflicts(tx.add, tx.addSpecies ?? rows.get(tx.add)?.s ?? tx.add, tx.coachId ?? ownCoach ?? '')
    : tx.type === 'roster-add' && conflicts(tx.pokemonId, tx.species, tx.coachId)))
    return {ok:false,reason:'This form conflicts with a recorded roster addition.'};
  const prior = remaining.filter(pick => pick.coachId === turn.coachId).reduce((sum, pick) => sum + pick.cost, 0);
  const cost = row.c!;
  if (prior + cost > rules.pointCap)
    return {ok:false,reason:'This correction exceeds the ' + rules.pointCap + '-point cap (' + (prior + cost) + ' points).'};
  const picks = remaining.slice();
  picks.splice(index, 0, {round:turn.round, coachId:turn.coachId, pokemonId:row.id, species:row.s, cost});
  return {ok:true,picks,passedTurns:state.passedTurns.filter(pick => pick !== turn.pick),cost,
    before:prior + (turn.kind === 'pick' ? turn.cost : 0),after:prior + cost};
}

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
  const ownerCoach = state.coaches[state.userIndex]?.id;
  const user = op.coachId ?? ownerCoach,
    phase = transactionPhase(state.completedAt, now);
  if (state.mode !== 'live' || !user || !state.coaches.some(c => c.id === user) || phase === 'not-ready')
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
  const hasDropped = (coachId: string, id: string) => state.transactions.some(t =>
    t.type === 'free-agent' && (t.coachId ?? ownerCoach) === coachId && t.drop === id);
  const roster = ledger.rosters[user] ?? [];
  const before = sum(roster);
  if (before == null) return reject('A historical acquisition price is unknown; the cap cannot be verified.');
  if (op.type === 'free-agent') {
    const { drop, add } = op,
      row = rows.get(add);
    if (!drop || !roster.includes(drop)) return reject('Choose a Pokémon on the current roster to drop.');
    if (!row || !legal(row) || row.c == null || !Number.isFinite(row.c) || row.c <= 0)
      return reject('Choose a legal, priced free agent.');
    if (drop === add) return reject('Choose a different Pokémon to add.');
    if (hasDropped(user, add))
      return reject('A coach cannot re-sign a form they dropped.');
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
    if (state.transactions.filter(t => t.type === 'free-agent' && (t.coachId ?? ownerCoach) === user).length >= rules.freeAgentLimit)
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
  if (hasDropped(user, get) || hasDropped(partnerId, give))
    return reject('A coach cannot reacquire a form they dropped.');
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
