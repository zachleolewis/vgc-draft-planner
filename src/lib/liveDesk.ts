type Turn = { round: number; coachIndex: number };

/** Count real intervening picks using the app's schedule, including both snake wheels. */
export function myPickAfter(order: readonly Turn[], cursor: number, userIndex: number) {
  const minimumIndex = Math.max(0, cursor) + Number(order[cursor]?.coachIndex === userIndex);
  for (let i = minimumIndex; i < order.length; i++) {
    const turn = order[i];
    if (turn.coachIndex === userIndex) return { round: turn.round, pick: i + 1, intervening: i - minimumIndex };
  }
  return null;
}
