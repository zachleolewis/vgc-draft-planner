import type { PickRecord } from '../../shared/types.ts';

export type DraftTurn = { round: number; coachIndex: number };
export type RecordedTurn =
  | (PickRecord & { kind: 'pick'; pick: number })
  | { kind: 'pass'; pick: number; round: number; coachId: string };

// Names are keyed by absolute snake seat; changing the user's seat never moves names.
export function setupSeatNames(names: readonly string[], userIndex: number): string[] {
  return names.map((name, i) => name.trim() || (i === userIndex ? 'You' : 'Coach ' + (i + 1)));
}

export function snakeOrder(coachCount: number, rounds: number): DraftTurn[] {
  const order: DraftTurn[] = [];
  for (let round = 1; round <= rounds; round++) {
    for (let seat = 0; seat < coachCount; seat++) {
      order.push({ round, coachIndex: round % 2 ? seat : coachCount - 1 - seat });
    }
  }
  return order;
}

/** Passes occupy absolute snake positions, not Pokémon ownership. */
export function normalizePasses(raw: unknown, pickCount: number, maxTurns: number): number[] {
  if (!Array.isArray(raw)) return [];
  const candidates = [...new Set(raw.filter((n): n is number =>
    typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= maxTurns))].sort((a, b) => a - b);
  const passes: number[] = [];
  for (const turn of candidates) {
    if (turn > pickCount + passes.length + 1 || pickCount + passes.length >= maxTurns) break;
    passes.push(turn);
  }
  return passes;
}

export function recordedTurns(
  picks: readonly PickRecord[], passes: readonly number[], order: readonly DraftTurn[],
  coaches: readonly { id: string }[],
): RecordedTurn[] {
  const skipped = new Set(passes);
  let pickIndex = 0;
  return Array.from({ length: picks.length + passes.length }, (_, index) => {
    const pick = index + 1;
    if (!skipped.has(pick)) return { ...picks[pickIndex++], kind: 'pick', pick };
    const turn = order[index];
    return { kind: 'pass', pick, round: turn.round, coachId: coaches[turn.coachIndex].id };
  });
}
