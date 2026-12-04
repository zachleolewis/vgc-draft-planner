import snapshot from './planner-snapshot.json' with { type: 'json' };

export function buildCatalog(observations = []) {
  return {
    ...snapshot,
    // A separate cohort with its own date. Never overwrite the local model's evidence or date.
    config: { ...snapshot.config, pageRefresh: observations[0] ? {
      generated: observations[0].date,
      observations: observations.map(({ id, move, pct }) => ({ id, move, pct })),
    } : null },
  };
}
